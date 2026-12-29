/**
 * EOExecution — EO execution training mode.
 *
 * Shows a cube case and lets the user apply moves to orient all edges.
 * Tracks move count and detects EO completion.
 */

import { useCallback } from 'react';
import { Icon } from '../ui/Icon';
import type { Move } from '../../cube';
import { formatMove } from '../../solver';
import { type EoCase, type EoExecutionState } from '../../solver/eo-training';
import './EOTrainer.css';

interface EOExecutionProps {
  case: EoCase;
  executionState: EoExecutionState;
  applyMove: (move: Move) => void;
  resetExecution: () => void;
  completeExecution: (solved: boolean) => void;
}

// The EO execution move set: all 18 face turns (no slices/rotations).
const EXECUTION_MOVES: readonly Move[] = [
  { symbol: 'U', amount: 1 }, { symbol: 'U', amount: 2 }, { symbol: 'U', amount: 3 },
  { symbol: 'R', amount: 1 }, { symbol: 'R', amount: 2 }, { symbol: 'R', amount: 3 },
  { symbol: 'F', amount: 1 }, { symbol: 'F', amount: 2 }, { symbol: 'F', amount: 3 },
  { symbol: 'D', amount: 1 }, { symbol: 'D', amount: 2 }, { symbol: 'D', amount: 3 },
  { symbol: 'L', amount: 1 }, { symbol: 'L', amount: 2 }, { symbol: 'L', amount: 3 },
  { symbol: 'B', amount: 1 }, { symbol: 'B', amount: 2 }, { symbol: 'B', amount: 3 },
];

export function EOExecution({
  case: eocase,
  executionState,
  applyMove: applyTrainingMove,
  resetExecution,
  completeExecution,
}: EOExecutionProps) {
  const isSolved = executionState.isSolved;
  const isComplete = executionState.isComplete;
  const moveCount = executionState.moveCount;

  const handleApplyMove = useCallback(
    (move: Move) => {
      applyTrainingMove(move);
    },
    [applyTrainingMove],
  );

  const handleReset = useCallback(() => {
    resetExecution();
  }, [resetExecution]);

  const handleGiveUp = useCallback(() => {
    completeExecution(false);
  }, [completeExecution]);

  return (
    <div className="eo-execution">
      <div className="eo-case-info">
        <div className="eo-case-stat">
          <span className="eo-case-stat__label">Case ID</span>
          <span className="eo-case-stat__value">{eocase.id.slice(-8)}</span>
        </div>
        <div className="eo-case-stat">
          <span className="eo-case-stat__label">Flipped edges</span>
          <span className={`eo-case-stat__value eo-case-stat__value--flipped`}>
            {eocase.flippedCount} / 12
          </span>
        </div>
        <div className="eo-case-stat">
          <span className="eo-case-stat__label">Moves used</span>
          <span className="eo-case-stat__value">{moveCount}</span>
        </div>
        <div className="eo-case-stat">
          <span className="eo-case-stat__label">EO status</span>
          <span className={`eo-case-stat__value ${isSolved ? 'eo-case-stat__value--solved' : ''}`}>
            {isSolved ? 'Solved' : 'In progress'}
          </span>
        </div>
      </div>

      <p style={{ fontSize: '0.76rem', color: 'var(--muted)', marginBottom: 8 }}>
        Apply moves to orient all 12 edges. Use any face turn (U, R, F, D, L,
        B). Slices and rotations are not needed for EO.
      </p>

      <div className="eo-execution__move-input" aria-label="EO move input">
        {EXECUTION_MOVES.map((move) => (
          <button
            key={formatMove(move)}
            type="button"
            className="eo-move-btn"
            onClick={() => handleApplyMove(move)}
            disabled={isComplete}
            title={formatMove(move)}
          >
            {formatMove(move)}
          </button>
        ))}
      </div>

      {isComplete && isSolved && (
        <div
          style={{
            padding: 10,
            background: 'rgba(52, 211, 153, 0.1)',
            border: '1px solid var(--tone-f2l)',
            borderRadius: 8,
            color: 'var(--tone-f2l)',
            fontSize: '0.76rem',
            fontWeight: 600,
            textAlign: 'center',
            marginTop: 8,
          }}
        >
          🎉 EO solved in {moveCount} move{moveCount !== 1 ? 's' : ''}!
        </div>
      )}

      {isComplete && !isSolved && (
        <div
          style={{
            padding: 10,
            background: 'rgba(255, 107, 107, 0.1)',
            border: '1px solid var(--danger)',
            borderRadius: 8,
            color: 'var(--danger-soft)',
            fontSize: '0.76rem',
            fontWeight: 600,
            textAlign: 'center',
            marginTop: 8,
          }}
        >
          EO not yet solved. Keep trying or generate a new case.
        </div>
      )}

      {!isComplete && (
        <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn--ghost"
            onClick={handleReset}
          >
            <Icon name="reset" size={14} />
            Reset
          </button>
          <button
            type="button"
            className="btn btn--ghost"
            onClick={handleGiveUp}
          >
            Give up
          </button>
        </div>
      )}

      {executionState.moves.length && executionState.moves.length > 0 && (
        <div className="eo-move-history">
          <span style={{ fontSize: '0.68rem', color: 'var(--muted-2)', display: 'block', marginBottom: 4 }}>
            Move history:
          </span>
          {executionState.moves.map((move, index) => (
            <span
              key={index}
              className="eo-move-history__move"
            >
              {index + 1}. {formatMove(move)}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
