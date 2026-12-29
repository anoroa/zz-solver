import { applyMoves, checkCubieLegality, cloneCubieCube, getMoveCube } from '../cube';
import type { CubieCube, Move } from '../cube';
import { resolveSearchLimits, ZERO_SEARCH_STATS } from './limits';
import { createStageAlgorithm } from './solution';
import { EO_PHASE_MOVE_SYMBOLS } from './stages';
import type {
  EoSearchInput,
  EoStageResult,
  SearchStats,
  SolverProgressEvent,
  StageFailureReason,
} from './types';

/**
 * ZZ edge orientation (EO) and the EO search.
 *
 * ## Orientation convention
 *
 * Every edge piece has a **primary sticker**:
 *   - U/D colour for the 8 U/D-layer pieces (UR, UF, UL, UB, DR, DF, DL, DB);
 *   - F/B colour for the 4 E-slice pieces (FR, FL, BL, BR).
 *
 * Every edge position has a **primary slot** (slot 0 in `EDGE_FACELETS`):
 *   - the U/D-facing slot for the 8 U/D-layer positions;
 *   - the F/B-facing slot for the 4 E-slice positions (FR, FL, BL, BR).
 *
 * An edge is **oriented** exactly when its primary sticker is in the primary
 * slot of its current position. That is precisely the engine's `eo[i] === 0`
 * condition: `toFacelets` places a piece's sticker 0 at slot `(0 + eo) % 2`,
 * and `validateFacelets`/the geometry move builder decode `eo` by checking
 * whether home sticker 0 ends up in slot 0. The goal is therefore
 * `eo = [0, 0, ..., 0]`.
 *
 * This positional rule is worth stating explicitly because the shorter
 * shorthand "U/D edges oriented iff U/D colour is on U/D" only covers pieces
 * that are in the U/D layer. Because R, L, U and D preserve orientation and
 * move edges between layers, the full ZZ rule is:
 *
 *   - an edge in the U/D layer is oriented iff its primary sticker is on the
 *     U/D face;
 *   - an edge in the E slice is oriented iff its primary sticker is on the
 *     F/B face.
 *
 * So a U/D edge moved into the E slice by R is oriented when its U/D sticker
 * faces F/B, and an E-slice edge moved into the U layer is oriented when its
 * F/B sticker faces U/D. This is the standard ZZ / Kociemba edge orientation
 * coordinate, verified against an independent facelet-colour checker in
 * `tests/solver/eo.test.ts`.
 *
 * Consequences used by the search and tests:
 *   - U, D, R and L quarter turns preserve `eo`; they are the only face moves
 *     permitted after EO (in EOLine, F2L and LL);
 *   - F and B quarter turns flip their four layer edges; F2 and B2 preserve
 *     `eo`;
 *   - a quarter turn of M flips exactly the four M-slice edges (UF, UB, DF,
 *     DB — including the DF/DB line edges), while M2 preserves `eo`. Likewise
 *     E/E' flips FR/FL/BL/BR and S/S' flips UR/UL/DR/DL. Slices and rotations
 *     are therefore never emitted by the EO search; EO uses outer face turns
 *     only.
 *
 * ## Search
 *
 * Edge orientation is a 12-bit coordinate. Applying move `b` to state `a`
 * gives `next.eo[i] = a.eo[b.ep[i]] ^ b.eo[i]`, so orientation transitions do
 * not depend on corner or edge permutations. There are only 2^11 = 2048
 * reachable (even flip parity) orientation states, so breadth-first search
 * from the cube's current mask to mask 0 is complete, optimal in HTM (each
 * face turn, including a half turn, costs 1), and deterministic:
 *
 *   - moves are tried in the fixed order `EO_MOVE_ORDER`
 *     (U, U2, U', R, R2, R', F, ..., B2, B');
 *   - states are visited once, so the first path found to mask 0 is a shortest
 *     one and tie-breaking is fully reproducible.
 *
 * The found algorithm is applied to a clone of the actual cubie state and the
 * result is checked to have `eo` all zero before it is returned. Every result
 * is verified this way; no fabricated or unverified algorithm is returned.
 */

/**
 * Deterministic move order for the EO breadth-first search: all 18 face turns
 * in the order U, R, F, D, L, B with amounts 1, 2, 3 (plain, double, prime).
 * Slices and rotations are deliberately absent.
 */
export const EO_MOVE_ORDER: readonly Move[] = Object.freeze(
  EO_PHASE_MOVE_SYMBOLS.flatMap((symbol) =>
    ([1, 2, 3] as const).map((amount): Move => ({ symbol, amount })),
  ),
);

/** Number of possible 12-bit edge orientation masks (2048 of them are reachable). */
export const EO_MASK_STATE_COUNT = 1 << 12;

/** 12-bit orientation mask of a cubie state (bit i = `eo[i]`). */
export function eoMaskOf(cube: CubieCube): number {
  let mask = 0;
  for (let i = 0; i < 12; i++) {
    if (cube.eo[i]) mask |= 1 << i;
  }
  return mask;
}

/** True when every edge is oriented, i.e. `eo[i] === 0` for all 12 edges. */
export function isEoSolved(cube: CubieCube): boolean {
  if (cube.eo.length !== 12) return false;
  for (let i = 0; i < 12; i++) {
    if (cube.eo[i] !== 0) return false;
  }
  return true;
}

interface EoMoveTransition {
  readonly source: readonly number[];
  readonly flipMask: number;
}

/**
 * Build orientation-coordinate transitions for a given move order.
 * For move b: destination bit i = source bit `b.ep[i]` XOR `b.eo[i]`.
 */
function buildEoTransitions(moveOrder: readonly Move[]): EoMoveTransition[] {
  return moveOrder.map((move) => {
    const cube = getMoveCube(move);
    let flipMask = 0;
    for (let i = 0; i < 12; i++) {
      if (cube.eo[i] % 2 === 1) flipMask |= 1 << i;
    }
    return { source: cube.ep.slice(), flipMask };
  });
}



function applyEoTransition(mask: number, transition: EoMoveTransition): number {
  let next = 0;
  for (let i = 0; i < 12; i++) {
    const bit = ((mask >> transition.source[i]) & 1) ^ ((transition.flipMask >> i) & 1);
    next |= bit << i;
  }
  return next;
}

function makeStats(
  expandedNodes: number,
  transitionChecks: number,
  visitedStates: number,
  maxDepthReached: number,
  frontierSize: number,
): SearchStats {
  return { expandedNodes, transitionChecks, visitedStates, maxDepthReached, frontierSize };
}

/**
 * Solve the EO (edge orientation) phase with a complete breadth-first search.
 *
 * Returns a `StageSuccess<'eo'>` with the verified EO algorithm (cumulative
 * boundary starting at move 0) and the exact cubie state after it, or a typed
 * failure with no algorithm attached. The caller's cube is never mutated.
 *
 * Failure reasons:
 *   - `INVALID_LIMITS`  – limits are negative, non-integer, or empty in an invalid way;
 *   - `INVALID_STATE`   – the input cube is not physically legal;
 *   - `DEPTH_LIMIT`     – no EO algorithm exists within `maxDepth` moves;
 *   - `NODE_LIMIT`      – the search needed to expand more than `maxExpandedNodes` nodes;
 *   - `UNSOLVABLE`      – the orientation state cannot reach mask 0 (defensive;
 *                         an odd flip-parity cube is already rejected as `INVALID_STATE`);
 *   - `VERIFICATION_FAILED` – defensive guard if the found algorithm did not
 *                         leave every edge oriented after replay.
 *
 * Input/limit validation failures return before any progress event is emitted;
 * once validation passes, events are `stage-started`, zero or more
 * `search-progress` events at completed BFS layers, then exactly one of
 * `stage-completed` or `stage-failed`.
 */
export function solveEo(input: EoSearchInput): EoStageResult {
  const resolved = resolveSearchLimits(input.limits);
  if (!resolved.ok) {
    return {
      ok: false,
      stage: 'eo',
      reason: 'INVALID_LIMITS',
      message: resolved.message,
      stats: ZERO_SEARCH_STATS,
    };
  }
  const limits = resolved.limits;

  const legality = checkCubieLegality(input.cube);
  if (!legality.valid) {
    return {
      ok: false,
      stage: 'eo',
      reason: 'INVALID_STATE',
      message: `EO search requires a legal cube state. ${legality.problems.join(' ')}`,
      stats: ZERO_SEARCH_STATS,
    };
  }

  const stage = 'eo' as const;
  const emit = (event: SolverProgressEvent): void => {
    input.onProgress?.(event);
  };

  emit({ type: 'stage-started', stage, limits });

  const fail = (reason: StageFailureReason, message: string, stats: SearchStats): EoStageResult => {
    emit({ type: 'stage-failed', stage, reason, message, stats });
    return { ok: false, stage, reason, message, stats };
  };

  /** Move order used by this search: caller override or the default. */
  const moveOrder: readonly Move[] = input.moveOrder ?? EO_MOVE_ORDER;
  const transitions: readonly EoMoveTransition[] = buildEoTransitions(moveOrder);

  const initialMask = eoMaskOf(input.cube);
  if (initialMask === 0) {
    const cubeAfter = cloneCubieCube(input.cube);
    const algorithm = createStageAlgorithm(stage, [], 0);
    const stats = makeStats(0, 0, 1, 0, 0);
    emit({ type: 'stage-completed', stage, moves: algorithm.moves, stats });
    return { ok: true, stage, algorithm, moves: algorithm.moves, cubeAfter, stats };
  }

  const visited = new Uint8Array(EO_MASK_STATE_COUNT);
  const parentState = new Int16Array(EO_MASK_STATE_COUNT).fill(-1);
  const parentMove = new Int8Array(EO_MASK_STATE_COUNT).fill(-1);
  visited[initialMask] = 1;

  let frontier: number[] = [initialMask];
  let depth = 0;
  let expandedNodes = 0;
  let transitionChecks = 0;
  let visitedStates = 1;
  let maxDepthReached = 0;

  const reconstructMoves = (goalState: number): Move[] => {
    const reversed: Move[] = [];
    let state = goalState;
    while (state !== initialMask) {
      const moveIndex = parentMove[state];
      const previous = parentState[state];
      if (moveIndex < 0 || previous < 0) {
        throw new Error('EO search invariant violated: broken parent chain.');
      }
      const move = moveOrder[moveIndex];
      reversed.push({ symbol: move.symbol, amount: move.amount });
      state = previous;
    }
    reversed.reverse();
    return reversed;
  };

  while (frontier.length > 0) {
    if (depth >= limits.maxDepth) {
      const stats = makeStats(
        expandedNodes,
        transitionChecks,
        visitedStates,
        maxDepthReached,
        frontier.length,
      );
      return fail(
        'DEPTH_LIMIT',
        `EO search reached the maximum depth of ${limits.maxDepth} without orienting all edges.`,
        stats,
      );
    }

    const nextFrontier: number[] = [];

    for (let index = 0; index < frontier.length; index++) {
      if (expandedNodes >= limits.maxExpandedNodes) {
        const remaining = frontier.length - index + nextFrontier.length;
        const deepest = nextFrontier.length > 0 ? Math.max(maxDepthReached, depth + 1) : maxDepthReached;
        const stats = makeStats(expandedNodes, transitionChecks, visitedStates, deepest, remaining);
        return fail(
          'NODE_LIMIT',
          `EO search reached the limit of ${limits.maxExpandedNodes} expanded nodes without orienting all edges.`,
          stats,
        );
      }

      const state = frontier[index];
      expandedNodes++;

      for (let moveIndex = 0; moveIndex < transitions.length; moveIndex++) {
        transitionChecks++;
        const next = applyEoTransition(state, transitions[moveIndex]);
        if (visited[next]) continue;

        visited[next] = 1;
        visitedStates++;
        parentState[next] = state;
        parentMove[next] = moveIndex;
        if (depth + 1 > maxDepthReached) maxDepthReached = depth + 1;

        if (next === 0) {
          const moves = reconstructMoves(0);
          const frontierRemaining = frontier.length - index - 1 + nextFrontier.length;
          const stats = makeStats(
            expandedNodes,
            transitionChecks,
            visitedStates,
            maxDepthReached,
            frontierRemaining,
          );
          const cubeAfter = applyMoves(cloneCubieCube(input.cube), moves);
          if (!isEoSolved(cubeAfter) || eoMaskOf(cubeAfter) !== 0) {
            return fail(
              'VERIFICATION_FAILED',
              'EO search produced an algorithm that does not leave every edge oriented; no result was returned.',
              stats,
            );
          }
          if (!moves.every((move) => EO_PHASE_MOVE_SYMBOLS.includes(move.symbol))) {
            return fail(
              'VERIFICATION_FAILED',
              'EO search produced a move outside the EO face-turn move set; no result was returned.',
              stats,
            );
          }
          const algorithm = createStageAlgorithm(stage, moves, 0);
          emit({ type: 'stage-completed', stage, moves: algorithm.moves, stats });
          return { ok: true, stage, algorithm, moves: algorithm.moves, cubeAfter, stats };
        }

        nextFrontier.push(next);
      }
    }

    depth++;
    frontier = nextFrontier;
    const layerStats = makeStats(
      expandedNodes,
      transitionChecks,
      visitedStates,
      maxDepthReached,
      frontier.length,
    );
    emit({ type: 'search-progress', stage, stats: layerStats });
  }

  const stats = makeStats(expandedNodes, transitionChecks, visitedStates, maxDepthReached, 0);
  return fail(
    'UNSOLVABLE',
    'No EO algorithm exists for this edge-orientation state.',
    stats,
  );
}
