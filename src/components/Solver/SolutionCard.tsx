/**
 * SolutionCard — a single solution in the list, with select action.
 */

import { useCallback } from 'react';
import type { VerifiedSolution } from '../../solver';
import { formatAlgorithm } from '../../solver';
import { useCopyToClipboard } from '../../hooks/useCopyToClipboard';
import { StageSummary } from './StageSummary';
import './Solver.css';

interface SolutionCardProps {
  solution: VerifiedSolution;
  index: number;
  selected: boolean;
  onSelect: (solution: VerifiedSolution) => void;
}

export function SolutionCard({
  solution,
  index,
  selected,
  onSelect,
}: SolutionCardProps) {
  const { copy, copied } = useCopyToClipboard();
  const algorithmText = formatAlgorithm(solution.moves);

  const handleCopy = useCallback(async () => {
    await copy(algorithmText);
  }, [algorithmText, copy]);

  const handleSelect = useCallback(() => {
    onSelect(solution);
  }, [onSelect, solution]);

  return (
    <button
      type="button"
      className={`solution-card${selected ? ' solution-card--selected' : ''}`}
      onClick={handleSelect}
      aria-pressed={selected}
      aria-label={`Solution ${index + 1}: ${algorithmText}`}
    >
      <div className="solution-card__header">
        <span className="solution-card__number">{index + 1}</span>
        <span className="solution-card__title">Solution #{index + 1}</span>
        <span className="solution-card__total">{solution.length} HTM</span>
      </div>
      <StageSummary solution={solution} />
      <div className="solution-card__algorithm">{algorithmText}</div>
      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
        <button
          type="button"
          className="solution-card__button"
          onClick={handleSelect}
          disabled={selected}
        >
          {selected ? 'Playing' : 'Select & Play'}
        </button>
        <button
          type="button"
          className="copy-btn"
          onClick={handleCopy}
          aria-label={copied ? 'Algorithm copied' : 'Copy algorithm'}
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
    </button>
  );
}
