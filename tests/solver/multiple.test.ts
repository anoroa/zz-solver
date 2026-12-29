import { describe, expect, it } from 'vitest';
import {
  applyMoves,
  cloneCubieCube,
  createSolvedCube,
  generateScramble,
  isSolvedCube,
} from '../../src/cube';
import type { CubieCube } from '../../src/cube';
import {
  generateMultipleSolutions,
  compareSolutions,
  rankSolutions,
  formatAlgorithm,
  stageMoveCounts,
  type VerifiedSolution,
  type MultipleSolutionsResult,
} from '../../src/solver';
import { isEoSolved } from '../../src/solver/eo';
import { isEolineSolved } from '../../src/solver/eoline';
import { isF2LSolved } from '../../src/solver/f2l';
import { verifySolution } from '../../src/solver/verify';
import { createSeededRandom } from '../../src/utils/random';

const SOLVED = createSolvedCube();

function scrambleCube(seed: number, length = 20): CubieCube {
  const random = createSeededRandom(seed);
  const moves = generateScramble(length, random);
  return applyMoves(createSolvedCube(), moves);
}

function expectValidSolution(
  result: MultipleSolutionsResult,
  originalCube: CubieCube,
): void {
  expect(result.found).toBeGreaterThan(0);
  expect(result.found).toBeLessThanOrEqual(result.requested);
  expect(result.solutions.length).toBe(result.found);

  const seenKeys = new Set<string>();
  for (const solution of result.solutions) {
    // Every solution must pass full verification.
    const verification = verifySolution(originalCube, solution);
    expect(verification.verified).toBe(true);
    expect(verification.finalCube).toEqual(SOLVED);

    // Solutions must be distinct.
    const key = solution.stages
      .flatMap((stage) => stage.moves)
      .map((move) => `${move.symbol}${move.amount}`)
      .join(' ');
    expect(seenKeys.has(key)).toBe(false);
    seenKeys.add(key);

    // Stage boundaries must be contiguous.
    let expectedStart = 0;
    for (const stage of solution.stages) {
      expect(stage.startIndex).toBe(expectedStart);
      expect(stage.endIndex).toBe(stage.startIndex + stage.moves.length);
      expectedStart = stage.endIndex;
    }
    expect(expectedStart).toBe(solution.length);

    // Stage order must be EO -> EOLine -> F2L -> LL.
    const stageIds = solution.stages.map((s) => s.stage);
    expect(stageIds).toEqual(['eo', 'eoline', 'f2l', 'll']);
  }
}

describe('generateMultipleSolutions', () => {
  it('generates multiple distinct verified solutions for a scrambled cube', () => {
    const cube = scrambleCube(1);
    const result = generateMultipleSolutions(cube, { maxSolutions: 4 });
    expectValidSolution(result, cube);
    expect(result.found).toBeGreaterThan(1);
  }, 30_000);

  it('returns exactly one solution for the solved cube', () => {
    const result = generateMultipleSolutions(SOLVED, { maxSolutions: 4 });
    expectValidSolution(result, SOLVED);
    // The solved cube needs no moves; all variants produce the same empty solution.
    expect(result.found).toBe(1);
    expect(result.solutions[0].length).toBe(0);
  }, 30_000);

  it('never returns more solutions than requested', () => {
    const cube = scrambleCube(2);
    for (const max of [1, 2, 3, 5]) {
      const result = generateMultipleSolutions(cube, { maxSolutions: max });
      expect(result.found).toBeLessThanOrEqual(max);
      expect(result.solutions.length).toBe(result.found);
    }
  }, 30_000);

  it('is deterministic for identical inputs and settings', () => {
    const cube = scrambleCube(3);
    const a = generateMultipleSolutions(cube, { maxSolutions: 4 });
    const b = generateMultipleSolutions(cube, { maxSolutions: 4 });

    expect(a.found).toBe(b.found);
    for (let i = 0; i < a.found; i++) {
      expect(formatAlgorithm(a.solutions[i].moves)).toBe(
        formatAlgorithm(b.solutions[i].moves),
      );
    }
  }, 30_000);

  it('respects the maxSolutions = 1 request', () => {
    const cube = scrambleCube(4);
    const result = generateMultipleSolutions(cube, { maxSolutions: 1 });
    expect(result.found).toBe(1);
    expect(result.solutions.length).toBe(1);
    expectValidSolution(result, cube);
  }, 30_000);

  it('reports actual count when fewer solutions than requested are found', () => {
    const cube = SOLVED; // solved cube: only one distinct solution (empty)
    const result = generateMultipleSolutions(cube, { maxSolutions: 10 });
    expect(result.found).toBe(1);
    expect(result.requested).toBe(10);
  }, 30_000);

  it('respects search limits', () => {
    const cube = scrambleCube(5);
    // Very tight limits should produce fewer or zero solutions.
    const result = generateMultipleSolutions(cube, {
      maxSolutions: 4,
      limits: { maxDepth: 5, maxExpandedNodes: 10 },
    });
    // May find zero solutions with tight limits; that's fine, just don't crash.
    expect(result.found).toBeLessThanOrEqual(4);
    for (const solution of result.solutions) {
      expect(verifySolution(cube, solution).verified).toBe(true);
    }
  }, 30_000);

  it('every solution is replayable and stage-correct', () => {
    const cube = scrambleCube(6);
    const result = generateMultipleSolutions(cube, { maxSolutions: 3 });
    expectValidSolution(result, cube);

    for (const solution of result.solutions) {
      let replay = cloneCubieCube(cube);
      let eoOk = false;
      let eolineOk = false;
      let f2lOk = false;
      let llOk = false;

      for (const stage of solution.stages) {
        replay = applyMoves(replay, stage.moves);
        if (stage.stage === 'eo') eoOk = isEoSolved(replay);
        if (stage.stage === 'eoline') eolineOk = isEolineSolved(replay);
        if (stage.stage === 'f2l') f2lOk = isF2LSolved(replay);
        if (stage.stage === 'll') llOk = isSolvedCube(replay);
      }
      expect(eoOk).toBe(true);
      expect(eolineOk).toBe(true);
      expect(f2lOk).toBe(true);
      expect(llOk).toBe(true);
      expect(replay).toEqual(SOLVED);
    }
  }, 30_000);

  it('does not mutate the original cube', () => {
    const cube = scrambleCube(7);
    const before = cloneCubieCube(cube);
    generateMultipleSolutions(cube, { maxSolutions: 4 });
    expect(cube).toEqual(before);
  }, 30_000);
});

describe('compareSolutions', () => {
  it('compares two solutions and reports differences', () => {
    const cube = scrambleCube(8);
    const result = generateMultipleSolutions(cube, { maxSolutions: 2 });
    if (result.found < 2) return; // Skip if only one solution found

    const comparison = compareSolutions(result.solutions[0], result.solutions[1]);
    expect(comparison.solutionA).toBe(result.solutions[0]);
    expect(comparison.solutionB).toBe(result.solutions[1]);
    expect(typeof comparison.totalDifference).toBe('number');
    expect(comparison.stageDifferences.eo).toBeDefined();
    expect(comparison.stageDifferences.eoline).toBeDefined();
    expect(comparison.stageDifferences.f2l).toBeDefined();
    expect(comparison.stageDifferences.ll).toBeDefined();
    expect(['a', 'b', 'equal']).toContain(comparison.shorterSolution);
  }, 30_000);

  it('identifies identical algorithms', () => {
    const solution: VerifiedSolution = {
      metric: 'HTM',
      stages: [
        {
          stage: 'eo',
          moves: [{ symbol: 'R', amount: 1 }],
          startIndex: 0,
          endIndex: 1,
        },
        {
          stage: 'eoline',
          moves: [],
          startIndex: 1,
          endIndex: 1,
        },
        {
          stage: 'f2l',
          moves: [],
          startIndex: 1,
          endIndex: 1,
        },
        {
          stage: 'll',
          moves: [],
          startIndex: 1,
          endIndex: 1,
        },
      ],
      moves: [{ symbol: 'R', amount: 1 }],
      length: 1,
      verification: {
        verified: true,
        movesApplied: 1,
        finalCube: SOLVED,
      },
    } as unknown as VerifiedSolution;

    const comparison = compareSolutions(solution, solution);
    expect(comparison.isSameAlgorithm).toBe(true);
    expect(comparison.totalDifference).toBe(0);
    expect(comparison.shorterSolution).toBe('equal');
    for (const stage of Object.keys(comparison.stageDifferences)) {
      expect(
        comparison.stageDifferences[stage as keyof typeof comparison.stageDifferences]
          .diff,
      ).toBe(0);
    }
  });
});

describe('rankSolutions', () => {
  it('ranks by shortest total first', () => {
    const cube = scrambleCube(9);
    const result = generateMultipleSolutions(cube, { maxSolutions: 4 });
    expectValidSolution(result, cube);

    const ranked = rankSolutions(result.solutions);
    expect(ranked.length).toBe(result.found);

    for (let i = 1; i < ranked.length; i++) {
      expect(ranked[i - 1].length).toBeLessThanOrEqual(ranked[i].length);
    }
  }, 30_000);

  it('is deterministic', () => {
    const cube = scrambleCube(10);
    const result = generateMultipleSolutions(cube, { maxSolutions: 4 });
    const a = rankSolutions(result.solutions);
    const b = rankSolutions(result.solutions);
    for (let i = 0; i < a.length; i++) {
      expect(formatAlgorithm(a[i].moves)).toBe(formatAlgorithm(b[i].moves));
    }
  }, 30_000);

  it('handles empty array', () => {
    expect(rankSolutions([])).toEqual([]);
  });
});

describe('formatAlgorithm', () => {
  it('formats moves in Singmaster notation', () => {
    expect(
      formatAlgorithm([
        { symbol: 'R', amount: 1 },
        { symbol: 'U', amount: 2 },
        { symbol: 'F', amount: 3 },
      ]),
    ).toBe("R U2 F'");
  });

  it('formats empty array', () => {
    expect(formatAlgorithm([])).toBe('');
  });
});

describe('stageMoveCounts', () => {
  it('returns move counts per stage', () => {
    const solution: VerifiedSolution = {
      metric: 'HTM',
      stages: [
        {
          stage: 'eo',
          moves: [
            { symbol: 'R', amount: 1 },
            { symbol: 'U', amount: 1 },
          ],
          startIndex: 0,
          endIndex: 2,
        },
        {
          stage: 'eoline',
          moves: [{ symbol: 'D', amount: 1 }],
          startIndex: 2,
          endIndex: 3,
        },
        { stage: 'f2l', moves: [], startIndex: 3, endIndex: 3 },
        {
          stage: 'll',
          moves: [
            { symbol: 'R', amount: 2 },
            { symbol: 'U', amount: 2 },
          ],
          startIndex: 3,
          endIndex: 5,
        },
      ],
      moves: [
        { symbol: 'R', amount: 1 },
        { symbol: 'U', amount: 1 },
        { symbol: 'D', amount: 1 },
        { symbol: 'R', amount: 2 },
        { symbol: 'U', amount: 2 },
      ],
      length: 5,
      verification: { verified: true, movesApplied: 5, finalCube: SOLVED },
    } as unknown as VerifiedSolution;

    const counts = stageMoveCounts(solution);
    expect(counts.eo).toBe(2);
    expect(counts.eoline).toBe(1);
    expect(counts.f2l).toBe(0);
    expect(counts.ll).toBe(2);
  });
});
