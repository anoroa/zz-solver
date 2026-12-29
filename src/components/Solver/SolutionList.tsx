/**
 * SolutionList — renders a list of solution cards.
 */

import type { VerifiedSolution } from '../../solver';
import { SolutionCard } from './SolutionCard';
import './Solver.css';

interface SolutionListProps {
  solutions: readonly VerifiedSolution[];
  selectedIndex: number | null;
  onSelect: (solution: VerifiedSolution) => void;
}

export function SolutionList({
  solutions,
  selectedIndex,
  onSelect,
}: SolutionListProps) {
  if (solutions.length === 0) return null;

  return (
    <div className="solution-list" aria-label="Solutions">
      {solutions.map((solution, index) => (
        <SolutionCard
          key={index}
          solution={solution}
          index={index}
          selected={selectedIndex === index}
          onSelect={onSelect}
        />
      ))}
    </div>
  );
}
