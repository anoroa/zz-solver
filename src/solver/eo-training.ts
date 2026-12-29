/**
 * EO Training Mode — UI-independent logic for ZZ edge-orientation training.
 *
 * This module provides case generation, EO assessment, move execution, and
 * session statistics for the EO Trainer. It is pure TypeScript with no React
 * or DOM dependency, so it can run on the main thread or inside a Web Worker.
 *
 * All EO computations use the exact same convention as `src/solver/eo.ts`:
 *   - `cube.eo[i] === 0` means edge i is correctly oriented.
 *   - `cube.eo[i] === 1` means edge i is flipped.
 *   - EO is solved when all 12 `eo[i] === 0`.
 *   - Edge-flip parity is always even (physically necessary).
 *
 * Training cases are constructed by applying real face-turn moves to a solved
 * cube, so every generated case is a physically valid cube state. The `eo`
 * array is never faked or hand-edited.
 */

import {
  applyMove,
  applyMoves,
  checkCubieLegality,
  cloneCubieCube,
  createSolvedCube,
  type CubieCube,
  type Move,
} from '../cube';
import { generateScramble } from '../cube/scramble';
import { createSeededRandom } from '../utils/random';
import { EO_MASK_STATE_COUNT, eoMaskOf, isEoSolved } from './eo';

/** Number of edges on a 3×3 cube. */
export const EDGE_COUNT = 12;

/** The Kociemba edge names, used for display. */
export const EDGE_NAMES: readonly string[] = [
  'UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR',
] as const;

/** Human-readable edge labels for the UI. */
export const EDGE_LABELS: readonly string[] = [
  'UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR',
] as const;

/** Difficulty levels for generated cases. */
export type EoDifficulty = 'easy' | 'medium' | 'hard' | 'random';

/** Training mode. */
export type EoTrainingMode = 'recognition' | 'execution' | 'practice';

/** Result of comparing a user's EO assessment with the actual state. */
export interface EoAssessmentResult {
  /** The user's assessment: true = oriented, false = flipped, per edge. */
  readonly userAssessment: readonly boolean[];
  /** The actual EO state: true = oriented, false = flipped, per edge. */
  readonly actual: readonly boolean[];
  /** Indices of edges the user correctly identified. */
  readonly correctIndices: number[];
  /** Indices of edges the user misidentified. */
  readonly incorrectIndices: number[];
  /** Number of correctly identified edges. */
  readonly correctCount: number;
  /** Number of incorrectly identified edges. */
  readonly incorrectCount: number;
  /** Total edges assessed. */
  readonly totalCount: number;
  /** True when all 12 edges were correctly identified. */
  readonly isPerfect: boolean;
}

/** Current state of an EO execution attempt. */
export interface EoExecutionState {
  /** The cube state after all applied moves. */
  readonly cube: CubieCube;
  /** Moves applied so far (in order). */
  readonly moves: readonly Move[];
  /** True when EO is solved. */
  readonly isSolved: boolean;
  /** Number of moves applied. */
  readonly moveCount: number;
  /** True when the execution attempt is complete (EO solved or user gave up). */
  readonly isComplete: boolean;
}

/** A generated EO training case. */
export interface EoCase {
  /** Unique identifier for this case. */
  readonly id: string;
  /** The initial cube state (before any user moves). */
  readonly initialCube: CubieCube;
  /** The EO mask (12-bit, bit i = 1 means edge i is flipped). */
  readonly eoMask: number;
  /** Which edges are flipped (true = flipped). */
  readonly flippedEdges: readonly boolean[];
  /** Number of flipped edges. */
  readonly flippedCount: number;
  /** The scramble that produced this case (for replay/verification). */
  readonly scramble: readonly Move[];
  /** Difficulty of this case. */
  readonly difficulty: EoDifficulty;
  /** Whether EO is already solved (trivial case). */
  readonly isSolved: boolean;
}

/** Session statistics (in-memory only, not persisted). */
export interface EoSessionStats {
  /** Total cases attempted across all modes. */
  readonly casesAttempted: number;
  /** Recognition cases attempted. */
  readonly recognitionAttempts: number;
  /** Recognition cases with perfect score. */
  readonly recognitionPerfect: number;
  /** Total recognition assessments. */
  readonly recognitionAssessments: number;
  /** Total correctly identified edges across all recognition attempts. */
  readonly recognitionCorrectEdges: number;
  /** Total incorrectly identified edges across all recognition attempts. */
  readonly recognitionIncorrectEdges: number;
  /** Execution cases attempted. */
  readonly executionAttempts: number;
  /** Execution cases solved. */
  readonly executionSolved: number;
  /** Total moves used across all solved execution cases. */
  readonly executionTotalMoves: number;
  /** Fewest moves used in a solved execution case (null if none solved). */
  readonly executionBestMoves: number | null;
  /** Practice cases completed. */
  readonly practiceCompleted: number;
}

/** Zero-initialised session statistics. */
export const EO_ZERO_SESSION_STATS: EoSessionStats = {
  casesAttempted: 0,
  recognitionAttempts: 0,
  recognitionPerfect: 0,
  recognitionAssessments: 0,
  recognitionCorrectEdges: 0,
  recognitionIncorrectEdges: 0,
  executionAttempts: 0,
  executionSolved: 0,
  executionTotalMoves: 0,
  executionBestMoves: null,
  practiceCompleted: 0,
};

/** Options for generating an EO training case. */
export interface GenerateEoCaseOptions {
  /** Difficulty: easy/medium/hard/random. */
  readonly difficulty?: EoDifficulty;
  /** Seeded random source for deterministic generation. */
  readonly random?: () => number;
  /** Maximum number of generation attempts before giving up. */
  readonly maxAttempts?: number;
  /** Maximum scramble length for the case. */
  readonly maxScrambleLength?: number;
}

/** Result of generating an EO case. */
export interface GenerateEoCaseResult {
  readonly ok: boolean;
  readonly case: EoCase | null;
  readonly error: string | null;
  readonly attempts: number;
}

/**
 * Count the number of flipped edges in an EO mask.
 */
function countFlippedEdges(eoMask: number): number {
  let count = 0;
  for (let i = 0; i < EDGE_COUNT; i++) {
    if ((eoMask >> i) & 1) count++;
  }
  return count;
}

/** Determine whether an EO mask matches a given difficulty. */
function maskMatchesDifficulty(eoMask: number, difficulty: EoDifficulty): boolean {
  const flipped = countFlippedEdges(eoMask);
  switch (difficulty) {
    case 'easy':
      return flipped >= 2 && flipped <= 4;
    case 'medium':
      return flipped >= 6 && flipped <= 8;
    case 'hard':
      return flipped >= 10;
    case 'random':
      return flipped >= 2; // any non-trivial case
    default:
      return true;
  }
}

/**
 * Generate a physically valid EO training case with controllable difficulty.
 *
 * The case is produced by applying real face-turn moves to a solved cube, so
 * the resulting cubie state is always physically legal and the `eo` array is
 * genuinely computed by the engine, never faked.
 *
 * @param options - Generation options (difficulty, seed, limits).
 * @returns A result containing the generated case or an error.
 */
export function generateEoCase(
  options: GenerateEoCaseOptions = {},
): GenerateEoCaseResult {
  const difficulty = options.difficulty ?? 'random';
  const random = options.random ?? Math.random;
  const maxAttempts = options.maxAttempts ?? 100;
  const maxScrambleLength = options.maxScrambleLength ?? 15;

  let attempts = 0;
  let lastCube: CubieCube | null = null;
  let lastMask = 0;

  // Try to generate a case matching the requested difficulty.
  for (let i = 0; i < maxAttempts; i++) {
    attempts++;
    const length = 5 + Math.floor(random() * (maxScrambleLength - 5 + 1));
    const moves = generateScramble(length, random);
    const cube = applyMoves(createSolvedCube(), moves);

    // Face-turn scrambles always produce legal fixed-centre states, but
    // validate defensively.
    const legality = checkCubieLegality(cube);
    if (!legality.valid) continue;

    const mask = eoMaskOf(cube);
    lastCube = cube;
    lastMask = mask;

    if (maskMatchesDifficulty(mask, difficulty)) {
      const flippedEdges: boolean[] = [];
      for (let i = 0; i < EDGE_COUNT; i++) {
        flippedEdges.push(((mask >> i) & 1) === 1);
      }

      const eocase: EoCase = {
        id: `eo-${Date.now()}-${Math.floor(random() * 1000000)}`,
        initialCube: cube,
        eoMask: mask,
        flippedEdges,
        flippedCount: countFlippedEdges(mask),
        scramble: moves.slice(),
        difficulty,
        isSolved: mask === 0,
      };

      return { ok: true, case: eocase, error: null, attempts };
    }
  }

  // If we couldn't match the difficulty exactly, fall back to the last
  // generated case (if any) so we never fail entirely. Report its actual
  // difficulty as 'random' since it didn't match the requested filter.
  if (lastCube) {
    const mask = lastMask;
    const flippedEdges: boolean[] = [];
    for (let i = 0; i < EDGE_COUNT; i++) {
      flippedEdges.push(((mask >> i) & 1) === 1);
    }

    const eocase: EoCase = {
      id: `eo-${Date.now()}-${Math.floor(Math.random() * 1000000)}`,
      initialCube: lastCube,
      eoMask: mask,
      flippedEdges,
      flippedCount: countFlippedEdges(mask),
      scramble: [],
      difficulty: 'random',
      isSolved: mask === 0,
    };

    return { ok: true, case: eocase, error: null, attempts };
  }

  return {
    ok: false,
    case: null,
    error: `Could not generate an EO case matching difficulty "${difficulty}" after ${attempts} attempts.`,
    attempts,
  };
}

/**
 * Generate an EO-solved case (all edges oriented) for demonstration.
 */
export function generateEoSolvedCase(): EoCase {
  const cube = createSolvedCube();
  return {
    id: `eo-solved-${Date.now()}`,
    initialCube: cube,
    eoMask: 0,
    flippedEdges: Array(12).fill(false),
    flippedCount: 0,
    scramble: [],
    difficulty: 'easy',
    isSolved: true,
  };
}

/**
 * Extract the current EO state from a cube.
 *
 * @param cube - The cube state.
 * @returns An array where `true` means oriented and `false` means flipped.
 */
export function getEoState(cube: CubieCube): readonly boolean[] {
  const state: boolean[] = [];
  for (let i = 0; i < EDGE_COUNT; i++) {
    state.push(cube.eo[i] === 0);
  }
  return state;
}

/**
 * Compare a user's EO assessment with the actual state.
 *
 * @param cube - The cube state (ground truth).
 * @param userAssessment - User's assessment: true = oriented, false = flipped.
 * @returns Detailed comparison result.
 */
export function assessEo(
  cube: CubieCube,
  userAssessment: readonly boolean[],
): EoAssessmentResult {
  const actual: boolean[] = [];
  const correctIndices: number[] = [];
  const incorrectIndices: number[] = [];

  for (let i = 0; i < EDGE_COUNT; i++) {
    const oriented = cube.eo[i] === 0;
    actual.push(oriented);
    if (userAssessment[i] === oriented) {
      correctIndices.push(i);
    } else {
      incorrectIndices.push(i);
    }
  }

  return {
    userAssessment: userAssessment.slice(),
    actual,
    correctIndices,
    incorrectIndices,
    correctCount: correctIndices.length,
    incorrectCount: incorrectIndices.length,
    totalCount: EDGE_COUNT,
    isPerfect: incorrectIndices.length === 0,
  };
}

/**
 * Apply a single move to an execution state, returning a new state.
 *
 * @param current - The current execution state.
 * @param move - The move to apply.
 * @returns A new execution state with the move applied.
 */
export function applyExecutionMove(current: EoExecutionState, move: Move): EoExecutionState {
  const nextCube = applyMove(current.cube, move);
  const isSolved = isEoSolved(nextCube);

  return {
    cube: nextCube,
    moves: [...current.moves, move],
    isSolved,
    moveCount: current.moveCount + 1,
    isComplete: isSolved,
  };
}

/**
 * Create a new execution state from an EO case.
 *
 * @param eocase - The training case.
 * @returns The initial execution state.
 */
export function createExecutionState(eocase: EoCase): EoExecutionState {
  return {
    cube: cloneCubieCube(eocase.initialCube),
    moves: [],
    isSolved: eocase.isSolved,
    moveCount: 0,
    isComplete: eocase.isSolved,
  };
}

/**
 * Check if a cube state satisfies the EO goal.
 *
 * @param cube - The cube state.
 * @returns True when all 12 edges are oriented.
 */
export function checkEoCompletion(cube: CubieCube): boolean {
  return isEoSolved(cube);
}

/**
 * Update session statistics with a recognition result.
 */
export function updateStatsForRecognition(
  stats: EoSessionStats,
  result: EoAssessmentResult,
): EoSessionStats {
  return {
    ...stats,
    casesAttempted: stats.casesAttempted + 1,
    recognitionAttempts: stats.recognitionAttempts + 1,
    recognitionAssessments: stats.recognitionAssessments + 1,
    recognitionPerfect: stats.recognitionPerfect + (result.isPerfect ? 1 : 0),
    recognitionCorrectEdges: stats.recognitionCorrectEdges + result.correctCount,
    recognitionIncorrectEdges: stats.recognitionIncorrectEdges + result.incorrectCount,
  };
}

/**
 * Update session statistics with an execution result.
 */
export function updateStatsForExecution(
  stats: EoSessionStats,
  moveCount: number,
  solved: boolean,
): EoSessionStats {
  const totalMoves = stats.executionTotalMoves + (solved ? moveCount : 0);
  const bestMoves =
    solved && moveCount > 0
      ? stats.executionBestMoves === null
        ? moveCount
        : Math.min(stats.executionBestMoves, moveCount)
      : stats.executionBestMoves;

  return {
    ...stats,
    casesAttempted: stats.casesAttempted + 1,
    executionAttempts: stats.executionAttempts + 1,
    executionSolved: stats.executionSolved + (solved ? 1 : 0),
    executionTotalMoves: totalMoves,
    executionBestMoves: bestMoves,
  };
}

/**
 * Update session statistics for a completed practice case.
 */
export function updateStatsForPractice(stats: EoSessionStats): EoSessionStats {
  return {
    ...stats,
    casesAttempted: stats.casesAttempted + 1,
    practiceCompleted: stats.practiceCompleted + 1,
  };
}

/**
 * Compute recognition accuracy as a percentage (0-100).
 */
export function recognitionAccuracy(stats: EoSessionStats): number {
  if (stats.recognitionAttempts === 0) return 0;
  return (stats.recognitionPerfect / stats.recognitionAttempts) * 100;
}

/**
 * Compute execution success rate as a percentage (0-100).
 */
export function executionSuccessRate(stats: EoSessionStats): number {
  if (stats.executionAttempts === 0) return 0;
  return (stats.executionSolved / stats.executionAttempts) * 100;
}

/**
 * Compute average moves per solved execution case.
 */
export function averageExecutionMoves(stats: EoSessionStats): number {
  if (stats.executionSolved === 0) return 0;
  return stats.executionTotalMoves / stats.executionSolved;
}

/**
 * Create a seeded random source for deterministic case generation.
 *
 * @param seed - The seed value.
 * @returns A random source function.
 */
export function createEoRandom(seed: number): () => number {
  return createSeededRandom(seed);
}

/** Re-export useful solver functions for consumers. */
export { isEoSolved, eoMaskOf, EO_MASK_STATE_COUNT };
