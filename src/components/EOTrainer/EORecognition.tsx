/**
 * EORecognition — EO recognition training mode.
 *
 * Shows a cube case and lets the user assess which edges are oriented vs
 * flipped. Submits the assessment and shows detailed feedback.
 */

import { useCallback } from 'react';
import { Icon } from '../ui/Icon';
import {
  type EoAssessmentResult,
  type EoCase,
} from '../../solver/eo-training';
import { EDGE_LABELS } from '../../solver/eo-training';
import './EOTrainer.css';

interface EORecognitionProps {
  case: EoCase;
  userAssessment: readonly boolean[];
  setEdgeAssessment: (edgeIndex: number, oriented: boolean) => void;
  setAllAssessments: (assessments: readonly boolean[]) => void;
  submitAssessment: () => EoAssessmentResult | null;
  lastAssessmentResult: EoAssessmentResult | null;
  assessmentSubmitted: boolean;
}

export function EORecognition({
  case: eocase,
  userAssessment,
  setEdgeAssessment,
  setAllAssessments,
  submitAssessment,
  lastAssessmentResult,
  assessmentSubmitted,
}: EORecognitionProps) {
  const handleToggleEdge = useCallback(
    (edgeIndex: number) => {
      setEdgeAssessment(edgeIndex, !userAssessment[edgeIndex]);
    },
    [userAssessment, setEdgeAssessment],
  );

  const handleSubmit = useCallback(() => {
    submitAssessment();
  }, [submitAssessment]);

  const handleReset = useCallback(() => {
    setAllAssessments(Array(12).fill(true));
  }, [setAllAssessments]);

  const edgeButtonClass = (index: number): string => {
    let cls = 'eo-edge-button';
    if (assessmentSubmitted && lastAssessmentResult) {
      if (lastAssessmentResult.correctIndices.includes(index)) {
        cls += ' eo-edge-button--correct';
      } else if (lastAssessmentResult.incorrectIndices.includes(index)) {
        cls += ' eo-edge-button--incorrect';
      }
    } else if (userAssessment[index]) {
      cls += ' eo-edge-button--active';
    }
    return cls;
  };

  return (
    <div className="eo-recognition">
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
          <span className="eo-case-stat__label">Difficulty</span>
          <span className="eo-case-stat__value">{eocase.difficulty}</span>
        </div>
        <div className="eo-case-stat">
          <span className="eo-case-stat__label">EO solved</span>
          <span className={`eo-case-stat__value eo-case-stat__value--solved`}>
            {eocase.isSolved ? 'Yes' : 'No'}
          </span>
        </div>
      </div>

      <p style={{ fontSize: '0.76rem', color: 'var(--muted)', marginBottom: 8 }}>
        Assess each edge: tap to toggle between <strong>Oriented</strong> and
        <strong>Flipped</strong>, then submit.
      </p>

      <div className="eo-assessment-grid" aria-label="Edge orientation assessment">
        {EDGE_LABELS.map((label, index) => (
          <button
            key={label}
            type="button"
            className={edgeButtonClass(index)}
            onClick={() => handleToggleEdge(index)}
            aria-pressed={userAssessment[index]}
            disabled={assessmentSubmitted}
            title={`${label}: ${userAssessment[index] ? 'Oriented' : 'Flipped'}`}
          >
            <span className="eo-edge-button__name">{label}</span>
            <span className="eo-edge-button__state">
              {userAssessment[index] ? 'Oriented' : 'Flipped'}
            </span>
          </button>
        ))}
      </div>

      <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
        <button
          type="button"
          className="btn btn--ghost"
          onClick={handleReset}
          disabled={assessmentSubmitted}
        >
          <Icon name="reset" size={14} />
          Reset assessments
        </button>
        <button
          type="button"
          className="btn btn--primary"
          onClick={handleSubmit}
          disabled={assessmentSubmitted}
        >
          <Icon name="target" size={14} />
          Submit assessment
        </button>
      </div>

      {lastAssessmentResult && (
        <div
          className={`eo-feedback${
            lastAssessmentResult.isPerfect ? ' eo-feedback--perfect' : ' eo-feedback--partial'
          }`}
        >
          <h3
            className={`eo-feedback__title${
              lastAssessmentResult.isPerfect ? ' eo-feedback__title--perfect' : ' eo-feedback__title--partial'
            }`}
          >
            {lastAssessmentResult.isPerfect
              ? 'Perfect! All edges identified correctly.'
              : `${lastAssessmentResult.correctCount}/12 correct — keep practising.`}
          </h3>
          <p className="eo-feedback__summary">
            {lastAssessmentResult.correctCount} correct ·
            {lastAssessmentResult.incorrectCount} incorrect
          </p>
          {lastAssessmentResult.incorrectIndices.length > 0 && (
            <div className="eo-feedback__edges">
              <span style={{ fontSize: '0.68rem', color: 'var(--muted-2)', marginBottom: 4, display: 'block' }}>
                Misidentified edges:
              </span>
              {lastAssessmentResult.incorrectIndices.map((index) => (
                <div
                  key={index}
                  className="eo-feedback__edge eo-feedback__edge--incorrect"
                >
                  <span className="eo-feedback__icon">✗</span>
                  {EDGE_LABELS[index]} — actual:{' '}
                  {lastAssessmentResult.actual[index] ? 'Oriented' : 'Flipped'}
                </div>
              ))}
            </div>
          )}
          {lastAssessmentResult.correctIndices.length > 0 && (
            <div className="eo-feedback__edges">
              <span style={{ fontSize: '0.68rem', color: 'var(--muted-2)', marginBottom: 4, display: 'block' }}>
                Correctly identified:
              </span>
              {lastAssessmentResult.correctIndices.map((index) => (
                <div
                  key={index}
                  className="eo-feedback__edge eo-feedback__edge--correct"
                >
                  <span className="eo-feedback__icon">✓</span>
                  {EDGE_LABELS[index]}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
