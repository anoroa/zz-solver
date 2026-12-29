import { describe, expect, it } from 'vitest';
import {
  applyMoves,
  checkCubieLegality,
  cloneCubieCube,
  createSolvedCube,
  formatAlgorithm,
  generateScramble,
  invertAlgorithm,
  isSolvedCube,
  parseAlgorithm,
} from '../../src/cube';
import type { CubieCube, Move } from '../../src/cube';
import {
  STAGE_INFO,
  STAGE_ORDER,
  buildSolution,
  createStageAlgorithm,
  findStageAlgorithm,
  solveEo,
  validateSolution,
  verifySolution,
} from '../../src/solver';
import type {
  EoStageResult,
  Solution,
  StageId,
  VerificationResult,
} from '../../src/solver';
import { createSeededRandom } from '../../src/utils/random';

const SOLVED = createSolvedCube();

function sequence(notation: string): CubieCube {
  return applyMoves(createSolvedCube(), parseAlgorithm(notation));
}

/** Hand-built complete solution for a scramble: inverse of the scramble, split across stages. */
function inverseSolutionFor(scrambleNotation: string): Solution {
  const inverse = invertAlgorithm(parseAlgorithm(scrambleNotation));
  return buildSolution([
    createStageAlgorithm('eo', inverse.slice(0, 1), 0),
    createStageAlgorithm('eoline', inverse.slice(1), 1),
    createStageAlgorithm('f2l', [], inverse.length),
    createStageAlgorithm('ll', [], inverse.length),
  ]);
}

function expectVerified(result: VerificationResult) {
  expect(result.verified).toBe(true);
  if (!result.verified) throw new Error(`Expected verified result, got ${result.reason}: ${result.message}`);
  return result;
}

function expectVerifyFailure(result: VerificationResult, reason: string) {
  expect(result.verified).toBe(false);
  if (result.verified) throw new Error('Expected verification failure, got success');
  expect(result.reason).toBe(reason);
  expect(result.message.length).toBeGreaterThan(0);
  return result;
}

describe('stage metadata', () => {
  it('declares the four ZZ stages in order, all implemented', () => {
    expect(STAGE_ORDER).toEqual(['eo', 'eoline', 'f2l', 'll']);
    const statuses = STAGE_ORDER.map((stage) => [stage, STAGE_INFO[stage].status]);
    expect(statuses).toEqual([
      ['eo', 'implemented'],
      ['eoline', 'implemented'],
      ['f2l', 'implemented'],
      ['ll', 'implemented'],
    ]);

    for (const stage of STAGE_ORDER) {
      expect(STAGE_INFO[stage].id).toBe(stage);
      expect(STAGE_INFO[stage].goal.length).toBeGreaterThan(0);
      expect(STAGE_INFO[stage].moveSymbols.length).toBeGreaterThan(0);
    }

    // EO uses all faces; EOLine uses R/L/U/D, F2L only R/L/U, LL also F2/B2.
    expect([...STAGE_INFO.eo.moveSymbols]).toEqual(['U', 'R', 'F', 'D', 'L', 'B']);
    expect([...STAGE_INFO.eoline.moveSymbols]).toEqual(['R', 'L', 'U', 'D']);
    for (const forbidden of ['F', 'B', 'M', 'E', 'S', 'x', 'y', 'z']) {
      expect(STAGE_INFO.eoline.moveSymbols).not.toContain(forbidden);
    }
    expect([...STAGE_INFO.ll.moveSymbols]).toEqual(['U', 'D', 'R', 'L', 'F', 'B']);
    for (const forbidden of ['M', 'E', 'S', 'x', 'y', 'z']) {
      expect(STAGE_INFO.ll.moveSymbols).not.toContain(forbidden);
    }
    for (const stage of ['eoline'] as const) {
      for (const forbidden of ['F', 'B', 'M', 'E', 'S', 'x', 'y', 'z']) {
        expect(STAGE_INFO[stage].moveSymbols).not.toContain(forbidden);
      }
    }
    expect([...STAGE_INFO.f2l.moveSymbols]).toEqual(['R', 'L', 'U']);
    for (const forbidden of ['D', 'F', 'B', 'M', 'E', 'S', 'x', 'y', 'z']) {
      expect(STAGE_INFO.f2l.moveSymbols).not.toContain(forbidden);
    }
  });
});

describe('stage algorithms and solution assembly', () => {
  it('records cumulative boundaries for a multi-stage solution and preserves each stage algorithm', () => {
    const solution = inverseSolutionFor("R U R' U'");
    expect(solution.metric).toBe('HTM');
    expect(formatAlgorithm(solution.moves)).toBe("U R U' R'");
    expect(solution.length).toBe(4);
    expect(solution.stages.map((s) => [s.stage, s.startIndex, s.endIndex])).toEqual([
      ['eo', 0, 1],
      ['eoline', 1, 4],
      ['f2l', 4, 4],
      ['ll', 4, 4],
    ]);
    expect(formatAlgorithm(solution.stages[0].moves)).toBe('U');
    expect(formatAlgorithm(solution.stages[1].moves)).toBe("R U' R'");
    expect(solution.moves).toEqual(solution.stages.flatMap((s) => s.moves));

    expect(findStageAlgorithm(solution, 'eoline')?.startIndex).toBe(1);
    expect(findStageAlgorithm(solution, 'll')?.endIndex).toBe(4);
  });

  it('creates stage algorithms with derived endIndex and defensive move copies', () => {
    const moves: Move[] = parseAlgorithm('R U2');
    const stage = createStageAlgorithm('eo', moves, 3);
    expect(stage).toEqual({
      stage: 'eo',
      moves: [
        { symbol: 'R', amount: 1 },
        { symbol: 'U', amount: 2 },
      ],
      startIndex: 3,
      endIndex: 5,
    });

    (moves[0] as { amount: number }).amount = 3;
    moves.push({ symbol: 'F', amount: 1 });
    expect(stage.moves).toEqual([
      { symbol: 'R', amount: 1 },
      { symbol: 'U', amount: 2 },
    ]);

    expect(() => createStageAlgorithm('f2l', [], -1)).toThrow(RangeError);
    expect(() => createStageAlgorithm('f2l', [], 0.5)).toThrow(RangeError);
    expect(() => createStageAlgorithm('bogus' as StageId, [], 0)).toThrow(RangeError);
  });

  it('buildSolution rejects non-contiguous or inconsistent stage boundaries', () => {
    const eo = createStageAlgorithm('eo', parseAlgorithm('F'), 0);
    const eoline = createStageAlgorithm('eoline', parseAlgorithm("U R'"), 1);

    // Contiguity errors.
    expect(() =>
      buildSolution([createStageAlgorithm('eo', parseAlgorithm('F'), 1)]),
    ).toThrow(RangeError);
    expect(() =>
      buildSolution([
        createStageAlgorithm('eo', parseAlgorithm('F'), 0),
        createStageAlgorithm('eoline', parseAlgorithm('U'), 2),
      ]),
    ).toThrow(RangeError);

    // Wrong explicit endIndex.
    expect(() =>
      buildSolution([{ ...eo, endIndex: 2 }]),
    ).toThrow(/endIndex/);

    // Out-of-order or duplicate stage ids.
    expect(() => buildSolution([eoline, eo])).toThrow(RangeError);
    expect(() =>
      buildSolution([
        eo,
        createStageAlgorithm('eo', [], 1),
      ]),
    ).toThrow(RangeError);
  });

  it('validateSolution accepts built solutions and clones them defensively', () => {
    const solution = inverseSolutionFor('F R U');
    const checked = validateSolution(solution);
    expect(checked.ok).toBe(true);
    if (!checked.ok) return;

    expect(checked.solution).toEqual(solution);
    expect(checked.solution).not.toBe(solution);
    expect(checked.solution.moves).not.toBe(solution.moves);
    expect(checked.solution.moves[0]).not.toBe(solution.moves[0]);
    expect(checked.solution.stages[0]).not.toBe(solution.stages[0]);
    expect(checked.solution.stages[0].moves).not.toBe(solution.stages[0].moves);

    // Mutating the returned copy cannot reach the original candidate.
    const originalAmount = solution.moves[0].amount;
    (checked.solution.moves[0] as { amount: number }).amount = 2;
    expect(solution.moves[0].amount).toBe(originalAmount);
    expect(solution.moves[0].symbol).toBe("U");
  });

  it('validateSolution rejects malformed candidates with INVALID_SOLUTION-worthy messages', () => {
    const valid = inverseSolutionFor('F R U');
    const cases: Array<{ label: string; candidate: unknown; pattern: RegExp }> = [
      { label: 'null', candidate: null, pattern: /object/ },
      { label: 'non-HTM metric', candidate: { ...valid, metric: 'QTM' }, pattern: /HTM/ },
      { label: 'stages not an array', candidate: { ...valid, stages: {} }, pattern: /stages/ },
      { label: 'moves not an array', candidate: { ...valid, moves: {} }, pattern: /moves/ },
      { label: 'null stage', candidate: { ...valid, stages: [null] }, pattern: /stage 0/ },
      {
        label: 'unknown stage id',
        candidate: { ...valid, stages: [{ ...valid.stages[0], stage: 'cfop' }] },
        pattern: /unknown stage/,
      },
      {
        label: 'stage moves not array',
        candidate: { ...valid, stages: [{ ...valid.stages[0], moves: 'F' }] },
        pattern: /moves must be an array/,
      },
      {
        label: 'non-integer boundary',
        candidate: { ...valid, stages: [{ ...valid.stages[0], startIndex: 0.5 }] },
        pattern: /integer/,
      },
      {
        label: 'invalid move symbol',
        candidate: {
          ...valid,
          stages: [{ ...valid.stages[0], moves: [{ symbol: 'Q', amount: 1 }] }],
        },
        pattern: /invalid move/,
      },
      {
        label: 'invalid move amount',
        candidate: {
          ...valid,
          stages: [{ ...valid.stages[0], moves: [{ symbol: 'R', amount: 4 }] }],
        },
        pattern: /invalid move/,
      },
      {
        label: 'flattened moves mismatch',
        candidate: { ...valid, moves: [{ symbol: 'U', amount: 3 }] },
        pattern: /does not match|length/,
      },
      {
        label: 'length mismatch',
        candidate: { ...valid, length: valid.length + 1 },
        pattern: /length/,
      },
    ];

    for (const { label, candidate, pattern } of cases) {
      const checked = validateSolution(candidate);
      expect(checked.ok, label).toBe(false);
      if (checked.ok) continue;
      expect(checked.message, label).toMatch(pattern);
    }

    // A flattened move that differs from the stage concatenation but has the
    // right length is rejected specifically as a mismatch.
    const mismatchedMoves = valid.moves.map((m) => ({ ...m }));
    mismatchedMoves[0] = { symbol: 'D', amount: 1 };
    const mismatch = validateSolution({ ...valid, moves: mismatchedMoves });
    expect(mismatch.ok).toBe(false);
    if (!mismatch.ok) expect(mismatch.message).toMatch(/does not match/);
  });
});

describe('verifySolution', () => {
  it('accepts a complete solution that reaches the exact solved state and brands it verified', () => {
    const scramble = "R U2 F' L D B2";
    const cube = sequence(scramble);
    expect(isSolvedCube(cube)).toBe(false);

    const cubeBefore = cloneCubieCube(cube);
    const solution = inverseSolutionFor(scramble);
    const result = expectVerified(verifySolution(cube, solution));

    expect(result.movesApplied).toBe(solution.length);
    expect(isSolvedCube(result.finalCube)).toBe(true);
    expect(result.finalCube).toEqual(SOLVED);
    expect(result.solution.verification.verified).toBe(true);
    expect(result.solution.verification.movesApplied).toBe(solution.length);
    expect(result.solution.verification.finalCube).toEqual(SOLVED);
    expect(result.solution.moves).toEqual(solution.moves);
    expect(result.solution.stages).toEqual(solution.stages);
    expect(result.solution.metric).toBe('HTM');

    // Neither the cube nor the candidate is mutated by verification.
    expect(cube).toEqual(cubeBefore);
    expect(solution.moves).toEqual(inverseSolutionFor(scramble).moves);
  });

  it('keeps stage algorithms and cumulative boundaries in the verified solution', () => {
    const cube = sequence('F R U');
    const solution = inverseSolutionFor('F R U');
    const result = expectVerified(verifySolution(cube, solution));

    expect(result.solution.stages.map((s) => [s.stage, s.startIndex, s.endIndex])).toEqual([
      ['eo', 0, 1],
      ['eoline', 1, 3],
      ['f2l', 3, 3],
      ['ll', 3, 3],
    ]);
    expect(formatAlgorithm(result.solution.stages[0].moves)).toBe("U'");
    expect(formatAlgorithm(result.solution.stages[1].moves)).toBe("R' F'");
    expect(result.solution.stages[2].moves).toEqual([]);
    expect(result.solution.stages[3].moves).toEqual([]);

    // Replaying each stage boundary segment in order reproduces the full solve.
    let replay = cloneCubieCube(cube);
    for (const stage of result.solution.stages) {
      const slice = result.solution.moves.slice(stage.startIndex, stage.endIndex);
      expect(slice).toEqual(stage.moves);
      replay = applyMoves(replay, slice);
    }
    expect(isSolvedCube(replay)).toBe(true);
  });

  it('accepts an empty algorithm for an already solved cube and rejects it for a scrambled cube', () => {
    const empty = buildSolution([createStageAlgorithm('eo', [], 0)]);
    const solvedResult = expectVerified(verifySolution(SOLVED, empty));
    expect(solvedResult.movesApplied).toBe(0);
    expect(solvedResult.solution.moves).toEqual([]);
    expect(solvedResult.solution.length).toBe(0);

    const scrambled = sequence("R U R' U'");
    const rejected = expectVerifyFailure(verifySolution(scrambled, empty), 'NOT_SOLVED');
    expect(rejected.movesApplied).toBe(0);
    expect(rejected.finalCube).toEqual(scrambled);
  });

  it('rejects wrong algorithms with NOT_SOLVED and reports the post-application state', () => {
    const cube = sequence('F R U');
    const wrong = inverseSolutionFor('F R D');
    const result = expectVerifyFailure(verifySolution(cube, wrong), 'NOT_SOLVED');

    expect(result.movesApplied).toBe(3);
    expect(result.finalCube).not.toBeNull();
    const expectedFinal = applyMoves(cloneCubieCube(cube), wrong.moves);
    expect(result.finalCube).toEqual(expectedFinal);
    expect(isSolvedCube(result.finalCube as CubieCube)).toBe(false);
    expect(result.message).toMatch(/does not solve the cube/);
    expect(result.message).toMatch(/not in their solved state/);
  });

  it('rejects an EO-only algorithm when the edges are oriented but the cube is not solved', () => {
    // A 20-move scramble generally is not solved after EO; verify the verifier
    // applies the complete algorithm instead of trusting the stage goal.
    const cube = sequence("R U R' U' F2 L D R2 U' F R2 D2 L2");
    const eo: EoStageResult = solveEo({ cube });
    expect(eo.ok).toBe(true);
    if (!eo.ok) return;

    const eoOnly = buildSolution([eo.algorithm]);
    expect(eoOnly.moves.length).toBeLessThan(30);
    const result = expectVerifyFailure(verifySolution(cube, eoOnly), 'NOT_SOLVED');
    expect(result.finalCube).toEqual(eo.cubeAfter);
    expect(isSolvedCube(result.finalCube as CubieCube)).toBe(false);
  });

  it('rejects malformed solutions with INVALID_SOLUTION before applying any moves', () => {
    const cube = sequence('F');
    const valid = inverseSolutionFor('F');

    const badBoundary = {
      ...valid,
      stages: [{ ...valid.stages[0], startIndex: 0, endIndex: 2 }],
      moves: valid.moves,
      length: valid.moves.length,
    } as unknown as Solution;

    const result = expectVerifyFailure(verifySolution(cube, badBoundary), 'INVALID_SOLUTION');
    expect(result.finalCube).toBeNull();
    expect(result.movesApplied).toBe(0);

    const badStageOrder = {
      ...valid,
      stages: [valid.stages[1], { ...valid.stages[0], startIndex: 1, endIndex: 2 }],
    } as unknown as Solution;
    expectVerifyFailure(verifySolution(cube, badStageOrder), 'INVALID_SOLUTION');

    const badMove = {
      ...valid,
      stages: [
        {
          stage: 'eo',
          moves: [{ symbol: 'F', amount: 7 }],
          startIndex: 0,
          endIndex: 1,
        },
      ],
      moves: [{ symbol: 'F', amount: 7 }],
      length: 1,
    } as unknown as Solution;
    expectVerifyFailure(verifySolution(cube, badMove), 'INVALID_SOLUTION');
  });

  it('rejects illegal starting cubes with INVALID_CUBE even when the algorithm looks valid', () => {
    const illegal = cloneCubieCube(SOLVED);
    illegal.eo[0] = 1;
    expect(checkCubieLegality(illegal).valid).toBe(false);

    const solution = inverseSolutionFor('F');
    const result = expectVerifyFailure(verifySolution(illegal, solution), 'INVALID_CUBE');
    expect(result.finalCube).toBeNull();
    expect(result.movesApplied).toBe(0);
    expect(result.message).toContain('Edge orientation sum is not even');

    const swapped = cloneCubieCube(SOLVED);
    [swapped.ep[0], swapped.ep[1]] = [swapped.ep[1], swapped.ep[0]];
    expectVerifyFailure(verifySolution(swapped, solution), 'INVALID_CUBE');
  });

  it('verifies random seeded scramble/inverse pairs across multi-stage splits', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const moves = generateScramble(20, createSeededRandom(seed));
      const cube = applyMoves(SOLVED, moves);
      const inverse = invertAlgorithm(moves);

      // Split the inverse at several boundaries to exercise cumulative offsets.
      for (const cut of [0, 1, Math.floor(inverse.length / 2), inverse.length]) {
        const eolineMoves = inverse.slice(cut, Math.min(cut + 1, inverse.length));
        const eolineEnd = cut + eolineMoves.length;
        const splitSolution = buildSolution([
          createStageAlgorithm('eo', inverse.slice(0, cut), 0),
          createStageAlgorithm('eoline', eolineMoves, cut),
          createStageAlgorithm('f2l', inverse.slice(eolineEnd), eolineEnd),
        ]);
        const result = expectVerified(verifySolution(cube, splitSolution));
        expect(result.movesApplied).toBe(inverse.length);
        expect(result.finalCube).toEqual(SOLVED);
        expect(result.solution.length).toBe(inverse.length);
      }
    }
  });
});
