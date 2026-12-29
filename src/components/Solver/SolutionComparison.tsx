/**
 * SolutionComparison — side-by-side comparison table of all solutions.
 */

import type { VerifiedSolution } from '../../solver';
import { stageMoveCounts } from '../../solver';
import './Solver.css';

interface SolutionComparisonProps {
  solutions: readonly VerifiedSolution[];
  selectedIndex: number | null;
}

export function SolutionComparison({
  solutions,
  selectedIndex,
}: SolutionComparisonProps) {
  if (solutions.length < 2) return null;

  return (
    <section className="solution-comparison" aria-label="Solution comparison">
      <div className="solution-comparison__header">
        <span className="solution-comparison__title">Comparison</span>
        {solutions.length > 1 && (
          <span style={{ fontSize: '0.68rem', color: 'var(--muted)' }}>
            Comparing {solutions.length} solutions
          </span>
        )}
      </div>

      <table className="comparison-table" aria-label="Stage move count comparison">
        <thead>
          <tr>
            <th>Stage</th>
            {solutions.map((_, index) => (
              <th key={index}>
                Sol #{index + 1}{selectedIndex === index ? ' *' : ''}
              </th>
            ))}
            <th>Diff (vs #1)</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td style={{ fontWeight: 600, color: 'var(--text)' }}>EO</td>
            {solutions.map((solution) => {
              const counts = stageMoveCounts(solution);
              return (
                <td key={solution.length} className="stage-total">
                  {counts.eo}
                </td>
              );
            })}
            <td>-</td>
          </tr>
          <tr>
            <td style={{ fontWeight: 600, color: 'var(--text)' }}>EOLine</td>
            {solutions.map((solution) => {
              const counts = stageMoveCounts(solution);
              return (
                <td key={solution.length} className="stage-total">
                  {counts.eoline}
                </td>
              );
            })}
            <td>-</td>
          </tr>
          <tr>
            <td style={{ fontWeight: 600, color: 'var(--text)' }}>F2L</td>
            {solutions.map((solution) => {
              const counts = stageMoveCounts(solution);
              return (
                <td key={solution.length} className="stage-total">
                  {counts.f2l}
                </td>
              );
            })}
            <td>-</td>
          </tr>
          <tr>
            <td style={{ fontWeight: 600, color: 'var(--text)' }}>LL</td>
            {solutions.map((solution) => {
              const counts = stageMoveCounts(solution);
              return (
                <td key={solution.length} className="stage-total">
                  {counts.ll}
                </td>
              );
            })}
            <td>-</td>
          </tr>
          <tr style={{ borderTop: '1px solid rgba(255,255,255,0.08)' }}>
            <td style={{ fontWeight: 700, color: 'var(--text)' }}>Total</td>
            {solutions.map((solution) => (
              <td key={solution.length} className="stage-total">
                {solution.length}
              </td>
            ))}
            <td>-</td>
          </tr>
        </tbody>
      </table>

      <p style={{ marginTop: 10, fontSize: '0.68rem', color: 'var(--muted-2)' }}>
        * = currently selected for playback. All solutions are genuine and
        fully verified.
      </p>
    </section>
  );
}
