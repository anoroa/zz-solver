import { describe, expect, it } from 'vitest';
import {
  applyMoves,
  checkCubieLegality,
  cloneCubieCube,
  createSolvedCube,
  cubieCubeEquals,
  formatAlgorithm,
  generateScramble,
  invertAlgorithm,
  parseAlgorithm,
} from '../../src/cube';
import type { CubieCube, Move, MoveSymbol } from '../../src/cube';
import {
  DEFAULT_SEARCH_LIMITS,
  LL_MOVE_ORDER,
  LL_PHASE1_COORDINATE_STATE_COUNT,
  LL_PHASE2_MOVE_ORDER,
  LL_PHASE2_EDGE_COORDINATE_STATE_COUNT,
  STAGE_INFO,
  getLlPatternDatabaseSummary,
  isEolineSolved,
  isEoSolved,
  isF2LSolved,
  isLlSolved,
  solveEo,
  solveEoline,
  solveF2L,
  solveLl,
} from '../../src/solver';
import type { LlStageResult, SolverProgressEvent } from '../../src/solver';
import { createSeededRandom } from '../../src/utils/random';
import {
  independentEoFromCube,
  independentEoMismatches,
  independentEolineFromCube,
  independentF2LFromCube,
  independentLlFromCube,
} from './helpers';

const SOLVED = createSolvedCube();
const APPROVED: readonly MoveSymbol[] = ['U', 'D', 'R', 'L', 'F', 'B'];
const FORBIDDEN: readonly MoveSymbol[] = ['M', 'E', 'S', 'x', 'y', 'z'];

function sequence(notation: string): CubieCube {
  return applyMoves(createSolvedCube(), parseAlgorithm(notation));
}

function f2lAfterScramble(notation: string): {
  readonly original: CubieCube;
  readonly eo: readonly Move[];
  readonly eoline: readonly Move[];
  readonly f2l: readonly Move[];
  readonly cube: CubieCube;
} {
  const original = sequence(notation);
  const eo = solveEo({ cube: original });
  if (!eo.ok) throw new Error(`EO failed: ${eo.reason} ${eo.message}`);
  const eoline = solveEoline({ cube: eo.cubeAfter });
  if (!eoline.ok) throw new Error(`EOLine failed: ${eoline.reason} ${eoline.message}`);
  const f2l = solveF2L({ cube: eoline.cubeAfter });
  if (!f2l.ok) throw new Error(`F2L failed: ${f2l.reason} ${f2l.message}`);
  return {
    original,
    eo: eo.moves,
    eoline: eoline.moves,
    f2l: f2l.moves,
    cube: f2l.cubeAfter,
  };
}

function expectSuccess(result: LlStageResult) {
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(`Expected LL success, got ${result.reason}: ${result.message}`);
  return result;
}

function expectFailure(result: LlStageResult, reason: string) {
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error('Expected LL failure, got success');
  expect(result.stage).toBe('ll');
  expect(result.reason).toBe(reason);
  expect(result.message.length).toBeGreaterThan(0);
  expect('algorithm' in result).toBe(false);
  expect('moves' in result).toBe(false);
  expect('cubeAfter' in result).toBe(false);
  return result;
}

function expectValidLl(cube: CubieCube, result: LlStageResult) {
  const success = expectSuccess(result);
  expect(success.algorithm).toEqual({
    stage: 'll',
    moves: success.moves,
    startIndex: 0,
    endIndex: success.moves.length,
  });
  expect(success.moves.length).toBeLessThanOrEqual(DEFAULT_SEARCH_LIMITS.maxDepth);

  let working = cloneCubieCube(cube);
  for (const [index, move] of success.moves.entries()) {
    expect(APPROVED, `move ${index + 1}`).toContain(move.symbol);
    expect(FORBIDDEN, `move ${index + 1}`).not.toContain(move.symbol);
    if (move.symbol === 'F' || move.symbol === 'B') {
      expect(move.amount, `only half turns of ${move.symbol}`).toBe(2);
    } else {
      expect([1, 2, 3]).toContain(move.amount);
    }
    working = applyMoves(working, [move]);
    expect(isEoSolved(working), `EO after ${formatAlgorithm(success.moves.slice(0, index + 1))}`).toBe(true);
    expect(independentEoFromCube(working).allOriented).toBe(true);
    expect(independentEoMismatches(working)).toEqual([]);
  }

  expect(cubieCubeEquals(working, success.cubeAfter)).toBe(true);
  expect(working).toEqual(success.cubeAfter);
  expect(isEoSolved(success.cubeAfter)).toBe(true);
  expect(isEolineSolved(success.cubeAfter)).toBe(true);
  expect(isF2LSolved(success.cubeAfter)).toBe(true);
  expect(isLlSolved(success.cubeAfter)).toBe(true);
  expect(success.cubeAfter).toEqual(SOLVED);
  expect(independentEolineFromCube(success.cubeAfter).solved).toBe(true);
  expect(independentF2LFromCube(success.cubeAfter).solved).toBe(true);
  expect(independentLlFromCube(success.cubeAfter)).toEqual({ solved: true, mismatches: [] });

  expect(applyMoves(success.cubeAfter, invertAlgorithm(success.moves))).toEqual(cube);
  expect(applyMoves(cube, [...success.moves, ...invertAlgorithm(success.moves)])).toEqual(cube);
  return success;
}

describe('LL move set, phase coordinates and exact pruning tables', () => {
  it('uses exactly the approved EO-preserving moves, with F/B half turns only', () => {
    expect(LL_MOVE_ORDER.map((move) => formatAlgorithm([move]))).toEqual([
      'U', 'U2', "U'", 'D', 'D2', "D'", 'R', 'R2', "R'", 'L', 'L2', "L'", 'F2', 'B2',
    ]);
    expect(LL_PHASE2_MOVE_ORDER.map((move) => formatAlgorithm([move]))).toEqual([
      'U', 'U2', "U'", 'D', 'D2', "D'", 'R2', 'L2', 'F2', 'B2',
    ]);
    expect(LL_PHASE1_COORDINATE_STATE_COUNT).toBe(1_082_565);
    expect(LL_PHASE2_EDGE_COORDINATE_STATE_COUNT).toBe(967_680);
    expect(STAGE_INFO.ll.status).toBe('implemented');
  });

  it('proves each approved move amount preserves EO independently', () => {
    const input = f2lAfterScramble("R U R' U' F2 L D R2 U' F").cube;
    expect(isF2LSolved(input)).toBe(true);
    for (const move of LL_MOVE_ORDER) {
      const after = applyMoves(input, [move]);
      expect(isEoSolved(after), formatAlgorithm([move])).toBe(true);
      expect(independentEoFromCube(after).allOriented).toBe(true);
      expect(independentEoMismatches(after)).toEqual([]);
    }
  });

  it('exhaustively builds reachable phase-1 and phase-2 pruning coordinates', () => {
    expect(getLlPatternDatabaseSummary()).toEqual({
      phase1: { states: 1_082_565, reachable: 1_082_565, diameter: 10 },
      phase2Corners: { states: 40_320, reachable: 40_320, diameter: 13 },
      phase2Edges: { states: 967_680, reachable: 967_680, diameter: 12 },
    });
  });
});

describe('LL search: solved, orientation, permutation and coordinated cases', () => {
  it('returns an empty verified algorithm for an already-solved cube', () => {
    const result = expectValidLl(SOLVED, solveLl({ cube: SOLVED }));
    expect(result.moves).toEqual([]);
    expect(result.stats).toEqual({
      expandedNodes: 0,
      transitionChecks: 0,
      visitedStates: 1,
      maxDepthReached: 0,
      frontierSize: 0,
    });
  });

  it('solves corner-orientation, edge-permutation, corner-permutation and coordinated LL states', () => {
    const cases = [
      { name: 'corner orientation', scramble: "R U R' U' F2 L D R2 U' F" },
      { name: 'edge permutation', scramble: "U2 R2 U' L2 D R2 U L2 D' U" },
      { name: 'corner permutation', scramble: "R U2 L' D2 R2 U L D' R2 U'" },
      { name: 'coordinated LL', scramble: "F R2 U' B2 L D2 R U2 F2 D' L2 U" },
    ];
    for (const testCase of cases) {
      const state = f2lAfterScramble(testCase.scramble);
      expect(checkCubieLegality(state.cube).valid, testCase.name).toBe(true);
      expect(isF2LSolved(state.cube), testCase.name).toBe(true);
      const result = expectValidLl(state.cube, solveLl({ cube: state.cube }));
      expect(result.moves.length, testCase.name).toBeGreaterThan(0);
    }
  });

  it('solves varied F2L-complete states and seeded full pipelines deterministically', () => {
    const deterministicState = f2lAfterScramble("R U R' U' F2 L D R2 U' F").cube;
    expect(solveLl({ cube: deterministicState })).toEqual(solveLl({ cube: deterministicState }));
    for (let seed = 1; seed <= 20; seed++) {
      const scramble = generateScramble(20, createSeededRandom(seed));
      const original = applyMoves(SOLVED, scramble);
      expect(checkCubieLegality(original).valid, `seed ${seed}`).toBe(true);
      const stages = f2lAfterScramble(formatAlgorithm(scramble));
      const first = solveLl({ cube: stages.cube });
      expectValidLl(stages.cube, first);
      const allMoves = [...stages.eo, ...stages.eoline, ...stages.f2l, ...(first.ok ? first.moves : [])];
      expect(applyMoves(original, allMoves)).toEqual(SOLVED);
      expect(independentLlFromCube(applyMoves(original, allMoves)).solved).toBe(true);
    }
  }, 30_000);
});

describe('LL validation, limits and progress', () => {
  it('rejects invalid, non-EO, non-EOLine and non-F2L inputs before search', () => {
    const events: SolverProgressEvent[] = [];
    expectFailure(
      solveLl({ cube: SOLVED, limits: { maxDepth: -1 }, onProgress: (event) => events.push(event) }),
      'INVALID_LIMITS',
    );
    const illegal = cloneCubieCube(SOLVED);
    illegal.eo[0] = 1;
    expectFailure(solveLl({ cube: illegal, onProgress: (event) => events.push(event) }), 'INVALID_STATE');
    expectFailure(solveLl({ cube: sequence('F'), onProgress: (event) => events.push(event) }), 'EO_NOT_SOLVED');
    expectFailure(solveLl({ cube: sequence('D'), onProgress: (event) => events.push(event) }), 'EOLINE_NOT_SOLVED');

    const nonF2l = sequence("R U R' U'");
    expect(isEoSolved(nonF2l)).toBe(true);
    expect(isEolineSolved(nonF2l)).toBe(true);
    expect(isF2LSolved(nonF2l)).toBe(false);
    expectFailure(
      solveLl({ cube: nonF2l, onProgress: (event) => events.push(event) }),
      'F2L_NOT_SOLVED',
    );
    expect(events).toEqual([]);
  });

  it('returns explicit depth/node failures and succeeds with sufficient budgets', () => {
    const input = f2lAfterScramble("R U R' U' F2 L D R2 U' F").cube;
    const depthFailure = expectFailure(solveLl({ cube: input, limits: { maxDepth: 0 } }), 'DEPTH_LIMIT');
    expect(depthFailure.stats.expandedNodes).toBe(0);
    const nodeFailure = expectFailure(
      solveLl({ cube: input, limits: { maxExpandedNodes: 1 } }),
      'NODE_LIMIT',
    );
    expect(nodeFailure.stats.expandedNodes).toBe(1);
    expect(nodeFailure.stats.expandedNodes).toBeLessThanOrEqual(1);
    expectValidLl(input, solveLl({ cube: input, limits: { maxDepth: 30, maxExpandedNodes: 5_000_000 } }));
  });

  it('emits deterministic progress and completion events; cancellation is not supported', () => {
    const cube = f2lAfterScramble("R U R' U' F2 L D R2 U' F").cube;
    const eventsA: SolverProgressEvent[] = [];
    const eventsB: SolverProgressEvent[] = [];
    const resultA = solveLl({ cube, onProgress: (event) => eventsA.push(event) });
    const resultB = solveLl({ cube, onProgress: (event) => eventsB.push(event) });
    expect(resultB).toEqual(resultA);
    expect(eventsB).toEqual(eventsA);
    expect(eventsA[0]).toMatchObject({
      type: 'stage-started',
      stage: 'll',
      limits: DEFAULT_SEARCH_LIMITS,
    });
    expect(eventsA.some((event) => event.type === 'search-progress' && event.stage === 'll')).toBe(true);
    expect(eventsA.at(-1)).toMatchObject({ type: 'stage-completed', stage: 'll' });
  });
});
