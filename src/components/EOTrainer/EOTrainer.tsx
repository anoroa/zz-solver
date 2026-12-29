/**
 * EOTrainer — main container for the EO Training Mode.
 *
 * Provides mode selection (recognition, execution, practice), case
 * generation, and routes to the appropriate mode sub-component.
 * Integrates with the existing CubeViewer3D for 3D cube display.
 */

import { Suspense, lazy, useCallback, useState } from 'react';
import { Icon } from '../ui/Icon';
import { useEoTrainer } from '../../hooks/useEoTrainer';
import { EORecognition } from './EORecognition';
import { EOExecution } from './EOExecution';
import './EOTrainer.css';

// Three.js is heavy, so the 3D preview is code-split and loaded on demand.
const CubeViewer3D = lazy(async () => {
  const module = await import('../CubeViewer/CubeViewer3D');
  return { default: module.CubeViewer3D };
});

interface EOTrainerProps {}

export function EOTrainer(_props: EOTrainerProps) {
  const {
    mode,
    setMode,
    currentCase,
    cubeColors,
    generateCase,
    retryCase,
    generateSolvedCase,
    resetStats,
    userAssessment,
    setEdgeAssessment,
    setAllAssessments,
    submitAssessment,
    lastAssessmentResult,
    assessmentSubmitted,
    executionState,
    applyMove: applyTrainingMove,
    resetExecution,
    completeExecution,
  } = useEoTrainer();

  const [difficulty, setDifficulty] = useState<'easy' | 'medium' | 'hard' | 'random'>(
    'random',
  );

  const handleGenerate = useCallback(() => {
    generateCase({ difficulty });
  }, [generateCase, difficulty]);

  const handleDifficultyChange = useCallback(
    (event: React.ChangeEvent<HTMLSelectElement>) => {
      setDifficulty(event.target.value as 'easy' | 'medium' | 'hard' | 'random');
    },
    [],
  );

  const modeLabels: Record<string, { label: string; hint: string }> = {
    recognition: { label: 'EO Recognition', hint: 'Identify which edges are oriented' },
    execution: { label: 'EO Execution', hint: 'Apply moves to orient all edges' },
    practice: { label: 'Practice', hint: 'Random EO cases for repetition' },
  };

  return (
    <section className="eo-trainer" aria-label="EO Trainer">
      <div className="eo-trainer__header">
        <div>
          <h2 className="eo-trainer__title">EO Trainer</h2>
          <p className="eo-trainer__subtitle">
            Practise ZZ edge orientation — identify flipped edges and solve EO.
          </p>
        </div>

        <div className="eo-trainer__mode-selector">
          {(['recognition', 'execution', 'practice'] as const).map((m) => (
            <button
              key={m}
              type="button"
              className={`eo-trainer__mode-btn${
                mode === m ? ' eo-trainer__mode-btn--active' : ''
              }`}
              onClick={() => setMode(m)}
              aria-pressed={mode === m}
            >
              <Icon name="target" size={14} />
              {modeLabels[m].label}
            </button>
          ))}
        </div>

        {mode !== 'recognition' && (
          <div className="eo-trainer__difficulty">
            <span className="eo-trainer__difficulty-label">Difficulty</span>
            <select
              className="eo-trainer__difficulty-select"
              value={difficulty}
              onChange={handleDifficultyChange}
            >
              <option value="random">Random</option>
              <option value="easy">Easy (2–4 flipped)</option>
              <option value="medium">Medium (6–8 flipped)</option>
              <option value="hard">Hard (10+ flipped)</option>
            </select>
          </div>
        )}

        <div className="eo-trainer__actions">
          <button
            type="button"
            className="btn btn--primary"
            onClick={handleGenerate}
            disabled={currentCase !== null && mode !== 'practice'}
          >
            <Icon name="shuffle" size={14} />
            {currentCase === null ? 'Generate case' : 'New case'}
          </button>
          {currentCase && (
            <button
              type="button"
              className="btn btn--ghost"
              onClick={retryCase}
            >
              <Icon name="reset" size={14} />
              Retry
            </button>
          )}
          {currentCase && (
            <button
              type="button"
              className="btn btn--ghost"
              onClick={generateSolvedCase}
            >
              Solved case
            </button>
          )}
          <button
            type="button"
            className="btn btn--ghost"
            onClick={resetStats}
          >
            Reset stats
          </button>
        </div>
      </div>

      {/* 3D cube viewer */}
      <section className="card preview-card" aria-labelledby="eo-preview-title">
        <header className="card__header">
          <div>
            <p className="eyebrow">Cube state</p>
            <h2 id="eo-preview-title" className="card__title">
              3D cube
            </h2>
          </div>
          <p className="card__hint">
            Mirrors the current training case state.
          </p>
        </header>
        <Suspense
          fallback={
            <div
              className="cube-viewer cube-viewer--loading"
              role="status"
              data-testid="eo-cube-viewer-loading"
            >
              Loading 3D preview…
            </div>
          }
        >
          {currentCase ? (
            <CubeViewer3D colors={cubeColors} />
          ) : (
            <div style={{ padding: 20, color: 'var(--muted)', textAlign: 'center' }}>
              Generate a case to view the cube.
            </div>
          )}
        </Suspense>
      </section>

      {currentCase ? (
        mode === 'recognition' ? (
          <EORecognition
            case={currentCase}
            userAssessment={userAssessment}
            setEdgeAssessment={setEdgeAssessment}
            setAllAssessments={setAllAssessments}
            submitAssessment={submitAssessment}
            lastAssessmentResult={lastAssessmentResult}
            assessmentSubmitted={assessmentSubmitted}
          />
        ) : mode === 'execution' ? (
          <EOExecution
            case={currentCase}
            executionState={executionState!}
            applyMove={applyTrainingMove}
            resetExecution={resetExecution}
            completeExecution={completeExecution}
          />
        ) : (
          <div style={{ padding: 16, color: 'var(--muted)', textAlign: 'center' }}>
            Practice mode — generate cases and repeat.
          </div>
        )
      ) : (
        <div style={{
          padding: 32,
          color: 'var(--muted)',
          textAlign: 'center',
          fontSize: '0.82rem',
        }}>
          <p>No case generated yet.</p>
          <p style={{ fontSize: '0.76rem', color: 'var(--muted-2)' }}>
            Click “Generate case” to start.
          </p>
        </div>
      )}
    </section>
  );
}

export default EOTrainer;
