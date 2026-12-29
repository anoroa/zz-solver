import { MOVE_SYMBOLS } from '../cube';
import type { Move } from '../cube';
import { STAGE_ORDER } from './stages';
import type { Solution, StageAlgorithm, StageId } from './types';

function cloneMove(move: Move): Move {
  return { symbol: move.symbol, amount: move.amount };
}

function isMove(value: unknown): value is Move {
  if (value === null || typeof value !== 'object') return false;
  const { symbol, amount } = value as { symbol?: unknown; amount?: unknown };
  return (
    typeof symbol === 'string' &&
    (MOVE_SYMBOLS as readonly string[]).includes(symbol) &&
    (amount === 1 || amount === 2 || amount === 3)
  );
}

/**
 * Build one stage algorithm and its cumulative boundary.
 *
 * `startIndex` is the number of moves that precede this stage in the complete
 * solution; `endIndex` is derived as `startIndex + moves.length`. Moves are
 * cloned so later mutation of the caller's array cannot corrupt the stage.
 */
export function createStageAlgorithm(
  stage: StageId,
  moves: readonly Move[],
  startIndex: number,
): StageAlgorithm {
  if (!STAGE_ORDER.includes(stage)) {
    throw new RangeError(`Unknown ZZ stage "${String(stage)}".`);
  }
  if (!Number.isInteger(startIndex) || startIndex < 0) {
    throw new RangeError('Stage startIndex must be a non-negative integer.');
  }
  const cloned = moves.map(cloneMove);
  return {
    stage,
    moves: cloned,
    startIndex,
    endIndex: startIndex + cloned.length,
  };
}

export type SolutionStructureResult =
  | { readonly ok: true; readonly solution: Solution }
  | { readonly ok: false; readonly message: string };

/**
 * Validate a solution candidate's structure and return a defensive copy.
 *
 * Checks are deliberately defensive because `verifySolution` accepts a
 * candidate from outside the type system and must reject malformed stage
 * boundaries or flattened moves rather than trusting them. Invariants:
 *
 * - stage ids are valid, unique and in ZZ order (`eo`, `eoline`, `f2l`, `ll`);
 * - `startIndex` / `endIndex` are integers, `endIndex - startIndex` equals the
 *   stage's move count, the first stage starts at 0 and every following stage
 *   starts exactly where the previous one ended;
 * - every move has a valid symbol and amount;
 * - `solution.moves` is exactly the concatenation of the stage algorithms and
 *   `solution.length === solution.moves.length`;
 * - the metric is `HTM`.
 */
export function validateSolution(candidate: unknown): SolutionStructureResult {
  if (candidate === null || typeof candidate !== 'object') {
    return { ok: false, message: 'Solution must be an object.' };
  }

  const raw = candidate as {
    metric?: unknown;
    stages?: unknown;
    moves?: unknown;
    length?: unknown;
  };

  if (raw.metric !== 'HTM') {
    return { ok: false, message: 'Solution metric must be "HTM".' };
  }
  if (!Array.isArray(raw.stages)) {
    return { ok: false, message: 'Solution stages must be an array.' };
  }
  if (!Array.isArray(raw.moves)) {
    return { ok: false, message: 'Solution moves must be an array.' };
  }

  const stages: StageAlgorithm[] = [];
  const flattened: Move[] = [];
  let previousStageIndex = -1;
  let expectedStart = 0;

  for (let s = 0; s < raw.stages.length; s++) {
    const rawStage = raw.stages[s] as {
      stage?: unknown;
      moves?: unknown;
      startIndex?: unknown;
      endIndex?: unknown;
    } | null;

    if (rawStage === null || typeof rawStage !== 'object') {
      return { ok: false, message: `Solution stage ${s} must be an object.` };
    }

    const stage = rawStage.stage;
    if (typeof stage !== 'string' || !STAGE_ORDER.includes(stage as StageId)) {
      return { ok: false, message: `Solution stage ${s} has an unknown stage id.` };
    }
    const stageId = stage as StageId;
    const stageOrder = STAGE_ORDER.indexOf(stageId);
    if (stageOrder <= previousStageIndex) {
      return {
        ok: false,
        message: `Solution stages must be unique and in order (${STAGE_ORDER.join(' → ')}); stage ${s} is "${stageId}".`,
      };
    }
    previousStageIndex = stageOrder;

    if (!Array.isArray(rawStage.moves)) {
      return { ok: false, message: `Solution stage "${stageId}" moves must be an array.` };
    }

    const { startIndex, endIndex } = rawStage;
    if (!Number.isInteger(startIndex) || !Number.isInteger(endIndex)) {
      return {
        ok: false,
        message: `Solution stage "${stageId}" must have integer startIndex and endIndex.`,
      };
    }
    if ((startIndex as number) !== expectedStart) {
      return {
        ok: false,
        message: `Solution stage "${stageId}" starts at move ${String(startIndex)}, expected ${expectedStart} (stages must cover the algorithm contiguously from 0).`,
      };
    }
    if ((endIndex as number) - (startIndex as number) !== rawStage.moves.length) {
      return {
        ok: false,
        message: `Solution stage "${stageId}" has endIndex ${String(endIndex)} but ${rawStage.moves.length} moves starting at ${String(startIndex)}.`,
      };
    }

    const stageMoves: Move[] = [];
    for (const rawMove of rawStage.moves) {
      if (!isMove(rawMove)) {
        return {
          ok: false,
          message: `Solution stage "${stageId}" contains an invalid move (expected symbol U/R/F/D/L/B/M/E/S/x/y/z and amount 1, 2 or 3).`,
        };
      }
      stageMoves.push(cloneMove(rawMove));
    }

    stages.push({
      stage: stageId,
      moves: stageMoves,
      startIndex: startIndex as number,
      endIndex: endIndex as number,
    });
    for (const move of stageMoves) flattened.push(cloneMove(move));
    expectedStart = endIndex as number;
  }

  if (raw.moves.length !== flattened.length) {
    return {
      ok: false,
      message: `Solution moves has length ${raw.moves.length}, but the stage algorithms contain ${flattened.length} moves.`,
    };
  }
  for (let i = 0; i < flattened.length; i++) {
    const move = raw.moves[i];
    if (!isMove(move)) {
      return { ok: false, message: `Solution move ${i} is not a valid move.` };
    }
    if (move.symbol !== flattened[i].symbol || move.amount !== flattened[i].amount) {
      return {
        ok: false,
        message: `Solution move ${i} (${move.symbol}${move.amount}) does not match the concatenated stage algorithms.`,
      };
    }
  }
  if (raw.length !== flattened.length) {
    return {
      ok: false,
      message: `Solution length is ${String(raw.length)}, expected ${flattened.length}.`,
    };
  }

  const moves = flattened.map(cloneMove);
  return {
    ok: true,
    solution: {
      metric: 'HTM',
      stages,
      moves,
      length: moves.length,
    },
  };
}

/**
 * Assemble a `Solution` from stage algorithms, preserving every stage's moves
 * and cumulative boundaries. Throws a `RangeError` with the validation reason
 * when the boundaries are not contiguous or the moves are inconsistent.
 */
export function buildSolution(stages: readonly StageAlgorithm[]): Solution {
  const candidate: Solution = {
    metric: 'HTM',
    stages,
    moves: stages.flatMap((stage) => stage.moves),
    length: stages.reduce((total, stage) => total + stage.moves.length, 0),
  };
  const checked = validateSolution(candidate);
  if (!checked.ok) {
    throw new RangeError(`Invalid solution: ${checked.message}`);
  }
  return checked.solution;
}

/** Find one stage's algorithm (with its cumulative boundaries) by id. */
export function findStageAlgorithm(
  solution: Solution,
  stage: StageId,
): StageAlgorithm | undefined {
  return solution.stages.find((entry) => entry.stage === stage);
}
