/**
 * UI-independent solution playback engine.
 *
 * Replays a verified ZZ solution move by move using the actual cube move
 * engine. Every playback state is reproducible from the original cube and
 * the selected solution's flattened move list. The engine never mutates the
 * original cube or any shared constants.
 *
 * Features:
 *   - next/previous single-move stepping
 *   - jump to arbitrary move index
 *   - jump to stage boundaries (start of a named stage)
 *   - reset to the initial state
 *   - current stage identification by move index
 *   - current cube state at any point
 *   - safe handling of empty algorithms and invalid indices
 */

import {
  applyMove,
  applyMoves,
  cloneCubieCube,
  type CubieCube,
  type Move,
} from '../cube';
import type { VerifiedSolution } from './types';

/**
 * Snapshot of the playback engine at a given point in time.
 */
export interface PlaybackSnapshot {
  /** Current move index (number of moves applied so far, 0..length). */
  readonly moveIndex: number;
  /** Total number of moves in the selected solution. */
  readonly totalMoves: number;
  /** Current cube state after applying `moveIndex` moves. */
  readonly cube: CubieCube;
  /** The stage that contains the next move, or null if no moves remain. */
  readonly currentStage: 'eo' | 'eoline' | 'f2l' | 'll' | null;
  /** The index of the next move within its stage (0-based), or null. */
  readonly moveInStage: number | null;
  /** True when at the initial state (no moves applied). */
  readonly isAtStart: boolean;
  /** True when all moves have been applied. */
  readonly isAtEnd: boolean;
  /** The currently selected solution. */
  readonly solution: VerifiedSolution;
}

/**
 * Result of `next()` or `previous()`: whether the move changed and the new
 * snapshot.
 */
export interface PlaybackStepResult {
  readonly changed: boolean;
  readonly snapshot: PlaybackSnapshot;
}

/**
 * Create a playback engine for a verified solution.
 *
 * @param initialCube - The original cube state (never mutated).
 * @param solution - The verified solution to play back.
 * @param startMoveIndex - Optional initial move index (default 0).
 */
export function createPlayback(
  initialCube: CubieCube,
  solution: VerifiedSolution,
  startMoveIndex?: number,
): PlaybackEngine {
  return new PlaybackEngineImpl(initialCube, solution, startMoveIndex ?? 0);
}

/**
 * Public interface for the playback engine.
 */
export interface PlaybackEngine {
  /** Current read-only snapshot. */
  readonly snapshot: PlaybackSnapshot;
  /** The currently selected solution. */
  readonly solution: VerifiedSolution;

  /** Advance one move. Returns false if already at the end. */
  next(): PlaybackStepResult;
  /** Go back one move. Returns false if already at the start. */
  previous(): PlaybackStepResult;
  /** Jump to a specific move index (0..totalMoves). Returns false if invalid. */
  jumpToMove(moveIndex: number): PlaybackStepResult;
  /** Jump to the start of the named stage. Returns false if stage not found. */
  jumpToStage(stage: 'eo' | 'eoline' | 'f2l' | 'll'): PlaybackStepResult;
  /** Reset to the initial state (move index 0). */
  reset(): PlaybackStepResult;
  /** Select a different solution and reset to its start. */
  selectSolution(solution: VerifiedSolution): PlaybackStepResult;
}

/** Internal implementation. */
class PlaybackEngineImpl implements PlaybackEngine {
  private readonly initialCube: CubieCube;
  private _solution: VerifiedSolution;
  private moveIndex: number;
  /** Precomputed cube states after each prefix of moves. Index i = state after i moves. */
  private cubeStates: CubieCube[];

  constructor(initialCube: CubieCube, solution: VerifiedSolution, startMoveIndex: number) {
    this.initialCube = cloneCubieCube(initialCube);
    this._solution = solution;
    this.cubeStates = [cloneCubieCube(initialCube)];
    this.moveIndex = 0;

    // Precompute all prefix states so every jump is O(1) and reproducible.
    let state = cloneCubieCube(initialCube);
    for (const move of solution.moves) {
      state = applyMove(state, move);
      this.cubeStates.push(cloneCubieCube(state));
    }

    this.jumpToMoveInternal(Math.min(Math.max(startMoveIndex, 0), solution.moves.length));
  }

  get snapshot(): PlaybackSnapshot {
    return this.buildSnapshot();
  }

  get solution(): VerifiedSolution {
    return this._solution;
  }

  next(): PlaybackStepResult {
    if (this.moveIndex >= this.solution.moves.length) {
      return { changed: false, snapshot: this.buildSnapshot() };
    }
    return this.jumpToMoveInternal(this.moveIndex + 1);
  }

  previous(): PlaybackStepResult {
    if (this.moveIndex <= 0) {
      return { changed: false, snapshot: this.buildSnapshot() };
    }
    return this.jumpToMoveInternal(this.moveIndex - 1);
  }

  jumpToMove(moveIndex: number): PlaybackStepResult {
    if (!Number.isInteger(moveIndex) || moveIndex < 0 || moveIndex > this.solution.moves.length) {
      return { changed: false, snapshot: this.buildSnapshot() };
    }
    return this.jumpToMoveInternal(moveIndex);
  }

  jumpToStage(stage: 'eo' | 'eoline' | 'f2l' | 'll'): PlaybackStepResult {
    const stageEntry = this.solution.stages.find((s) => s.stage === stage);
    if (!stageEntry) {
      return { changed: false, snapshot: this.buildSnapshot() };
    }
    return this.jumpToMoveInternal(stageEntry.startIndex);
  }

  reset(): PlaybackStepResult {
    return this.jumpToMoveInternal(0);
  }

  selectSolution(solution: VerifiedSolution): PlaybackStepResult {
    this._solution = solution;
    this.cubeStates = [cloneCubieCube(this.initialCube)];
    let state = cloneCubieCube(this.initialCube);
    for (const move of solution.moves) {
      state = applyMove(state, move);
      this.cubeStates.push(cloneCubieCube(state));
    }
    return this.jumpToMoveInternal(0);
  }

  private jumpToMoveInternal(moveIndex: number): PlaybackStepResult {
    const previousIndex = this.moveIndex;
    this.moveIndex = moveIndex;
    const changed = this.moveIndex !== previousIndex;
    return { changed, snapshot: this.buildSnapshot() };
  }

  private buildSnapshot(): PlaybackSnapshot {
    const { stages, length } = this._solution;
    const cube = this.cubeStates[this.moveIndex];
    const isAtStart = this.moveIndex === 0;
    const isAtEnd = this.moveIndex === length;

    // Find which stage contains the next move (the move at moveIndex, 0-based).
    let currentStage: 'eo' | 'eoline' | 'f2l' | 'll' | null = null;
    let moveInStage: number | null = null;

    if (!isAtEnd) {
      for (const stage of stages) {
        if (this.moveIndex >= stage.startIndex && this.moveIndex < stage.endIndex) {
          currentStage = stage.stage;
          moveInStage = this.moveIndex - stage.startIndex;
          break;
        }
      }
    }

    return {
      moveIndex: this.moveIndex,
      totalMoves: length,
      cube: cloneCubieCube(cube),
      currentStage,
      moveInStage,
      isAtStart,
      isAtEnd,
      solution: this.solution,
    };
  }
}

/**
 * Create a playback snapshot without constructing a full engine. Useful for
 * deriving a static snapshot from a solution and a move index.
 *
 * @param initialCube - The original cube state.
 * @param solution - The verified solution.
 * @param moveIndex - The move index (0..totalMoves).
 */
export function createSnapshot(
  initialCube: CubieCube,
  solution: VerifiedSolution,
  moveIndex: number,
): PlaybackSnapshot | null {
  if (!Number.isInteger(moveIndex) || moveIndex < 0 || moveIndex > solution.moves.length) {
    return null;
  }

  const cube = applyMoves(cloneCubieCube(initialCube), solution.moves.slice(0, moveIndex));
  const length = solution.moves.length;
  const isAtStart = moveIndex === 0;
  const isAtEnd = moveIndex === length;

  let currentStage: 'eo' | 'eoline' | 'f2l' | 'll' | null = null;
  let moveInStage: number | null = null;

  if (!isAtEnd) {
    for (const stage of solution.stages) {
      if (moveIndex >= stage.startIndex && moveIndex < stage.endIndex) {
        currentStage = stage.stage;
        moveInStage = moveIndex - stage.startIndex;
        break;
      }
    }
  }

  return {
    moveIndex,
    totalMoves: length,
    cube,
    currentStage,
    moveInStage,
    isAtStart,
    isAtEnd,
    solution,
  };
}

/**
 * Get the move at a given index within a solution, or undefined if out of range.
 */
export function getMoveAt(
  solution: VerifiedSolution,
  moveIndex: number,
): Move | undefined {
  if (moveIndex < 0 || moveIndex >= solution.moves.length) return undefined;
  return solution.moves[moveIndex];
}

/**
 * Get the stage boundary information for a solution: each stage's start and
 * end indices in the flattened move list.
 */
export function stageBoundaries(solution: VerifiedSolution): Array<{
  readonly stage: 'eo' | 'eoline' | 'f2l' | 'll';
  readonly startIndex: number;
  readonly endIndex: number;
  readonly moveCount: number;
}> {
  return solution.stages.map((stage) => ({
    stage: stage.stage,
    startIndex: stage.startIndex,
    endIndex: stage.endIndex,
    moveCount: stage.moves.length,
  }));
}