import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import {
  createPlayback,
  createSnapshot,
} from '../../src/solver/playback';
import type { VerifiedSolution } from '../../src/solver/types';
import {
  createSolvedCube,
  applyMoves,
  parseAlgorithm,
  type Move,
} from '../../src/cube';

function makeSolution(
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
      finalCube: createSolvedCube(),
    },
  } as unknown as VerifiedSolution;
}

describe('Playback engine timer safety', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllTimers();
  });

  it('advances through all moves and stops at the end', () => {
    const cube = createSolvedCube();
    const solution = makeSolution([
      { stage: 'eo', moves: parseAlgorithm('R U') },
      { stage: 'eoline', moves: parseAlgorithm('D') },
      { stage: 'f2l', moves: [] },
      { stage: 'll', moves: parseAlgorithm('R2 U2') },
    ]);

    const engine = createPlayback(cube, solution, 0);
    expect(engine.snapshot.isAtEnd).toBe(false);

    while (!engine.snapshot.isAtEnd) {
      const result = engine.next();
      expect(result.changed).toBe(true);
    }
    expect(engine.snapshot.isAtEnd).toBe(true);

    // Calling next at end does nothing.
    const result = engine.next();
    expect(result.changed).toBe(false);
    expect(engine.snapshot.isAtEnd).toBe(true);
  });

  it('switching solutions resets state cleanly', () => {
    const cube = createSolvedCube();
    const solutionA = makeSolution([
      { stage: 'eo', moves: parseAlgorithm('R U') },
      { stage: 'eoline', moves: [] },
      { stage: 'f2l', moves: [] },
      { stage: 'll', moves: [] },
    ]);
    const solutionB = makeSolution([
      { stage: 'eo', moves: parseAlgorithm('F') },
      { stage: 'eoline', moves: [] },
      { stage: 'f2l', moves: [] },
      { stage: 'll', moves: [] },
    ]);

    const engineA = createPlayback(cube, solutionA, 0);
    expect(engineA.snapshot.totalMoves).toBe(2);

    const engineB = createPlayback(cube, solutionB, 0);
    expect(engineB.snapshot.totalMoves).toBe(1);
    expect(engineB.snapshot.solution.moves[0]?.symbol).toBe('F');

    // Engine A is unaffected by creating engine B (no shared state).
    expect(engineA.snapshot.totalMoves).toBe(2);
    expect(engineA.snapshot.moveIndex).toBe(0);
  });

  it('stops at the final move during step-by-step advance', () => {
    const cube = createSolvedCube();
    const solution = makeSolution([
      { stage: 'eo', moves: parseAlgorithm('R') },
      { stage: 'eoline', moves: [] },
      { stage: 'f2l', moves: [] },
      { stage: 'll', moves: [] },
    ]);

    const engine = createPlayback(cube, solution, 0);
    expect(engine.snapshot.isAtEnd).toBe(false);

    const result = engine.next();
    expect(result.changed).toBe(true);
    expect(engine.snapshot.isAtEnd).toBe(true);
    expect(result.snapshot.cube).toEqual(
      applyMoves(createSolvedCube(), parseAlgorithm('R')),
    );
  });

  it('handles empty algorithms gracefully', () => {
    const cube = createSolvedCube();
    const solution = makeSolution([
      { stage: 'eo', moves: [] },
      { stage: 'eoline', moves: [] },
      { stage: 'f2l', moves: [] },
      { stage: 'll', moves: [] },
    ]);

    const engine = createPlayback(cube, solution, 0);
    expect(engine.snapshot.totalMoves).toBe(0);
    expect(engine.snapshot.isAtStart).toBe(true);
    expect(engine.snapshot.isAtEnd).toBe(true);
    expect(engine.snapshot.currentStage).toBeNull();

    // Next and previous should not change anything.
    expect(engine.next().changed).toBe(false);
    expect(engine.previous().changed).toBe(false);
    expect(engine.reset().changed).toBe(false);
  });

  it('rejects invalid move indices without changing state', () => {
    const cube = createSolvedCube();
    const solution = makeSolution([
      { stage: 'eo', moves: parseAlgorithm('R') },
      { stage: 'eoline', moves: [] },
      { stage: 'f2l', moves: [] },
      { stage: 'll', moves: [] },
    ]);

    const engine = createPlayback(cube, solution, 0);

    // Invalid indices should not change state.
    expect(engine.jumpToMove(-1).changed).toBe(false);
    expect(engine.jumpToMove(999).changed).toBe(false);
    expect(engine.jumpToMove(1.5).changed).toBe(false);
    expect(engine.snapshot.moveIndex).toBe(0);

    // Valid jump should work.
    expect(engine.jumpToMove(1).changed).toBe(true);
    expect(engine.snapshot.moveIndex).toBe(1);
  });

  it('jumps to stage boundaries correctly', () => {
    const cube = createSolvedCube();
    const solution = makeSolution([
      { stage: 'eo', moves: parseAlgorithm('R U R\'') },
      { stage: 'eoline', moves: parseAlgorithm('D') },
      { stage: 'f2l', moves: parseAlgorithm('R U') },
      { stage: 'll', moves: parseAlgorithm('R2 U2') },
    ]);

    const engine = createPlayback(cube, solution, 10); // Start at end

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
    expect(r3.snapshot.moveInStage).toBe(0);
  });

  it('precomputes all prefix states for O(1) jumps', () => {
    const cube = createSolvedCube();
    const moves = parseAlgorithm('R U R\' U\' F2');
    const solution = makeSolution([
      { stage: 'eo', moves },
      { stage: 'eoline', moves: [] },
      { stage: 'f2l', moves: [] },
      { stage: 'll', moves: [] },
    ]);

    const engine = createPlayback(cube, solution, 0);
    const expectedFinal = applyMoves(createSolvedCube(), moves);

    // Jump directly to end.
    engine.jumpToMove(5);
    expect(engine.snapshot.moveIndex).toBe(5);
    expect(engine.snapshot.isAtEnd).toBe(true);
    expect(engine.snapshot.cube).toEqual(expectedFinal);

    // Jump back to middle.
    engine.jumpToMove(2);
    expect(engine.snapshot.moveIndex).toBe(2);
    const expectedMiddle = applyMoves(createSolvedCube(), moves.slice(0, 2));
    expect(engine.snapshot.cube).toEqual(expectedMiddle);
  });
});

describe('Playback snapshot type safety', () => {
  it('snapshot includes all required fields', () => {
    const cube = createSolvedCube();
    const solution = makeSolution([
      { stage: 'eo', moves: parseAlgorithm('R') },
      { stage: 'eoline', moves: [] },
      { stage: 'f2l', moves: [] },
      { stage: 'll', moves: [] },
    ]);

    const engine = createPlayback(cube, solution, 0);
    const snapshot = engine.snapshot;

    expect(typeof snapshot.moveIndex).toBe('number');
    expect(typeof snapshot.totalMoves).toBe('number');
    expect(snapshot.cube).toBeDefined();
    expect(
      ['eo', 'eoline', 'f2l', 'll', null],
    ).toContain(snapshot.currentStage);
    expect([null, 'number']).toContain(typeof snapshot.moveInStage);
    expect(typeof snapshot.isAtStart).toBe('boolean');
    expect(typeof snapshot.isAtEnd).toBe('boolean');
    expect(snapshot.solution).toBe(solution);
  });

  it('createSnapshot returns null for out-of-range indices', () => {
    const cube = createSolvedCube();
    const solution = makeSolution([
      { stage: 'eo', moves: parseAlgorithm('R') },
      { stage: 'eoline', moves: [] },
      { stage: 'f2l', moves: [] },
      { stage: 'll', moves: [] },
    ]);

    // Import createSnapshot from the solver module.
    expect(createSnapshot(cube, solution, -1)).toBeNull();
    expect(createSnapshot(cube, solution, 999)).toBeNull();
    expect(createSnapshot(cube, solution, 1.5)).toBeNull();

    const snap = createSnapshot(cube, solution, 0);
    expect(snap).not.toBeNull();
    expect(snap!.moveIndex).toBe(0);
  });
});
