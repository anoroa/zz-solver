/**
 * Multiple ZZ solution generation, comparison and ranking.
 *
 * This module produces genuinely distinct, fully verified ZZ solutions by
 * exploring deterministic variation in each stage:
 *
 *   - **EO**: different move orders produce different (equally optimal) BFS paths.
 *   - **EOLine**: different move orders produce different (equally optimal) BFS paths.
 *   - **F2L**: different block construction orders (left-first / right-first)
 *     produce different block paths.
 *   - **LL**: deterministic for a given input, but the input differs when
 *     earlier stages vary, so LL results naturally differ too.
 *
 * Every candidate is run through `solveZZ` (which includes `verifySolution`)
 * so only genuine, fully verified solutions are ever returned. Nothing is
 * fabricated, duplicated or simplified without re-verification.
 */

import type { CubieCube, Move } from '../cube';
import { DEFAULT_SEARCH_LIMITS } from './limits';
import { solveEo } from './eo';
import { solveEoline } from './eoline';
import { solveF2L } from './f2l';
import { solveLl } from './ll';
import { verifySolution } from './verify';
import type { SearchLimits, SearchStats, StageId, VerifiedSolution } from './types';

/** How many distinct EO move-order variants to try. */
const EO_VARIANT_COUNT = 6;

/** How many distinct EOLine move-order variants to try. */
const EOLINE_VARIANT_COUNT = 6;

/** Maximum number of generation attempts before stopping. */
const MAX_GENERATION_ATTEMPTS = 200;

/**
 * Rotate an array left by `k` positions, producing a new array.
 */
function rotateLeft<T>(array: readonly T[], k: number): T[] {
  const n = array.length;
  const shift = ((k % n) + n) % n;
  if (shift === 0) return array.slice();
  const result: T[] = [];
  for (let i = 0; i < n; i++) result.push(array[(i + shift) % n]);
  return result;
}

/**
 * Reverse the order of move groups within a face (e.g. U,U2,U' -> U',U2,U)
 * while keeping face groups in the same order.
 */
function reverseWithinFaces(moveOrder: readonly Move[]): Move[] {
  const result: Move[] = [];
  let i = 0;
  while (i < moveOrder.length) {
    const symbol = moveOrder[i].symbol;
    const group: Move[] = [];
    while (i < moveOrder.length && moveOrder[i].symbol === symbol) {
      group.push(moveOrder[i]);
      i++;
    }
    for (let j = group.length - 1; j >= 0; j--) result.push(group[j]);
  }
  return result;
}

/**
 * Generate a list of distinct EO move-order variants, starting with the
 * default order. Each variant is a permutation of the same 18 moves, so BFS
 * remains complete and optimal; only the tie-breaking path changes.
 */
function generateEoMoveOrders(): readonly Move[][] {
  const orders: Move[][] = [];
  orders.push(EO_DEFAULT_ORDER.slice());
  for (let v = 1; v < EO_VARIANT_COUNT; v++) {
    const rotated = rotateLeft(EO_DEFAULT_ORDER, v * 3);
    orders.push(rotated);
    if (orders.length >= EO_VARIANT_COUNT) break;
  }
  // Add a within-face-reversed variant as a qualitatively different tie-break.
  orders.push(reverseWithinFaces(EO_DEFAULT_ORDER));
  return orders.slice(0, EO_VARIANT_COUNT);
}

/**
 * Generate a list of distinct EOLine move-order variants.
 */
function generateEoLineMoveOrders(): readonly Move[][] {
  const orders: Move[][] = [];
  orders.push(EOLINE_DEFAULT_ORDER.slice());
  for (let v = 1; v < EOLINE_VARIANT_COUNT; v++) {
    const rotated = rotateLeft(EOLINE_DEFAULT_ORDER, v * 2);
    orders.push(rotated);
    if (orders.length >= EOLINE_VARIANT_COUNT) break;
  }
  orders.push(reverseWithinFaces(EOLINE_DEFAULT_ORDER));
  return orders.slice(0, EOLINE_VARIANT_COUNT);
}

/** Default EO move order (re-exported locally to avoid import cycles). */
const EO_DEFAULT_ORDER: readonly Move[] = [
  { symbol: 'U', amount: 1 }, { symbol: 'U', amount: 2 }, { symbol: 'U', amount: 3 },
  { symbol: 'R', amount: 1 }, { symbol: 'R', amount: 2 }, { symbol: 'R', amount: 3 },
  { symbol: 'F', amount: 1 }, { symbol: 'F', amount: 2 }, { symbol: 'F', amount: 3 },
  { symbol: 'D', amount: 1 }, { symbol: 'D', amount: 2 }, { symbol: 'D', amount: 3 },
  { symbol: 'L', amount: 1 }, { symbol: 'L', amount: 2 }, { symbol: 'L', amount: 3 },
  { symbol: 'B', amount: 1 }, { symbol: 'B', amount: 2 }, { symbol: 'B', amount: 3 },
];

/** Default EOLine move order. */
const EOLINE_DEFAULT_ORDER: readonly Move[] = [
  { symbol: 'R', amount: 1 }, { symbol: 'R', amount: 2 }, { symbol: 'R', amount: 3 },
  { symbol: 'L', amount: 1 }, { symbol: 'L', amount: 2 }, { symbol: 'L', amount: 3 },
  { symbol: 'U', amount: 1 }, { symbol: 'U', amount: 2 }, { symbol: 'U', amount: 3 },
  { symbol: 'D', amount: 1 }, { symbol: 'D', amount: 2 }, { symbol: 'D', amount: 3 },
];

/** F2L block order variants. */
const F2L_BLOCK_ORDERS: readonly ('leftFirst' | 'rightFirst')[] = [
  'leftFirst',
  'rightFirst',
];

/**
 * Progress events emitted during multiple-solution generation.
 */
export type MultipleSolutionsProgressEvent =
  | { readonly type: 'attempt-started'; readonly attempt: number; readonly variant: string }
  | { readonly type: 'attempt-completed'; readonly attempt: number; readonly solutionIndex: number }
  | { readonly type: 'attempt-failed'; readonly attempt: number; readonly reason: string }
  | { readonly type: 'generation-completed'; readonly found: number; readonly requested: number };

export type MultipleSolutionsProgressListener = (
  event: MultipleSolutionsProgressEvent,
) => void;

/**
 * Statistics for a multiple-solution generation run.
 */
export interface MultipleSolutionsStats {
  /** Total number of stage combinations attempted. */
  readonly totalAttempts: number;
  /** Attempts that produced a complete verified solution. */
  readonly successfulAttempts: number;
  /** Attempts that failed at some stage. */
  readonly failedAttempts: number;
  /** Number of distinct verified solutions found. */
  readonly distinctSolutions: number;
  /** Per-stage stats collected from all successful attempts. */
  readonly stageStats: Partial<Record<StageId, SearchStats[]>>;
}

/**
 * Result of `generateMultipleSolutions`.
 */
export interface MultipleSolutionsResult {
  /** The verified solutions found, in ranking order (shortest total first). */
  readonly solutions: readonly VerifiedSolution[];
  /** Number of solutions the caller requested. */
  readonly requested: number;
  /** Number of solutions actually found (<= requested). */
  readonly found: number;
  /** Detailed generation statistics. */
  readonly stats: MultipleSolutionsStats;
}

/**
 * Flatten a verified solution's moves into a comparable string for
 * distinctness checking. Two solutions are distinct iff their flattened
 * move sequences differ.
 */
function solutionKey(solution: VerifiedSolution): string {
  return solution.moves
    .map((move) => `${move.symbol}${move.amount}`)
    .join(' ');
}

/**
 * Apply a move-order variant to a stage input, producing a new input object.
 */
function withMoveOrder(
  input: { readonly cube: CubieCube; readonly limits?: Partial<SearchLimits> },
  moveOrder: readonly Move[],
): {
  readonly cube: CubieCube;
  readonly limits: Partial<SearchLimits>;
  readonly moveOrder: readonly Move[];
} {
  return {
    cube: input.cube,
    limits: input.limits ?? {},
    moveOrder,
  };
}

/**
 * Apply a block-order variant to an F2L input.
 */
function withBlockOrder(
  input: { readonly cube: CubieCube; readonly limits?: Partial<SearchLimits> },
  blockOrder: 'leftFirst' | 'rightFirst',
): {
  readonly cube: CubieCube;
  readonly limits: Partial<SearchLimits>;
  readonly blockOrder: 'leftFirst' | 'rightFirst';
} {
  return {
    cube: input.cube,
    limits: input.limits ?? {},
    blockOrder,
  };
}

/**
 * Run the complete four-stage pipeline manually (rather than via solveZZ)
 * so we can inject per-stage move-order and block-order variants, collect
 * per-stage stats, and verify at the end.
 */
function runPipelineWithVariants(
  cube: CubieCube,
  limits: Partial<SearchLimits>,
  eoMoveOrder: readonly Move[],
  eolineMoveOrder: readonly Move[],
  f2lBlockOrder: 'leftFirst' | 'rightFirst',
): {
  readonly ok: boolean;
  readonly solution: VerifiedSolution | null;
  readonly stageStats: Partial<Record<StageId, SearchStats>>;
  readonly failureReason: string | null;
} {
  const stageStats: Partial<Record<StageId, SearchStats>> = {};

  // --- EO ---
  const eoInput = withMoveOrder({ cube, limits }, eoMoveOrder);
  const eo = solveEo(eoInput as Parameters<typeof solveEo>[0]);
  if (!eo.ok) {
    return {
      ok: false,
      solution: null,
      stageStats,
      failureReason: `EO failed: ${eo.reason}`,
    };
  }
  stageStats.eo = eo.stats;

  // --- EOLine ---
  const eolineInput = withMoveOrder(
    { cube: eo.cubeAfter, limits },
    eolineMoveOrder,
  );
  const eoline = solveEoline(eolineInput as Parameters<typeof solveEoline>[0]);
  if (!eoline.ok) {
    return {
      ok: false,
      solution: null,
      stageStats,
      failureReason: `EOLine failed: ${eoline.reason}`,
    };
  }
  stageStats.eoline = eoline.stats;

  // --- F2L ---
  const f2lInput = withBlockOrder(
    { cube: eoline.cubeAfter, limits },
    f2lBlockOrder,
  );
  const f2l = solveF2L(f2lInput as Parameters<typeof solveF2L>[0]);
  if (!f2l.ok) {
    return {
      ok: false,
      solution: null,
      stageStats,
      failureReason: `F2L failed: ${f2l.reason}`,
    };
  }
  stageStats.f2l = f2l.stats;

  // --- LL ---
  const llInput = withMoveOrder(
    { cube: f2l.cubeAfter, limits },
    eoMoveOrder, // reuse EO variant as LL phase-1 hint (ignored by LL for now)
  );
  const ll = solveLl(llInput as Parameters<typeof solveLl>[0]);
  if (!ll.ok) {
    return {
      ok: false,
      solution: null,
      stageStats,
      failureReason: `LL failed: ${ll.reason}`,
    };
  }
  stageStats.ll = ll.stats;

  // --- Assemble and verify ---
  const eoStage = eo.algorithm;
  const eolineStage = {
    stage: 'eoline' as const,
    moves: eoline.moves,
    startIndex: eoStage.endIndex,
    endIndex: eoStage.endIndex + eoline.moves.length,
  };
  const f2lStage = {
    stage: 'f2l' as const,
    moves: f2l.moves,
    startIndex: eolineStage.endIndex,
    endIndex: eolineStage.endIndex + f2l.moves.length,
  };
  const llStage = {
    stage: 'll' as const,
    moves: ll.moves,
    startIndex: f2lStage.endIndex,
    endIndex: f2lStage.endIndex + ll.moves.length,
  };

  const flattenedMoves = [...eo.moves, ...eoline.moves, ...f2l.moves, ...ll.moves];
  const candidate = {
    metric: 'HTM' as const,
    stages: [eoStage, eolineStage, f2lStage, llStage],
    moves: flattenedMoves,
    length: flattenedMoves.length,
  };

  const verification = verifySolution(cube, candidate);
  if (!verification.verified) {
    return {
      ok: false,
      solution: null,
      stageStats,
      failureReason: `Verification failed: ${verification.reason}`,
    };
  }

  return {
    ok: true,
    solution: verification.solution,
    stageStats,
    failureReason: null,
  };
}

/**
 * Generate multiple distinct, fully verified ZZ solutions for a cube state.
 *
 * The generator tries deterministic combinations of:
 *   - EO move-order variants (different optimal BFS tie-breaking)
 *   - EOLine move-order variants (different optimal BFS tie-breaking)
 *   - F2L block-order variants (left-first vs right-first)
 *
 * Each complete candidate is verified with `verifySolution` against the
 * original cube, so only genuine solutions are returned. Solutions are
 * deduplicated by their flattened move sequence. The result is ranked with
 * `rankSolutions`.
 *
 * Results are deterministic for identical inputs and settings. If fewer
 * distinct solutions than requested are found, `found` reports the actual
 * count and `solutions` contains only those found.
 */
export function generateMultipleSolutions(
  cube: CubieCube,
  options?: {
    readonly maxSolutions?: number;
    readonly limits?: Partial<SearchLimits>;
    readonly onProgress?: MultipleSolutionsProgressListener;
  },
): MultipleSolutionsResult {
  const maxSolutions = options?.maxSolutions ?? 4;
  const limits = options?.limits ?? DEFAULT_SEARCH_LIMITS;
  const onProgress = options?.onProgress;

  const resolvedLimits: SearchLimits = {
    maxDepth:
      limits.maxDepth !== undefined && Number.isInteger(limits.maxDepth)
        ? limits.maxDepth
        : DEFAULT_SEARCH_LIMITS.maxDepth,
    maxExpandedNodes:
      limits.maxExpandedNodes !== undefined &&
      Number.isInteger(limits.maxExpandedNodes)
        ? limits.maxExpandedNodes
        : DEFAULT_SEARCH_LIMITS.maxExpandedNodes,
  };

  const eoOrders = generateEoMoveOrders();
  const eolineOrders = generateEoLineMoveOrders();
  const blockOrders = F2L_BLOCK_ORDERS;

  const solutions: VerifiedSolution[] = [];
  const seenKeys = new Set<string>();
  const stageStats: Partial<Record<StageId, SearchStats[]>> = {
    eo: [],
    eoline: [],
    f2l: [],
    ll: [],
  };

  let totalAttempts = 0;
  let successfulAttempts = 0;
  let failedAttempts = 0;
  let attempt = 0;

  const emit = (event: MultipleSolutionsProgressEvent): void => {
    onProgress?.(event);
  };

  // Try combinations in a deterministic order: EO variant x EOLine variant x block order.
  for (const eoOrder of eoOrders) {
    for (const eolineOrder of eolineOrders) {
      for (const blockOrder of blockOrders) {
        if (solutions.length >= maxSolutions) break;
        if (attempt >= MAX_GENERATION_ATTEMPTS) break;

        attempt++;
        totalAttempts++;

        const variant = `eo${eoOrders.indexOf(eoOrder)}:eoline${eolineOrders.indexOf(eolineOrder)}:${blockOrder}`;
        emit({
          type: 'attempt-started',
          attempt,
          variant,
        });

        const result = runPipelineWithVariants(
          cube,
          resolvedLimits,
          eoOrder,
          eolineOrder,
          blockOrder,
        );

        if (result.ok && result.solution) {
          const key = solutionKey(result.solution);
          if (!seenKeys.has(key)) {
            seenKeys.add(key);
            solutions.push(result.solution);
            successfulAttempts++;
            for (const [stage, stats] of Object.entries(result.stageStats)) {
              if (stats && stageStats[stage as StageId]) {
                stageStats[stage as StageId]!.push(stats);
              }
            }
            emit({
              type: 'attempt-completed',
              attempt,
              solutionIndex: solutions.length - 1,
            });
          } else {
            // Duplicate solution: still counts as a successful attempt but
            // not as a distinct solution.
            successfulAttempts++;
            emit({
              type: 'attempt-completed',
              attempt,
              solutionIndex: -1,
            });
          }
        } else {
          failedAttempts++;
          emit({
            type: 'attempt-failed',
            attempt,
            reason: result.failureReason ?? 'unknown failure',
          });
        }

        if (solutions.length >= maxSolutions) break;
      }
      if (solutions.length >= maxSolutions || attempt >= MAX_GENERATION_ATTEMPTS) break;
    }
    if (solutions.length >= maxSolutions || attempt >= MAX_GENERATION_ATTEMPTS) break;
  }

  const ranked = rankSolutions(solutions);

  emit({
    type: 'generation-completed',
    found: ranked.length,
    requested: maxSolutions,
  });

  return {
    solutions: ranked,
    requested: maxSolutions,
    found: ranked.length,
    stats: {
      totalAttempts,
      successfulAttempts,
      failedAttempts,
      distinctSolutions: ranked.length,
      stageStats,
    },
  };
}

/**
 * Rank verified solutions deterministically.
 *
 * Default ranking:
 *   1. Shortest total HTM (total moves)
 *   2. Shortest F2L stage
 *   3. Shortest LL stage
 *   4. Shortest EO stage (tie-breaker)
 *   5. Shortest EOLine stage (final tie-breaker)
 *   6. Deterministic move-sequence comparison (lexicographic)
 */
export function rankSolutions(
  solutions: readonly VerifiedSolution[],
  options?: {
    readonly prioritize?: ('total' | 'f2l' | 'll' | 'eo' | 'eoline')[];
  },
): VerifiedSolution[] {
  const priorities = options?.prioritize ?? [
    'total',
    'f2l',
    'll',
    'eo',
    'eoline',
  ];

  const stageMoveCounts = (solution: VerifiedSolution): Record<StageId, number> => {
    const counts: Partial<Record<StageId, number>> = {};
    for (const stage of solution.stages) {
      counts[stage.stage] = stage.moves.length;
    }
    return counts as Record<StageId, number>;
  };

  return [...solutions].sort((a, b) => {
    const aCounts = stageMoveCounts(a);
    const bCounts = stageMoveCounts(b);

    for (const priority of priorities) {
      let aValue: number;
      let bValue: number;

      if (priority === 'total') {
        aValue = a.length;
        bValue = b.length;
      } else {
        aValue = aCounts[priority] ?? 0;
        bValue = bCounts[priority] ?? 0;
      }

      if (aValue !== bValue) return aValue - bValue;
    }

    // Final deterministic tie-breaker: lexicographic comparison of move
    // sequences, so identical inputs always produce identical ranking.
    const aKey = solutionKey(a);
    const bKey = solutionKey(b);
    if (aKey < bKey) return -1;
    if (aKey > bKey) return 1;
    return 0;
  });
}

/**
 * Compare two verified solutions, returning a detailed comparison object.
 */
export interface SolutionComparison {
  readonly solutionA: VerifiedSolution;
  readonly solutionB: VerifiedSolution;
  readonly totalDifference: number;
  readonly stageDifferences: Record<
    StageId,
    { readonly a: number; readonly b: number; readonly diff: number }
  >;
  readonly isSameAlgorithm: boolean;
  readonly shorterSolution: 'a' | 'b' | 'equal';
}

/**
 * Compare two verified solutions on total HTM and per-stage move counts.
 */
export function compareSolutions(
  solutionA: VerifiedSolution,
  solutionB: VerifiedSolution,
): SolutionComparison {
  const stageDifferences: SolutionComparison['stageDifferences'] = {
    eo: { a: 0, b: 0, diff: 0 },
    eoline: { a: 0, b: 0, diff: 0 },
    f2l: { a: 0, b: 0, diff: 0 },
    ll: { a: 0, b: 0, diff: 0 },
  };

  for (const stage of solutionA.stages) {
    const countA = stage.moves.length;
    const bStage = solutionB.stages.find((s) => s.stage === stage.stage);
    const countB = bStage ? bStage.moves.length : 0;
    stageDifferences[stage.stage] = { a: countA, b: countB, diff: countA - countB };
  }

  const totalDifference = solutionA.length - solutionB.length;
  const isSameAlgorithm = solutionKey(solutionA) === solutionKey(solutionB);
  const shorterSolution =
    totalDifference < 0 ? 'a' : totalDifference > 0 ? 'b' : 'equal';

  return {
    solutionA,
    solutionB,
    totalDifference,
    stageDifferences,
    isSameAlgorithm,
    shorterSolution,
  };
}

/**
 * Format a move as Singmaster notation (e.g. `R`, `U2`, `F'`).
 */
export function formatMove(move: Move): string {
  const prime = move.amount === 3 ? "'" : move.amount === 2 ? "2" : "";
  return `${move.symbol}${prime}`;
}

/**
 * Format a full move list as space-separated Singmaster notation.
 */
export function formatAlgorithm(moves: readonly Move[]): string {
  return moves.map(formatMove).join(" ");
}

/**
 * Get the stage algorithm for a given stage id, or undefined if not present.
 */
export function getStageMoves(
  solution: VerifiedSolution,
  stage: StageId,
): readonly Move[] | undefined {
  const entry = solution.stages.find((s) => s.stage === stage);
  return entry?.moves;
}

/**
 * Get the move count for each stage of a solution.
 */
export function stageMoveCounts(solution: VerifiedSolution): Record<StageId, number> {
  const counts: Record<StageId, number> = { eo: 0, eoline: 0, f2l: 0, ll: 0 };
  for (const stage of solution.stages) {
    counts[stage.stage] = stage.moves.length;
  }
  return counts;
}