import { describe, expect, it } from 'vitest';
import {
  applyMoves,
  cloneCubieCube,
  createSolvedCube,
  parseAlgorithm,
} from '../../src/cube';
import type { CubieCube, Move } from '../../src/cube';
import {
  createPlayback,
  createSnapshot,
  getMoveAt,
  stageBoundaries,
  type PlaybackSnapshot,
  type VerifiedSolution,
} from '../../src/solver';

const SOLVED = createSolvedCube();

function solutionFromMoves(
  stageMoves: { stage: 'eo' | 'eoline' | 'f2l' | 'll'; moves: Move[] }[],
): VerifiedSolution {
  const stages: { stage: 'eo' | 'eoline' | 'f2l' | 'll'; moves: Move[]; startIndex: number; endIndex: number }[] = [];
  let startIndex = 0;
  const allMoves: Move[] = [];
  for (const { stage, moves } of stageMoves) {
    stages.push({
      stage,
      moves: moves.slice(),
      startIndex,
      endIndex: startIndex + moves.length,
    });
    allMoves.push(...moves);
    startIndex += moves.length;
  }
  return {
    metric: 'HTM',
    stages,
    moves: allMoves,
    length: allMoves.length,
    verification: {
      verified: true,
      movesApplied: allMoves.length,
      finalCube: SOLVED,
    },
  } as unknown as VerifiedSolution;
}

function scrambleCube(seed: number): CubieCube {
  const moves = parseAlgorithm(`R U R' U' F2 L D R2 U' F`);
  // Apply a seed-dependent variation by applying the sequence seed times.
  let state = createSolvedCube();
  for (let i = 0; i < seed; i++) {
    state = applyMoves(state, moves);
  }
  return state;
}

describe('createPlayback', () => {
  it('initializes at move 0 with the original cube', () => {
    const cube = scrambleCube(1);
    const solution = solutionFromMoves([
      { stage: 'eo', moves: parseAlgorithm('R U R\'') },
      { stage: 'eoline', moves: parseAlgorithm('D') },
      { stage: 'f2l', moves: [] },
      { stage: 'll', moves: parseAlgorithm('R2 U2') },
    ]);

    const engine = createPlayback(cube, solution);
    const snapshot = engine.snapshot;
    expect(snapshot.moveIndex).toBe(0);
    expect(snapshot.totalMoves).toBe(6);
    expect(snapshot.cube).toEqual(cube);
    expect(snapshot.isAtStart).toBe(true);
    expect(snapshot.isAtEnd).toBe(false);
    expect(snapshot.currentStage).toBe('eo');
    expect(snapshot.moveInStage).toBe(0);
  });

  it('initializes at a specific move index', () => {
    const cube = scrambleCube(2);
    const solution = solutionFromMoves([
      { stage: 'eo', moves: parseAlgorithm('R U R\'') },
      { stage: 'eoline', moves: parseAlgorithm('D') },
      { stage: 'f2l', moves: [] },
      { stage: 'll', moves: parseAlgorithm('R2 U2') },
    ]);

    const engine = createPlayback(cube, solution, 3);
    expect(engine.snapshot.moveIndex).toBe(3);
    expect(engine.snapshot.currentStage).toBe('eoline');
    expect(engine.snapshot.moveInStage).toBe(0);
  });

  it('clamps start move index to valid range', () => {
    const cube = scrambleCube(3);
    const solution = solutionFromMoves([
      { stage: 'eo', moves: parseAlgorithm('R') },
      { stage: 'eoline', moves: [] },
      { stage: 'f2l', moves: [] },
      { stage: 'll', moves: [] },
    ]);

    const engine = createPlayback(cube, solution, 999);
    expect(engine.snapshot.moveIndex).toBe(1);

    const engine2 = createPlayback(cube, solution, -5);
    expect(engine2.snapshot.moveIndex).toBe(0);
  });

  it('handles empty algorithms', () => {
    const cube = scrambleCube(4);
    const solution = solutionFromMoves([
      { stage: 'eo', moves: [] },
      { stage: 'eoline', moves: [] },
      { stage: 'f2l', moves: [] },
      { stage: 'll', moves: [] },
    ]);

    const engine = createPlayback(cube, solution);
    expect(engine.snapshot.totalMoves).toBe(0);
    expect(engine.snapshot.isAtStart).toBe(true);
    expect(engine.snapshot.isAtEnd).toBe(true);
    expect(engine.snapshot.currentStage).toBeNull();
  });
});

describe('next / previous', () => {
  it('steps forward one move at a time', () => {
    const cube = scrambleCube(5);
    const solution = solutionFromMoves([
      { stage: 'eo', moves: parseAlgorithm('R U') },
      { stage: 'eoline', moves: parseAlgorithm('D') },
      { stage: 'f2l', moves: [] },
      { stage: 'll', moves: [] },
    ]);

    const engine = createPlayback(cube, solution);

    // Move 0 -> 1
    const r1 = engine.next();
    expect(r1.changed).toBe(true);
    expect(r1.snapshot.moveIndex).toBe(1);
    expect(r1.snapshot.currentStage).toBe('eo');
    expect(r1.snapshot.moveInStage).toBe(1);
    expect(r1.snapshot.cube).toEqual(applyMoves(cloneCubieCube(cube), [parseAlgorithm('R')[0]]));

    // Move 1 -> 2
    const r2 = engine.next();
    expect(r2.changed).toBe(true);
    expect(r2.snapshot.moveIndex).toBe(2);
    expect(r2.snapshot.currentStage).toBe('eoline');
    expect(r2.snapshot.moveInStage).toBe(0);

    // Move 2 -> 3 (end)
    const r3 = engine.next();
    expect(r3.changed).toBe(true);
    expect(r3.snapshot.moveIndex).toBe(3);
    expect(r3.snapshot.isAtEnd).toBe(true);
    expect(r3.snapshot.currentStage).toBeNull();

    // Already at end: no change
    const r4 = engine.next();
    expect(r4.changed).toBe(false);
    expect(r4.snapshot.moveIndex).toBe(3);
  });

  it('steps backward one move at a time', () => {
    const cube = scrambleCube(6);
    const solution = solutionFromMoves([
      { stage: 'eo', moves: parseAlgorithm('R U') },
      { stage: 'eoline', moves: parseAlgorithm('D') },
      { stage: 'f2l', moves: [] },
      { stage: 'll', moves: [] },
    ]);

    const engine = createPlayback(cube, solution, 3);
    expect(engine.snapshot.isAtEnd).toBe(true);

    const r1 = engine.previous();
    expect(r1.changed).toBe(true);
    expect(r1.snapshot.moveIndex).toBe(2);
    expect(r1.snapshot.currentStage).toBe('eoline');

    const r2 = engine.previous();
    expect(r2.snapshot.moveIndex).toBe(1);
    expect(r2.snapshot.currentStage).toBe('eo');

    const r3 = engine.previous();
    expect(r3.snapshot.moveIndex).toBe(0);
    expect(r3.snapshot.isAtStart).toBe(true);

    // Already at start: no change
    const r4 = engine.previous();
    expect(r4.changed).toBe(false);
    expect(r4.snapshot.moveIndex).toBe(0);
  });

  it('maintains cube state correctness after bidirectional stepping', () => {
    const cube = scrambleCube(7);
    const moves = parseAlgorithm('R U R\' U\' F2');
    const solution = solutionFromMoves([
      { stage: 'eo', moves: moves },
      { stage: 'eoline', moves: [] },
      { stage: 'f2l', moves: [] },
      { stage: 'll', moves: [] },
    ]);

    const engine = createPlayback(cube, solution);
    const expectedAfterAll = applyMoves(cloneCubieCube(cube), moves);

    // Go to end
    while (!engine.snapshot.isAtEnd) engine.next();
    expect(engine.snapshot.cube).toEqual(expectedAfterAll);

    // Go back to start
    while (!engine.snapshot.isAtStart) engine.previous();
    expect(engine.snapshot.cube).toEqual(cube);

    // Go to middle (move 3)
    engine.jumpToMove(3);
    const expectedMiddle = applyMoves(cloneCubieCube(cube), moves.slice(0, 3));
    expect(engine.snapshot.cube).toEqual(expectedMiddle);
    expect(engine.snapshot.moveIndex).toBe(3);
  });
});

describe('jumpToMove', () => {
  it('jumps to any valid move index', () => {
    const cube = scrambleCube(8);
    const solution = solutionFromMoves([
      { stage: 'eo', moves: parseAlgorithm('R U R\' U\'') },
      { stage: 'eoline', moves: parseAlgorithm('D D') },
      { stage: 'f2l', moves: [] },
      { stage: 'll', moves: [] },
    ]);

    const engine = createPlayback(cube, solution);

    engine.jumpToMove(0);
    expect(engine.snapshot.moveIndex).toBe(0);
    expect(engine.snapshot.cube).toEqual(cube);

    engine.jumpToMove(2);
    expect(engine.snapshot.moveIndex).toBe(2);
    expect(engine.snapshot.cube).toEqual(applyMoves(cloneCubieCube(cube), parseAlgorithm('R U')));

    engine.jumpToMove(4);
    expect(engine.snapshot.moveIndex).toBe(4);
    expect(engine.snapshot.currentStage).toBe('eoline');

    engine.jumpToMove(6);
    expect(engine.snapshot.moveIndex).toBe(6);
    expect(engine.snapshot.isAtEnd).toBe(true);
  });

  it('rejects invalid move indices', () => {
    const cube = scrambleCube(9);
    const solution = solutionFromMoves([
      { stage: 'eo', moves: parseAlgorithm('R') },
      { stage: 'eoline', moves: [] },
      { stage: 'f2l', moves: [] },
      { stage: 'll', moves: [] },
    ]);

    const engine = createPlayback(cube, solution);
    const before = engine.snapshot;

    // Negative
    const r1 = engine.jumpToMove(-1);
    expect(r1.changed).toBe(false);
    expect(r1.snapshot).toEqual(before);

    // Beyond end
    const r2 = engine.jumpToMove(999);
    expect(r2.changed).toBe(false);
    expect(r2.snapshot).toEqual(before);

    // Non-integer
    const r3 = engine.jumpToMove(1.5);
    expect(r3.changed).toBe(false);
  });
});

describe('jumpToStage', () => {
  it('jumps to the start of a named stage', () => {
    const cube = scrambleCube(10);
    const solution = solutionFromMoves([
      { stage: 'eo', moves: parseAlgorithm('R U R\'') },
      { stage: 'eoline', moves: parseAlgorithm('D') },
      { stage: 'f2l', moves: parseAlgorithm('R U') },
      { stage: 'll', moves: parseAlgorithm('R2 U2') },
    ]);

    const engine = createPlayback(cube, solution, 6); // Start at end

    const r1 = engine.jumpToStage('f2l');
    expect(r1.snapshot.moveIndex).toBe(4);
    expect(r1.snapshot.currentStage).toBe('f2l');
    expect(r1.snapshot.moveInStage).toBe(0);

    const r2 = engine.jumpToStage('ll');
    expect(r2.snapshot.moveIndex).toBe(6);
    expect(r2.snapshot.currentStage).toBe('ll');
    expect(r2.snapshot.moveInStage).toBe(0);

    const r3 = engine.jumpToStage('eo');
    expect(r3.snapshot.moveIndex).toBe(0);
    expect(r3.snapshot.currentStage).toBe('eo');
  });
});

describe('reset', () => {
  it('resets to move 0', () => {
    const cube = scrambleCube(11);
    const solution = solutionFromMoves([
      { stage: 'eo', moves: parseAlgorithm('R U') },
      { stage: 'eoline', moves: parseAlgorithm('D') },
      { stage: 'f2l', moves: [] },
      { stage: 'll', moves: [] },
    ]);

    const engine = createPlayback(cube, solution, 3);
    expect(engine.snapshot.moveIndex).toBe(3);

    const r = engine.reset();
    expect(r.snapshot.moveIndex).toBe(0);
    expect(r.snapshot.isAtStart).toBe(true);
    expect(r.snapshot.cube).toEqual(cube);
  });
});

describe('selectSolution', () => {
  it('switches to a different solution and resets to start', () => {
    const cube = scrambleCube(12);
    const solutionA = solutionFromMoves([
      { stage: 'eo', moves: parseAlgorithm('R') },
      { stage: 'eoline', moves: [] },
      { stage: 'f2l', moves: [] },
      { stage: 'll', moves: [] },
    ]);
    const solutionB = solutionFromMoves([
      { stage: 'eo', moves: parseAlgorithm('U R U\'') },
      { stage: 'eoline', moves: [] },
      { stage: 'f2l', moves: [] },
      { stage: 'll', moves: [] },
    ]);

    const engine = createPlayback(cube, solutionA, 1);
    expect(engine.snapshot.solution).toBe(solutionA);

    const r = engine.selectSolution(solutionB);
    expect(r.snapshot.moveIndex).toBe(0);
    expect(r.snapshot.solution).toBe(solutionB);
    expect(r.snapshot.totalMoves).toBe(3);
    expect(r.snapshot.cube).toEqual(cube);
  });
});

describe('createSnapshot', () => {
  it('creates a static snapshot at any move index', () => {
    const cube = scrambleCube(13);
    const moves = parseAlgorithm('R U R\'');
    const solution = solutionFromMoves([
      { stage: 'eo', moves },
      { stage: 'eoline', moves: [] },
      { stage: 'f2l', moves: [] },
      { stage: 'll', moves: [] },
    ]);

    const snap0 = createSnapshot(cube, solution, 0);
    expect(snap0).not.toBeNull();
    expect(snap0!.moveIndex).toBe(0);
    expect(snap0!.cube).toEqual(cube);

    const snap2 = createSnapshot(cube, solution, 2);
    expect(snap2!.moveIndex).toBe(2);
    expect(snap2!.cube).toEqual(applyMoves(cloneCubieCube(cube), moves.slice(0, 2)));

    const snap3 = createSnapshot(cube, solution, 3);
    expect(snap3!.isAtEnd).toBe(true);

    // Out of range
    expect(createSnapshot(cube, solution, -1)).toBeNull();
    expect(createSnapshot(cube, solution, 999)).toBeNull();
  });
});

describe('getMoveAt', () => {
  it('returns the move at a given index', () => {
    const moves = parseAlgorithm('R U2 F\'');
    const solution = solutionFromMoves([
      { stage: 'eo', moves },
      { stage: 'eoline', moves: [] },
      { stage: 'f2l', moves: [] },
      { stage: 'll', moves: [] },
    ]);

    expect(getMoveAt(solution, 0)).toEqual({ symbol: 'R', amount: 1 });
    expect(getMoveAt(solution, 1)).toEqual({ symbol: 'U', amount: 2 });
    expect(getMoveAt(solution, 2)).toEqual({ symbol: 'F', amount: 3 });
    expect(getMoveAt(solution, 3)).toBeUndefined();
    expect(getMoveAt(solution, -1)).toBeUndefined();
  });
});

describe('stageBoundaries', () => {
  it('returns stage start/end indices and move counts', () => {
    const solution = solutionFromMoves([
      { stage: 'eo', moves: parseAlgorithm('R U') },
      { stage: 'eoline', moves: parseAlgorithm('D') },
      { stage: 'f2l', moves: [] },
      { stage: 'll', moves: parseAlgorithm('R2 U2') },
    ]);

    const boundaries = stageBoundaries(solution);
    expect(boundaries).toHaveLength(4);
    expect(boundaries[0]).toEqual({
      stage: 'eo',
      startIndex: 0,
      endIndex: 2,
      moveCount: 2,
    });
    expect(boundaries[1]).toEqual({
      stage: 'eoline',
      startIndex: 2,
      endIndex: 3,
      moveCount: 1,
    });
    expect(boundaries[2]).toEqual({
      stage: 'f2l',
      startIndex: 3,
      endIndex: 3,
      moveCount: 0,
    });
    expect(boundaries[3]).toEqual({
      stage: 'll',
      startIndex: 3,
      endIndex: 5,
      moveCount: 2,
    });
  });
});

describe('playback snapshot type', () => {
  it('snapshot includes all required fields', () => {
    const cube = scrambleCube(14);
    const solution = solutionFromMoves([
      { stage: 'eo', moves: parseAlgorithm('R') },
      { stage: 'eoline', moves: [] },
      { stage: 'f2l', moves: [] },
      { stage: 'll', moves: [] },
    ]);

    const engine = createPlayback(cube, solution);
    const snapshot: PlaybackSnapshot = engine.snapshot;
    expect(typeof snapshot.moveIndex).toBe('number');
    expect(typeof snapshot.totalMoves).toBe('number');
    expect(snapshot.cube).toBeInstanceOf(Object);
    expect(['eo', 'eoline', 'f2l', 'll', null]).toContain(snapshot.currentStage);
    expect([null, 'number']).toContain(typeof snapshot.moveInStage);
    expect(typeof snapshot.isAtStart).toBe('boolean');
    expect(typeof snapshot.isAtEnd).toBe('boolean');
    expect(snapshot.solution).toBe(solution);
  });
});
