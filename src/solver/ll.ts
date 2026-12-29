import {
  applyMoves,
  checkCubieLegality,
  cloneCubieCube,
  getMoveCube,
  invertMove,
  isSolvedCube,
} from '../cube';
import type { CubieCube, Move, MoveSymbol } from '../cube';
import { isEoSolved } from './eo';
import { isEolineSolved } from './eoline';
import { isF2LSolved } from './f2l';
import { resolveSearchLimits, ZERO_SEARCH_STATS } from './limits';
import { createStageAlgorithm } from './solution';
import type {
  LlSearchInput,
  LlStageResult,
  SearchStats,
  StageFailureReason,
} from './types';

/**
 * Genuine ZZ Last Layer solver.
 *
 * ## Goal and move set
 *
 * A legal LL input has ZZ EO solved, the DF/DB line solved, and all four
 * F2L corner-edge pairs solved. The goal is the exact solved cubie state.
 * The search uses only
 *
 *   U U2 U' D D2 D' R R2 R' L L2 L' F2 B2
 *
 * (15 moves). Each move table has zero edge-orientation delta, so EO remains
 * solved after every prefix. F2/B2 are permitted half turns only; F/B quarter
 * turns, slices and rotations are never considered.
 *
 * ## Complete two-phase coordinate
 *
 * The search is a deterministic two-phase subgroup solver, not a library of
 * hand-entered OLL/PLL cases.
 *
 * **Phase 1 coordinate:** all eight corner orientations (only the first
 * seven are stored; the eighth follows from the legal twist-sum constraint)
 * and the set of positions occupied by the four E-slice edge pieces
 * FR/FL/BL/BR. Its size is `3^7 * C(12,4) = 2,187 * 495 = 1,082,565`.
 * Corner orientation transitions and slice-edge positions depend only on
 * these coordinates, not on corner/edge permutation. The goal is zero corner
 * orientation and the four slice pieces in positions 8..11. BFS from that
 * goal visits every coordinate under the 15 allowed moves (verified at table
 * construction), diameter 10. Thus every legal LL input can reach the
 * phase-2 subgroup while EO remains zero.
 *
 * **Phase 2 subgroup:** corner orientation is zero, EO is zero, and the four
 * E-slice pieces stay in positions 8..11. The phase-2 generators are exactly
 * `U/U2/U'`, `D/D2/D'`, `R2`, `L2`, `F2`, `B2`. These are the standard
 * generators of the Kociemba phase-2 subgroup: they generate all legal
 * corner/edge permutations satisfying those subgroup constraints (including
 * the required corner/edge permutation-parity agreement). Every phase-2
 * state is therefore solvable to the identity with the approved LL moves.
 *
 * Phase 2 IDA* stores the complete corner permutation and complete edge
 * permutation (the latter split into 8 U/D-layer edges and 4 E-slice edges).
 * Corner and edge orientations are known to be zero throughout phase 2, so
 * they need not be part of the permutation search node. This full permutation
 * state is sufficient for transitions and exact solved-state recognition.
 *
 * Two exact BFS pattern databases provide the phase-2 lower bound:
 *
 *   - all `8! = 40,320` corner permutations;
 *   - all `8! * 4! = 967,680` permitted edge permutations.
 *
 * Both are built from the identity using the full phase-2 move set and assert
 * every projected state is reachable. Their distances are exact for their
 * respective projections; the IDA* heuristic is their maximum, hence
 * admissible. It is not the exact joint distance and the returned algorithm
 * is not claimed globally HTM-optimal. IDA* is complete within its configured
 * depth/node budgets: it enumerates canonical move sequences by increasing
 * HTM bound. Consecutive same-face turns are combined by the move alphabet;
 * opposite commuting faces use one fixed order, which removes duplicates
 * without removing any reachable state.
 *
 * Phase 1 uses its exact BFS shortest path (fixed move order
 * `U,U2,U',D,D2,D',R,R2,R',L,L2,L',F2,B2`). Phase 2 then solves the resulting
 * subgroup state. The combined algorithm is a complete deterministic
 * decomposition, but another phase-1 path could produce a shorter phase-2
 * solve; therefore no global optimality claim is made.
 *
 * ## Limits, memory and progress
 *
 * The phase-1 BFS table and phase-2 pruning tables are generated lazily once
 * per module instance and validated by exhaustive reachability counts. Their
 * retained typed-array payload is about 2 MiB; temporary construction queues
 * are released after table initialization. Precomputation is not charged to
 * per-call node limits.
 *
 * The caller's `maxDepth` limits the total LL algorithm (phase-1 prefix plus
 * phase-2 suffix). `maxExpandedNodes` counts phase-2 IDA* node visits across
 * all iterative-deepening bounds and is never exceeded. Depth/node exhaustion
 * returns `DEPTH_LIMIT` / `NODE_LIMIT`, without an algorithm. Since the API is
 * synchronous and has no cancellation token, cancellation is not supported.
 * Events are stage-started, phase-1/table progress, deterministic progress
 * after each completed IDA* bound, then exactly one completion/failure.
 *
 * Before returning success, the combined algorithm is replayed from a clone
 * of the input and compared cubie-for-cubie with the phase-separated replay.
 * It is then checked for the approved move set, EO preservation, exact solved
 * cubies and the full LL goal. No partial or unverified algorithm is returned.
 */

/** All approved LL move symbols; F and B are allowed only as half turns. */
export const LL_MOVE_ORDER: readonly Move[] = Object.freeze([
  { symbol: 'U', amount: 1 }, { symbol: 'U', amount: 2 }, { symbol: 'U', amount: 3 },
  { symbol: 'D', amount: 1 }, { symbol: 'D', amount: 2 }, { symbol: 'D', amount: 3 },
  { symbol: 'R', amount: 1 }, { symbol: 'R', amount: 2 }, { symbol: 'R', amount: 3 },
  { symbol: 'L', amount: 1 }, { symbol: 'L', amount: 2 }, { symbol: 'L', amount: 3 },
  { symbol: 'F', amount: 2 }, { symbol: 'B', amount: 2 },
] as const);

/** Deterministic phase-2 generator order (10 turns). */
export const LL_PHASE2_MOVE_ORDER: readonly Move[] = Object.freeze([
  { symbol: 'U', amount: 1 }, { symbol: 'U', amount: 2 }, { symbol: 'U', amount: 3 },
  { symbol: 'D', amount: 1 }, { symbol: 'D', amount: 2 }, { symbol: 'D', amount: 3 },
  { symbol: 'R', amount: 2 }, { symbol: 'L', amount: 2 },
  { symbol: 'F', amount: 2 }, { symbol: 'B', amount: 2 },
] as const);

/** Exact size of the phase-1 coordinate. */
export const LL_PHASE1_COORDINATE_STATE_COUNT = 1_082_565;

/** Exact size of the phase-2 edge-permutation pruning coordinate. */
export const LL_PHASE2_EDGE_COORDINATE_STATE_COUNT = 967_680;

const CORNER_PERMUTATION_COUNT = 40_320;
const SLICE_EDGE_MASK_COUNT = 495;
const SLICE_EDGE_PIECES_MASK = 0x0f00;
const CORNER_ORIENTATION_COUNT = 2_187;

/** Lexicographic Lehmer rank for a permutation of 0..n-1. */
function rankPermutation(permutation: readonly number[]): number {
  let rank = 0;
  for (let index = 0; index < permutation.length; index++) {
    let smallerToRight = 0;
    for (let other = index + 1; other < permutation.length; other++) {
      if (permutation[other] < permutation[index]) smallerToRight++;
    }
    rank = rank * (permutation.length - index) + smallerToRight;
  }
  return rank;
}

/** Inverse of `rankPermutation`; used while exhaustively building PDBs. */
function unrankPermutation(rank: number, size: number): number[] {
  const digits = new Array<number>(size);
  for (let index = size - 1; index >= 0; index--) {
    const base = size - index;
    digits[index] = rank % base;
    rank = Math.floor(rank / base);
  }
  const remaining = Array.from({ length: size }, (_, index) => index);
  return digits.map((digit) => remaining.splice(digit, 1)[0]);
}

function countBits(value: number): number {
  let count = 0;
  let remaining = value;
  while (remaining !== 0) {
    remaining &= remaining - 1;
    count++;
  }
  return count;
}

const SLICE_POSITION_MASKS: readonly number[] = (() => {
  const masks: number[] = [];
  for (let mask = 0; mask < 1 << 12; mask++) {
    if (countBits(mask) === 4) masks.push(mask);
  }
  if (masks.length !== SLICE_EDGE_MASK_COUNT) {
    throw new Error(`LL phase-1 coordinate invariant failed: expected 495 slice masks, got ${masks.length}.`);
  }
  return masks;
})();

const SLICE_MASK_RANK: Int16Array = (() => {
  const ranks = new Int16Array(1 << 12).fill(-1);
  SLICE_POSITION_MASKS.forEach((mask, rank) => { ranks[mask] = rank; });
  return ranks;
})();

function encodeCornerOrientation(orientation: readonly number[]): number {
  let code = 0;
  let multiplier = 1;
  for (let index = 0; index < 7; index++) {
    code += orientation[index] * multiplier;
    multiplier *= 3;
  }
  return code;
}

function decodeCornerOrientation(code: number): number[] {
  const orientation = new Array<number>(8);
  let sum = 0;
  for (let index = 0; index < 7; index++) {
    orientation[index] = code % 3;
    code = Math.floor(code / 3);
    sum += orientation[index];
  }
  orientation[7] = (3 - (sum % 3)) % 3;
  return orientation;
}

function phase1Index(orientationCode: number, sliceMask: number): number {
  const maskRank = SLICE_MASK_RANK[sliceMask];
  if (maskRank < 0) throw new Error('LL phase-1 coordinate requires exactly four slice edge positions.');
  return orientationCode * SLICE_EDGE_MASK_COUNT + maskRank;
}

interface LlMoveTransition {
  readonly move: Move;
  readonly inverse: Move;
  /** `move.cp[destination]` is the old corner position used at destination. */
  readonly cornerSource: readonly number[];
  readonly cornerOrientationDelta: readonly number[];
  /** `edgeSource[destination]` is the old edge position used at destination. */
  readonly edgeSource: readonly number[];
  /** Old edge position -> destination edge position. */
  readonly edgeDestination: readonly number[];
}

const LL_TRANSITIONS: readonly LlMoveTransition[] = LL_MOVE_ORDER.map((move) => {
  const transform = getMoveCube(move);
  const edgeDestination = new Array<number>(12);
  for (let destination = 0; destination < 12; destination++) {
    edgeDestination[transform.ep[destination]] = destination;
  }
  return {
    move: { symbol: move.symbol, amount: move.amount },
    inverse: invertMove(move),
    cornerSource: transform.cp.slice(),
    cornerOrientationDelta: transform.co.slice(),
    edgeSource: transform.ep.slice(),
    edgeDestination,
  };
});

interface Phase1Table {
  readonly distance: Uint8Array;
  readonly parent: Int32Array;
  readonly parentMove: Int8Array;
  readonly goalIndex: number;
  readonly reachable: number;
  readonly diameter: number;
}

function buildPhase1Table(): Phase1Table {
  const size = CORNER_ORIENTATION_COUNT * SLICE_EDGE_MASK_COUNT;
  const distance = new Uint8Array(size).fill(255);
  const parent = new Int32Array(size).fill(-1);
  const parentMove = new Int8Array(size).fill(-1);
  const queue = new Int32Array(size);
  const goalIndex = phase1Index(0, SLICE_EDGE_PIECES_MASK);
  distance[goalIndex] = 0;
  queue[0] = goalIndex;
  let head = 0;
  let tail = 1;
  let diameter = 0;

  while (head < tail) {
    const index = queue[head++];
    const currentDistance = distance[index];
    const orientationCode = Math.floor(index / SLICE_EDGE_MASK_COUNT);
    const sliceMask = SLICE_POSITION_MASKS[index % SLICE_EDGE_MASK_COUNT];
    const orientation = decodeCornerOrientation(orientationCode);

    for (let moveIndex = 0; moveIndex < LL_TRANSITIONS.length; moveIndex++) {
      const transition = LL_TRANSITIONS[moveIndex];
      const nextOrientation = new Array<number>(8);
      for (let destination = 0; destination < 8; destination++) {
        nextOrientation[destination] =
          (orientation[transition.cornerSource[destination]] +
            transition.cornerOrientationDelta[destination]) % 3;
      }
      let nextSliceMask = 0;
      for (let position = 0; position < 12; position++) {
        if (sliceMask & (1 << position)) {
          nextSliceMask |= 1 << transition.edgeDestination[position];
        }
      }

      const nextIndex = phase1Index(encodeCornerOrientation(nextOrientation), nextSliceMask);
      if (distance[nextIndex] !== 255) continue;
      const nextDistance = currentDistance + 1;
      distance[nextIndex] = nextDistance;
      parent[nextIndex] = index;
      parentMove[nextIndex] = moveIndex;
      if (nextDistance > diameter) diameter = nextDistance;
      queue[tail++] = nextIndex;
    }
  }

  if (tail !== LL_PHASE1_COORDINATE_STATE_COUNT) {
    throw new Error(
      `LL phase-1 table reached ${tail}/${LL_PHASE1_COORDINATE_STATE_COUNT} coordinates.`,
    );
  }
  return { distance, parent, parentMove, goalIndex, reachable: tail, diameter };
}

interface Phase2Transition {
  readonly move: Move;
  readonly cornerSource: readonly number[];
  readonly edgeSource: readonly number[];
  readonly udEdgeSource: readonly number[];
  readonly sliceEdgeSource: readonly number[];
}

const PHASE2_TRANSITIONS: readonly Phase2Transition[] = LL_PHASE2_MOVE_ORDER.map((move) => {
  const transform = getMoveCube(move);
  return {
    move: { symbol: move.symbol, amount: move.amount },
    cornerSource: transform.cp.slice(),
    edgeSource: transform.ep.slice(),
    udEdgeSource: transform.ep.slice(0, 8),
    sliceEdgeSource: transform.ep.slice(8).map((piece) => piece - 8),
  };
});

interface Phase2Tables {
  readonly cornerDistance: Uint8Array;
  readonly edgeDistance: Uint8Array;
  readonly cornerDiameter: number;
  readonly edgeDiameter: number;
  readonly cornerReachable: number;
  readonly edgeReachable: number;
}

function buildCornerPatternDatabase(): { distance: Uint8Array; diameter: number; reachable: number } {
  const distance = new Uint8Array(CORNER_PERMUTATION_COUNT).fill(255);
  const queue = new Int32Array(CORNER_PERMUTATION_COUNT);
  distance[0] = 0;
  queue[0] = 0;
  let head = 0;
  let tail = 1;
  let diameter = 0;

  while (head < tail) {
    const index = queue[head++];
    const currentDistance = distance[index];
    const permutation = unrankPermutation(index, 8);
    for (const transition of PHASE2_TRANSITIONS) {
      const nextPermutation = transition.cornerSource.map((source) => permutation[source]);
      const nextIndex = rankPermutation(nextPermutation);
      if (distance[nextIndex] !== 255) continue;
      const nextDistance = currentDistance + 1;
      distance[nextIndex] = nextDistance;
      if (nextDistance > diameter) diameter = nextDistance;
      queue[tail++] = nextIndex;
    }
  }

  if (tail !== CORNER_PERMUTATION_COUNT) {
    throw new Error(`LL corner PDB reached ${tail}/${CORNER_PERMUTATION_COUNT} permutations.`);
  }
  return { distance, diameter, reachable: tail };
}

function buildEdgePatternDatabase(): { distance: Uint8Array; diameter: number; reachable: number } {
  const size = LL_PHASE2_EDGE_COORDINATE_STATE_COUNT;
  const distance = new Uint8Array(size).fill(255);
  const queue = new Int32Array(size);
  distance[0] = 0;
  queue[0] = 0;
  let head = 0;
  let tail = 1;
  let diameter = 0;

  while (head < tail) {
    const index = queue[head++];
    const currentDistance = distance[index];
    const udPermutation = unrankPermutation(Math.floor(index / 24), 8);
    const slicePermutation = unrankPermutation(index % 24, 4);
    for (const transition of PHASE2_TRANSITIONS) {
      const nextUdPermutation = transition.udEdgeSource.map((source) => udPermutation[source]);
      const nextSlicePermutation = transition.sliceEdgeSource.map(
        (source) => slicePermutation[source],
      );
      const nextIndex =
        rankPermutation(nextUdPermutation) * 24 + rankPermutation(nextSlicePermutation);
      if (distance[nextIndex] !== 255) continue;
      const nextDistance = currentDistance + 1;
      distance[nextIndex] = nextDistance;
      if (nextDistance > diameter) diameter = nextDistance;
      queue[tail++] = nextIndex;
    }
  }

  if (tail !== size) {
    throw new Error(`LL edge PDB reached ${tail}/${size} permutations.`);
  }
  return { distance, diameter, reachable: tail };
}

let cachedPhase1Table: Phase1Table | null = null;
let cachedPhase2Tables: Phase2Tables | null = null;

function getPhase1Table(): Phase1Table {
  cachedPhase1Table ??= buildPhase1Table();
  return cachedPhase1Table;
}

function getPhase2Tables(): Phase2Tables {
  if (cachedPhase2Tables) return cachedPhase2Tables;
  const corners = buildCornerPatternDatabase();
  const edges = buildEdgePatternDatabase();
  cachedPhase2Tables = {
    cornerDistance: corners.distance,
    edgeDistance: edges.distance,
    cornerDiameter: corners.diameter,
    edgeDiameter: edges.diameter,
    cornerReachable: corners.reachable,
    edgeReachable: edges.reachable,
  };
  return cachedPhase2Tables;
}

export interface LlPatternDatabaseSummary {
  readonly phase1: {
    readonly states: number;
    readonly reachable: number;
    readonly diameter: number;
  };
  readonly phase2Corners: {
    readonly states: number;
    readonly reachable: number;
    readonly diameter: number;
  };
  readonly phase2Edges: {
    readonly states: number;
    readonly reachable: number;
    readonly diameter: number;
  };
}

/** Trigger/inspect the exhaustive LL pattern-table builds for diagnostics/tests. */
export function getLlPatternDatabaseSummary(): LlPatternDatabaseSummary {
  const phase1 = getPhase1Table();
  const phase2 = getPhase2Tables();
  return {
    phase1: {
      states: LL_PHASE1_COORDINATE_STATE_COUNT,
      reachable: phase1.reachable,
      diameter: phase1.diameter,
    },
    phase2Corners: {
      states: CORNER_PERMUTATION_COUNT,
      reachable: phase2.cornerReachable,
      diameter: phase2.cornerDiameter,
    },
    phase2Edges: {
      states: LL_PHASE2_EDGE_COORDINATE_STATE_COUNT,
      reachable: phase2.edgeReachable,
      diameter: phase2.edgeDiameter,
    },
  };
}

function currentSliceMask(cube: CubieCube): number {
  let mask = 0;
  for (let position = 0; position < 12; position++) {
    if (cube.ep[position] >= 8) mask |= 1 << position;
  }
  return mask;
}

function phase1CoordinateIndex(cube: CubieCube): number {
  return phase1Index(encodeCornerOrientation(cube.co), currentSliceMask(cube));
}

function reconstructPhase1Moves(table: Phase1Table, startIndex: number): Move[] {
  const moves: Move[] = [];
  let state = startIndex;
  while (state !== table.goalIndex) {
    const parent = table.parent[state];
    const moveIndex = table.parentMove[state];
    if (parent < 0 || moveIndex < 0) {
      throw new Error('LL phase-1 invariant violated: broken coordinate parent chain.');
    }
    // The table is rooted at goal, so walk the inverse parent edge from input
    // toward the goal directly.
    moves.push(LL_TRANSITIONS[moveIndex].inverse);
    state = parent;
  }
  return moves;
}

function phase2EdgeIndex(ep: readonly number[]): number {
  const udPermutation = ep.slice(0, 8);
  const slicePermutation = ep.slice(8).map((piece) => piece - 8);
  if (
    udPermutation.some((piece) => piece < 0 || piece >= 8) ||
    slicePermutation.some((piece) => piece < 0 || piece >= 4)
  ) {
    return -1;
  }
  return rankPermutation(udPermutation) * 24 + rankPermutation(slicePermutation);
}

function applyPhase2Move(cube: CubieCube, transition: Phase2Transition): CubieCube {
  return {
    cp: transition.cornerSource.map((source) => cube.cp[source]),
    co: transition.cornerSource.map((source, destination) =>
      (cube.co[source] + getMoveCube(transition.move).co[destination]) % 3,
    ),
    ep: transition.edgeSource.map((source) => cube.ep[source]),
    eo: transition.edgeSource.map((source, destination) =>
      (cube.eo[source] + getMoveCube(transition.move).eo[destination]) % 2,
    ),
  };
}

function sameAxisOrder(face: MoveSymbol): number {
  switch (face) {
    case 'U': return 0;
    case 'D': return 1;
    case 'R': return 2;
    case 'L': return 3;
    case 'F': return 4;
    case 'B': return 5;
    default: return -100;
  }
}

function shouldPruneCommutingPair(previous: MoveSymbol | null, next: MoveSymbol): boolean {
  if (previous === null) return false;
  if (previous === next) return true;
  const previousOrder = sameAxisOrder(previous);
  const nextOrder = sameAxisOrder(next);
  return Math.floor(previousOrder / 2) === Math.floor(nextOrder / 2) &&
    nextOrder < previousOrder;
}

interface Phase2SearchCounters {
  expandedNodes: number;
  transitionChecks: number;
  visitedStates: number;
  maxDepthReached: number;
  nodeLimitHit: boolean;
}

function makeStats(counters: Phase2SearchCounters, frontierSize: number): SearchStats {
  return {
    expandedNodes: counters.expandedNodes,
    transitionChecks: counters.transitionChecks,
    visitedStates: counters.visitedStates,
    maxDepthReached: counters.maxDepthReached,
    frontierSize,
  };
}

type Phase2Outcome =
  | { readonly kind: 'success'; readonly moves: Move[]; readonly stats: SearchStats }
  | { readonly kind: 'depth-limit'; readonly stats: SearchStats }
  | { readonly kind: 'node-limit'; readonly stats: SearchStats }
  | { readonly kind: 'unsolvable'; readonly stats: SearchStats };

function searchPhase2(
  start: CubieCube,
  phase1Depth: number,
  tables: Phase2Tables,
  maxDepth: number,
  maxExpandedNodes: number,
  emitProgress: (stats: SearchStats) => void,
): Phase2Outcome {
  const counters: Phase2SearchCounters = {
    expandedNodes: 0,
    transitionChecks: 0,
    visitedStates: 0,
    maxDepthReached: phase1Depth,
    nodeLimitHit: false,
  };
  const maxPhase2Depth = maxDepth - phase1Depth;
  const path: Move[] = [];
  let found: Move[] | null = null;
  let invalidCoordinate = false;

  const startEdgeIndex = phase2EdgeIndex(start.ep);
  const startCornerIndex = rankPermutation(start.cp);
  if (
    startEdgeIndex < 0 ||
    tables.cornerDistance[startCornerIndex] === 255 ||
    tables.edgeDistance[startEdgeIndex] === 255 ||
    !start.co.every((orientation) => orientation === 0) ||
    !start.eo.every((orientation) => orientation === 0)
  ) {
    return { kind: 'unsolvable', stats: makeStats(counters, 0) };
  }

  const startHeuristic = Math.max(
    tables.cornerDistance[startCornerIndex],
    tables.edgeDistance[startEdgeIndex],
  );
  if (startHeuristic > maxPhase2Depth) {
    return { kind: 'depth-limit', stats: makeStats(counters, 1) };
  }

  const searchBound = (bound: number): boolean => {
    const visit = (cube: CubieCube, depth: number, previousFace: MoveSymbol | null): boolean => {
      if (counters.expandedNodes >= maxExpandedNodes) {
        counters.nodeLimitHit = true;
        return false;
      }
      counters.expandedNodes++;
      counters.visitedStates++;
      const totalDepth = phase1Depth + depth;
      if (totalDepth > counters.maxDepthReached) counters.maxDepthReached = totalDepth;

      const cornerIndex = rankPermutation(cube.cp);
      const edgeIndex = phase2EdgeIndex(cube.ep);
      if (edgeIndex < 0) {
        invalidCoordinate = true;
        return false;
      }
      const heuristic = Math.max(
        tables.cornerDistance[cornerIndex],
        tables.edgeDistance[edgeIndex],
      );
      if (heuristic === 255) {
        invalidCoordinate = true;
        return false;
      }
      if (depth + heuristic > bound) return false;
      if (heuristic === 0) {
        found = path.slice();
        return true;
      }

      for (const transition of PHASE2_TRANSITIONS) {
        if (shouldPruneCommutingPair(previousFace, transition.move.symbol)) continue;
        counters.transitionChecks++;
        const next = applyPhase2Move(cube, transition);
        path.push(transition.move);
        if (visit(next, depth + 1, transition.move.symbol)) return true;
        path.pop();
        if (counters.nodeLimitHit || invalidCoordinate) return false;
      }
      return false;
    };
    return visit(start, 0, null);
  };

  for (let bound = startHeuristic; bound <= maxPhase2Depth; bound++) {
    if (searchBound(bound)) {
      return { kind: 'success', moves: found ?? [], stats: makeStats(counters, 0) };
    }
    const stats = makeStats(counters, counters.nodeLimitHit ? 1 : 0);
    emitProgress(stats);
    if (counters.nodeLimitHit) return { kind: 'node-limit', stats };
    if (invalidCoordinate) return { kind: 'unsolvable', stats };
  }

  return { kind: 'depth-limit', stats: makeStats(counters, 0) };
}

function describeMisorientedEdges(cube: CubieCube): string {
  const details: string[] = [];
  for (let position = 0; position < 12; position++) {
    if (cube.eo[position] !== 0) details.push(`${position} (eo=${cube.eo[position]})`);
  }
  return details.join(', ');
}

function failResult(
  input: LlSearchInput,
  reason: StageFailureReason,
  message: string,
  stats: SearchStats,
): LlStageResult {
  input.onProgress?.({ type: 'stage-failed', stage: 'll', reason, message, stats });
  return { ok: false, stage: 'll', reason, message, stats };
}

/** True exactly when every cubie is in its solved position and orientation. */
export function isLlSolved(cube: CubieCube): boolean {
  return isSolvedCube(cube);
}

/**
 * Solve the last layer from a legal EO+EOLine+F2L state using the complete
 * two-phase ZZ move set. Returns only after replay and invariant verification.
 */
export function solveLl(input: LlSearchInput): LlStageResult {
  const resolved = resolveSearchLimits(input.limits);
  if (!resolved.ok) {
    return {
      ok: false,
      stage: 'll',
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
      stage: 'll',
      reason: 'INVALID_STATE',
      message: `LL search requires a legal cube state. ${legality.problems.join(' ')}`,
      stats: ZERO_SEARCH_STATS,
    };
  }
  if (!isEoSolved(input.cube)) {
    return {
      ok: false,
      stage: 'll',
      reason: 'EO_NOT_SOLVED',
      message: `LL requires all twelve edges to be ZZ-oriented; misoriented edge positions: ${describeMisorientedEdges(input.cube)}.`,
      stats: ZERO_SEARCH_STATS,
    };
  }
  if (!isEolineSolved(input.cube)) {
    return {
      ok: false,
      stage: 'll',
      reason: 'EOLINE_NOT_SOLVED',
      message: 'LL requires the DF and DB EOLine edges to be solved.',
      stats: ZERO_SEARCH_STATS,
    };
  }
  if (!isF2LSolved(input.cube)) {
    return {
      ok: false,
      stage: 'll',
      reason: 'F2L_NOT_SOLVED',
      message: 'LL requires all four F2L corner-edge pairs to be solved.',
      stats: ZERO_SEARCH_STATS,
    };
  }

  const stage = 'll' as const;
  input.onProgress?.({ type: 'stage-started', stage, limits });

  const finish = (
    moves: readonly Move[],
    phase1Moves: readonly Move[],
    phase2Moves: readonly Move[],
    stats: SearchStats,
  ): LlStageResult => {
    if (!moves.every((move) =>
      LL_MOVE_ORDER.some(
        (allowed) => allowed.symbol === move.symbol && allowed.amount === move.amount,
      ),
    )) {
      return failResult(
        input,
        'VERIFICATION_FAILED',
        'LL search produced a move outside the approved EO-preserving move set.',
        stats,
      );
    }

    const phase1Cube = applyMoves(cloneCubieCube(input.cube), phase1Moves);
    const claimedCube = applyMoves(cloneCubieCube(phase1Cube), phase2Moves);
    const replayedCube = applyMoves(cloneCubieCube(input.cube), moves);
    if (
      claimedCube.cp.some((value, index) => value !== replayedCube.cp[index]) ||
      claimedCube.co.some((value, index) => value !== replayedCube.co[index]) ||
      claimedCube.ep.some((value, index) => value !== replayedCube.ep[index]) ||
      claimedCube.eo.some((value, index) => value !== replayedCube.eo[index])
    ) {
      return failResult(
        input,
        'VERIFICATION_FAILED',
        'LL full replay did not match the phase-separated resulting cube.',
        stats,
      );
    }
    if (!replayedCube.eo.every((orientation) => orientation === 0) || !isEoSolved(replayedCube)) {
      return failResult(
        input,
        'VERIFICATION_FAILED',
        'LL algorithm disturbed ZZ edge orientation.',
        stats,
      );
    }
    if (!isEolineSolved(replayedCube) || !isF2LSolved(replayedCube)) {
      return failResult(
        input,
        'VERIFICATION_FAILED',
        'LL algorithm did not preserve EOLine and F2L in its final state.',
        stats,
      );
    }
    if (!isLlSolved(replayedCube)) {
      return failResult(
        input,
        'VERIFICATION_FAILED',
        'LL algorithm did not reach the exact solved cube.',
        stats,
      );
    }

    const algorithm = createStageAlgorithm(stage, moves, 0);
    input.onProgress?.({ type: 'stage-completed', stage, moves: algorithm.moves, stats });
    return {
      ok: true,
      stage,
      algorithm,
      moves: algorithm.moves,
      cubeAfter: replayedCube,
      stats,
    };
  };

  if (isLlSolved(input.cube)) {
    const stats: SearchStats = {
      expandedNodes: 0,
      transitionChecks: 0,
      visitedStates: 1,
      maxDepthReached: 0,
      frontierSize: 0,
    };
    return finish([], [], [], stats);
  }

  const phase1Table = getPhase1Table();
  const startCoordinate = phase1CoordinateIndex(input.cube);
  const phase1Distance = phase1Table.distance[startCoordinate];
  if (phase1Distance === 255) {
    return failResult(
      input,
      'UNSOLVABLE',
      'The LL phase-1 coordinate is outside the generated reachable table.',
      ZERO_SEARCH_STATS,
    );
  }
  if (phase1Distance > limits.maxDepth) {
    const stats: SearchStats = {
      expandedNodes: 0,
      transitionChecks: 0,
      visitedStates: 1,
      maxDepthReached: 0,
      frontierSize: 1,
    };
    return failResult(
      input,
      'DEPTH_LIMIT',
      `LL phase 1 needs ${phase1Distance} move(s), exceeding the total depth limit ${limits.maxDepth}.`,
      stats,
    );
  }

  const phase1Moves = reconstructPhase1Moves(phase1Table, startCoordinate);
  const phase1Cube = applyMoves(cloneCubieCube(input.cube), phase1Moves);
  if (
    !phase1Cube.co.every((orientation) => orientation === 0) ||
    !phase1Cube.eo.every((orientation) => orientation === 0) ||
    currentSliceMask(phase1Cube) !== SLICE_EDGE_PIECES_MASK
  ) {
    return failResult(
      input,
      'VERIFICATION_FAILED',
      'LL phase-1 path failed its corner-orientation, EO or slice-membership goal.',
      {
        expandedNodes: 0,
        transitionChecks: 0,
        visitedStates: 1,
        maxDepthReached: phase1Moves.length,
        frontierSize: 0,
      },
    );
  }

  input.onProgress?.({
    type: 'search-progress',
    stage,
    stats: {
      expandedNodes: 0,
      transitionChecks: 0,
      visitedStates: 1,
      maxDepthReached: phase1Moves.length,
      frontierSize: 0,
    },
  });

  const phase2Tables = getPhase2Tables();
  const phase2 = searchPhase2(
    phase1Cube,
    phase1Moves.length,
    phase2Tables,
    limits.maxDepth,
    limits.maxExpandedNodes,
    (stats) => input.onProgress?.({ type: 'search-progress', stage, stats }),
  );
  if (phase2.kind !== 'success') {
    const messages: Record<Exclude<Phase2Outcome['kind'], 'success'>, string> = {
      'depth-limit': `LL search reached the maximum total depth of ${limits.maxDepth} without solving the cube.`,
      'node-limit': `LL search reached the limit of ${limits.maxExpandedNodes} expanded nodes without solving the cube.`,
      unsolvable: 'No phase-2 path exists for the legal subgroup state (defensive reachability failure).',
    };
    return failResult(input, phase2.kind === 'unsolvable' ? 'UNSOLVABLE' : phase2.kind === 'node-limit' ? 'NODE_LIMIT' : 'DEPTH_LIMIT', messages[phase2.kind], phase2.stats);
  }

  return finish(
    [...phase1Moves, ...phase2.moves],
    phase1Moves,
    phase2.moves,
    phase2.stats,
  );
}
