import type { ValidationResult } from '../../cube';
import { Icon } from '../ui/Icon';
import './ValidationPanel.css';

export interface ValidationPanelProps {
  validation: ValidationResult;
}

/**
 * Live legality report for the stickers in the editor. Shows all seven
 * physical checks with plain-language explanations and lists piece-level
 * details for corners and edges when a check fails.
 */
export function ValidationPanel({ validation }: ValidationPanelProps) {
  const { valid, checks, errors } = validation;
  const detailErrors = errors.filter(
    (error) => error.check === 'corners' || error.check === 'edges',
  );

  return (
    <section
      className={`card validation-panel${valid ? ' is-valid' : ' is-invalid'}`}
      aria-labelledby="validation-title"
      data-testid="validation-panel"
    >
      <header className="card__header">
        <div>
          <p className="eyebrow">Legality</p>
          <h2 id="validation-title" className="card__title">
            Cube validation
          </h2>
        </div>
        <span
          className={`status-badge ${valid ? 'status-badge--ok' : 'status-badge--bad'}`}
          data-testid="validation-status"
          role="status"
        >
          <Icon name={valid ? 'check' : 'alert'} size={14} />
          {valid ? 'Valid state' : 'Invalid state'}
        </span>
      </header>

      <p className="validation-panel__lead" data-testid="validation-lead">
        {valid
          ? 'All legality checks pass. This cube is physically reachable and ready for the ZZ solver.'
          : `${errors.length} ${errors.length === 1 ? 'issue' : 'issues'} found. Fix the checks marked in red — the solver will not run on an invalid cube.`}
      </p>

      <ul className="checks" data-testid="validation-checks">
        {checks.map((check) => (
          <li
            key={check.id}
            className={`check check--${check.status}`}
            data-testid={`check-${check.id}`}
            data-status={check.status}
          >
            <span className="check__icon" aria-hidden="true">
              <Icon
                name={check.status === 'pass' ? 'check' : check.status === 'fail' ? 'x' : 'minus'}
                size={13}
              />
            </span>
            <div className="check__body">
              <span className="check__label">
                {check.label}
                <span className="sr-only"> — {check.status}</span>
              </span>
              <span className="check__message">{check.message}</span>
            </div>
          </li>
        ))}
      </ul>

      {detailErrors.length > 0 && (
        <div className="issue-list" data-testid="validation-issues">
          <p className="issue-list__title">Piece details</p>
          <ul>
            {detailErrors.map((error, index) => (
              <li key={`${error.code}-${index}`}>{error.message}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
