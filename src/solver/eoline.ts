import {
  EDGE_NAMES,
  applyMoves,
  checkCubieLegality,
  cloneCubieCube,
  getMoveCube,
} from '../cube';
import type { CubieCube, Move } from '../cube';
import { isEoSolved } from './eo';
import { resolveSearchLimits, ZERO_SEARCH_STATS } from './limits';
import { createStageAlgorithm } from './solution';
import { ZZ_EO_PRESERVING_MOVE_SYMBOLS } from './stages';
import type {
  EolineSearchInput,
  EolineStageResult,
  SearchStats,
  SolverProgressEvent,
  StageFailureReason,
} from './types';

/**
 * ZZ EOLine (Edge Orientation + Line) and its search.
 *
 * ## Goal
 *
 * EOLine is the stage immediately after EO. Its input must already satisfy
 * EO (all twelve edges oriented, `eo[i] === 0`). EOLine must then:
 *
 *   - place the **DF** edge piece (index 5) in the **DF** position (index 5),
 *   - place the **DB** edge piece (index 7) in the **DB** position (index 7),
 *   - keep every edge oriented (all `eo[i] === 0`) throughout.
 *
 * `ep[5] === 5` and `ep[7] === 7` are the piece-at-position checks; because
 * the edge order is `UR UF UL UB DR DF DL DB FR FL BL BR`, index 5 is both
 * the DF piece and the DF position, and index 7 is both the DB piece and the
 * DB position. Together with `isEoSolved(cube)`, the DF edge and DB edge are
 * in their home positions with orientation 0, which is exactly the EOLine
 * goal (`isEolineSolved`). The line lies along the bottom of the M slice;
 * the other ten edges and all eight corners are deliberately unconstrained.
 *
 * ## Allowed moves and EO preservation
 *
 * After EO, only `R`, `L`, `U` and `D` turns are allowed (amounts 1, 2, 3):
 * the twelve moves `R R2 R' L L2 L' U U2 U' D D2 D'`. `F`, `B`, `M`, `E`,
 * `S` and rotations `x y z` are never emitted, even though `F2`/`B2` happen
 * to preserve orientation, because the ZZ EOLine move set is strictly
 * `<R, L, U, D>`.
 *
 * These moves preserve EO because the base tables of `R`, `L`, `U` and `D`
 * have `eo = [0, ..., 0]`; composing a state with a move `m` gives
 * `next.eo[i] = state.eo[m.ep[i]] XOR m.eo[i]`, so if both the state and the
 * move have all-zero orientation the result does too. Powers of these moves
 * (half and three-quarter turns) are also all-zero in `eo`. Hence every
 * prefix of every EOLine algorithm preserves the EO of an EO-complete input.
 * Tests independently confirm this after every single move and with the
 * facelet-colour checker.
 *
 * ## Coordinate and why it is exact
 *
 * A cube state is projected to the ordered pair
 *
 *     (position of the DF piece, position of the DB piece)
 *
 * encoded as `posDF * 12 + posDB` (144 slots, of which 12 * 11 = 132 are
 * valid because the two pieces occupy distinct positions). For a move `m`,
 * let `destination[p]` be the position where a piece currently at position
 * `p` ends up: `destination[m.ep[q]] = q` for every position `q`. Then
 *
 *     posDF(state · m) = destination[posDF(state)]
 *     posDB(state · m) = destination[posDB(state)]
 *
 * independently of every other piece. The projection is therefore an exact
 * homomorphism: a sequence of allowed moves sends the full cube to an
 * EOLine state only if the same sequence sends its pair coordinate to the
 * goal `(5, 7)`; conversely, reaching `(5, 7)` in the coordinate puts the DF
 * and DB pieces at positions 5 and 7 in the full cube, and because the move
 * set preserves EO the two edges are also correctly oriented and all other
 * edges remain oriented. The projection loses no information relevant to the
 * EOLine goal, so a shortest path in the 132-state pair graph is a shortest
 * EOLine algorithm under `<R, L, U, D>` (HTM: every face turn, including a
 * half turn, costs one move).
 *
 * ## Search
 *
 * Breadth-first search from the input's pair coordinate to `(5, 7)`:
 *
 *   - moves are tried in the fixed order `EOLINE_MOVE_ORDER`
 *     (R, R2, R', L, L2, L', U, U2, U', D, D2, D');
 *   - each pair coordinate is visited once, so the first path found is
 *     optimal and tie-breaking is deterministic;
 *   - all 132 valid pair coordinates are reachable from the goal (there is
 *     always an EOLine algorithm) and the maximum optimal length is 4 moves
 *     (distance distribution 0:1, 1:3, 2:12, 3:62, 4:54), so the default
 *     budgets in `limits.ts` (depth 30, 50 000 nodes) always suffice. A
 *     depth or node budget below what a particular state needs still fails
 *     explicitly with `DEPTH_LIMIT` or `NODE_LIMIT`.
 *
 * Before any result is returned the move list is replayed on a clone of the
 * actual input cube and checked for: only allowed R/L/U/D symbols, all edges
 * oriented, and DF/DB pieces in positions 5/7. If any check fails the solver
 * returns `VERIFICATION_FAILED` instead of an unverified algorithm. No
 * fabricated or partially verified EOLine result is ever returned.
 *
 * Input validation (in order): invalid limits -> `INVALID_LIMITS`; illegal
 * cubie state -> `INVALID_STATE`; legal but not EO-complete -> `EO_NOT_SOLVED`.
 * These validation failures return before any progress event is emitted.
 * Once validation passes, events are `stage-started`, zero or more
 * `search-progress` events at completed BFS layers, then exactly one of
 * `stage-completed` or `stage-failed`.
 */

/** Edge piece and home position index of the DF line edge (`EDGE_NAMES[5]`). */
export const DF_EDGE_INDEX = 5;

/** Edge piece and home position index of the DB line edge (`EDGE_NAMES[7]`). */
export const DB_EDGE_INDEX = 7;

/** Width of one position field in the pair coordinate (12 edge positions). */
export const EOLINE_COORDINATE_WIDTH = 12;

/** Number of valid ordered pairs of distinct edge positions: 12 * 11 = 132. */
export const EOLINE_COORDINATE_STATE_COUNT = EOLINE_COORDINATE_WIDTH * (EOLINE_COORDINATE_WIDTH - 1);

/** Pair coordinate at which DF is at position 5 and DB is at position 7. */
export const EOLINE_GOAL_COORDINATE =
  DF_EDGE_INDEX * EOLINE_COORDINATE_WIDTH + DB_EDGE_INDEX;

/**
 * Deterministic move order for the EOLine breadth-first search: the twelve
 * allowed turns of R, L, U and D with amounts 1, 2, 3 in symbol order
 * R, L, U, D. No F, B, slice or rotation move appears.
 */
export const EOLINE_MOVE_ORDER: readonly Move[] = Object.freeze(
  ZZ_EO_PRESERVING_MOVE_SYMBOLS.flatMap((symbol) =>
    ([1, 2, 3] as const).map((amount): Move => ({ symbol, amount })),
  ),
);

/**
 * True when the cube satisfies the ZZ EOLine goal: every edge is oriented
 * (`eo[i] === 0` for all 12 edges) and the DF and DB pieces occupy the DF
 * and DB positions (`ep[5] === 5` and `ep[7] === 7`, which also forces
 * `eo[5] === 0` and `eo[7] === 0`).
 */
export function isEolineSolved(cube: CubieCube): boolean {
  if (!isEoSolved(cube)) return false;
  if (!Array.isArray(cube.ep) || cube.ep.length !== 12) return false;
  return cube.ep[DF_EDGE_INDEX] === DF_EDGE_INDEX && cube.ep[DB_EDGE_INDEX] === DB_EDGE_INDEX;
}

/**
 * EOLine pair coordinate of a cube state: `positionOfDFPiece * 12 +
 * positionOfDBPiece`. Returns -1 if either piece is missing from `ep`.
 */
export function eolineCoordinateOf(cube: CubieCube): number {
  if (!Array.isArray(cube.ep)) return -1;
  const positionOfDf = cube.ep.indexOf(DF_EDGE_INDEX);
  const positionOfDb = cube.ep.indexOf(DB_EDGE_INDEX);
  if (positionOfDf < 0 || positionOfDb < 0) return -1;
  return positionOfDf * EOLINE_COORDINATE_WIDTH + positionOfDb;
}

/**
 * For each move in a move order, `destination[p]` is the position a piece
 * currently at position `p` moves to. Since `move.ep[q]` is the piece that
 * ends up at `q`, `destination[move.ep[q]] = q`.
 */
interface EolineMoveTransition {
  readonly destination: readonly number[];
}

function buildEolineTransitions(moveOrder: readonly Move[]): EolineMoveTransition[] {
  return moveOrder.map((move) => {
    const destination = new Array<number>(EOLINE_COORDINATE_WIDTH);
    const moveCube = getMoveCube(move);
    for (let position = 0; position < EOLINE_COORDINATE_WIDTH; position++) {
      destination[moveCube.ep[position]] = position;
    }
    return { destination };
  });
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

function describeMisorientedEdges(cube: CubieCube): string {
  const names: string[] = [];
  for (let position = 0; position < 12; position++) {
    if (cube.eo[position] !== 0) names.push(`${EDGE_NAMES[position]} (eo=${cube.eo[position]})`);
  }
  return names.join(', ');
}

/**
 * Solve the EOLine phase from an EO-complete cube using an optimal,
 * deterministic breadth-first search over the 132-state DF/DB position pair.
 *
 * Returns `StageSuccess<'eoline'>` with the verified EOLine algorithm
 * (cumulative boundary starting at move 0), the moves and the exact cube
 * state after applying them, or a typed failure with no algorithm or cube
 * state attached. The caller's cube is never mutated.
 *
 * Failure reasons:
 *   - `INVALID_LIMITS`  – limits are not valid non-negative/positive integers;
 *   - `INVALID_STATE`   – the input cube is not physically legal;
 *   - `EO_NOT_SOLVED`   – the cube is legal but not all edges are oriented
 *                         (EOLine requires EO-complete input; run EO first);
 *   - `DEPTH_LIMIT`     – no EOLine algorithm exists within `maxDepth` moves;
 *   - `NODE_LIMIT`      – the search needed to expand more than
 *                         `maxExpandedNodes` nodes;
 *   - `UNSOLVABLE`      – defensive: the pair coordinate cannot reach the
 *                         goal (unreachable for a legal cube with this move
 *                         set, where all 132 pair states are connected);
 *   - `VERIFICATION_FAILED` – defensive guard if replaying the found moves
 *                         does not leave the cube EO-complete with DF and DB
 *                         in place, or emits a move outside R/L/U/D.
 */
export function solveEoline(input: EolineSearchInput): EolineStageResult {
  const resolved = resolveSearchLimits(input.limits);
  if (!resolved.ok) {
    return {
      ok: false,
      stage: 'eoline',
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
      stage: 'eoline',
      reason: 'INVALID_STATE',
      message: `EOLine search requires a legal cube state. ${legality.problems.join(' ')}`,
      stats: ZERO_SEARCH_STATS,
    };
  }

  if (!isEoSolved(input.cube)) {
    return {
      ok: false,
      stage: 'eoline',
      reason: 'EO_NOT_SOLVED',
      message: `EOLine requires all edges to be oriented before it starts (run the EO stage first); currently misoriented: ${describeMisorientedEdges(input.cube)}.`,
      stats: ZERO_SEARCH_STATS,
    };
  }

  const stage = 'eoline' as const;
  const emit = (event: SolverProgressEvent): void => {
    input.onProgress?.(event);
  };

  emit({ type: 'stage-started', stage, limits });

  const fail = (
    reason: StageFailureReason,
    message: string,
    stats: SearchStats,
  ): EolineStageResult => {
    emit({ type: 'stage-failed', stage, reason, message, stats });
    return { ok: false, stage, reason, message, stats };
  };

  /** Move order used by this search: caller override or the default. */
  const moveOrder: readonly Move[] = input.moveOrder ?? EOLINE_MOVE_ORDER;
  const transitions: readonly EolineMoveTransition[] = buildEolineTransitions(moveOrder);

  /**
   * Replay the candidate algorithm on a clone of the real input cube, check
   * every EOLine invariant, and only then build the stage result.
   */
  const verifyAndFinish = (moves: readonly Move[], stats: SearchStats): EolineStageResult => {
    const cubeAfter = applyMoves(cloneCubieCube(input.cube), moves);

    if (!moves.every((move) => ZZ_EO_PRESERVING_MOVE_SYMBOLS.includes(move.symbol))) {
      return fail(
        'VERIFICATION_FAILED',
        'EOLine search produced a move outside the allowed R/L/U/D move set; no result was returned.',
        stats,
      );
    }
    if (!isEolineSolved(cubeAfter)) {
      const remainingEo = isEoSolved(cubeAfter) ? '' : ' EO was disturbed.';
      return fail(
        'VERIFICATION_FAILED',
        `EOLine search produced an algorithm that does not leave DF and DB solved with all edges oriented.${remainingEo} No result was returned.`,
        stats,
      );
    }

    const algorithm = createStageAlgorithm(stage, moves, 0);
    emit({ type: 'stage-completed', stage, moves: algorithm.moves, stats });
    return { ok: true, stage, algorithm, moves: algorithm.moves, cubeAfter, stats };
  };

  const positionOfDf = input.cube.ep.indexOf(DF_EDGE_INDEX);
  const positionOfDb = input.cube.ep.indexOf(DB_EDGE_INDEX);
  if (positionOfDf < 0 || positionOfDb < 0 || positionOfDf === positionOfDb) {
    // Defensive: checkCubieLegality already guarantees a permutation, so this
    // cannot happen for a validated state.
    return fail(
      'INVALID_STATE',
      'EOLine search requires both the DF and DB edge pieces to exist exactly once.',
      makeStats(0, 0, 1, 0, 0),
    );
  }

  const startState = positionOfDf * EOLINE_COORDINATE_WIDTH + positionOfDb;

  if (startState === EOLINE_GOAL_COORDINATE) {
    const stats = makeStats(0, 0, 1, 0, 0);
    return verifyAndFinish([], stats);
  }

  const coordinateSlots = EOLINE_COORDINATE_WIDTH * EOLINE_COORDINATE_WIDTH;
  const visited = new Uint8Array(coordinateSlots);
  const parentState = new Int16Array(coordinateSlots).fill(-1);
  const parentMove = new Int8Array(coordinateSlots).fill(-1);
  visited[startState] = 1;

  let frontier: number[] = [startState];
  let depth = 0;
  let expandedNodes = 0;
  let transitionChecks = 0;
  let visitedStates = 1;
  let maxDepthReached = 0;

  const reconstructMoves = (goalState: number): Move[] => {
    const reversed: Move[] = [];
    let state = goalState;
    while (state !== startState) {
      const moveIndex = parentMove[state];
      const previous = parentState[state];
      if (moveIndex < 0 || previous < 0) {
        throw new Error('EOLine search invariant violated: broken parent chain.');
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
        `EOLine search reached the maximum depth of ${limits.maxDepth} without solving DF and DB.`,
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
          `EOLine search reached the limit of ${limits.maxExpandedNodes} expanded nodes without solving DF and DB.`,
          stats,
        );
      }

      const state = frontier[index];
      expandedNodes++;
      const stateDf = Math.floor(state / EOLINE_COORDINATE_WIDTH);
      const stateDb = state % EOLINE_COORDINATE_WIDTH;

      for (let moveIndex = 0; moveIndex < transitions.length; moveIndex++) {
        transitionChecks++;
        const destination = transitions[moveIndex].destination;
        const nextState =
          destination[stateDf] * EOLINE_COORDINATE_WIDTH + destination[stateDb];
        if (visited[nextState]) continue;

        visited[nextState] = 1;
        visitedStates++;
        parentState[nextState] = state;
        parentMove[nextState] = moveIndex;
        if (depth + 1 > maxDepthReached) maxDepthReached = depth + 1;

        if (nextState === EOLINE_GOAL_COORDINATE) {
          const moves = reconstructMoves(EOLINE_GOAL_COORDINATE);
          const frontierRemaining = frontier.length - index - 1 + nextFrontier.length;
          const stats = makeStats(
            expandedNodes,
            transitionChecks,
            visitedStates,
            maxDepthReached,
            frontierRemaining,
          );
          return verifyAndFinish(moves, stats);
        }

        nextFrontier.push(nextState);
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
    'No R/L/U/D sequence can place the DF and DB edges for this pair coordinate.',
    stats,
  );
}
