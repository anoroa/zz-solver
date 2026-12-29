import {
  CORNER_NAMES,
  EDGE_NAMES,
  applyMoves,
  checkCubieLegality,
  cloneCubieCube,
  getMoveCube,
} from '../cube';
import type { CubieCube, Move, MoveSymbol } from '../cube';
import { isEoSolved } from './eo';
import { isEolineSolved } from './eoline';
import { resolveSearchLimits, ZERO_SEARCH_STATS } from './limits';
import { createStageAlgorithm } from './solution';
import { F2L_MOVE_SYMBOLS } from './stages';
import type {
  F2LSearchInput,
  F2LStageResult,
  SearchStats,
  SolverProgressEvent,
  StageFailureReason,
} from './types';

/**
 * ZZ F2L (first two layers) and its search.
 *
 * ## Goal and cubie indices
 *
 * F2L runs after EO and EOLine, so its input must be a legal cube with every
 * edge oriented (`eo[i] === 0`) and the DF/DB line solved (`ep[5] === 5`,
 * `ep[7] === 7`). With the engine's Kociemba order
 *
 *   corners: URF=0 UFL=1 ULB=2 UBR=3 DFR=4 DLF=5 DBL=6 DRB=7
 *   edges:   UR=0 UF=1 UL=2 UB=3 DR=4 DF=5 DL=6 DB=7 FR=8 FL=9 BL=10 BR=11
 *
 * the four F2L corner/edge pairs to solve are:
 *
 *   - FR: corner DFR (index 4) + edge FR (index 8)
 *   - FL: corner DLF (index 5) + edge FL (index 9)
 *   - BL: corner DBL (index 6) + edge BL (index 10)
 *   - BR: corner DRB (index 7) + edge BR (index 11)
 *
 * The required goal is corners DFR/DLF/DBL/DRB at positions 4..7 with
 * orientation 0, edges FR/FL/BL/BR at positions 8..11 with orientation 0,
 * the DF/DB line at positions 5/7, and all twelve edges oriented. DR and DL
 * are not part of the requested goal; the selected two-block construction
 * also leaves them solved as a harmless stronger result. The U layer (corners
 * 0..3, edges 0..3) is deliberately unrestricted.
 *
 * ## Allowed moves and invariant preservation
 *
 * F2L may use ONLY the nine turns `F2L_MOVE_ORDER` = R, R2, R', L, L2, L',
 * U, U2, U'. No D, F, B, slice or rotation move is ever emitted.
 *
 * Every one of R, L and U (any amount) has all-zero edge orientation and all-
 * zero corner orientation delta on its move table, and leaves the edge
 * positions DF (5) and DB (7) fixed:
 *
 *   - U only permutes the U layer (corners 0..3, edges 0..3);
 *   - R only permutes URF/UBR/DFR/DRB and UR/DR/FR/BR;
 *   - L only permutes UFL/ULB/DLF/DBL and UL/DL/FL/BL.
 *
 * Therefore composing any R/L/U move with an EO-oriented state keeps every
 * `eo[i] === 0`, and positions 5 and 7 (DF and DB) never move. Every prefix
 * move of every returned algorithm preserves EO and EOLine.
 *
 * ## Coordinate, tables and why the search is complete
 *
 * A direct IDA* over the full F2L state space with simple corner/edge pattern
 * databases was investigated and rejected: F2L solutions under <R,L,U> are
 * typically 15-20 HTM moves and the heuristic bound is too weak to stay
 * inside practical node budgets. Instead F2L is solved as two exact
 * block-building phases, using deterministic breadth-first pattern databases:
 *
 *   - Block coordinate (a 1x2x3 block): the positions and corner orientations
 *     of its two corners, plus the positions of its three edges. Edge
 *     orientation is not stored because every allowed move preserves it (the
 *     precondition already guarantees it is 0). For a full-block table the
 *     two corners range over all 8 positions (8*7 ordered placements) with 9
 *     orientation combinations, and the three edges over the 10 movable edge
 *     positions (DF/DB excluded, 10*9*8 placements): 8*7*9 * 10*9*8 =
 *     362,880 states. A full-table BFS from the block goal visits all 362,880
 *     states (asserted when building), with diameter 13.
 *   - The left block is corners DLF(5), DBL(6) plus edges DL(6), FL(9),
 *     BL(10). The right block is corners DFR(4), DRB(7) plus edges DR(4),
 *     FR(8), BR(11).
 *   - Once one block is solved, the remaining block lies entirely in the
 *     other half. With a fixed left block, only R and U moves preserve it
 *     (and DF/DB); with a fixed right block, only L and U preserve it. The
 *     two-generator tables cover corners in 6 positions (6*5*9 = 270) and
 *     edges in 7 positions (7*6*5 = 210): 56,700 states each. Their BFS from
 *     the goal visits all 56,700 states (asserted), diameter 14.
 *
 * Each table stores the exact HTM distance to its block goal (one move per
 * face turn, half turns count as one). A phase is solved by descending the
 * distance table one move at a time: from the current coordinate, candidate
 * moves are tried in fixed order (R,R2,R',L,L2,L',U,U2,U') and the first move
 * that reduces the exact distance by one is taken. Because the table is
 * exact and every legal coordinate has a path to the goal, the phase always
 * terminates and produces a shortest move sequence for that block from the
 * phase's start state.
 *
 * The solver tries both deterministic orders:
 *
 *   1. solve the left block first (all R/L/U), then the right block with <R,U>;
 *   2. solve the right block first (all R/L/U), then the left block with <L,U>.
 *
 * Both orders always have a solution (all table states are reachable), so
 * every legal EO+EOLine input is solvable. The shorter of the two completed
 * orders is returned (ties prefer left-first). The result is **not claimed
 * to be globally HTM-optimal F2L**: phase 1 is optimal for its own block and
 * phase 2 is optimal while preserving phase 1, but another phase-1 path or
 * interleaving could yield a shorter total. This is a complete, deterministic,
 * table-guided block-building search, not a hardcoded case library or a
 * CFOP fallback.
 *
 * ## Budgets, stats and progress
 *
 * Pattern tables are static, deterministic preprocessing (built lazily once
 * per module instance) and are not charged to a call's node budget. For each
 * call the input-dependent descent is charged:
 *
 *   - `expandedNodes`: one per block state at which outgoing moves are
 *     inspected (a block that starts solved costs 0); the solver never
 *     exceeds `maxExpandedNodes`;
 *   - `transitionChecks`: one per candidate move evaluated in a block
 *     expansion;
 *   - `visitedStates`: 1 (the input state) plus every chosen descent move
 *     state entered across all attempted orders;
 *   - `maxDepthReached`: deepest total prefix length (phase 1 + phase 2)
 *     reached while descending; on success with two completed orders this is
 *     the longer attempted order, which can exceed the returned algorithm's
 *     length;
 *   - `frontierSize`: 1 while an unfinished block expansion is pending
 *     (depth/node limit), otherwise 0.
 *
 * `maxDepth` caps the total HTM length of a candidate order (phase 1 + phase
 * 2). If one order succeeds within both budgets, it is a valid candidate; the
 * second order is only used if it also finishes within budget and is shorter.
 * If no order succeeds, the solver fails explicitly: `DEPTH_LIMIT` if every
 * attempt was stopped by depth, `NODE_LIMIT` if the node budget blocked an
 * attempt and no candidate existed, or `UNSOLVABLE` only defensively (the
 * reachability assertions make it impossible for a legal input). A solved
 * fast path returns an empty algorithm with the same zero-work stats shape as
 * EO/EOLine.
 *
 * Validation order is limits -> legality -> EO (all 12 oriented) -> EOLine
 * (DF/DB home). Failures are `INVALID_LIMITS`, `INVALID_STATE`,
 * `EO_NOT_SOLVED`, `EOLINE_NOT_SOLVED`, all before any progress event. After
 * validation events are `stage-started`, zero or more `search-progress`
 * events (one after each completed block phase), then exactly one of
 * `stage-completed` or `stage-failed`.
 *
 * Before returning success the chosen moves are replayed on a clone of the
 * real input cube and checked to contain only R/L/U moves and to satisfy
 * `isF2LSolved` (which includes EO, DF, DB and exactly the four requested
 * pairs). Any
 * failed check returns `VERIFICATION_FAILED`; no unverified algorithm is
 * returned.
 */

/** Corner indices of the four F2L corner pieces, in pair order FR/FL/BL/BR. */
export const F2L_CORNER_INDICES: readonly number[] = Object.freeze([4, 5, 6, 7] as const);

/** Edge indices of the four F2L pair edges, in pair order FR/FL/BL/BR. */
export const F2L_EDGE_INDICES: readonly number[] = Object.freeze([8, 9, 10, 11] as const);

/** Edge indices of the four F2L pair edges. */
export const F2L_SIDE_EDGE_INDICES: readonly number[] = Object.freeze([
  8, 9, 10, 11,
] as const);

export interface F2LPairDefinition {
  readonly name: 'FR' | 'FL' | 'BL' | 'BR';
  readonly cornerName: string;
  readonly cornerIndex: number;
  readonly edgeName: string;
  readonly edgeIndex: number;
}

/** The four F2L corner-edge pairs, with their confirmed engine indices. */
export const F2L_PAIRS: readonly F2LPairDefinition[] = Object.freeze([
  Object.freeze({
    name: 'FR',
    cornerName: CORNER_NAMES[4],
    cornerIndex: 4,
    edgeName: EDGE_NAMES[8],
    edgeIndex: 8,
  }),
  Object.freeze({
    name: 'FL',
    cornerName: CORNER_NAMES[5],
    cornerIndex: 5,
    edgeName: EDGE_NAMES[9],
    edgeIndex: 9,
  }),
  Object.freeze({
    name: 'BL',
    cornerName: CORNER_NAMES[6],
    cornerIndex: 6,
    edgeName: EDGE_NAMES[10],
    edgeIndex: 10,
  }),
  Object.freeze({
    name: 'BR',
    cornerName: CORNER_NAMES[7],
    cornerIndex: 7,
    edgeName: EDGE_NAMES[11],
    edgeIndex: 11,
  }),
] as const);

/** Deterministic R/L/U move order: R, R2, R', L, L2, L', U, U2, U'. */
export const F2L_MOVE_ORDER: readonly Move[] = Object.freeze(
  F2L_MOVE_SYMBOLS.flatMap((symbol) => ([1, 2, 3] as const).map((amount): Move => ({ symbol, amount }))),
);

/** States in one full-block pattern table: 8*7*9 * 10*9*8. */
export const F2L_BLOCK_TABLE_STATE_COUNT = 362_880;

/** States in one two-generator block pattern table: 6*5*9 * 7*6*5. */
export const F2L_TWO_GEN_TABLE_STATE_COUNT = 56_700;

/**
 * True when the cube satisfies the full ZZ F2L goal with EOLine preserved:
 * all edges oriented, DF/DB in positions 5/7, corners 4..7 home and untwisted,
 * and the four F2L pair edges FR(8), FL(9), BL(10), BR(11) home.
 */
export function isF2LSolved(cube: CubieCube): boolean {
  if (!isEolineSolved(cube)) return false;
  if (!Array.isArray(cube.cp) || cube.cp.length !== 8) return false;
  if (!Array.isArray(cube.co) || cube.co.length !== 8) return false;
  for (const corner of F2L_CORNER_INDICES) {
    if (cube.cp[corner] !== corner || cube.co[corner] !== 0) return false;
  }
  for (const edge of F2L_SIDE_EDGE_INDICES) {
    if (cube.ep[edge] !== edge) return false;
  }
  return true;
}

/** Edge positions that R/L/U can move (all except DF=5 and DB=7). */
const MOVABLE_EDGE_POSITIONS: readonly number[] = Object.freeze([
  0, 1, 2, 3, 4, 6, 8, 9, 10, 11,
] as const);

const ALL_CORNER_POSITIONS: readonly number[] = Object.freeze([0, 1, 2, 3, 4, 5, 6, 7] as const);

function movableEdgeIndices(globalPositions: readonly number[]): number[] {
  return globalPositions.map((position) => {
    const index = MOVABLE_EDGE_POSITIONS.indexOf(position);
    if (index < 0) throw new Error(`Edge position ${position} is not movable under R/L/U.`);
    return index;
  });
}

/** The four edge positions moved by R and U (excluding DF/DB). */
const RU_EDGE_POSITIONS = Object.freeze([0, 1, 2, 3, 4, 8, 11] as const);
/** The four edge positions moved by L and U (excluding DF/DB). */
const LU_EDGE_POSITIONS = Object.freeze([0, 1, 2, 3, 6, 9, 10] as const);
/** Corner positions reachable by R and U once the left block is fixed. */
const RU_CORNER_POSITIONS = Object.freeze([0, 1, 2, 3, 4, 7] as const);
/** Corner positions reachable by L and U once the right block is fixed. */
const LU_CORNER_POSITIONS = Object.freeze([0, 1, 2, 3, 5, 6] as const);

export interface F2LPatternDatabaseSummary {
  readonly leftBlock: {
    readonly states: number;
    readonly reachable: number;
    readonly diameter: number;
    readonly moves: number;
  };
  readonly rightBlock: {
    readonly states: number;
    readonly reachable: number;
    readonly diameter: number;
    readonly moves: number;
  };
  readonly rightBlockRU: {
    readonly states: number;
    readonly reachable: number;
    readonly diameter: number;
    readonly moves: number;
  };
  readonly leftBlockLU: {
    readonly states: number;
    readonly reachable: number;
    readonly diameter: number;
    readonly moves: number;
  };
}

interface FullMoveTransition {
  readonly move: Move;
  /** Global corner position -> destination global corner position. */
  readonly cornerDest: readonly number[];
  /** Global corner position -> orientation delta added at destination. */
  readonly cornerOriAdd: readonly number[];
  /** Global edge position -> destination global edge position. */
  readonly edgeDest: readonly number[];
}

function permutationCount(universeSize: number, length: number): number {
  let count = 1;
  for (let i = 0; i < length; i++) count *= universeSize - i;
  return count;
}

function rankPositions(positions: readonly number[], universeSize: number): number {
  let rank = 0;
  for (let i = 0; i < positions.length; i++) {
    let smaller = 0;
    for (let j = 0; j < i; j++) {
      if (positions[j] < positions[i]) smaller++;
    }
    rank = rank * (universeSize - i) + (positions[i] - smaller);
  }
  return rank;
}

function unrankPositions(rank: number, length: number, universeSize: number): number[] {
  const digits = new Array<number>(length);
  let remaining = rank;
  for (let i = length - 1; i >= 0; i--) {
    const base = universeSize - i;
    digits[i] = remaining % base;
    remaining = Math.floor(remaining / base);
  }
  const used = new Array<boolean>(universeSize).fill(false);
  const result = new Array<number>(length);
  for (let i = 0; i < length; i++) {
    let available = -1;
    for (let value = 0; value < universeSize; value++) {
      if (used[value]) continue;
      available++;
      if (available === digits[i]) {
        result[i] = value;
        used[value] = true;
        break;
      }
    }
  }
  return result;
}

/**
 * Precompute the global cubie transitions for each of the nine F2L moves.
 * `cornerOriAdd[p]` is `move.co[destination(p)]`, matching
 * `composeCubes`: `next.co[d] = state.co[p] + move.co[d]` with `d =
 * destination(p)`.
 */
const FULL_MOVE_TRANSITIONS: readonly FullMoveTransition[] = F2L_MOVE_ORDER.map((move) => {
  const moveCube = getMoveCube(move);
  const cornerDest = new Array<number>(8);
  const edgeDest = new Array<number>(12);
  for (let position = 0; position < 8; position++) {
    cornerDest[moveCube.cp[position]] = position;
  }
  for (let position = 0; position < 12; position++) {
    edgeDest[moveCube.ep[position]] = position;
  }
  const cornerOriAdd = new Array<number>(8);
  for (let position = 0; position < 8; position++) {
    cornerOriAdd[position] = moveCube.co[cornerDest[position]];
  }
  return {
    move: { symbol: move.symbol, amount: move.amount },
    cornerDest,
    cornerOriAdd,
    edgeDest,
  };
});

interface LocalCornerTransition {
  readonly dest: readonly number[];
  readonly add: readonly number[];
}

interface LocalEdgeTransition {
  readonly dest: readonly number[];
}

interface BlockTableSpec {
  readonly label: string;
  readonly cornerPieces: readonly [number, number];
  readonly edgePieces: readonly [number, number, number];
  readonly cornerPositions: readonly number[];
  readonly edgeMovableIndices: readonly number[];
  readonly moveSymbols: readonly MoveSymbol[];
}

interface LocalMoveTransition {
  readonly move: Move;
  readonly corner: LocalCornerTransition;
  readonly edge: LocalEdgeTransition;
}

interface BlockPatternTable {
  readonly spec: BlockTableSpec;
  readonly size: number;
  readonly cornerPositionCount: number;
  readonly edgePositionCount: number;
  readonly edgePermutationCount: number;
  readonly cornerGlobalToLocal: ReadonlyMap<number, number>;
  readonly edgeGlobalToLocal: ReadonlyMap<number, number>;
  readonly transitions: readonly LocalMoveTransition[];
  readonly goalIndex: number;
  readonly dist: Uint8Array;
  readonly diameter: number;
  readonly reachable: number;
}

function buildBlockPatternTable(spec: BlockTableSpec): BlockPatternTable {
  const cornerPositionCount = spec.cornerPositions.length;
  const edgeMovableIndices = spec.edgeMovableIndices;
  const edgePositionCount = edgeMovableIndices.length;
  const edgeGlobalPositions = edgeMovableIndices.map((index) => MOVABLE_EDGE_POSITIONS[index]);

  const cornerGlobalToLocal = new Map<number, number>();
  spec.cornerPositions.forEach((position, index) => cornerGlobalToLocal.set(position, index));
  const edgeGlobalToLocal = new Map<number, number>();
  edgeGlobalPositions.forEach((position, index) => edgeGlobalToLocal.set(position, index));

  const transitions: LocalMoveTransition[] = [];
  for (let moveIndex = 0; moveIndex < F2L_MOVE_ORDER.length; moveIndex++) {
    const globalMove = FULL_MOVE_TRANSITIONS[moveIndex];
    if (!spec.moveSymbols.includes(globalMove.move.symbol)) continue;

    const cornerDest = spec.cornerPositions.map((globalPosition) => {
      const destination = cornerGlobalToLocal.get(globalMove.cornerDest[globalPosition]);
      if (destination === undefined) {
        throw new Error(`F2L table ${spec.label}: corner move leaves its position set.`);
      }
      return destination;
    });
    const cornerAdd = spec.cornerPositions.map(
      (globalPosition) => globalMove.cornerOriAdd[globalPosition],
    );
    const edgeDest = edgeGlobalPositions.map((globalPosition) => {
      const destination = edgeGlobalToLocal.get(globalMove.edgeDest[globalPosition]);
      if (destination === undefined) {
        throw new Error(`F2L table ${spec.label}: edge move leaves its position set.`);
      }
      return destination;
    });
    transitions.push({
      move: globalMove.move,
      corner: { dest: cornerDest, add: cornerAdd },
      edge: { dest: edgeDest },
    });
  }

  const cornerPermutationCount = permutationCount(cornerPositionCount, 2);
  const edgePermutationCount = permutationCount(edgePositionCount, 3);
  const cornerStates = cornerPermutationCount * 9;
  const size = cornerStates * edgePermutationCount;

  const goalCornerPositions = spec.cornerPieces.map((piece) => {
    const local = cornerGlobalToLocal.get(piece);
    if (local === undefined) {
      throw new Error(`F2L table ${spec.label}: corner piece ${piece} is outside its position set.`);
    }
    return local;
  });
  const goalEdgePositions = spec.edgePieces.map((piece) => {
    const local = edgeGlobalToLocal.get(piece);
    if (local === undefined) {
      throw new Error(`F2L table ${spec.label}: edge piece ${piece} is outside its position set.`);
    }
    return local;
  });
  const goalIndex =
    rankPositions(goalCornerPositions, cornerPositionCount) * 9 * edgePermutationCount +
    rankPositions(goalEdgePositions, edgePositionCount);

  const dist = new Uint8Array(size).fill(255);
  const queue = new Int32Array(size);
  let head = 0;
  let tail = 0;
  dist[goalIndex] = 0;
  queue[tail++] = goalIndex;
  let diameter = 0;

  while (head < tail) {
    const stateIndex = queue[head++];
    const distance = dist[stateIndex];
    const cornerPart = Math.floor(stateIndex / edgePermutationCount);
    const edgePart = stateIndex - cornerPart * edgePermutationCount;
    const cornerPermutationRank = Math.floor(cornerPart / 9);
    const orientationCode = cornerPart % 9;
    const ori0 = orientationCode % 3;
    const ori1 = Math.floor(orientationCode / 3);

    const cornerPositions = unrankPositions(cornerPermutationRank, 2, cornerPositionCount);
    const edgePositions = unrankPositions(edgePart, 3, edgePositionCount);

    for (let moveIndex = 0; moveIndex < transitions.length; moveIndex++) {
      const transition = transitions[moveIndex];
      const nextCorner0 = transition.corner.dest[cornerPositions[0]];
      const nextCorner1 = transition.corner.dest[cornerPositions[1]];
      const nextOri0 = (ori0 + transition.corner.add[cornerPositions[0]]) % 3;
      const nextOri1 = (ori1 + transition.corner.add[cornerPositions[1]]) % 3;
      const nextEdge0 = transition.edge.dest[edgePositions[0]];
      const nextEdge1 = transition.edge.dest[edgePositions[1]];
      const nextEdge2 = transition.edge.dest[edgePositions[2]];

      const nextCornerPart =
        rankPositions([nextCorner0, nextCorner1], cornerPositionCount) * 9 +
        nextOri0 +
        nextOri1 * 3;
      const nextEdgePart = rankPositions(
        [nextEdge0, nextEdge1, nextEdge2],
        edgePositionCount,
      );
      const nextIndex = nextCornerPart * edgePermutationCount + nextEdgePart;

      if (dist[nextIndex] === 255) {
        const nextDistance = distance + 1;
        dist[nextIndex] = nextDistance;
        if (nextDistance > diameter) diameter = nextDistance;
        queue[tail++] = nextIndex;
      }
    }
  }

  if (tail !== size) {
    throw new Error(
      `F2L table ${spec.label}: only ${tail} of ${size} states are reachable under its move set.`,
    );
  }

  return {
    spec,
    size,
    cornerPositionCount,
    edgePositionCount,
    edgePermutationCount,
    cornerGlobalToLocal,
    edgeGlobalToLocal,
    transitions,
    goalIndex,
    dist,
    diameter,
    reachable: tail,
  };
}

interface BlockState {
  readonly cornerPositions: [number, number];
  readonly cornerOrientations: [number, number];
  readonly edgePositions: [number, number, number];
}

interface PatternDatabases {
  readonly leftBlock: BlockPatternTable;
  readonly rightBlock: BlockPatternTable;
  readonly rightBlockRU: BlockPatternTable;
  readonly leftBlockLU: BlockPatternTable;
}

let cachedPatternDatabases: PatternDatabases | null = null;

function getPatternDatabases(): PatternDatabases {
  if (cachedPatternDatabases) return cachedPatternDatabases;

  const fullMoves = F2L_MOVE_SYMBOLS;
  const leftBlock = buildBlockPatternTable({
    label: 'left block (DLF/DBL + DL/FL/BL)',
    cornerPieces: [5, 6],
    edgePieces: [6, 9, 10],
    cornerPositions: ALL_CORNER_POSITIONS,
    edgeMovableIndices: MOVABLE_EDGE_POSITIONS.map((_, index) => index),
    moveSymbols: fullMoves,
  });
  const rightBlock = buildBlockPatternTable({
    label: 'right block (DFR/DRB + DR/FR/BR)',
    cornerPieces: [4, 7],
    edgePieces: [4, 8, 11],
    cornerPositions: ALL_CORNER_POSITIONS,
    edgeMovableIndices: MOVABLE_EDGE_POSITIONS.map((_, index) => index),
    moveSymbols: fullMoves,
  });
  const rightBlockRU = buildBlockPatternTable({
    label: 'right block <R,U>',
    cornerPieces: [4, 7],
    edgePieces: [4, 8, 11],
    cornerPositions: RU_CORNER_POSITIONS,
    edgeMovableIndices: movableEdgeIndices(RU_EDGE_POSITIONS),
    moveSymbols: ['R', 'U'],
  });
  const leftBlockLU = buildBlockPatternTable({
    label: 'left block <L,U>',
    cornerPieces: [5, 6],
    edgePieces: [6, 9, 10],
    cornerPositions: LU_CORNER_POSITIONS,
    edgeMovableIndices: movableEdgeIndices(LU_EDGE_POSITIONS),
    moveSymbols: ['L', 'U'],
  });

  cachedPatternDatabases = { leftBlock, rightBlock, rightBlockRU, leftBlockLU };
  return cachedPatternDatabases;
}

/**
 * Ownership-free summary of the lazily built pattern databases. Intended for
 * tests and diagnostics; calling it triggers the one-time table build.
 */
export function getF2LPatternDatabaseSummary(): F2LPatternDatabaseSummary {
  const databases = getPatternDatabases();
  const summarize = (table: BlockPatternTable) => ({
    states: table.size,
    reachable: table.reachable,
    diameter: table.diameter,
    moves: table.transitions.length,
  });
  return {
    leftBlock: summarize(databases.leftBlock),
    rightBlock: summarize(databases.rightBlock),
    rightBlockRU: summarize(databases.rightBlockRU),
    leftBlockLU: summarize(databases.leftBlockLU),
  };
}

function blockStateFromCube(table: BlockPatternTable, cube: CubieCube): BlockState {
  const cornerPositions: number[] = [];
  const cornerOrientations: number[] = [];
  for (const piece of table.spec.cornerPieces) {
    const globalPosition = cube.cp.indexOf(piece);
    const localPosition = table.cornerGlobalToLocal.get(globalPosition);
    if (localPosition === undefined) {
      throw new Error(
        `F2L coordinate ${table.spec.label}: corner piece ${piece} is not in its position set.`,
      );
    }
    cornerPositions.push(localPosition);
    cornerOrientations.push(cube.co[globalPosition] % 3);
  }
  const edgePositions: number[] = [];
  for (const piece of table.spec.edgePieces) {
    const globalPosition = cube.ep.indexOf(piece);
    const localPosition = table.edgeGlobalToLocal.get(globalPosition);
    if (localPosition === undefined) {
      throw new Error(
        `F2L coordinate ${table.spec.label}: edge piece ${piece} is not in its position set.`,
      );
    }
    edgePositions.push(localPosition);
  }
  return {
    cornerPositions: [cornerPositions[0], cornerPositions[1]],
    cornerOrientations: [cornerOrientations[0] % 3, cornerOrientations[1] % 3],
    edgePositions: [edgePositions[0], edgePositions[1], edgePositions[2]],
  };
}

function blockStateIndex(table: BlockPatternTable, state: BlockState): number {
  const cornerRank = rankPositions(state.cornerPositions, table.cornerPositionCount);
  const orientationCode =
    state.cornerOrientations[0] + state.cornerOrientations[1] * 3;
  const edgeRank = rankPositions(state.edgePositions, table.edgePositionCount);
  return (cornerRank * 9 + orientationCode) * table.edgePermutationCount + edgeRank;
}

function advanceBlockState(
  table: BlockPatternTable,
  state: BlockState,
  transitionIndex: number,
): BlockState {
  const transition = table.transitions[transitionIndex];
  const c0 = state.cornerPositions[0];
  const c1 = state.cornerPositions[1];
  return {
    cornerPositions: [transition.corner.dest[c0], transition.corner.dest[c1]],
    cornerOrientations: [
      (state.cornerOrientations[0] + transition.corner.add[c0]) % 3,
      (state.cornerOrientations[1] + transition.corner.add[c1]) % 3,
    ],
    edgePositions: [
      transition.edge.dest[state.edgePositions[0]],
      transition.edge.dest[state.edgePositions[1]],
      transition.edge.dest[state.edgePositions[2]],
    ],
  };
}

interface SearchCounters {
  expandedNodes: number;
  transitionChecks: number;
  visitedStates: number;
  maxDepthReached: number;
}

function snapshotStats(counters: SearchCounters, frontierSize: number): SearchStats {
  return {
    expandedNodes: counters.expandedNodes,
    transitionChecks: counters.transitionChecks,
    visitedStates: counters.visitedStates,
    maxDepthReached: counters.maxDepthReached,
    frontierSize,
  };
}

type OrderOutcome =
  | { readonly kind: 'success'; readonly moves: Move[] }
  | { readonly kind: 'depth-limit' }
  | { readonly kind: 'node-limit' }
  | { readonly kind: 'unsolvable' };

interface DescentScratch {
  readonly counters: SearchCounters;
  readonly maxDepth: number;
  readonly maxExpandedNodes: number;
}

function descendBlock(
  table: BlockPatternTable,
  startCube: CubieCube,
  baseDepth: number,
  scratch: DescentScratch,
  onPhaseSolved: (stats: SearchStats) => void,
): { readonly kind: 'success'; readonly moves: Move[] } | { readonly kind: 'depth-limit' | 'node-limit' | 'unsolvable' } {
  let state = blockStateFromCube(table, startCube);
  let distance = table.dist[blockStateIndex(table, state)];
  if (distance === 255) {
    return { kind: 'unsolvable' };
  }

  const moves: Move[] = [];
  while (distance > 0) {
    if (baseDepth + moves.length >= scratch.maxDepth) {
      return { kind: 'depth-limit' };
    }
    if (scratch.counters.expandedNodes >= scratch.maxExpandedNodes) {
      return { kind: 'node-limit' };
    }

    scratch.counters.expandedNodes++;
    let chosenIndex = -1;
    for (let moveIndex = 0; moveIndex < table.transitions.length; moveIndex++) {
      scratch.counters.transitionChecks++;
      const nextState = advanceBlockState(table, state, moveIndex);
      const nextIndex = blockStateIndex(table, nextState);
      const nextDistance = table.dist[nextIndex];
      if (nextDistance === distance - 1) {
        chosenIndex = moveIndex;
        state = nextState;
        distance = nextDistance;
        break;
      }
    }
    if (chosenIndex < 0) {
      // Defensive: a finite exact distance table guarantees a decreasing move.
      return { kind: 'unsolvable' };
    }

    const transitionMove = table.transitions[chosenIndex].move;
    moves.push({ symbol: transitionMove.symbol, amount: transitionMove.amount });
    scratch.counters.visitedStates++;
    const totalDepth = baseDepth + moves.length;
    if (totalDepth > scratch.counters.maxDepthReached) {
      scratch.counters.maxDepthReached = totalDepth;
    }
  }

  onPhaseSolved(snapshotStats(scratch.counters, 0));
  return { kind: 'success', moves };
}

function attemptOrder(
  inputCube: CubieCube,
  firstTable: BlockPatternTable,
  secondTable: BlockPatternTable,
  scratch: DescentScratch,
  onPhaseSolved: (stats: SearchStats) => void,
): OrderOutcome {
  const first = descendBlock(firstTable, inputCube, 0, scratch, onPhaseSolved);
  if (first.kind !== 'success') return first;

  const cubeAfterFirst = applyMoves(cloneCubieCube(inputCube), first.moves);
  const second = descendBlock(
    secondTable,
    cubeAfterFirst,
    first.moves.length,
    scratch,
    onPhaseSolved,
  );
  if (second.kind !== 'success') return second;

  return { kind: 'success', moves: [...first.moves, ...second.moves] };
}

function describeMisorientedEdges(cube: CubieCube): string {
  const names: string[] = [];
  for (let position = 0; position < 12; position++) {
    if (cube.eo[position] !== 0) names.push(`${EDGE_NAMES[position]} (eo=${cube.eo[position]})`);
  }
  return names.join(', ');
}

function describeLineFailure(cube: CubieCube): string {
  const dfPosition = cube.ep.indexOf(5);
  const dbPosition = cube.ep.indexOf(7);
  const dfDescription = dfPosition < 0 ? 'missing' : `at ${EDGE_NAMES[dfPosition]} (${dfPosition})`;
  const dbDescription = dbPosition < 0 ? 'missing' : `at ${EDGE_NAMES[dbPosition]} (${dbPosition})`;
  return `DF is ${dfDescription} and DB is ${dbDescription}`;
}

/**
 * Solve F2L from a legal EO+EOLine cube using only R, L and U turns.
 * See the module-level documentation for goal, tables, completeness, budgets
 * and failure behavior.
 */
export function solveF2L(input: F2LSearchInput): F2LStageResult {
  const resolved = resolveSearchLimits(input.limits);
  if (!resolved.ok) {
    return {
      ok: false,
      stage: 'f2l',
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
      stage: 'f2l',
      reason: 'INVALID_STATE',
      message: `F2L search requires a legal cube state. ${legality.problems.join(' ')}`,
      stats: ZERO_SEARCH_STATS,
    };
  }

  if (!isEoSolved(input.cube)) {
    return {
      ok: false,
      stage: 'f2l',
      reason: 'EO_NOT_SOLVED',
      message: `F2L requires all edges to be oriented before it starts (run the EO stage first); currently misoriented: ${describeMisorientedEdges(input.cube)}.`,
      stats: ZERO_SEARCH_STATS,
    };
  }

  if (!isEolineSolved(input.cube)) {
    return {
      ok: false,
      stage: 'f2l',
      reason: 'EOLINE_NOT_SOLVED',
      message: `F2L requires the EOLine to be solved before it starts (run the EOLine stage first); currently ${describeLineFailure(input.cube)}.`,
      stats: ZERO_SEARCH_STATS,
    };
  }

  const stage = 'f2l' as const;
  const emit = (event: SolverProgressEvent): void => {
    input.onProgress?.(event);
  };

  emit({ type: 'stage-started', stage, limits });

  const fail = (reason: StageFailureReason, message: string, stats: SearchStats): F2LStageResult => {
    emit({ type: 'stage-failed', stage, reason, message, stats });
    return { ok: false, stage, reason, message, stats };
  };

  const verifyAndFinish = (
    moves: readonly Move[],
    stats: SearchStats,
  ): F2LStageResult => {
    if (!moves.every((move) => F2L_MOVE_SYMBOLS.includes(move.symbol))) {
      return fail(
        'VERIFICATION_FAILED',
        'F2L search produced a move outside the allowed R/L/U move set; no result was returned.',
        stats,
      );
    }

    const cubeAfter = applyMoves(cloneCubieCube(input.cube), moves);

    if (!isEolineSolved(cubeAfter)) {
      return fail(
        'VERIFICATION_FAILED',
        'F2L search produced an algorithm that disturbed EO or the DF/DB line; no result was returned.',
        stats,
      );
    }
    if (!isF2LSolved(cubeAfter)) {
      return fail(
        'VERIFICATION_FAILED',
        'F2L search produced an algorithm that does not leave all four corner-edge pairs solved; no result was returned.',
        stats,
      );
    }

    const algorithm = createStageAlgorithm(stage, moves, 0);
    emit({ type: 'stage-completed', stage, moves: algorithm.moves, stats });
    return { ok: true, stage, algorithm, moves: algorithm.moves, cubeAfter, stats };
  };

  if (isF2LSolved(input.cube)) {
    const stats = snapshotStats(
      { expandedNodes: 0, transitionChecks: 0, visitedStates: 1, maxDepthReached: 0 },
      0,
    );
    return verifyAndFinish([], stats);
  }

  const databases = getPatternDatabases();
  const counters: SearchCounters = {
    expandedNodes: 0,
    transitionChecks: 0,
    visitedStates: 1,
    maxDepthReached: 0,
  };
  const scratch: DescentScratch = {
    counters,
    maxDepth: limits.maxDepth,
    maxExpandedNodes: limits.maxExpandedNodes,
  };
  const emitPhaseProgress = (phaseStats: SearchStats): void => {
    emit({ type: 'search-progress', stage, stats: phaseStats });
  };

  const blockOrder: 'leftFirst' | 'rightFirst' | undefined = input.blockOrder;

  // Attempt each block order (or just the requested one).
  const outcomes: OrderOutcome[] = [];
  if (blockOrder === undefined || blockOrder === 'leftFirst') {
    outcomes.push(
      attemptOrder(
        input.cube,
        databases.leftBlock,
        databases.rightBlockRU,
        scratch,
        emitPhaseProgress,
      ),
    );
  }
  if (blockOrder === undefined || blockOrder === 'rightFirst') {
    outcomes.push(
      attemptOrder(
        input.cube,
        databases.rightBlock,
        databases.leftBlockLU,
        scratch,
        emitPhaseProgress,
      ),
    );
  }

  const successes = outcomes.filter(
    (outcome): outcome is { readonly kind: 'success'; readonly moves: Move[] } =>
      outcome.kind === 'success',
  );

  let chosen: Move[] | null = null;
  if (blockOrder === undefined) {
    // Existing behavior: try both orders and keep the shorter (ties prefer left-first).
    if (successes.length > 0) {
      chosen = successes[0].moves;
      for (let i = 1; i < successes.length; i++) {
        if (successes[i].moves.length < chosen.length) {
          chosen = successes[i].moves;
        }
      }
    }
  } else if (successes.length > 0) {
    chosen = successes[0].moves;
  }

  if (chosen !== null) {
    const stats = snapshotStats(counters, 0);
    return verifyAndFinish(chosen, stats);
  }

  const outcomeKinds = outcomes.map((outcome) => outcome.kind);
  if (outcomeKinds.includes('node-limit')) {
    const stats = snapshotStats(counters, 1);
    return fail(
      'NODE_LIMIT',
      `F2L search reached the limit of ${limits.maxExpandedNodes} expanded nodes without solving both blocks.`,
      stats,
    );
  }
  if (outcomeKinds.includes('depth-limit')) {
    const stats = snapshotStats(counters, 1);
    return fail(
      'DEPTH_LIMIT',
      `F2L search reached the maximum depth of ${limits.maxDepth} without solving both blocks.`,
      stats,
    );
  }
  const stats = snapshotStats(counters, 0);
  return fail(
    'UNSOLVABLE',
    'No R/L/U sequence could solve both F2L blocks for this input state.',
    stats,
  );
}
