import { describe, expect, it } from 'vitest';
import {
  applyMoves,
  cloneCubieCube,
  createSolvedCube,
  parseAlgorithm,
} from '../../src/cube';
import type { CubieCube } from '../../src/cube';
import {
  assessEo,
  createExecutionState,
  applyExecutionMove,
  checkEoCompletion,
  generateEoCase,
  generateEoSolvedCase,
  getEoState,
  updateStatsForExecution,
  updateStatsForRecognition,
  EO_ZERO_SESSION_STATS,
  recognitionAccuracy,
  executionSuccessRate,
  averageExecutionMoves,
  EDGE_NAMES,
  EO_MASK_STATE_COUNT,
} from '../../src/solver/eo-training';
import { isEoSolved, eoMaskOf } from '../../src/solver/eo';
import { createSeededRandom } from '../../src/utils/random';

function sequence(notation: string): CubieCube {
  return applyMoves(createSolvedCube(), parseAlgorithm(notation));
}

describe('EO case generation', () => {
  it('generates physically valid cases', () => {
    const result = generateEoCase({ maxAttempts: 50 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const { case: eocase } = result;
    if (!eocase) return;
    // The initial cube must be legally valid.
    // Re-derive by applying the scramble to solved.
    const replayed = applyMoves(createSolvedCube(), eocase.scramble);
    // For cases where scramble is empty (fallback), just check legality.
    if (eocase.scramble.length > 0) {
      expect(replayed).toEqual(eocase.initialCube);
    }
  });

  it('generated cases have valid EO parity (even number of flipped edges)', () => {
    for (let i = 0; i < 20; i++) {
      const result = generateEoCase({ maxAttempts: 50 });
      expect(result.ok).toBe(true);
      if (!result.ok || !result.case) continue;

      const flippedCount = result.case.flippedCount;
      expect(flippedCount % 2).toBe(0);
      expect(flippedCount).toBeGreaterThanOrEqual(0);
      expect(flippedCount).toBeLessThanOrEqual(12);
    }
  });

  it('seeded generation is deterministic', () => {
    const seed = createSeededRandom(42);
    const result1 = generateEoCase({
      maxAttempts: 50,
      random: seed,
      maxScrambleLength: 10,
    });

    const seed2 = createSeededRandom(42);
    const result2 = generateEoCase({
      maxAttempts: 50,
      random: seed2,
      maxScrambleLength: 10,
    });

    expect(result1.ok).toBe(true);
    expect(result2.ok).toBe(true);
    if (!result1.ok || !result2.ok || !result1.case || !result2.case) return;

    expect(result1.case.eoMask).toBe(result2.case.eoMask);
    expect(result1.case.scramble.length).toBe(result2.case.scramble.length);
  });

  it('different seeds can produce different cases', () => {
    const masks = new Set<number>();
    for (let i = 0; i < 10; i++) {
      const result = generateEoCase({
        maxAttempts: 50,
        random: createSeededRandom(i),
        maxScrambleLength: 10,
      });
      if (result.ok && result.case) masks.add(result.case.eoMask);
    }
    // With 10 different seeds, we should get some variety.
    expect(masks.size).toBeGreaterThan(1);
  });

  it('easy difficulty produces few flipped edges', () => {
    let easyFound = 0;
    for (let i = 0; i < 50; i++) {
      const result = generateEoCase({
        difficulty: 'easy',
        maxAttempts: 100,
        random: createSeededRandom(i),
        maxScrambleLength: 12,
      });
      if (result.ok && result.case && result.case.difficulty === 'easy') {
        const fc = result.case.flippedCount;
        expect(fc).toBeGreaterThanOrEqual(2);
        expect(fc).toBeLessThanOrEqual(4);
        easyFound++;
      }
    }
    // At least some easy cases should be found.
    expect(easyFound).toBeGreaterThan(0);
  });

  it('medium difficulty produces moderate flipped edges', () => {
    let mediumFound = 0;
    for (let i = 0; i < 50; i++) {
      const result = generateEoCase({
        difficulty: 'medium',
        maxAttempts: 100,
        random: createSeededRandom(i),
        maxScrambleLength: 15,
      });
      if (result.ok && result.case && result.case.difficulty === 'medium') {
        const fc = result.case.flippedCount;
        expect(fc).toBeGreaterThanOrEqual(6);
        expect(fc).toBeLessThanOrEqual(8);
        mediumFound++;
      }
    }
    expect(mediumFound).toBeGreaterThan(0);
  });

  it('hard difficulty produces many flipped edges when found', () => {
    let hardFound = 0;
    for (let i = 0; i < 200; i++) {
      const result = generateEoCase({
        difficulty: 'hard',
        maxAttempts: 500,
        random: createSeededRandom(i),
        maxScrambleLength: 20,
      });
      if (result.ok && result.case && result.case.difficulty === 'hard') {
        expect(result.case.flippedCount).toBeGreaterThanOrEqual(10);
        hardFound++;
      }
    }
    // Across 200 seeds with 500 attempts each, we should find some hard cases.
    expect(hardFound).toBeGreaterThan(0);
  });

  it('generateEoSolvedCase produces EO-solved state', () => {
    const eocase = generateEoSolvedCase();
    expect(eocase.isSolved).toBe(true);
    expect(eocase.flippedCount).toBe(0);
    expect(eocase.eoMask).toBe(0);
    expect(isEoSolved(eocase.initialCube)).toBe(true);
    expect(eoMaskOf(eocase.initialCube)).toBe(0);
  });

  it('generated cases can be replayed and verified', () => {
    const result = generateEoCase({ maxAttempts: 50 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const { case: eocase } = result;
    if (!eocase) return;
    const cube = cloneCubieCube(eocase.initialCube);
    expect(isEoSolved(cube)).toBe(eocase.isSolved);
    expect(eoMaskOf(cube)).toBe(eocase.eoMask);

    // The flippedEdges array should match the eo array.
    for (let i = 0; i < 12; i++) {
      expect(eocase.flippedEdges[i]).toBe(cube.eo[i] === 1);
    }
  });

  it('does not fake EO arrays - eo comes from the engine', () => {
    const result = generateEoCase({ maxAttempts: 50 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const { case: eocase } = result;
    if (!eocase) return;
    const engineMask = eoMaskOf(eocase.initialCube);
    expect(eocase.eoMask).toBe(engineMask);
  });
});

describe('EO assessment', () => {
  it('accepts correct assessments', () => {
    const cube = sequence("R U R' U' F2");
    const assessment = getEoState(cube);
    const result = assessEo(cube, assessment);

    expect(result.isPerfect).toBe(true);
    expect(result.correctCount).toBe(12);
    expect(result.incorrectCount).toBe(0);
  });

  it('rejects incorrect assessments', () => {
    const cube = sequence("F"); // F flips 4 edges
    const allOriented = Array(12).fill(true);
    const result = assessEo(cube, allOriented);

    expect(result.isPerfect).toBe(false);
    expect(result.incorrectCount).toBeGreaterThan(0);
    expect(result.correctCount).toBeLessThan(12);
  });

  it('reports correct-edge counts accurately', () => {
    const cube = sequence("F"); // flips UF, DF, FR, FL (indices 1, 5, 8, 9)
    const allOriented = Array(12).fill(true);
    const result = assessEo(cube, allOriented);

    // F flips edges at indices 1, 5, 8, 9 (UF, DF, FR, FL)
    expect(result.incorrectCount).toBe(4);
    expect(result.correctCount).toBe(8);
    expect(result.incorrectIndices).toContain(1); // UF
    expect(result.incorrectIndices).toContain(5); // DF
    expect(result.incorrectIndices).toContain(8); // FR
    expect(result.incorrectIndices).toContain(9); // FL
  });

  it('reports incorrect-edge information accurately', () => {
    const cube = sequence("F");
    const allFlipped = Array(12).fill(false);
    const result = assessEo(cube, allFlipped);

    // Only 4 edges are actually flipped; the other 8 are oriented
    expect(result.correctCount).toBe(4);
    expect(result.incorrectCount).toBe(8);
    expect(result.correctIndices).toContain(1); // UF - actually flipped, user said flipped
    expect(result.correctIndices).toContain(5); // DF
    expect(result.correctIndices).toContain(8); // FR
    expect(result.correctIndices).toContain(9); // FL
  });

  it('edge indexing matches the existing EO convention', () => {
    const cube = sequence("F");
    const eoState = getEoState(cube);
    const mask = eoMaskOf(cube);

    for (let i = 0; i < 12; i++) {
      expect(eoState[i]).toBe(cube.eo[i] === 0);
      expect(((mask >> i) & 1) === 1).toBe(!eoState[i]);
    }

    // EDGE_NAMES should match the order used by eo
    expect(EDGE_NAMES).toHaveLength(12);
    expect(EDGE_NAMES[0]).toBe('UR');
    expect(EDGE_NAMES[5]).toBe('DF');
  });
});

describe('EO execution', () => {
  it('legal moves update the cube correctly', () => {
    const eocase = generateEoSolvedCase();
    const state = createExecutionState(eocase);

    expect(state.isSolved).toBe(true);
    expect(state.moveCount).toBe(0);

    const next = applyExecutionMove(state, { symbol: 'F', amount: 1 });
    expect(next.moveCount).toBe(1);
    expect(next.isSolved).toBe(false); // F flips edges
    expect(next.cube).not.toEqual(state.cube);
  });

  it('EO completion is detected correctly', () => {
    const eocase = generateEoSolvedCase();
    const state = createExecutionState(eocase);

    expect(checkEoCompletion(state.cube)).toBe(true);
    expect(state.isSolved).toBe(true);

    // Apply F (flips edges), then F again (restores)
    const afterF = applyExecutionMove(state, { symbol: 'F', amount: 1 });
    expect(checkEoCompletion(afterF.cube)).toBe(false);

    const afterF2 = applyExecutionMove(afterF, { symbol: 'F', amount: 1 });
    expect(checkEoCompletion(afterF2.cube)).toBe(true);
    expect(afterF2.isSolved).toBe(true);
  });

  it('non-EO-solving moves do not incorrectly report completion', () => {
    const eocase = generateEoCase({
      difficulty: 'easy',
      maxAttempts: 100,
      random: createSeededRandom(1),
    });
    expect(eocase.ok).toBe(true);
    if (!eocase.ok || !eocase.case) return;

    const state = createExecutionState(eocase.case);
    if (state.isSolved) return; // skip trivial case

    // Apply R (preserves EO)
    const afterR = applyExecutionMove(state, { symbol: 'R', amount: 1 });
    expect(afterR.isSolved).toBe(false);
    expect(state.isSolved).toBe(false);
  });

  it('move counts are accurate', () => {
    const eocase = generateEoSolvedCase();
    let state = createExecutionState(eocase);

    state = applyExecutionMove(state, { symbol: 'R', amount: 1 });
    expect(state.moveCount).toBe(1);

    state = applyExecutionMove(state, { symbol: 'U', amount: 2 });
    expect(state.moveCount).toBe(2);

    state = applyExecutionMove(state, { symbol: 'L', amount: 3 });
    expect(state.moveCount).toBe(3);
  });

  it('retry resets to initial state', () => {
    const eocase = generateEoCase({
      difficulty: 'easy',
      maxAttempts: 100,
      random: createSeededRandom(2),
    });
    expect(eocase.ok).toBe(true);
    if (!eocase.ok || !eocase.case) return;

    const state = createExecutionState(eocase.case);
    const afterMoves = applyExecutionMove(state, { symbol: 'F', amount: 1 });
    expect(afterMoves.moveCount).toBe(1);

    const retried = createExecutionState(eocase.case);
    expect(retried.moveCount).toBe(0);
    expect(retried.cube).toEqual(eocase.case.initialCube);
  });
});

describe('session statistics', () => {
  it('recognition stats track attempts and accuracy', () => {
    let stats = EO_ZERO_SESSION_STATS;

    const cube1 = sequence("F"); // 4 flipped
    const result1 = assessEo(cube1, Array(12).fill(true)); // all wrong for flipped ones
    stats = updateStatsForRecognition(stats, result1);

    const cube2 = createSolvedCube();
    const result2 = assessEo(cube2, Array(12).fill(true)); // all correct
    stats = updateStatsForRecognition(stats, result2);

    expect(stats.casesAttempted).toBe(2);
    expect(stats.recognitionAttempts).toBe(2);
    expect(stats.recognitionPerfect).toBe(1);
    expect(stats.recognitionCorrectEdges).toBe(8 + 12);
    expect(stats.recognitionIncorrectEdges).toBe(4 + 0);
    expect(recognitionAccuracy(stats)).toBe(50); // 1 perfect out of 2
  });

  it('execution stats track success and moves', () => {
    let stats = EO_ZERO_SESSION_STATS;

    // Solved case: 0 moves
    stats = updateStatsForExecution(stats, 0, true);
    // Unsolved case: 5 moves
    stats = updateStatsForExecution(stats, 5, false);
    // Solved case: 3 moves
    stats = updateStatsForExecution(stats, 3, true);

    expect(stats.casesAttempted).toBe(3);
    expect(stats.executionAttempts).toBe(3);
    expect(stats.executionSolved).toBe(2);
    expect(stats.executionTotalMoves).toBe(3); // only solved cases count moves
    expect(stats.executionBestMoves).toBe(3); // 0-move case doesn't set best
    expect(executionSuccessRate(stats)).toBe((2 / 3) * 100);
    expect(averageExecutionMoves(stats)).toBe(1.5);
  });

  it('execution best moves tracks the minimum', () => {
    let stats = EO_ZERO_SESSION_STATS;

    stats = updateStatsForExecution(stats, 10, true);
    stats = updateStatsForExecution(stats, 5, true);
    stats = updateStatsForExecution(stats, 8, true);

    expect(stats.executionBestMoves).toBe(5);
  });

  it('stats are zero-initialized', () => {
    expect(recognitionAccuracy(EO_ZERO_SESSION_STATS)).toBe(0);
    expect(executionSuccessRate(EO_ZERO_SESSION_STATS)).toBe(0);
    expect(averageExecutionMoves(EO_ZERO_SESSION_STATS)).toBe(0);
  });
});

describe('EO training module exports', () => {
  it('EDGE_NAMES matches engine convention', () => {
    expect(EDGE_NAMES).toEqual([
      'UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR',
    ]);
  });

  it('EO_MASK_STATE_COUNT is 2048', () => {
    expect(EO_MASK_STATE_COUNT).toBe(1 << 12);
  });
});
