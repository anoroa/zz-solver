/**
 * StageSummary — displays per-stage move counts for a solution.
 */

import type { VerifiedSolution } from '../../solver';
import { stageMoveCounts } from '../../solver';
import './Solver.css';

interface StageSummaryProps {
  solution: VerifiedSolution;
}

const STAGE_LABELS: Readonly<Record<'eo' | 'eoline' | 'f2l' | 'll', string>> = {
  eo: 'EO',
  eoline: 'EOLine',
  f2l: 'F2L',
  ll: 'LL',
};

const STAGE_TONES: Readonly<Record<'eo' | 'eoline' | 'f2l' | 'll', string>> = {
  eo: 'var(--tone-eo)',
  eoline: 'var(--tone-eoline)',
  f2l: 'var(--tone-f2l)',
  ll: 'var(--tone-ll)',
};

export function StageSummary({ solution }: StageSummaryProps) {
  const counts = stageMoveCounts(solution);

  return (
    <div className="solution-card__stages" aria-label="Stage move counts">
      {['eo', 'eoline', 'f2l', 'll'].map((stage) => (
        <div
          key={stage}
          className="stage-count"
          style={{ color: STAGE_TONES[stage as keyof typeof STAGE_TONES] }}
        >
          <span className="stage-count__label">{STAGE_LABELS[stage as keyof typeof STAGE_LABELS]}</span>
          <span className="stage-count__value">{counts[stage as keyof typeof counts]}</span>
        </div>
      ))}
    </div>
  );
}
