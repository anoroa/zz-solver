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
  EO_MOVE_ORDER,
  EO_PHASE_MOVE_SYMBOLS,
  ZERO_SEARCH_STATS,
  ZZ_EO_PRESERVING_MOVE_SYMBOLS,
  eoMaskOf,
  isEoSolved,
  solveEo,
} from '../../src/solver';
import type { EoStageResult, SearchLimits, SolverProgressEvent } from '../../src/solver';
import { createSeededRandom } from '../../src/utils/random';
import {
  M_SLICE_PRIMARY_SLOTS,
  independentEoFromCube,
  independentEoMismatches,
} from './helpers';

const SOLVED = createSolvedCube();

function sequence(notation: string): CubieCube {
  return applyMoves(createSolvedCube(), parseAlgorithm(notation));
}

function seededScramble(seed: number, length = 20): Move[] {
  return generateScramble(length, createSeededRandom(seed));
}

function bitCount(value: number): number {
  let count = 0;
  for (let i = 0; i < 12; i++) count += (value >> i) & 1;
  return count;
}

function expectOk(result: EoStageResult) {
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(`Expected EO success, got ${result.reason}: ${result.message}`);
  return result;
}

function expectFailure(result: EoStageResult, reason: string) {
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error('Expected EO failure, got success');
  expect(result.stage).toBe('eo');
  expect(result.reason).toBe(reason);
  expect(result.message.length).toBeGreaterThan(0);
  expect('cubeAfter' in result).toBe(false);
  expect('algorithm' in result).toBe(false);
  return result;
}

function expectEoAgreement(cube: CubieCube): void {
  expect(independentEoMismatches(cube)).toEqual([]);
  const report = independentEoFromCube(cube);
  expect(report.allOriented).toBe(isEoSolved(cube));
  expect(report.orientedCount).toBe(12 - bitCount(eoMaskOf(cube)));
  expect(report.flippedPrimarySlots).toHaveLength(bitCount(eoMaskOf(cube)));
}

function expectSuccessfulEoResult(cube: CubieCube, result: EoStageResult): void {
  const ok = expectOk(result);
  expect(ok.stage).toBe('eo');
  expect(ok.algorithm.stage).toBe('eo');
  expect(ok.algorithm.startIndex).toBe(0);
  expect(ok.algorithm.endIndex).toBe(ok.moves.length);
  expect(ok.algorithm.moves).toEqual(ok.moves);

  for (const move of ok.moves) {
    expect(EO_PHASE_MOVE_SYMBOLS).toContain(move.symbol);
    expect(['M', 'E', 'S', 'x', 'y', 'z']).not.toContain(move.symbol);
  }

  const replayed = applyMoves(cloneCubieCube(cube), ok.moves);
  expect(replayed).toEqual(ok.cubeAfter);
  expect(isEoSolved(ok.cubeAfter)).toBe(true);
  expect(eoMaskOf(ok.cubeAfter)).toBe(0);
  expect(independentEoFromCube(ok.cubeAfter).allOriented).toBe(true);
  expect(independentEoMismatches(ok.cubeAfter)).toEqual([]);
  expect(applyMoves(ok.cubeAfter, invertAlgorithm(ok.moves))).toEqual(cube);
}

describe('ZZ edge orientation convention', () => {
  it('agrees with the independent facelet-colour checker across varied states', () => {
    const sequences = [
      '',
      'U',
      "R'",
      'F',
      "B'",
      'F2',
      'B2',
      'M',
      "M'",
      'M2',
      'E',
      "E'",
      'E2',
      'S',
      "S'",
      'S2',
      'x',
      "x'",
      'y',
      "y'",
      'z',
      "z'",
      "R U R' U'",
      'F B',
      "R U R' U' F2 L D R2 U' F",
      "L' D2 F U' B R2 M E' S x y'",
    ];

    for (const notation of sequences) {
      expectEoAgreement(sequence(notation));
    }

    // Seeded random legal face-turn scrambles.
    for (let seed = 1; seed <= 30; seed++) {
      const cube = applyMoves(SOLVED, seededScramble(seed));
      expectEoAgreement(cube);
      expect(checkCubieLegality(cube).valid).toBe(true);
    }
  });

  it('starts with all edges oriented on the solved cube', () => {
    expect(isEoSolved(SOLVED)).toBe(true);
    expect(eoMaskOf(SOLVED)).toBe(0);
    const report = independentEoFromCube(SOLVED);
    expect(report.allOriented).toBe(true);
    expect(report.orientedCount).toBe(12);
    expect(report.flippedPrimarySlots).toEqual([]);
  });

  it('U, D, R and L preserve EO while F and B quarter turns flip exactly their four edges', () => {
    const preserveMoves: MoveSymbol[] = ['U', 'D', 'R', 'L'];
    for (const symbol of preserveMoves) {
      for (const amount of [1, 2, 3] as const) {
        const notation = `${symbol}${amount === 1 ? '' : amount === 2 ? '2' : "'"}`;
        const cube = sequence(notation);
        expect(isEoSolved(cube), notation).toBe(true);
        expect(independentEoFromCube(cube).allOriented, notation).toBe(true);
        expectEoAgreement(cube);
      }
    }

    const fCube = sequence('F');
    expect(independentEoFromCube(fCube).flippedPrimarySlots).toEqual(['D2', 'F4', 'F6', 'U8']);
    expect(isEoSolved(fCube)).toBe(false);
    // UF, DF, FR, FL = edge indices 1, 5, 8, 9.
    expect(eoMaskOf(fCube)).toBe((1 << 1) | (1 << 5) | (1 << 8) | (1 << 9));
    expectEoAgreement(fCube);
    expect(isEoSolved(sequence("F'"))).toBe(false);
    expect(independentEoFromCube(sequence("F'")).flippedPrimarySlots).toEqual([
      'D2',
      'F4',
      'F6',
      'U8',
    ]);
    expect(isEoSolved(sequence('F2'))).toBe(true);

    const bCube = sequence('B');
    expect(independentEoFromCube(bCube).flippedPrimarySlots).toEqual(['B4', 'B6', 'D8', 'U2']);
    // UB, DB, BL, BR = edge indices 3, 7, 10, 11.
    expect(eoMaskOf(bCube)).toBe((1 << 3) | (1 << 7) | (1 << 10) | (1 << 11));
    expectEoAgreement(bCube);
    expect(isEoSolved(sequence("B'"))).toBe(false);
    expect(independentEoFromCube(sequence("B'")).flippedPrimarySlots).toEqual([
      'B4',
      'B6',
      'D8',
      'U2',
    ]);
    expect(isEoSolved(sequence('B2'))).toBe(true);

    // Any sequence made only of U, D, R, L keeps every edge oriented.
    for (let seed = 1; seed <= 10; seed++) {
      const rng = createSeededRandom(seed * 977);
      const moves: Move[] = [];
      for (let i = 0; i < 25; i++) {
        const symbol = ZZ_EO_PRESERVING_MOVE_SYMBOLS[Math.floor(rng() * 4)];
        const amount = (1 + Math.floor(rng() * 3)) as 1 | 2 | 3;
        moves.push({ symbol, amount });
      }
      const cube = applyMoves(SOLVED, moves);
      expect(isEoSolved(cube), `seed ${seed}`).toBe(true);
      expect(independentEoFromCube(cube).allOriented, `seed ${seed}`).toBe(true);
      expectEoAgreement(cube);
    }
  });

  it("relates EO to the ZZ M-slice: M/M' flip the four M-slice edges and M2 preserves EO", () => {
    // The M-slice edges are UF, UB, DF, DB; DF and DB are the EOLine line edges.
    expect(M_SLICE_PRIMARY_SLOTS).toEqual(['D2', 'D8', 'U2', 'U8']);

    for (const notation of ['M', "M'"]) {
      const cube = sequence(notation);
      expect(isEoSolved(cube), notation).toBe(false);
      // UF, UB, DF, DB = edge indices 1, 3, 5, 7.
      expect(eoMaskOf(cube), notation).toBe((1 << 1) | (1 << 3) | (1 << 5) | (1 << 7));
      const report = independentEoFromCube(cube);
      expect(report.flippedPrimarySlots, notation).toEqual(M_SLICE_PRIMARY_SLOTS);
      expectEoAgreement(cube);
    }

    // A half slice turn visits the same four edges twice, so net EO is unchanged.
    for (const notation of ['M2', 'E2', 'S2']) {
      const cube = sequence(notation);
      expect(isEoSolved(cube), notation).toBe(true);
      expect(independentEoFromCube(cube).allOriented, notation).toBe(true);
      expectEoAgreement(cube);
    }

    // E and S quarter turns flip their own four slice edges.
    expect(independentEoFromCube(sequence('E')).flippedPrimarySlots).toEqual([
      'B4',
      'B6',
      'F4',
      'F6',
    ]);
    expect(independentEoFromCube(sequence('S')).flippedPrimarySlots).toEqual([
      'D4',
      'D6',
      'U4',
      'U6',
    ]);
    expectEoAgreement(sequence('E'));
    expectEoAgreement(sequence('S'));
  });
});

describe('EO phase search', () => {
  it('exposes a deterministic 18-move face-turn order with no slices or rotations', () => {
    expect(EO_MOVE_ORDER).toHaveLength(18);
    expect(new Set(EO_MOVE_ORDER.map((m) => `${m.symbol}${m.amount}`)).size).toBe(18);
    for (const move of EO_MOVE_ORDER) {
      expect(EO_PHASE_MOVE_SYMBOLS).toContain(move.symbol);
      expect([1, 2, 3]).toContain(move.amount);
      expect(['M', 'E', 'S', 'x', 'y', 'z']).not.toContain(move.symbol);
    }
    expect(EO_MOVE_ORDER.slice(0, 6).map((m) => formatAlgorithm([m]))).toEqual([
      'U',
      'U2',
      "U'",
      'R',
      'R2',
      "R'",
    ]);
  });

  it('solves the solved cube with an empty EO algorithm and no search nodes', () => {
    const events: SolverProgressEvent[] = [];
    const result = expectOk(solveEo({ cube: SOLVED, onProgress: (event) => events.push(event) }));

    expect(result.stage).toBe('eo');
    expect(result.moves).toEqual([]);
    expect(result.algorithm).toEqual({
      stage: 'eo',
      moves: [],
      startIndex: 0,
      endIndex: 0,
    });
    expect(cubieCubeEquals(result.cubeAfter, SOLVED)).toBe(true);
    expect(result.stats).toEqual({
      expandedNodes: 0,
      transitionChecks: 0,
      visitedStates: 1,
      maxDepthReached: 0,
      frontierSize: 0,
    });
    expect(events).toEqual([
      { type: 'stage-started', stage: 'eo', limits: DEFAULT_SEARCH_LIMITS },
      { type: 'stage-completed', stage: 'eo', moves: [], stats: result.stats },
    ]);
  });

  it('solves known single-face EO cases in one move and F B in two', () => {
    const cases: Array<{ notation: string; expected: string }> = [
      { notation: 'F', expected: 'F' },
      { notation: 'B', expected: 'B' },
      { notation: 'F B', expected: 'F B' },
      // EO only cares about orientation: F' has the same flip mask as F.
      { notation: "F' B'", expected: 'F B' },
      { notation: 'F F', expected: '' },
    ];

    for (const { notation, expected } of cases) {
      const cube = sequence(notation);
      const result = expectOk(solveEo({ cube }));
      expect(formatAlgorithm(result.moves), notation).toBe(expected);
      expect(result.moves).toEqual(parseAlgorithm(expected));
      expectSuccessfulEoResult(cube, result);
      expect(result.stats.maxDepthReached).toBe(result.moves.length);
    }
  });

  it('pins a deterministic reference result for seeded 20-move scramble 1', () => {
    const cube = applyMoves(SOLVED, seededScramble(1, 20));
    expect(eoMaskOf(cube)).toBe(1475);

    const result = expectOk(solveEo({ cube }));
    expect(formatAlgorithm(result.moves)).toBe("U L F' U R2 B");
    expect(result.algorithm.startIndex).toBe(0);
    expect(result.algorithm.endIndex).toBe(6);
    expect(result.stats).toEqual({
      expandedNodes: 1969,
      transitionChecks: 35440,
      visitedStates: 2047,
      maxDepthReached: 6,
      frontierSize: 77,
    });
    expectSuccessfulEoResult(cube, result);

    // Same input again produces exactly the same algorithm and state.
    expect(expectOk(solveEo({ cube }))).toEqual(result);
  });

  it('solves 20-move random legal scrambles, replays them exactly, and keeps EO under R/L/U/D', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const scramble = seededScramble(seed, 20);
      const cube = applyMoves(SOLVED, scramble);
      expect(checkCubieLegality(cube).valid, `scramble seed ${seed}`).toBe(true);

      const before = cloneCubieCube(cube);
      const result = expectOk(solveEo({ cube }));

      // Input is untouched.
      expect(cube).toEqual(before);

      // Result shape and stage boundaries.
      expect(result.algorithm.stage).toBe('eo');
      expect(result.algorithm.startIndex).toBe(0);
      expect(result.algorithm.endIndex).toBe(result.moves.length);
      expect(result.algorithm.moves).toEqual(result.moves);
      expect(result.moves.length).toBeGreaterThan(0);
      expect(result.moves.length).toBeLessThanOrEqual(DEFAULT_SEARCH_LIMITS.maxDepth);

      // Applying the returned algorithm reproduces the claimed state exactly,
      // solves EO for both checkers, and its inverse restores the start state.
      expectSuccessfulEoResult(cube, result);
      expect(result.stats.maxDepthReached).toBe(result.moves.length);

      // Determinism across repeated calls.
      const again = expectOk(solveEo({ cube }));
      expect(again.moves).toEqual(result.moves);
      expect(again.cubeAfter).toEqual(result.cubeAfter);
      expect(again.stats).toEqual(result.stats);

      // Once EO is solved, arbitrary R/L/U/D sequences preserve it.
      const rng = createSeededRandom(seed * 104729 + 7);
      const preserveMoves: Move[] = [];
      for (let i = 0; i < 20; i++) {
        const symbol = ZZ_EO_PRESERVING_MOVE_SYMBOLS[Math.floor(rng() * 4)];
        const amount = (1 + Math.floor(rng() * 3)) as 1 | 2 | 3;
        preserveMoves.push({ symbol, amount });
      }
      const preserved = applyMoves(result.cubeAfter, preserveMoves);
      expect(isEoSolved(preserved), `seed ${seed} preservation`).toBe(true);
      expect(independentEoFromCube(preserved).allOriented, `seed ${seed} preservation`).toBe(true);
    }
  });

  it('emits deterministic, monotonic progress events ending in stage-completed', () => {
    const cube = sequence("R U F' L2 D B2 R' U' L F D2");
    const eventsA: SolverProgressEvent[] = [];
    const eventsB: SolverProgressEvent[] = [];
    const resultA = expectOk(solveEo({ cube, onProgress: (e) => eventsA.push(e) }));
    const resultB = expectOk(solveEo({ cube, onProgress: (e) => eventsB.push(e) }));

    expect(eventsB).toEqual(eventsA);
    expect(resultB).toEqual(resultA);
    expect(eventsA.length).toBeGreaterThanOrEqual(3);
    expect(eventsA[0]).toEqual({
      type: 'stage-started',
      stage: 'eo',
      limits: DEFAULT_SEARCH_LIMITS,
    });
    expect(eventsA[eventsA.length - 1]).toEqual({
      type: 'stage-completed',
      stage: 'eo',
      moves: resultA.moves,
      stats: resultA.stats,
    });

    let previousExpanded = -1;
    let previousVisited = -1;
    for (const event of eventsA.slice(1, -1)) {
      expect(event.type).toBe('search-progress');
      if (event.type !== 'search-progress') continue;
      expect(event.stage).toBe('eo');
      expect(event.stats.expandedNodes).toBeGreaterThan(previousExpanded);
      expect(event.stats.visitedStates).toBeGreaterThan(previousVisited);
      expect(event.stats.maxDepthReached).toBeGreaterThanOrEqual(1);
      previousExpanded = event.stats.expandedNodes;
      previousVisited = event.stats.visitedStates;
    }

    expect(resultA.stats.expandedNodes).toBeLessThanOrEqual(DEFAULT_SEARCH_LIMITS.maxExpandedNodes);
    expect(resultA.stats.visitedStates).toBeGreaterThan(0);
    expect(resultA.stats.maxDepthReached).toBe(resultA.moves.length);
    expect(resultA.stats.transitionChecks).toBeLessThanOrEqual(resultA.stats.expandedNodes * 18);
    expect(resultA.stats.transitionChecks).toBeGreaterThanOrEqual(
      Math.max(0, resultA.stats.expandedNodes - 1) * 18,
    );
  });

  it('merges partial limits with defaults and leaves the limits object untouched', () => {
    const cube = sequence('F');
    const limits = { maxDepth: 2 } as const;
    const events: SolverProgressEvent[] = [];
    const result = expectOk(solveEo({ cube, limits, onProgress: (e) => events.push(e) }));
    expect(formatAlgorithm(result.moves)).toBe('F');
    expect(events[0]).toEqual({
      type: 'stage-started',
      stage: 'eo',
      limits: { maxDepth: 2, maxExpandedNodes: DEFAULT_SEARCH_LIMITS.maxExpandedNodes },
    });
    expect(limits).toEqual({ maxDepth: 2 });

    const nodeEvents: SolverProgressEvent[] = [];
    const result2 = expectOk(
      solveEo({ cube, limits: { maxExpandedNodes: 5 }, onProgress: (e) => nodeEvents.push(e) }),
    );
    expect(result2.moves).toEqual(result.moves);
    expect(nodeEvents[0]).toEqual({
      type: 'stage-started',
      stage: 'eo',
      limits: { maxDepth: DEFAULT_SEARCH_LIMITS.maxDepth, maxExpandedNodes: 5 },
    });
  });

  it('rejects invalid limits explicitly without searching or emitting events', () => {
    const cube = sequence('F');
    const invalidLimits: Array<Partial<SearchLimits>> = [
      { maxDepth: -1 },
      { maxDepth: 1.5 },
      { maxDepth: Number.NaN },
      { maxDepth: Number.POSITIVE_INFINITY },
      { maxExpandedNodes: 0 },
      { maxExpandedNodes: -3 },
      { maxExpandedNodes: 2.5 },
      { maxExpandedNodes: Number.NaN },
      { maxDepth: -2, maxExpandedNodes: 100 },
    ];

    for (const limits of invalidLimits) {
      const events: SolverProgressEvent[] = [];
      const result = expectFailure(
        solveEo({ cube, limits, onProgress: (event) => events.push(event) }),
        'INVALID_LIMITS',
      );
      expect(result.stats).toEqual(ZERO_SEARCH_STATS);
      expect(events).toEqual([]);
    }
  });

  it('rejects illegal cube states explicitly with INVALID_STATE, including unsolvable odd flip parity', () => {
    const singleFlip = cloneCubieCube(SOLVED);
    singleFlip.eo[0] = 1;
    expect(checkCubieLegality(singleFlip).valid).toBe(false);

    const events: SolverProgressEvent[] = [];
    const flipResult = expectFailure(
      solveEo({ cube: singleFlip, onProgress: (event) => events.push(event) }),
      'INVALID_STATE',
    );
    expect(flipResult.message).toContain('Edge orientation sum is not even');
    expect(flipResult.stats).toEqual(ZERO_SEARCH_STATS);
    expect(events).toEqual([]);

    // Two swapped corners without a matching edge swap is a parity-illegal state.
    const swappedCorners = cloneCubieCube(SOLVED);
    [swappedCorners.cp[0], swappedCorners.cp[1]] = [swappedCorners.cp[1], swappedCorners.cp[0]];
    expect(checkCubieLegality(swappedCorners).valid).toBe(false);
    const parityResult = expectFailure(solveEo({ cube: swappedCorners }), 'INVALID_STATE');
    expect(parityResult.message).toContain('parities differ');

    // A lone M turn pins the centres, making a parity-illegal fixed-centre
    // state. solveEo rejects it instead of pretending it can orient it.
    for (const notation of ['M', "M'"]) {
      const cube = sequence(notation);
      expect(checkCubieLegality(cube).valid, notation).toBe(false);
      const result = expectFailure(solveEo({ cube }), 'INVALID_STATE');
      expect(result.message, notation).toContain('parities differ');
    }
  });

  it('stops at maxDepth with DEPTH_LIMIT and succeeds exactly at the required depth', () => {
    // Single F scramble needs one move, so maxDepth 0 must fail before expanding.
    const fCube = sequence('F');
    const depthEvents: SolverProgressEvent[] = [];
    const depthFail = expectFailure(
      solveEo({
        cube: fCube,
        limits: { maxDepth: 0 },
        onProgress: (event) => depthEvents.push(event),
      }),
      'DEPTH_LIMIT',
    );
    expect(depthFail.stats).toEqual({
      expandedNodes: 0,
      transitionChecks: 0,
      visitedStates: 1,
      maxDepthReached: 0,
      frontierSize: 1,
    });
    expect(depthEvents[0]).toEqual({
      type: 'stage-started',
      stage: 'eo',
      limits: { maxDepth: 0, maxExpandedNodes: DEFAULT_SEARCH_LIMITS.maxExpandedNodes },
    });
    expect(depthEvents[depthEvents.length - 1]).toEqual({
      type: 'stage-failed',
      stage: 'eo',
      reason: 'DEPTH_LIMIT',
      message: depthFail.message,
      stats: depthFail.stats,
    });

    // A scramble requiring at least two EO moves: L - 1 fails, L succeeds with
    // the same deterministic algorithm as the unlimited search.
    const cube = applyMoves(SOLVED, seededScramble(1, 20));
    const optimal = expectOk(solveEo({ cube }));
    const requiredDepth = optimal.moves.length;
    expect(requiredDepth).toBeGreaterThanOrEqual(2);
    expect(optimal.stats.maxDepthReached).toBe(requiredDepth);

    expectFailure(solveEo({ cube, limits: { maxDepth: requiredDepth - 1 } }), 'DEPTH_LIMIT');

    const exactEvents: SolverProgressEvent[] = [];
    const exact = expectOk(
      solveEo({
        cube,
        limits: { maxDepth: requiredDepth },
        onProgress: (e) => exactEvents.push(e),
      }),
    );
    expect(exact.moves).toEqual(optimal.moves);
    expect(exact.cubeAfter).toEqual(optimal.cubeAfter);
    expect(exact.stats).toEqual(optimal.stats);
    expect(exactEvents[exactEvents.length - 1]).toEqual({
      type: 'stage-completed',
      stage: 'eo',
      moves: exact.moves,
      stats: exact.stats,
    });
  });

  it('stops at maxExpandedNodes with NODE_LIMIT and succeeds exactly at the required node budget', () => {
    // F needs a single move, which is found while expanding the start node.
    const fCube = sequence('F');
    const oneNode = expectOk(solveEo({ cube: fCube, limits: { maxExpandedNodes: 1 } }));
    expect(formatAlgorithm(oneNode.moves)).toBe('F');
    expect(oneNode.stats.expandedNodes).toBe(1);

    // A scramble needing more than one expansion: root-only budget must fail.
    const cube = applyMoves(SOLVED, seededScramble(1, 20));
    const unlimited = expectOk(solveEo({ cube }));
    expect(unlimited.stats.expandedNodes).toBeGreaterThan(1);

    const nodeEvents: SolverProgressEvent[] = [];
    const nodeFail = expectFailure(
      solveEo({
        cube,
        limits: { maxExpandedNodes: 1 },
        onProgress: (event) => nodeEvents.push(event),
      }),
      'NODE_LIMIT',
    );
    expect(nodeFail.stats.expandedNodes).toBe(1);
    expect(nodeFail.stats.maxDepthReached).toBe(1);
    expect(nodeFail.message).toContain('1');
    expect(nodeEvents[0].type).toBe('stage-started');
    expect(nodeEvents[nodeEvents.length - 1]).toEqual({
      type: 'stage-failed',
      stage: 'eo',
      reason: 'NODE_LIMIT',
      message: nodeFail.message,
      stats: nodeFail.stats,
    });

    // Exact expansion budget succeeds, one fewer fails.
    const exact = expectOk(
      solveEo({ cube, limits: { maxExpandedNodes: unlimited.stats.expandedNodes } }),
    );
    expect(exact.moves).toEqual(unlimited.moves);
    expect(exact.cubeAfter).toEqual(unlimited.cubeAfter);
    expect(exact.stats).toEqual(unlimited.stats);

    expectFailure(
      solveEo({ cube, limits: { maxExpandedNodes: unlimited.stats.expandedNodes - 1 } }),
      'NODE_LIMIT',
    );
  });

  it('solves legal slice-containing scrambles with face turns only', () => {
    const cases = [
      "M U M'",
      "M' U M",
      "M' U M' U M' U2 M U M U M U2",
      'M2 F',
      'E2 R F',
    ];
    for (const notation of cases) {
      const cube = sequence(notation);
      expect(checkCubieLegality(cube).valid, notation).toBe(true);
      const result = expectOk(solveEo({ cube }));
      expectSuccessfulEoResult(cube, result);
    }
  });

  it('solves every one of the 2048 reachable EO states within the default limits (diameter 7)', () => {
    let solvedCount = 0;
    let maxLength = 0;

    for (let mask = 0; mask < 1 << 12; mask++) {
      if (bitCount(mask) % 2 !== 0) continue;

      const cube: CubieCube = {
        cp: [0, 1, 2, 3, 4, 5, 6, 7],
        co: [0, 0, 0, 0, 0, 0, 0, 0],
        ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
        eo: Array.from({ length: 12 }, (_, i) => ((mask >> i) & 1) as 0 | 1),
      };
      expect(checkCubieLegality(cube).valid, `mask ${mask}`).toBe(true);

      const result = expectOk(solveEo({ cube }));
      expect(result.moves.length, `mask ${mask}`).toBeLessThanOrEqual(
        DEFAULT_SEARCH_LIMITS.maxDepth,
      );
      expect(eoMaskOf(result.cubeAfter), `mask ${mask}`).toBe(0);
      expect(applyMoves(cloneCubieCube(cube), result.moves), `mask ${mask}`).toEqual(
        result.cubeAfter,
      );
      expect(independentEoMismatches(result.cubeAfter), `mask ${mask}`).toEqual([]);
      expect(independentEoFromCube(result.cubeAfter).allOriented, `mask ${mask}`).toBe(true);
      expect(result.stats.expandedNodes, `mask ${mask}`).toBeLessThanOrEqual(
        DEFAULT_SEARCH_LIMITS.maxExpandedNodes,
      );

      solvedCount++;
      maxLength = Math.max(maxLength, result.moves.length);
    }

    expect(solvedCount).toBe(2048);
    expect(maxLength).toBe(7);
  });
});
