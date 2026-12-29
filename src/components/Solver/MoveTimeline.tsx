/**
 * MoveTimeline — slider showing current move position within a solution.
 */

import type { VerifiedSolution } from '../../solver';
import { formatMove } from '../../solver';
import './Solver.css';

interface MoveTimelineProps {
  solution: VerifiedSolution;
  moveIndex: number;
  onJump: (moveIndex: number) => void;
}

export function MoveTimeline({
  solution,
  moveIndex,
  onJump,
}: MoveTimelineProps) {
  const { moves, length } = solution;
  const currentMove = moveIndex > 0 && moveIndex <= length ? moves[moveIndex - 1] : null;

  const handleSliderChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const value = parseInt(event.target.value, 10);
    if (!Number.isNaN(value)) onJump(value);
  };

  return (
    <div className="playback-timeline" aria-label="Move timeline">
      <span className="playback-timeline__label">
        {moveIndex} / {length}
      </span>
      <input
        type="range"
        min="0"
        max={length}
        value={moveIndex}
        onChange={handleSliderChange}
        className="playback-timeline__slider"
        aria-label={`Move ${moveIndex} of ${length}`}
      />
      {currentMove && (
        <span className="playback-timeline__label">
          {formatMove(currentMove)}
        </span>
      )}
    </div>
  );
}
