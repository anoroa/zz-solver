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
  permutationParity,
} from '../../src/cube';
import type { CubieCube, Move, MoveSymbol } from '../../src/cube';
import {
  DEFAULT_SEARCH_LIMITS,
  DF_EDGE_INDEX,
  DB_EDGE_INDEX,
  EOLINE_COORDINATE_STATE_COUNT,
  EOLINE_GOAL_COORDINATE,
  EOLINE_MOVE_ORDER,
  STAGE_INFO,
  ZERO_SEARCH_STATS,
  ZZ_EO_PRESERVING_MOVE_SYMBOLS,
  eoMaskOf,
  eolineCoordinateOf,
  isEolineSolved,
  isEoSolved,
  solveEo,
  solveEoline,
} from '../../src/solver';
import type { EolineStageResult, SearchLimits, SolverProgressEvent } from '../../src/solver';
import { createSeededRandom } from '../../src/utils/random';
import {
  independentEoFromCube,
  independentEoMismatches,
  independentEolineFromCube,
} from './helpers';

const SOLVED = createSolvedCube();
const ALLOWED_SYMBOLS: readonly MoveSymbol[] = ['R', 'L', 'U', 'D'];
const FORBIDDEN_SYMBOLS: readonly MoveSymbol[] = ['F', 'B', 'M', 'E', 'S', 'x', 'y', 'z'];

function sequence(notation: string): CubieCube {
  return applyMoves(createSolvedCube(), parseAlgorithm(notation));
}

function seededScramble(seed: number, length = 20): Move[] {
  return generateScramble(length, createSeededRandom(seed));
}

function solvedEoAfterScramble(seed: number): CubieCube {
  const cube = applyMoves(SOLVED, seededScramble(seed));
  const eo = solveEo({ cube });
  if (!eo.ok) throw new Error(`EO failed for seed ${seed}: ${eo.reason} ${eo.message}`);
  return eo.cubeAfter;
}

function expectOk(result: EolineStageResult) {
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(`Expected EOLine success, got ${result.reason}: ${result.message}`);
  return result;
}

function expectFailure(result: EolineStageResult, reason: string) {
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error('Expected EOLine failure, got success');
  expect(result.stage).toBe('eoline');
  expect(result.reason).toBe(reason);
  expect(result.message.length).toBeGreaterThan(0);
  expect('algorithm' in result).toBe(false);
  expect('moves' in result).toBe(false);
  expect('cubeAfter' in result).toBe(false);
  return result;
}

function expectEngineAndIndependentEolineAgree(cube: CubieCube, expectedSolved: boolean) {
  const report = independentEolineFromCube(cube);

  // Independent facelet-colour checks agree with their engine counterparts.
  expect(report.solved, 'independent EOLine goal vs engine').toBe(isEolineSolved(cube));
  expect(report.allEdgesOriented, 'independent EO vs engine').toBe(isEoSolved(cube));
  expect(independentEoMismatches(cube)).toEqual([]);
  const engineDfSolved =
    cube.ep[DF_EDGE_INDEX] === DF_EDGE_INDEX && cube.eo[DF_EDGE_INDEX] === 0;
  const engineDbSolved =
    cube.ep[DB_EDGE_INDEX] === DB_EDGE_INDEX && cube.eo[DB_EDGE_INDEX] === 0;
  expect(report.df.solved, 'independent DF vs engine').toBe(engineDfSolved);
  expect(report.db.solved, 'independent DB vs engine').toBe(engineDbSolved);
  expect(report.lineSolved).toBe(report.df.solved && report.db.solved);
  expect(report.solved).toBe(expectedSolved);
  return report;
}

/**
 * Check every guarantee of a successful EOLine result: shape, move
 * restrictions, EO after every single move, replay equality, EOLine goal by
 * both engine and independent facelet checker, inverse, and stats bounds.
 */
function expectValidEolineResult(
  cube: CubieCube,
  result: EolineStageResult,
  options: { maxMoves?: number } = {},
) {
  const ok = expectOk(result);
  expect(ok.stage).toBe('eoline');
  expect(ok.algorithm).toEqual({
    stage: 'eoline',
    moves: ok.moves,
    startIndex: 0,
    endIndex: ok.moves.length,
  });
  expect(ok.algorithm.startIndex).toBe(0);
  expect(ok.algorithm.endIndex).toBe(ok.moves.length);
  expect(ok.moves.length).toBeLessThanOrEqual(options.maxMoves ?? DEFAULT_SEARCH_LIMITS.maxDepth);

  for (const [index, move] of ok.moves.entries()) {
    expect(ALLOWED_SYMBOLS, `move ${index + 1} symbol ${move.symbol}`).toContain(move.symbol);
    expect(FORBIDDEN_SYMBOLS, `move ${index + 1} symbol ${move.symbol}`).not.toContain(move.symbol);
    expect([1, 2, 3], `move ${index + 1} amount`).toContain(move.amount);
  }

  // Replay the algorithm from the input, checking EO after every single move.
  let working = cloneCubieCube(cube);
  for (let index = 0; index < ok.moves.length; index++) {
    working = applyMoves(working, [ok.moves[index]]);
    const prefix = formatAlgorithm(ok.moves.slice(0, index + 1));
    expect(isEoSolved(working), `EO after prefix ${prefix}`).toBe(true);
    expect(eoMaskOf(working), `EO mask after prefix ${prefix}`).toBe(0);
    expect(independentEoFromCube(working).allOriented, `independent EO after prefix ${prefix}`).toBe(
      true,
    );
    expect(independentEoMismatches(working), `EO agreement after prefix ${prefix}`).toEqual([]);
  }

  // Replaying the algorithm produces exactly the claimed state.
  expect(working).toEqual(ok.cubeAfter);
  expect(cubieCubeEquals(working, ok.cubeAfter)).toBe(true);

  // DF and DB pieces are home, all edges oriented, EOLine goal by both checkers.
  expect(ok.cubeAfter.ep[DF_EDGE_INDEX]).toBe(DF_EDGE_INDEX);
  expect(ok.cubeAfter.ep[DB_EDGE_INDEX]).toBe(DB_EDGE_INDEX);
  expect(ok.cubeAfter.eo).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  expect(isEolineSolved(ok.cubeAfter)).toBe(true);
  const report = expectEngineAndIndependentEolineAgree(ok.cubeAfter, true);
  expect(report.df.solved).toBe(true);
  expect(report.db.solved).toBe(true);
  expect(report.df.slotNames).toEqual(['F8', 'D2']);
  expect(report.df.observedColours).toEqual(['F', 'D']);
  expect(report.db.slotNames).toEqual(['D8', 'B8']);
  expect(report.db.observedColours).toEqual(['D', 'B']);

  // The inverse of the stage algorithm restores the exact input state.
  expect(applyMoves(ok.cubeAfter, invertAlgorithm(ok.moves))).toEqual(cube);
  // moves followed by their inverse is the identity on the input.
  expect(applyMoves(cube, [...ok.moves, ...invertAlgorithm(ok.moves)])).toEqual(cube);

  // Stats bounds and consistency.
  expect(ok.stats.maxDepthReached).toBe(ok.moves.length);
  expect(ok.stats.transitionChecks).toBeLessThanOrEqual(ok.stats.expandedNodes * 12);
  if (ok.stats.expandedNodes > 0) {
    expect(ok.stats.transitionChecks).toBeGreaterThan((ok.stats.expandedNodes - 1) * 12);
  }
  expect(ok.stats.visitedStates).toBeLessThanOrEqual(EOLINE_COORDINATE_STATE_COUNT);
  if (ok.moves.length === 0) {
    expect(ok.stats).toEqual({
      expandedNodes: 0,
      transitionChecks: 0,
      visitedStates: 1,
      maxDepthReached: 0,
      frontierSize: 0,
    });
  }

  return ok;
}

describe('EOLine goal and independent checker', () => {
  it('defines the goal as all edges oriented with DF and DB pieces in positions 5 and 7', () => {
    expect(DF_EDGE_INDEX).toBe(5);
    expect(DB_EDGE_INDEX).toBe(7);
    expect(EOLINE_COORDINATE_STATE_COUNT).toBe(132);
    expect(EOLINE_GOAL_COORDINATE).toBe(5 * 12 + 7);
    expect(EOLINE_GOAL_COORDINATE).toBe(67);

    expect(isEolineSolved(SOLVED)).toBe(true);
    expect(eolineCoordinateOf(SOLVED)).toBe(EOLINE_GOAL_COORDINATE);

    // D moves the DF piece to DR (4) and the DB piece to DL (6).
    const d = sequence('D');
    expect(d.ep[5]).toBe(6);
    expect(d.ep[7]).toBe(4);
    expect(eolineCoordinateOf(d)).toBe(4 * 12 + 6);
    expect(isEolineSolved(d)).toBe(false);
    expect(isEoSolved(d)).toBe(true);

    // D2 swaps the line pieces: DB at DF (5), DF at DB (7).
    const d2 = sequence('D2');
    expect(eolineCoordinateOf(d2)).toBe(7 * 12 + 5);
    expect(d2.ep[DF_EDGE_INDEX]).toBe(7);
    expect(d2.ep[DB_EDGE_INDEX]).toBe(5);
    expect(isEolineSolved(d2)).toBe(false);

    // R, L, U and their compositions never move the DF/DB positions.
    for (const notation of ['R', "R'", 'R2', 'L', "L'", 'L2', 'U', "U'", 'U2', "R U R' U'", 'R L U L2 R2']) {
      const cube = sequence(notation);
      expect(isEolineSolved(cube), notation).toBe(true);
      expect(eolineCoordinateOf(cube), notation).toBe(EOLINE_GOAL_COORDINATE);
    }
  });

  it('independent facelet checker reads DF/DB stickers geometrically', () => {
    const solvedReport = independentEolineFromCube(SOLVED);
    expect(solvedReport.solved).toBe(true);
    expect(solvedReport.allEdgesOriented).toBe(true);
    expect(solvedReport.lineSolved).toBe(true);
    expect(solvedReport.df.solved).toBe(true);
    expect(solvedReport.db.solved).toBe(true);
    expect(solvedReport.df.positionKey).toBe('0,-1,1');
    expect(solvedReport.db.positionKey).toBe('0,-1,-1');
    expect(solvedReport.df.slotNames).toEqual(['F8', 'D2']);
    expect(solvedReport.df.expectedColours).toEqual(['F', 'D']);
    expect(solvedReport.df.observedColours).toEqual(['F', 'D']);
    expect(solvedReport.db.slotNames).toEqual(['D8', 'B8']);
    expect(solvedReport.db.expectedColours).toEqual(['D', 'B']);
    expect(solvedReport.db.observedColours).toEqual(['D', 'B']);

    // D moves the line edges out, so neither line slot holds its home piece.
    const d = sequence('D');
    const dReport = expectEngineAndIndependentEolineAgree(d, false);
    expect(dReport.lineSolved).toBe(false);
    expect(dReport.df.solved).toBe(false);
    expect(dReport.db.solved).toBe(false);
    expect(dReport.allEdgesOriented).toBe(true);
    // The D sticker is still on the D face, but the side sticker is wrong.
    expect(dReport.df.observedColours[1]).toBe('D');
    expect(dReport.df.observedColours[0]).not.toBe('F');
    expect(dReport.db.observedColours[0]).toBe('D');
    expect(dReport.db.observedColours[1]).not.toBe('B');

    // D2 swaps DF and DB pieces: D stickers stay on D, side stickers swap.
    const d2Report = expectEngineAndIndependentEolineAgree(sequence('D2'), false);
    expect(d2Report.df.observedColours).toEqual(['B', 'D']);
    expect(d2Report.db.observedColours).toEqual(['D', 'F']);

    // A non-EO cube can still have DF and DB physically solved.
    const flippedElsewhere = cloneCubieCube(SOLVED);
    flippedElsewhere.eo[0] = 1;
    flippedElsewhere.eo[1] = 1;
    expect(checkCubieLegality(flippedElsewhere).valid).toBe(true);
    const flippedReport = expectEngineAndIndependentEolineAgree(flippedElsewhere, false);
    expect(flippedReport.df.solved).toBe(true);
    expect(flippedReport.db.solved).toBe(true);
    expect(flippedReport.lineSolved).toBe(true);
    expect(flippedReport.allEdgesOriented).toBe(false);
    // eo[0] and eo[1] are the UR and UF edges; their primary U-face slots are
    // U6 and U8.
    expect(flippedReport.eo.flippedPrimarySlots).toEqual(['U6', 'U8']);
    expect(isEolineSolved(flippedElsewhere)).toBe(false);
  });

  it('independent checker and engine agree across varied legal states', () => {
    const sequences = [
      '',
      'U',
      "R'",
      'L2',
      'D',
      "D'",
      'D2',
      "D R D'",
      "D L D'",
      'R L U D',
      "R U R' U'",
      'F',
      "B'",
      'F2',
      'M2',
      'E2',
      'S2',
      'x2',
      'y2',
      'z2',
      "M E'",
      'F B',
      "M U M'",
      "M' U M",
      "R U R' U' F2 L D R2 U' F",
      "R U R' U' F2 L D R2 U' F R2 D2 L2",
      "L' D2 F U' B R2 M E' S x y' z",
    ];

    for (const notation of sequences) {
      const cube = sequence(notation);
      expect(checkCubieLegality(cube).valid, notation).toBe(true);
      expectEngineAndIndependentEolineAgree(cube, isEolineSolved(cube));
    }

    // A lone quarter slice or cube rotation fails fixed-centre legality
    // (corner/edge parity mismatch), so it is never a legal state input.
    for (const notation of ['M', "M'", 'E', "E'", 'S', "S'", 'x', "x'", 'y', "y'", 'z', "z'"]) {
      const cube = sequence(notation);
      expect(checkCubieLegality(cube).valid, notation).toBe(false);
    }

    // Non-EO random scrambles: line may or may not be solved, EO is not.
    for (let seed = 1; seed <= 20; seed++) {
      const cube = applyMoves(SOLVED, seededScramble(seed));
      expect(checkCubieLegality(cube).valid, `scramble seed ${seed}`).toBe(true);
      expectEngineAndIndependentEolineAgree(cube, isEolineSolved(cube));
    }

    // EO-complete random states: line solved or not, EO always oriented.
    for (let seed = 1; seed <= 20; seed++) {
      const cube = solvedEoAfterScramble(seed);
      expect(isEoSolved(cube)).toBe(true);
      const report = expectEngineAndIndependentEolineAgree(cube, isEolineSolved(cube));
      expect(report.allEdgesOriented).toBe(true);
    }
  });
});

describe('EOLine search: solved, known and coordinated cases', () => {
  it('exposes a deterministic 12-move R/L/U/D order and updates stage metadata', () => {
    expect(EOLINE_MOVE_ORDER).toHaveLength(12);
    expect(EOLINE_MOVE_ORDER.map((move) => formatAlgorithm([move]))).toEqual([
      'R',
      'R2',
      "R'",
      'L',
      'L2',
      "L'",
      'U',
      'U2',
      "U'",
      'D',
      'D2',
      "D'",
    ]);
    expect(new Set(EOLINE_MOVE_ORDER.map((m) => `${m.symbol}${m.amount}`)).size).toBe(12);
    for (const move of EOLINE_MOVE_ORDER) {
      expect(ZZ_EO_PRESERVING_MOVE_SYMBOLS).toContain(move.symbol);
      expect(ALLOWED_SYMBOLS).toContain(move.symbol);
      expect(FORBIDDEN_SYMBOLS).not.toContain(move.symbol);
    }

    expect([...STAGE_INFO.eoline.moveSymbols]).toEqual(['R', 'L', 'U', 'D']);
    expect(STAGE_INFO.eo.status).toBe('implemented');
    expect(STAGE_INFO.eoline.status).toBe('implemented');
    expect(STAGE_INFO.f2l.status).toBe('implemented');
    expect(STAGE_INFO.ll.status).toBe('implemented');
    expect([...STAGE_INFO.f2l.moveSymbols]).toEqual(['R', 'L', 'U']);
    expect([...STAGE_INFO.ll.moveSymbols]).toEqual(['U', 'D', 'R', 'L', 'F', 'B']);
  });

  it('returns an empty algorithm for already-solved EOLine states, even when other pieces are scrambled', () => {
    const states: Array<{ label: string; cube: CubieCube }> = [
      { label: 'solved', cube: SOLVED },
      // Only R, L and U turns: DF and DB positions are untouched.
      { label: "R U R' U'", cube: sequence("R U R' U'") },
      { label: "R U L' U' R' U2 L", cube: sequence("R U L' U' R' U2 L") },
      { label: 'R L U L2 R2 U2', cube: sequence('R L U L2 R2 U2') },
    ];

    for (const { label, cube } of states) {
      expect(isEolineSolved(cube), label).toBe(true);
      // Only the plainly solved cube is fully solved; the others keep their
      // R/L/U scrambling on the non-line pieces.
      expect(isSolvedCubeSafe(cube), label).toBe(label === 'solved');
      const before = cloneCubieCube(cube);
      const events: SolverProgressEvent[] = [];
      const result = expectOk(solveEoline({ cube, onProgress: (event) => events.push(event) }));

      expect(result.stage, label).toBe('eoline');
      expect(result.moves, label).toEqual([]);
      expect(result.algorithm, label).toEqual({
        stage: 'eoline',
        moves: [],
        startIndex: 0,
        endIndex: 0,
      });
      expect(result.stats, label).toEqual({
        expandedNodes: 0,
        transitionChecks: 0,
        visitedStates: 1,
        maxDepthReached: 0,
        frontierSize: 0,
      });
      // Claimed state is exactly the input (other pieces untouched).
      expect(cubieCubeEquals(result.cubeAfter, cube), label).toBe(true);
      expect(result.cubeAfter, label).toEqual(before);
      expect(cube, label).toEqual(before);
      expect(events, label).toEqual([
        { type: 'stage-started', stage: 'eoline', limits: DEFAULT_SEARCH_LIMITS },
        { type: 'stage-completed', stage: 'eoline', moves: [], stats: result.stats },
      ]);
      expectValidEolineResult(cube, result, { maxMoves: 0 });
    }
  });

  it('solves single D-layer displacements in one move with pinned stats', () => {
    const cases: Array<{
      notation: string;
      expected: string;
      stats: { expandedNodes: number; transitionChecks: number; visitedStates: number; maxDepthReached: number; frontierSize: number };
    }> = [
      { notation: 'D', expected: "D'", stats: { expandedNodes: 1, transitionChecks: 12, visitedStates: 10, maxDepthReached: 1, frontierSize: 8 } },
      { notation: 'D2', expected: 'D2', stats: { expandedNodes: 1, transitionChecks: 11, visitedStates: 3, maxDepthReached: 1, frontierSize: 1 } },
      { notation: "D'", expected: 'D', stats: { expandedNodes: 1, transitionChecks: 10, visitedStates: 8, maxDepthReached: 1, frontierSize: 6 } },
      // R, L and U before D do not affect the line coordinate.
      { notation: 'R L U D', expected: "D'", stats: { expandedNodes: 1, transitionChecks: 12, visitedStates: 10, maxDepthReached: 1, frontierSize: 8 } },
    ];

    for (const { notation, expected, stats } of cases) {
      const cube = sequence(notation);
      const before = cloneCubieCube(cube);
      const result = expectOk(solveEoline({ cube }));
      expect(formatAlgorithm(result.moves), notation).toBe(expected);
      expect(result.moves, notation).toEqual(parseAlgorithm(expected));
      expect(result.stats, notation).toEqual(stats);
      expect(cube, notation).toEqual(before);
      expectValidEolineResult(cube, result);
      expect(cube).toEqual(before);
    }
  });

  it('solves coordinated DF/DB movement cases deterministically', () => {
    const cases: Array<{ notation: string; expected: string }> = [
      // DF and DB swapped: a single half turn of D restores both.
      { notation: 'D2', expected: 'D2' },
      // DF extracted to the right, reinserted by R', with D setup/undo.
      { notation: "D R D'", expected: "D R' D'" },
      // Same coordinate as "D R D'" because L never touches DF/DB positions.
      { notation: "D R D' L", expected: "D R' D'" },
      // Mirror across the M slice: DF extracted to the left, R' setup, L' reinsert.
      { notation: "D L D' R", expected: "D L' D'" },
      // Both DF and DB moved around the D layer and one into the E slice.
      { notation: "D' R' D2 R", expected: "D2 R' D'" },
      // DF piece one R-layer turn away from home; DB is home.
      { notation: "R' D2 R", expected: 'D2' },
      // Two-move coordinated case: DL comes home with L', then D' finishes DF.
      { notation: "L' D L", expected: "L' D'" },
    ];

    for (const { notation, expected } of cases) {
      const cube = sequence(notation);
      expect(checkCubieLegality(cube).valid, notation).toBe(true);
      expect(isEoSolved(cube), notation).toBe(true);
      const before = cloneCubieCube(cube);
      const events: SolverProgressEvent[] = [];
      const result = expectOk(solveEoline({ cube, onProgress: (event) => events.push(event) }));
      expect(formatAlgorithm(result.moves), notation).toBe(expected);
      expect(cube, notation).toEqual(before);
      expectValidEolineResult(cube, result);
      expect(cube, notation).toEqual(before);

      // The same input yields the same moves, state and stats every time.
      const again = expectOk(solveEoline({ cube }));
      expect(again.moves, notation).toEqual(result.moves);
      expect(again.cubeAfter, notation).toEqual(result.cubeAfter);
      expect(again.stats, notation).toEqual(result.stats);

      // Events end in stage-completed and are deterministic.
      const eventsAgain: SolverProgressEvent[] = [];
      expectOk(solveEoline({ cube, onProgress: (event) => eventsAgain.push(event) }));
      expect(eventsAgain, notation).toEqual(events);
      expect(events[0], notation).toEqual({
        type: 'stage-started',
        stage: 'eoline',
        limits: DEFAULT_SEARCH_LIMITS,
      });
      expect(events[events.length - 1], notation).toEqual({
        type: 'stage-completed',
        stage: 'eoline',
        moves: result.moves,
        stats: result.stats,
      });
    }
  });

  it('solves EO-complete states from real scrambles with pinned optimal solutions', () => {
    // EO of "F": EO algorithm [F], then the line edges need four moves.
    const fEo = solveEo({ cube: sequence('F') });
    expect(fEo.ok).toBe(true);
    if (!fEo.ok) return;
    expect(formatAlgorithm(fEo.moves)).toBe('F');

    const events: SolverProgressEvent[] = [];
    const fLine = expectOk(solveEoline({ cube: fEo.cubeAfter, onProgress: (e) => events.push(e) }));
    expect(formatAlgorithm(fLine.moves)).toBe("U D' L2 D");
    expect(fLine.moves).toEqual(parseAlgorithm("U D' L2 D"));
    expect(fLine.moves).toHaveLength(4);
    expect(fLine.stats).toEqual({
      expandedNodes: 45,
      transitionChecks: 538,
      visitedStates: 100,
      maxDepthReached: 4,
      frontierSize: 54,
    });
    expect(events).toEqual([
      { type: 'stage-started', stage: 'eoline', limits: DEFAULT_SEARCH_LIMITS },
      {
        type: 'search-progress',
        stage: 'eoline',
        stats: {
          expandedNodes: 1,
          transitionChecks: 12,
          visitedStates: 7,
          maxDepthReached: 1,
          frontierSize: 6,
        },
      },
      {
        type: 'search-progress',
        stage: 'eoline',
        stats: {
          expandedNodes: 7,
          transitionChecks: 84,
          visitedStates: 28,
          maxDepthReached: 2,
          frontierSize: 21,
        },
      },
      {
        type: 'search-progress',
        stage: 'eoline',
        stats: {
          expandedNodes: 28,
          transitionChecks: 336,
          visitedStates: 74,
          maxDepthReached: 3,
          frontierSize: 46,
        },
      },
      { type: 'stage-completed', stage: 'eoline', moves: fLine.moves, stats: fLine.stats },
    ]);
    expectValidEolineResult(fEo.cubeAfter, fLine);

    // EO of "F B": both F and B quarter turns need to be flipped, then the
    // two line edges require a different rotated four-move line solve.
    const fbEo = solveEo({ cube: sequence('F B') });
    expect(fbEo.ok).toBe(true);
    if (!fbEo.ok) return;
    expect(formatAlgorithm(fbEo.moves)).toBe('F B');
    const fbLine = expectOk(solveEoline({ cube: fbEo.cubeAfter }));
    expect(formatAlgorithm(fbLine.moves)).toBe('U R2 L2 D');
    expectValidEolineResult(fbEo.cubeAfter, fbLine);

    // A longer mixed scramble: EO leaves a two-move EOLine.
    const mixed = sequence("R U R' U' F2 L D R2 U' F");
    const mixedEo = solveEo({ cube: mixed });
    expect(mixedEo.ok).toBe(true);
    if (!mixedEo.ok) return;
    expect(formatAlgorithm(mixedEo.moves)).toBe('F');
    const mixedLine = expectOk(solveEoline({ cube: mixedEo.cubeAfter }));
    expect(formatAlgorithm(mixedLine.moves)).toBe("R2 D'");
    expect(mixedLine.moves).toEqual(parseAlgorithm("R2 D'"));
    expect(mixedLine.stats).toEqual({
      expandedNodes: 3,
      transitionChecks: 36,
      visitedStates: 25,
      maxDepthReached: 2,
      frontierSize: 21,
    });
    expectValidEolineResult(mixedEo.cubeAfter, mixedLine);

    // Composition of EO and EOLine from the original scramble: both stage
    // outputs chain exactly, and the combined inverse restores the scramble.
    const afterBoth = applyMoves(mixed, [...mixedEo.moves, ...mixedLine.moves]);
    expect(afterBoth).toEqual(mixedLine.cubeAfter);
    expect(isEolineSolved(afterBoth)).toBe(true);
    expect(independentEolineFromCube(afterBoth).solved).toBe(true);
    const combined = [...mixedEo.moves, ...mixedLine.moves];
    expect(applyMoves(afterBoth, invertAlgorithm(combined))).toEqual(mixed);
  });

  it('solves every one of the 132 legal DF/DB pair coordinates optimally (diameter 4)', () => {
    const otherEdges = [0, 1, 2, 3, 4, 6, 8, 9, 10, 11];
    const histogram = new Map<number, number>();
    let total = 0;
    let maxLength = 0;

    const cubeForPair = (positionOfDf: number, positionOfDb: number): CubieCube => {
      const ep = new Array<number>(12).fill(-1);
      ep[positionOfDf] = DF_EDGE_INDEX;
      ep[positionOfDb] = DB_EDGE_INDEX;
      let next = 0;
      for (let position = 0; position < 12; position++) {
        if (ep[position] === -1) ep[position] = otherEdges[next++];
      }
      // Match corner parity (identity corners are even) by swapping two
      // non-line edge pieces when the edge permutation is odd.
      if (permutationParity(ep) === 1) {
        const swappable: number[] = [];
        for (let position = 0; position < 12; position++) {
          if (position !== positionOfDf && position !== positionOfDb) swappable.push(position);
        }
        const [a, b] = swappable;
        [ep[a], ep[b]] = [ep[b], ep[a]];
      }
      return {
        cp: [0, 1, 2, 3, 4, 5, 6, 7],
        co: [0, 0, 0, 0, 0, 0, 0, 0],
        ep,
        eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      };
    };

    for (let positionOfDf = 0; positionOfDf < 12; positionOfDf++) {
      for (let positionOfDb = 0; positionOfDb < 12; positionOfDb++) {
        if (positionOfDf === positionOfDb) continue;
        const coordinate = positionOfDf * 12 + positionOfDb;
        const cube = cubeForPair(positionOfDf, positionOfDb);

        expect(checkCubieLegality(cube).valid, `pair ${coordinate}`).toBe(true);
        expect(isEoSolved(cube), `pair ${coordinate}`).toBe(true);
        expect(eolineCoordinateOf(cube), `pair ${coordinate}`).toBe(coordinate);
        const before = cloneCubieCube(cube);

        const result = expectOk(solveEoline({ cube }));
        expectValidEolineResult(cube, result, { maxMoves: 4 });
        expect(cube, `pair ${coordinate}`).toEqual(before);

        histogram.set(result.moves.length, (histogram.get(result.moves.length) ?? 0) + 1);
        maxLength = Math.max(maxLength, result.moves.length);
        total++;
      }
    }

    expect(total).toBe(132);
    expect(maxLength).toBe(4);
    // Distance distribution of the 132-state pair graph under R/L/U/D.
    expect(Object.fromEntries([...histogram.entries()].sort((a, b) => a[0] - b[0]))).toEqual({
      0: 1,
      1: 3,
      2: 12,
      3: 62,
      4: 54,
    });
  });
});

describe('EOLine search: seeded pipelines, determinism and composition', () => {
  const pinnedSeeds: Array<{ seed: number; eoline: string }> = [
    { seed: 1, eoline: "D' R D'" },
    { seed: 2, eoline: 'D R2 D' },
    { seed: 3, eoline: "R' U L2 D" },
    { seed: 4, eoline: "U D L2 D'" },
    { seed: 5, eoline: "L' U' R2 D" },
    { seed: 6, eoline: 'D R2 D' },
    { seed: 7, eoline: "R2 U' L2 D'" },
    { seed: 8, eoline: "D L' D" },
    { seed: 9, eoline: "R L D'" },
    { seed: 10, eoline: 'R2 D' },
  ];

  it('EO then EOLine on seeded 20-move legal scrambles: replay, EO preservation, determinism, inversion', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const scramble = seededScramble(seed, 20);
      const scrambled = applyMoves(SOLVED, scramble);
      expect(checkCubieLegality(scrambled).valid, `seed ${seed}`).toBe(true);

      const eo = solveEo({ cube: scrambled });
      expect(eo.ok, `seed ${seed} EO`).toBe(true);
      if (!eo.ok) continue;
      const eoInput = eo.cubeAfter;
      expect(isEoSolved(eoInput)).toBe(true);
      expect(independentEoFromCube(eoInput).allOriented).toBe(true);
      const beforeLine = cloneCubieCube(eoInput);

      const result = expectOk(solveEoline({ cube: eoInput }));
      expect(eoInput).toEqual(beforeLine);
      expectValidEolineResult(eoInput, result, { maxMoves: 4 });

      // Full deterministic rerun from the EO input produces identical output.
      const again = expectOk(solveEoline({ cube: eoInput }));
      expect(again.moves, `seed ${seed}`).toEqual(result.moves);
      expect(again.cubeAfter, `seed ${seed}`).toEqual(result.cubeAfter);
      expect(again.stats, `seed ${seed}`).toEqual(result.stats);

      // Composition across the EO/EOLine boundary: replaying EO then EOLine
      // from the original scramble matches the EOLine claimed state.
      const combined = [...eo.moves, ...result.moves];
      const chained = applyMoves(cloneCubieCube(scrambled), combined);
      expect(chained, `seed ${seed}`).toEqual(result.cubeAfter);
      expect(isEolineSolved(chained), `seed ${seed}`).toBe(true);
      expect(independentEolineFromCube(chained).solved, `seed ${seed}`).toBe(true);
      expect(applyMoves(chained, invertAlgorithm(combined)), `seed ${seed}`).toEqual(scrambled);
      expect(applyMoves(result.cubeAfter, invertAlgorithm(result.moves)), `seed ${seed}`).toEqual(
        eoInput,
      );

      const pinned = pinnedSeeds.find((entry) => entry.seed === seed);
      if (pinned) {
        expect(formatAlgorithm(result.moves), `seed ${seed}`).toBe(pinned.eoline);
        expect(result.moves, `seed ${seed}`).toEqual(parseAlgorithm(pinned.eoline));
      }
    }

    // First seeded pipeline is fully pinned, including the EO output.
    const cube1 = applyMoves(SOLVED, seededScramble(1, 20));
    const eo1 = solveEo({ cube: cube1 });
    expect(eo1.ok).toBe(true);
    if (!eo1.ok) return;
    expect(formatAlgorithm(eo1.moves)).toBe("U L F' U R2 B");
    expect(eoMaskOf(eo1.cubeAfter)).toBe(0);
    const line1 = expectOk(solveEoline({ cube: eo1.cubeAfter }));
    expect(formatAlgorithm(line1.moves)).toBe("D' R D'");
    expect(line1.moves).toEqual(parseAlgorithm("D' R D'"));
    expectValidEolineResult(eo1.cubeAfter, line1, { maxMoves: 4 });
  });

  it('never emits F, B, slice or rotation moves across many solved inputs', () => {
    const startingStates: CubieCube[] = [
      SOLVED,
      sequence('D'),
      sequence('D2'),
      sequence("D R D'"),
      sequence("L' D L"),
      sequence("D' R' D2 R"),
    ];
    for (let seed = 1; seed <= 10; seed++) startingStates.push(solvedEoAfterScramble(seed));

    let totalMoves = 0;
    for (const [index, cube] of startingStates.entries()) {
      expect(isEoSolved(cube), `state ${index}`).toBe(true);
      const result = expectOk(solveEoline({ cube }));
      for (const move of result.moves) {
        totalMoves++;
        expect(ALLOWED_SYMBOLS, `state ${index}`).toContain(move.symbol);
        // In particular F2/B2, which preserve EO, must never appear either:
        // the EOLine move set is strictly R/L/U/D.
        expect(FORBIDDEN_SYMBOLS, `state ${index}`).not.toContain(move.symbol);
      }
      expectValidEolineResult(cube, result, { maxMoves: 4 });
    }
    expect(totalMoves).toBeGreaterThan(10);
  });
});

describe('EOLine search: failures, limits and events', () => {
  it('rejects invalid limits explicitly without searching or emitting events', () => {
    const cube = sequence('D');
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
        solveEoline({ cube, limits, onProgress: (event) => events.push(event) }),
        'INVALID_LIMITS',
      );
      expect(result.stats).toEqual(ZERO_SEARCH_STATS);
      expect(events).toEqual([]);
    }

    for (const badLimits of [null, 'limits', 42]) {
      const events: SolverProgressEvent[] = [];
      const result = expectFailure(
        solveEoline({
          cube,
          limits: badLimits as unknown as Partial<SearchLimits>,
          onProgress: (event) => events.push(event),
        }),
        'INVALID_LIMITS',
      );
      expect(result.stats).toEqual(ZERO_SEARCH_STATS);
      expect(events).toEqual([]);
    }

    // Valid partial limits are merged with defaults and never mutated.
    const limits = { maxDepth: 1 } as const;
    const events: SolverProgressEvent[] = [];
    const ok = expectOk(solveEoline({ cube, limits, onProgress: (event) => events.push(event) }));
    expect(formatAlgorithm(ok.moves)).toBe("D'");
    expect(limits).toEqual({ maxDepth: 1 });
    expect(events[0]).toEqual({
      type: 'stage-started',
      stage: 'eoline',
      limits: { maxDepth: 1, maxExpandedNodes: DEFAULT_SEARCH_LIMITS.maxExpandedNodes },
    });
  });

  it('rejects illegal cube states with INVALID_STATE before the EO precondition', () => {
    // Single flipped edge: illegal (odd flip sum) and also not EO-complete.
    const singleFlip = cloneCubieCube(SOLVED);
    singleFlip.eo[0] = 1;
    expect(checkCubieLegality(singleFlip).valid).toBe(false);
    const eventsA: SolverProgressEvent[] = [];
    const flipResult = expectFailure(
      solveEoline({ cube: singleFlip, onProgress: (event) => eventsA.push(event) }),
      'INVALID_STATE',
    );
    expect(flipResult.message).toContain('Edge orientation sum is not even');
    expect(flipResult.stats).toEqual(ZERO_SEARCH_STATS);
    expect(eventsA).toEqual([]);

    // Swapped corners with EO solved and DF/DB home: still illegal.
    const swappedCorners = cloneCubieCube(SOLVED);
    [swappedCorners.cp[0], swappedCorners.cp[1]] = [swappedCorners.cp[1], swappedCorners.cp[0]];
    expect(isEoSolved(swappedCorners)).toBe(true);
    expect(checkCubieLegality(swappedCorners).valid).toBe(false);
    const parityResult = expectFailure(solveEoline({ cube: swappedCorners }), 'INVALID_STATE');
    expect(parityResult.message).toContain('parities differ');
    expect(parityResult.stats).toEqual(ZERO_SEARCH_STATS);

    // Duplicate edge piece in ep: not a permutation -> illegal.
    const duplicatePiece = cloneCubieCube(SOLVED);
    duplicatePiece.ep[0] = duplicatePiece.ep[1];
    expect(checkCubieLegality(duplicatePiece).valid).toBe(false);
    expectFailure(solveEoline({ cube: duplicatePiece }), 'INVALID_STATE');

    // A lone M turn is parity-illegal and has EO disturbed.
    const mTurn = sequence('M');
    expect(checkCubieLegality(mTurn).valid).toBe(false);
    expectFailure(solveEoline({ cube: mTurn }), 'INVALID_STATE');
  });

  it('rejects legal non-EO inputs with EO_NOT_SOLVED and a clear message', () => {
    const cases: Array<{ notation: string; expectedMisoriented: string[] }> = [
      { notation: 'F', expectedMisoriented: ['UF (eo=1)', 'DF (eo=1)', 'FR (eo=1)', 'FL (eo=1)'] },
      { notation: 'B', expectedMisoriented: ['UB (eo=1)', 'DB (eo=1)', 'BL (eo=1)', 'BR (eo=1)'] },
      { notation: "F'", expectedMisoriented: ['UF (eo=1)', 'DF (eo=1)', 'FR (eo=1)', 'FL (eo=1)'] },
      { notation: "M U M'", expectedMisoriented: [] },
    ];

    for (const { notation, expectedMisoriented } of cases) {
      const cube = sequence(notation);
      expect(checkCubieLegality(cube).valid, notation).toBe(true);
      expect(isEoSolved(cube), notation).toBe(false);
      const before = cloneCubieCube(cube);
      const events: SolverProgressEvent[] = [];

      const result = expectFailure(
        solveEoline({ cube, onProgress: (event) => events.push(event) }),
        'EO_NOT_SOLVED',
      );
      expect(result.stage, notation).toBe('eoline');
      expect(result.stats, notation).toEqual(ZERO_SEARCH_STATS);
      expect(events, notation).toEqual([]);
      expect(cube, notation).toEqual(before);
      expect(result.message, notation).toMatch(/all edges to be oriented/);
      expect(result.message, notation).toMatch(/EO/);
      for (const entry of expectedMisoriented) {
        expect(result.message, notation).toContain(entry);
      }
      if (notation === "M U M'") {
        // Sanity: this state really is non-EO and the message lists at least one edge.
        expect(result.message).toMatch(/eo=1/);
      }
    }

    // Fresh seeded scrambles that are not EO-complete are rejected the same way.
    for (let seed = 1; seed <= 5; seed++) {
      const cube = applyMoves(SOLVED, seededScramble(seed));
      expect(isEoSolved(cube), `seed ${seed}`).toBe(false);
      const events: SolverProgressEvent[] = [];
      expectFailure(
        solveEoline({ cube, onProgress: (event) => events.push(event) }),
        'EO_NOT_SOLVED',
      );
      expect(events).toEqual([]);
    }
  });

  it('stops at maxDepth with DEPTH_LIMIT and succeeds exactly at the required depth', () => {
    // D needs one move: maxDepth 0 fails before expanding anything.
    const dCube = sequence('D');
    const events0: SolverProgressEvent[] = [];
    const fail0 = expectFailure(
      solveEoline({
        cube: dCube,
        limits: { maxDepth: 0 },
        onProgress: (event) => events0.push(event),
      }),
      'DEPTH_LIMIT',
    );
    expect(fail0.stats).toEqual({
      expandedNodes: 0,
      transitionChecks: 0,
      visitedStates: 1,
      maxDepthReached: 0,
      frontierSize: 1,
    });
    expect(events0).toEqual([
      {
        type: 'stage-started',
        stage: 'eoline',
        limits: { maxDepth: 0, maxExpandedNodes: DEFAULT_SEARCH_LIMITS.maxExpandedNodes },
      },
      {
        type: 'stage-failed',
        stage: 'eoline',
        reason: 'DEPTH_LIMIT',
        message: fail0.message,
        stats: fail0.stats,
      },
    ]);
    const ok1 = expectOk(solveEoline({ cube: dCube, limits: { maxDepth: 1 } }));
    expect(formatAlgorithm(ok1.moves)).toBe("D'");

    // EO(F) leaves a state whose optimal EOLine solution is four moves.
    const eoF = solveEo({ cube: sequence('F') });
    expect(eoF.ok).toBe(true);
    if (!eoF.ok) return;
    const cube4 = eoF.cubeAfter;

    for (const maxDepth of [0, 1, 2, 3]) {
      const events: SolverProgressEvent[] = [];
      const fail = expectFailure(
        solveEoline({
          cube: cube4,
          limits: { maxDepth },
          onProgress: (event) => events.push(event),
        }),
        'DEPTH_LIMIT',
      );
      expect(fail.stats.maxDepthReached, `maxDepth ${maxDepth}`).toBe(maxDepth);
      expect(events[0].type).toBe('stage-started');
      expect(events[events.length - 1]).toMatchObject({
        type: 'stage-failed',
        stage: 'eoline',
        reason: 'DEPTH_LIMIT',
      });
    }

    const depth3 = expectFailure(
      solveEoline({ cube: cube4, limits: { maxDepth: 3 } }),
      'DEPTH_LIMIT',
    );
    expect(depth3.stats).toEqual({
      expandedNodes: 28,
      transitionChecks: 336,
      visitedStates: 74,
      maxDepthReached: 3,
      frontierSize: 46,
    });

    const exactEvents: SolverProgressEvent[] = [];
    const exact = expectOk(
      solveEoline({
        cube: cube4,
        limits: { maxDepth: 4 },
        onProgress: (event) => exactEvents.push(event),
      }),
    );
    expect(formatAlgorithm(exact.moves)).toBe("U D' L2 D");
    expect(exact.stats).toEqual({
      expandedNodes: 45,
      transitionChecks: 538,
      visitedStates: 100,
      maxDepthReached: 4,
      frontierSize: 54,
    });
    expect(exactEvents[exactEvents.length - 1]).toEqual({
      type: 'stage-completed',
      stage: 'eoline',
      moves: exact.moves,
      stats: exact.stats,
    });
    expectValidEolineResult(cube4, exact, { maxMoves: 4 });

    // The same result as the unlimited search.
    const unlimited = expectOk(solveEoline({ cube: cube4 }));
    expect(exact.moves).toEqual(unlimited.moves);
    expect(exact.cubeAfter).toEqual(unlimited.cubeAfter);
    expect(exact.stats).toEqual(unlimited.stats);
  });

  it('stops at maxExpandedNodes with NODE_LIMIT and succeeds exactly at the required budget', () => {
    const eoF = solveEo({ cube: sequence('F') });
    expect(eoF.ok).toBe(true);
    if (!eoF.ok) return;
    const cube4 = eoF.cubeAfter;
    const unlimited = expectOk(solveEoline({ cube: cube4 }));
    expect(unlimited.stats.expandedNodes).toBe(45);

    // Budget 1: fails while expanding the depth-1 frontier (after 1 expansion).
    const events: SolverProgressEvent[] = [];
    const one = expectFailure(
      solveEoline({ cube: cube4, limits: { maxExpandedNodes: 1 }, onProgress: (e) => events.push(e) }),
      'NODE_LIMIT',
    );
    expect(one.stats).toEqual({
      expandedNodes: 1,
      transitionChecks: 12,
      visitedStates: 7,
      maxDepthReached: 1,
      frontierSize: 6,
    });
    expect(one.message).toContain('1');
    expect(events[0]).toEqual({
      type: 'stage-started',
      stage: 'eoline',
      limits: { maxDepth: DEFAULT_SEARCH_LIMITS.maxDepth, maxExpandedNodes: 1 },
    });
    expect(events[events.length - 1]).toEqual({
      type: 'stage-failed',
      stage: 'eoline',
      reason: 'NODE_LIMIT',
      message: one.message,
      stats: one.stats,
    });
    expect('algorithm' in one).toBe(false);
    expect('cubeAfter' in one).toBe(false);

    // Budget 44: one short of the 45 expansions needed, fails at depth 4.
    const short = expectFailure(
      solveEoline({ cube: cube4, limits: { maxExpandedNodes: 44 } }),
      'NODE_LIMIT',
    );
    expect(short.stats).toEqual({
      expandedNodes: 44,
      transitionChecks: 528,
      visitedStates: 99,
      maxDepthReached: 4,
      frontierSize: 55,
    });

    // Exact budget 45 succeeds with exactly the unlimited result.
    const exact = expectOk(solveEoline({ cube: cube4, limits: { maxExpandedNodes: 45 } }));
    expect(exact.moves).toEqual(unlimited.moves);
    expect(exact.cubeAfter).toEqual(unlimited.cubeAfter);
    expect(exact.stats).toEqual(unlimited.stats);

    // Already-solved states need zero expansions, so budget 1 succeeds.
    const solvedEvents: SolverProgressEvent[] = [];
    const solvedOk = expectOk(
      solveEoline({ cube: SOLVED, limits: { maxExpandedNodes: 1 }, onProgress: (e) => solvedEvents.push(e) }),
    );
    expect(solvedOk.moves).toEqual([]);
    expect(solvedOk.stats).toEqual({
      expandedNodes: 0,
      transitionChecks: 0,
      visitedStates: 1,
      maxDepthReached: 0,
      frontierSize: 0,
    });
    expect(solvedEvents).toEqual([
      {
        type: 'stage-started',
        stage: 'eoline',
        limits: { maxDepth: DEFAULT_SEARCH_LIMITS.maxDepth, maxExpandedNodes: 1 },
      },
      { type: 'stage-completed', stage: 'eoline', moves: [], stats: solvedOk.stats },
    ]);
  });

  it('emits deterministic, monotonic progress events and none on validation failures', () => {
    const eoF = solveEo({ cube: sequence('F') });
    expect(eoF.ok).toBe(true);
    if (!eoF.ok) return;
    const cube = eoF.cubeAfter;

    const eventsA: SolverProgressEvent[] = [];
    const eventsB: SolverProgressEvent[] = [];
    const resultA = expectOk(solveEoline({ cube, onProgress: (e) => eventsA.push(e) }));
    const resultB = expectOk(solveEoline({ cube, onProgress: (e) => eventsB.push(e) }));

    expect(eventsB).toEqual(eventsA);
    expect(resultB).toEqual(resultA);

    const progress = eventsA.filter(
      (event): event is Extract<SolverProgressEvent, { type: 'search-progress' }> =>
        event.type === 'search-progress',
    );
    expect(progress).toHaveLength(3);
    let previousExpanded = -1;
    let previousChecks = -1;
    let previousVisited = -1;
    let previousDepth = 0;
    for (const event of progress) {
      expect(event.stage).toBe('eoline');
      expect(event.stats.expandedNodes).toBeGreaterThan(previousExpanded);
      expect(event.stats.transitionChecks).toBeGreaterThan(previousChecks);
      expect(event.stats.visitedStates).toBeGreaterThan(previousVisited);
      expect(event.stats.maxDepthReached).toBeGreaterThanOrEqual(previousDepth);
      expect(event.stats.frontierSize).toBeGreaterThan(0);
      previousExpanded = event.stats.expandedNodes;
      previousChecks = event.stats.transitionChecks;
      previousVisited = event.stats.visitedStates;
      previousDepth = event.stats.maxDepthReached;
    }
    expect(eventsA[0]).toEqual({
      type: 'stage-started',
      stage: 'eoline',
      limits: DEFAULT_SEARCH_LIMITS,
    });
    expect(eventsA[eventsA.length - 1]).toEqual({
      type: 'stage-completed',
      stage: 'eoline',
      moves: resultA.moves,
      stats: resultA.stats,
    });

    // A one-move state finds the goal while expanding the root: started,
    // completed, and no intermediate layer-progress events.
    const oneMoveEvents: SolverProgressEvent[] = [];
    expectOk(solveEoline({ cube: sequence('D'), onProgress: (e) => oneMoveEvents.push(e) }));
    expect(oneMoveEvents.map((event) => event.type)).toEqual(['stage-started', 'stage-completed']);

    // Validation failures emit nothing.
    const validationEvents: SolverProgressEvent[] = [];
    expectFailure(
      solveEoline({ cube: sequence('F'), onProgress: (e) => validationEvents.push(e) }),
      'EO_NOT_SOLVED',
    );
    expectFailure(
      solveEoline({ cube: sequence('D'), limits: { maxDepth: -1 }, onProgress: (e) => validationEvents.push(e) }),
      'INVALID_LIMITS',
    );
    expect(validationEvents).toEqual([]);
  });
});

/** Local helper: true only when every corner and edge is solved. */
function isSolvedCubeSafe(cube: CubieCube): boolean {
  for (let i = 0; i < 8; i++) {
    if (cube.cp[i] !== i || cube.co[i] !== 0) return false;
  }
  for (let i = 0; i < 12; i++) {
    if (cube.ep[i] !== i || cube.eo[i] !== 0) return false;
  }
  return true;
}
