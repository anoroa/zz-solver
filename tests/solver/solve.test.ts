import { describe, expect, it } from 'vitest';
import {
  applyMoves,
  checkCubieLegality,
  cloneCubieCube,
  createSolvedCube,
  generateScramble,
  invertAlgorithm,
  isSolvedCube,
  parseAlgorithm,
} from '../../src/cube';
import type { CubieCube } from '../../src/cube';
import {
  DEFAULT_SEARCH_LIMITS,
  ZERO_SEARCH_STATS,
  isEolineSolved,
  isEoSolved,
  isF2LSolved,
  solveEo,
  solveZZ,
  verifySolution,
} from '../../src/solver';
import type {
  EolineStageResult,
  EoStageResult,
  F2LStageResult,
  LlStageResult,
  SolverOutput,
  SolverProgressEvent,
} from '../../src/solver';
import { createSeededRandom } from '../../src/utils/random';
import {
  independentEoFromCube,
  independentEoMismatches,
  independentLlFromCube,
} from './helpers';

const SOLVED = createSolvedCube();

function sequence(notation: string): CubieCube {
  return applyMoves(createSolvedCube(), parseAlgorithm(notation));
}

function expectFullSuccess(result: SolverOutput) {
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(`Expected complete ZZ success, got ${result.stage}/${result.reason}: ${result.message}`);
  expect(result.solution.verification.verified).toBe(true);
  expect(result.solution.verification.finalCube).toEqual(SOLVED);
  expect(result.cubeAfter).toEqual(SOLVED);
  expect(result.stages).toEqual(result.solution.stages);
  return result;
}

describe('solveZZ complete orchestrator', () => {
  it('runs all four stages, preserves contiguous boundaries and verifies the full solution', () => {
    const cube = sequence("R U R' U' F2 L D R2 U' F");
    const before = cloneCubieCube(cube);
    const result = expectFullSuccess(solveZZ({ cube }));
    expect(cube).toEqual(before);

    expect(result.stages.map((stage) => stage.stage)).toEqual(['eo', 'eoline', 'f2l', 'll']);
    expect(result.stages[0].startIndex).toBe(0);
    for (let index = 1; index < result.stages.length; index++) {
      expect(result.stages[index].startIndex).toBe(result.stages[index - 1].endIndex);
    }
    expect(result.stages.at(-1)?.endIndex).toBe(result.solution.length);
    expect(result.solution.moves).toEqual(result.stages.flatMap((stage) => stage.moves));

    let replay = cloneCubieCube(cube);
    for (const stage of result.stages) {
      replay = applyMoves(replay, stage.moves);
      if (stage.stage === 'eo') expect(isEoSolved(replay)).toBe(true);
      if (stage.stage === 'eoline') expect(isEolineSolved(replay)).toBe(true);
      if (stage.stage === 'f2l') expect(isF2LSolved(replay)).toBe(true);
      if (stage.stage === 'll') expect(isSolvedCube(replay)).toBe(true);
    }
    expect(replay).toEqual(result.cubeAfter);
    expect(verifySolution(cube, result.solution).verified).toBe(true);
  }, 20_000);

  it('returns a verified empty complete solution for an already-solved cube', () => {
    const result = expectFullSuccess(solveZZ({ cube: SOLVED }));
    expect(result.solution.moves).toEqual([]);
    expect(result.solution.length).toBe(0);
    expect(result.stages).toEqual([
      { stage: 'eo', moves: [], startIndex: 0, endIndex: 0 },
      { stage: 'eoline', moves: [], startIndex: 0, endIndex: 0 },
      { stage: 'f2l', moves: [], startIndex: 0, endIndex: 0 },
      { stage: 'll', moves: [], startIndex: 0, endIndex: 0 },
    ]);
  }, 20_000);

  it('emits deterministic progress for each stage and a final LL completion', () => {
    const cube = sequence("R U F' L2 D B2 R' U' L F D2");
    const eventsA: SolverProgressEvent[] = [];
    const eventsB: SolverProgressEvent[] = [];
    const resultA = solveZZ({ cube, onProgress: (event) => eventsA.push(event) });
    const resultB = solveZZ({ cube, onProgress: (event) => eventsB.push(event) });
    expect(resultB).toEqual(resultA);
    expect(eventsB).toEqual(eventsA);
    expect(resultA.ok).toBe(true);
    expect(eventsA.filter((event) => event.type === 'stage-started').map((event) => event.stage))
      .toEqual(['eo', 'eoline', 'f2l', 'll']);
    expect(eventsA.filter((event) => event.type === 'stage-completed').map((event) => event.stage))
      .toEqual(['eo', 'eoline', 'f2l', 'll']);
    expect(eventsA.at(-1)).toMatchObject({ type: 'stage-completed', stage: 'll' });
    expect(eventsA[0]).toMatchObject({
      type: 'stage-started',
      stage: 'eo',
      limits: DEFAULT_SEARCH_LIMITS,
    });
  }, 30_000);

  it('propagates EO failures without reporting any completed stage', () => {
    const cube = sequence('F');
    const events: SolverProgressEvent[] = [];
    const badLimits = solveZZ({
      cube,
      limits: { maxDepth: -1 },
      onProgress: (event) => events.push(event),
    });
    expect(badLimits).toMatchObject({
      ok: false,
      stage: 'eo',
      reason: 'INVALID_LIMITS',
      completedStages: [],
      cubeAfter: null,
      stats: ZERO_SEARCH_STATS,
    });
    expect(events).toEqual([]);

    const illegal = cloneCubieCube(SOLVED);
    illegal.eo[0] = 1;
    expect(checkCubieLegality(illegal).valid).toBe(false);
    const invalid = solveZZ({ cube: illegal });
    expect(invalid).toMatchObject({
      ok: false,
      stage: 'eo',
      reason: 'INVALID_STATE',
      completedStages: [],
      cubeAfter: null,
    });
    const depth = solveZZ({ cube, limits: { maxDepth: 0 } });
    expect(depth).toMatchObject({
      ok: false,
      stage: 'eo',
      reason: 'DEPTH_LIMIT',
      completedStages: [],
      cubeAfter: null,
    });
  });

  it('propagates EOLine and F2L limit failures with completed stages preserved', () => {
    const cube = sequence('F');
    const eo: EoStageResult = solveEo({ cube });
    expect(eo.ok).toBe(true);
    if (!eo.ok) return;

    const eolineDepth = solveZZ({ cube, limits: { maxDepth: 3 } });
    expect(eolineDepth).toMatchObject({
      ok: false,
      stage: 'eoline',
      reason: 'DEPTH_LIMIT',
      completedStages: [eo.algorithm],
      cubeAfter: eo.cubeAfter,
    });

    const eolineNode = solveZZ({ cube, limits: { maxExpandedNodes: 1 } });
    expect(eolineNode).toMatchObject({
      ok: false,
      stage: 'eoline',
      reason: 'NODE_LIMIT',
      completedStages: [eo.algorithm],
      cubeAfter: eo.cubeAfter,
    });

    const f2lFailure = solveZZ({ cube, limits: { maxDepth: 4 } });
    expect(f2lFailure.ok).toBe(false);
    if (!f2lFailure.ok) {
      expect(f2lFailure.stage).toBe('f2l');
      expect(f2lFailure.reason).toBe('DEPTH_LIMIT');
      expect(f2lFailure.completedStages.map((stage) => stage.stage)).toEqual(['eo', 'eoline']);
      expect(f2lFailure.cubeAfter).not.toBeNull();
      expect(isEolineSolved(f2lFailure.cubeAfter as CubieCube)).toBe(true);
      expect('solution' in f2lFailure).toBe(false);
    }
  });

  it('fully solves deterministic seeded legal scrambles and independently verifies facelets', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const scramble = generateScramble(20, createSeededRandom(seed));
      const cube = applyMoves(SOLVED, scramble);
      expect(checkCubieLegality(cube).valid, `seed ${seed}`).toBe(true);
      const result = expectFullSuccess(solveZZ({ cube }));
      expect(result.solution.verification.movesApplied).toBe(result.solution.length);
      expect(independentLlFromCube(result.cubeAfter)).toEqual({ solved: true, mismatches: [] });
      expect(independentEoMismatches(result.cubeAfter)).toEqual([]);
      expect(independentEoFromCube(result.cubeAfter).allOriented).toBe(true);

      const fullReplay = applyMoves(cube, result.solution.moves);
      expect(fullReplay).toEqual(SOLVED);
      expect(result.solution.stages.map((stage) => stage.moves.length)).toHaveLength(4);
      expect(applyMoves(result.cubeAfter, invertAlgorithm(result.solution.moves))).toEqual(cube);
    }
  }, 60_000);

  it('exports all four runtime solvers and usable stage result contracts', async () => {
    const solver = await import('../../src/solver');
    expect(typeof solver.solveEo).toBe('function');
    expect(typeof solver.solveEoline).toBe('function');
    expect(typeof solver.solveF2L).toBe('function');
    expect(typeof solver.solveLl).toBe('function');
    const stageName = (result: EoStageResult | EolineStageResult | F2LStageResult | LlStageResult) =>
      result.stage;
    const ll: LlStageResult = {
      ok: true,
      stage: 'll',
      algorithm: { stage: 'll', moves: [], startIndex: 0, endIndex: 0 },
      moves: [],
      cubeAfter: SOLVED,
      stats: ZERO_SEARCH_STATS,
    };
    expect(stageName(ll)).toBe('ll');
  });
});
