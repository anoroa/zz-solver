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
import type { CubieCube, MoveSymbol } from '../../src/cube';
import {
  DEFAULT_SEARCH_LIMITS,
  F2L_CORNER_INDICES,
  F2L_EDGE_INDICES,
  F2L_MOVE_ORDER,
  F2L_MOVE_SYMBOLS,
  F2L_PAIRS,
  getF2LPatternDatabaseSummary,
  isEolineSolved,
  isEoSolved,
  isF2LSolved,
  solveEo,
  solveEoline,
  solveF2L,
} from '../../src/solver';
import type { F2LStageResult, SolverProgressEvent } from '../../src/solver';
import { createSeededRandom } from '../../src/utils/random';
import {
  independentEoFromCube,
  independentEoMismatches,
  independentEolineFromCube,
  independentF2LFromCube,
} from './helpers';

const SOLVED = createSolvedCube();
const ALLOWED: readonly MoveSymbol[] = ['R', 'L', 'U'];
const FORBIDDEN: readonly MoveSymbol[] = ['D', 'F', 'B', 'M', 'E', 'S', 'x', 'y', 'z'];

function sequence(notation: string): CubieCube {
  return applyMoves(createSolvedCube(), parseAlgorithm(notation));
}

function f2lAfterEoline(notation: string): CubieCube {
  const cube = sequence(notation);
  const eo = solveEo({ cube });
  if (!eo.ok) throw new Error(`EO failed: ${eo.reason} ${eo.message}`);
  const eoline = solveEoline({ cube: eo.cubeAfter });
  if (!eoline.ok) throw new Error(`EOLine failed: ${eoline.reason} ${eoline.message}`);
  return eoline.cubeAfter;
}

function expectSuccess(result: F2LStageResult) {
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(`Expected F2L success, got ${result.reason}: ${result.message}`);
  return result;
}

function expectFailure(result: F2LStageResult, reason: string) {
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error('Expected F2L failure, got success');
  expect(result.stage).toBe('f2l');
  expect(result.reason).toBe(reason);
  expect(result.message.length).toBeGreaterThan(0);
  expect('algorithm' in result).toBe(false);
  expect('moves' in result).toBe(false);
  expect('cubeAfter' in result).toBe(false);
  return result;
}

function expectValidF2L(cube: CubieCube, result: F2LStageResult) {
  const success = expectSuccess(result);
  expect(success.algorithm).toEqual({
    stage: 'f2l',
    moves: success.moves,
    startIndex: 0,
    endIndex: success.moves.length,
  });
  expect(success.moves.length).toBeLessThanOrEqual(DEFAULT_SEARCH_LIMITS.maxDepth);

  let working = cloneCubieCube(cube);
  for (const [index, move] of success.moves.entries()) {
    expect(ALLOWED, `move ${index + 1}`).toContain(move.symbol);
    expect(FORBIDDEN, `move ${index + 1}`).not.toContain(move.symbol);
    expect([1, 2, 3]).toContain(move.amount);
    working = applyMoves(working, [move]);
    expect(isEoSolved(working), `EO after move ${index + 1}`).toBe(true);
    expect(isEolineSolved(working), `EOLine after move ${index + 1}`).toBe(true);
    expect(independentEoFromCube(working).allOriented).toBe(true);
    expect(independentEoMismatches(working)).toEqual([]);
    expect(independentF2LFromCube(working).lineSolved).toBe(true);
  }
  expect(cubieCubeEquals(working, success.cubeAfter)).toBe(true);
  expect(working).toEqual(success.cubeAfter);
  expect(isEoSolved(success.cubeAfter)).toBe(true);
  expect(isEolineSolved(success.cubeAfter)).toBe(true);
  expect(isF2LSolved(success.cubeAfter)).toBe(true);

  const independent = independentF2LFromCube(success.cubeAfter);
  expect(independent.solved).toBe(true);
  expect(independent.allPairsSolved).toBe(true);
  expect(independent.pairs.map((pair) => pair.name)).toEqual(['FR', 'FL', 'BL', 'BR']);
  expect(independent.pairs.every((pair) => pair.solved)).toBe(true);
  expect(independent.corners.DFR.solved).toBe(true);
  expect(independent.corners.DLF.solved).toBe(true);
  expect(independent.corners.DBL.solved).toBe(true);
  expect(independent.corners.DRB.solved).toBe(true);
  for (const edge of ['FR', 'FL', 'BL', 'BR'] as const) {
    expect(independent.edges[edge].solved, edge).toBe(true);
  }
  expect(independent.df.solved).toBe(true);
  expect(independent.db.solved).toBe(true);

  expect(applyMoves(success.cubeAfter, invertAlgorithm(success.moves))).toEqual(cube);
  expect(applyMoves(cube, [...success.moves, ...invertAlgorithm(success.moves)])).toEqual(cube);
  return success;
}

describe('F2L goal, cubie indices and exact block tables', () => {
  it('confirms the required pair indices and fixed EOLine convention', () => {
    expect(F2L_CORNER_INDICES).toEqual([4, 5, 6, 7]);
    expect(F2L_EDGE_INDICES).toEqual([8, 9, 10, 11]);
    expect(F2L_PAIRS).toEqual([
      { name: 'FR', cornerName: 'DFR', cornerIndex: 4, edgeName: 'FR', edgeIndex: 8 },
      { name: 'FL', cornerName: 'DLF', cornerIndex: 5, edgeName: 'FL', edgeIndex: 9 },
      { name: 'BL', cornerName: 'DBL', cornerIndex: 6, edgeName: 'BL', edgeIndex: 10 },
      { name: 'BR', cornerName: 'DRB', cornerIndex: 7, edgeName: 'BR', edgeIndex: 11 },
    ]);
    expect(SOLVED.ep[5]).toBe(5);
    expect(SOLVED.ep[7]).toBe(7);
    expect(isF2LSolved(SOLVED)).toBe(true);
  });

  it('uses exact, fully reachable block pattern coordinates with documented diameters', () => {
    expect(F2L_MOVE_ORDER.map((move) => formatAlgorithm([move]))).toEqual([
      'R', 'R2', "R'", 'L', 'L2', "L'", 'U', 'U2', "U'",
    ]);
    expect(F2L_MOVE_SYMBOLS).toEqual(['R', 'L', 'U']);
    const tables = getF2LPatternDatabaseSummary();
    expect(tables.leftBlock).toEqual({ states: 362_880, reachable: 362_880, diameter: 13, moves: 9 });
    expect(tables.rightBlock).toEqual({ states: 362_880, reachable: 362_880, diameter: 13, moves: 9 });
    expect(tables.rightBlockRU).toEqual({ states: 56_700, reachable: 56_700, diameter: 14, moves: 6 });
    expect(tables.leftBlockLU).toEqual({ states: 56_700, reachable: 56_700, diameter: 14, moves: 6 });
  });
});

describe('F2L search: solved, individual pairs and coordinated insertion', () => {
  it('proves each allowed R/L/U turn amount preserves EO and EOLine independently', () => {
    const eoAndLine = f2lAfterEoline("R U R' U' F2 L D R2 U' F");
    expect(isEolineSolved(eoAndLine)).toBe(true);
    for (const move of F2L_MOVE_ORDER) {
      const after = applyMoves(eoAndLine, [move]);
      expect(isEoSolved(after), formatAlgorithm([move])).toBe(true);
      expect(isEolineSolved(after), formatAlgorithm([move])).toBe(true);
      expect(independentEoFromCube(after).allOriented).toBe(true);
      expect(independentEolineFromCube(after).solved).toBe(true);
    }
  });

  it('returns an empty verified result for an already-solved F2L input', () => {
    const result = expectValidF2L(SOLVED, solveF2L({ cube: SOLVED }));
    expect(result.moves).toEqual([]);
    expect(result.stats).toEqual({
      expandedNodes: 0,
      transitionChecks: 0,
      visitedStates: 1,
      maxDepthReached: 0,
      frontierSize: 0,
    });
  });

  it('solves each individual FR, FL, BL and BR pair displacement', () => {
    const cases = [
      { pair: 'FR', input: "R U R'", scramble: 'FR extraction and insertion' },
      { pair: 'FL', input: "L' U' L", scramble: 'FL extraction and insertion' },
      { pair: 'BL', input: "L U L'", scramble: 'BL extraction and insertion' },
      { pair: 'BR', input: "R' U' R", scramble: 'BR extraction and insertion' },
    ] as const;
    for (const testCase of cases) {
      const cube = sequence(testCase.input);
      expect(isF2LSolved(cube), testCase.pair).toBe(false);
      expectValidF2L(cube, solveF2L({ cube }));
    }
  });

  it('solves multiple unsolved pairs and coordinated pair insertions', () => {
    const cases = [
      "R U R' L' U' L",
      "R U2 R' L' U L",
      "R U R' U' L' U' L",
      "R U L U' R' U L'",
      "R2 U2 L2 U R2 U2 L2",
    ];
    for (const notation of cases) {
      const cube = sequence(notation);
      expect(isF2LSolved(cube), notation).toBe(false);
      expectValidF2L(cube, solveF2L({ cube }));
    }
  });

  it('solves multiple valid EO+EOLine starting states and seeded scramble pipelines', () => {
    for (const notation of ['F', 'F B', "R U R' U' F2 L D R2 U' F"]) {
      const cube = f2lAfterEoline(notation);
      expect(isEolineSolved(cube)).toBe(true);
      expectValidF2L(cube, solveF2L({ cube }));
    }
    for (let seed = 1; seed <= 20; seed++) {
      const scrambled = applyMoves(
        SOLVED,
        generateScramble(20, createSeededRandom(seed)),
      );
      expect(checkCubieLegality(scrambled).valid, `seed ${seed}`).toBe(true);
      const eo = solveEo({ cube: scrambled });
      expect(eo.ok, `EO seed ${seed}`).toBe(true);
      if (!eo.ok) continue;
      const eoline = solveEoline({ cube: eo.cubeAfter });
      expect(eoline.ok, `EOLine seed ${seed}`).toBe(true);
      if (!eoline.ok) continue;
      expectValidF2L(eoline.cubeAfter, solveF2L({ cube: eoline.cubeAfter }));
      const f2l = solveF2L({ cube: eoline.cubeAfter });
      expect(f2l.ok, `F2L seed ${seed}`).toBe(true);
      if (!f2l.ok) continue;
      const replay = applyMoves(scrambled, [...eo.moves, ...eoline.moves, ...f2l.moves]);
      expect(replay).toEqual(f2l.cubeAfter);
      expect(isF2LSolved(replay)).toBe(true);
    }
  });
});

describe('F2L validation, limits and events', () => {
  it('rejects invalid, non-EO and non-EOLine input before emitting progress', () => {
    const events: SolverProgressEvent[] = [];
    expectFailure(
      solveF2L({ cube: SOLVED, limits: { maxDepth: -1 }, onProgress: (event) => events.push(event) }),
      'INVALID_LIMITS',
    );

    const illegal = cloneCubieCube(SOLVED);
    illegal.eo[0] = 1;
    expectFailure(solveF2L({ cube: illegal, onProgress: (event) => events.push(event) }), 'INVALID_STATE');

    const nonEo = sequence('F');
    expectFailure(solveF2L({ cube: nonEo, onProgress: (event) => events.push(event) }), 'EO_NOT_SOLVED');

    const nonLine = sequence('D');
    expect(isEoSolved(nonLine)).toBe(true);
    expectFailure(solveF2L({ cube: nonLine, onProgress: (event) => events.push(event) }), 'EOLINE_NOT_SOLVED');
    expect(events).toEqual([]);
  });

  it('fails explicitly at depth and node limits and succeeds at sufficient limits', () => {
    const cube = f2lAfterEoline('F');
    const depthFailure = expectFailure(
      solveF2L({ cube, limits: { maxDepth: 0 } }),
      'DEPTH_LIMIT',
    );
    expect(depthFailure.stats.expandedNodes).toBe(0);

    const nodeFailure = expectFailure(
      solveF2L({ cube, limits: { maxExpandedNodes: 1 } }),
      'NODE_LIMIT',
    );
    expect(nodeFailure.stats.expandedNodes).toBe(1);
    expect(nodeFailure.stats.expandedNodes).toBeLessThanOrEqual(1);

    const exact = expectSuccess(solveF2L({ cube, limits: { maxDepth: 30, maxExpandedNodes: 50_000 } }));
    expect(isF2LSolved(exact.cubeAfter)).toBe(true);
  });

  it('emits deterministic start, progress and completion events without claiming cancellation support', () => {
    const cube = f2lAfterEoline('F');
    const eventsA: SolverProgressEvent[] = [];
    const eventsB: SolverProgressEvent[] = [];
    const resultA = solveF2L({ cube, onProgress: (event) => eventsA.push(event) });
    const resultB = solveF2L({ cube, onProgress: (event) => eventsB.push(event) });
    expect(resultB).toEqual(resultA);
    expect(eventsB).toEqual(eventsA);
    expect(eventsA[0]).toMatchObject({
      type: 'stage-started',
      stage: 'f2l',
      limits: DEFAULT_SEARCH_LIMITS,
    });
    expect(eventsA.some((event) => event.type === 'search-progress' && event.stage === 'f2l')).toBe(true);
    expect(eventsA.at(-1)).toMatchObject({ type: 'stage-completed', stage: 'f2l' });
  });
});
