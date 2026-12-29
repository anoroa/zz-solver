import { Suspense, lazy, useCallback, useState } from 'react';
import { CubeEditor } from './components/CubeEditor/CubeEditor';
import { ValidationPanel } from './components/ValidationPanel/ValidationPanel';
import { BrandMark, Icon, type IconName } from './components/ui/Icon';
import type { FaceletColor } from './cube';
import { useCubeInput } from './hooks/useCubeInput';
import { useSolverWorker } from './hooks/useSolverWorker';
import { validateFacelets } from './cube/validation';
import { SolutionList } from './components/Solver/SolutionList';
import { SolutionComparison } from './components/Solver/SolutionComparison';
import { SolutionPlayback } from './components/Solver/SolutionPlayback';
import { EOTrainer } from './components/EOTrainer/EOTrainer';
import './App.css';

// Three.js is heavy, so the 3D preview is code-split and loaded on demand.
const CubeViewer3D = lazy(async () => {
  const module = await import('./components/CubeViewer/CubeViewer3D');
  return { default: module.CubeViewer3D };
});

interface NavItem {
  readonly label: string;
  readonly icon: IconName;
  readonly status: 'active' | 'soon';
  readonly hint: string;
}

const NAV_ITEMS: readonly NavItem[] = [
  {
    label: 'Cube Solver',
    icon: 'cube',
    status: 'active',
    hint: 'Enter any legal cube and explore verified ZZ solutions.',
  },
  {
    label: 'EO Trainer',
    icon: 'target',
    status: 'active',
    hint: 'Edge-orientation drills with instant feedback.',
  },
  {
    label: 'Scramble Generator',
    icon: 'shuffle',
    status: 'soon',
    hint: 'Practice scrambles and saved sessions.',
  },
  {
    label: 'Settings',
    icon: 'layers',
    status: 'soon',
    hint: 'Solver preferences and colour scheme options.',
  },
];

const ZZ_STAGES: readonly { name: string; detail: string; tone: string }[] = [
  { name: 'EO', detail: 'Orient all 12 edges', tone: 'eo' },
  { name: 'EOLine', detail: 'Solve DF and DB edges', tone: 'eoline' },
  { name: 'F2L', detail: 'First two layers, block by block', tone: 'f2l' },
  { name: 'LL', detail: 'Last layer in two looks', tone: 'll' },
];

export default function App() {
  const {
    colors,
    validation,
    scramble,
    paintSticker,
    reset,
    randomize,
    applyScrambleText,
  } = useCubeInput();

  const {
    status,
    solutions,
    requested,
    found,
    progress,
    error,
    isGenerating,
    generateSolutions,
    cancel,
    reset: resetSolver,
  } = useSolverWorker();

  const [selectedColor, setSelectedColor] = useState<FaceletColor>('U');
  const [selectedSolution, setSelectedSolution] = useState<ReturnType<typeof useSolverWorker>['solutions'][number] | null>(null);
  const [selectedSolutionIndex, setSelectedSolutionIndex] = useState<number | null>(null);
  const [activeView, setActiveView] = useState<'solver' | 'eo-trainer'>('solver');

  const cubeIsValid = validation.valid;

  const handleGenerate = useCallback(async () => {
    setSelectedSolution(null);
    setSelectedSolutionIndex(null);
    try {
      const validation = validateFacelets(colors);
      if (!validation.cube) return;
      await generateSolutions(validation.cube, { maxSolutions: 4 });
    } catch {
      // Error is already tracked in the hook's `error` state.
    }
  }, [colors, generateSolutions]);

  const handleCancel = useCallback(() => {
    cancel();
    setSelectedSolution(null);
    setSelectedSolutionIndex(null);
  }, [cancel]);

  const handleSelectSolution = useCallback((solution: ReturnType<typeof useSolverWorker>['solutions'][number]) => {
    setSelectedSolution(solution);
    setSelectedSolutionIndex(solutions.indexOf(solution));
  }, [solutions]);

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        Skip to cube editor
      </a>

      <aside className="sidebar" aria-label="Workspace navigation">
        <a className="brand" href="#top" aria-label="ZZ Studio home">
          <BrandMark />
          <span className="brand__text">
            <span className="brand__name">ZZ Studio</span>
            <span className="brand__tag">EOLine workbench</span>
          </span>
        </a>

        <nav className="nav" aria-label="Tools">
          <p className="nav__heading">Workspace</p>
          <ul className="nav__list">
            {NAV_ITEMS.map((item) => {
              const isActiveView =
                (item.label === 'Cube Solver' && activeView === 'solver') ||
                (item.label === 'EO Trainer' && activeView === 'eo-trainer');
              if (item.label === 'EO Trainer') {
                return (
                  <li key={item.label}>
                    <button
                      type="button"
                      className={`nav__item${isActiveView ? ' is-active' : ''}`}
                      onClick={() => setActiveView('eo-trainer')}
                      aria-current={isActiveView ? 'page' : undefined}
                    >
                      <Icon name={item.icon} size={17} />
                      <span className="nav__label">{item.label}</span>
                    </button>
                  </li>
                );
              }
              if (item.status === 'active') {
                return (
                  <li key={item.label}>
                    <a
                      href="#top"
                      className={`nav__item${isActiveView ? ' is-active' : ''}`}
                      aria-current={isActiveView ? 'page' : undefined}
                      title={item.hint}
                      onClick={() => setActiveView('solver')}
                    >
                      <Icon name={item.icon} size={17} />
                      <span className="nav__label">{item.label}</span>
                    </a>
                  </li>
                );
              }
              return (
                <li key={item.label}>
                  <button
                    type="button"
                    className="nav__item is-disabled"
                    disabled
                    title={`${item.hint} Coming in a later milestone.`}
                  >
                    <Icon name={item.icon} size={17} />
                    <span className="nav__label">{item.label}</span>
                    <span className="nav__pill">Soon</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="sidebar__footer">
          <div className="milestone-card">
            <span className="milestone-card__badge">Milestone 6</span>
            <p className="milestone-card__title">Release readiness</p>
            <p className="milestone-card__body">
              Verified ZZ solver, multiple solutions, playback, EO Trainer,
              and final polish for production deployment.
            </p>
          </div>
          <p className="sidebar__legal">Browser-only · No data leaves this device</p>
        </div>
      </aside>

      <div className="main" id="top">
        <header className="topbar">
          <div className="topbar__title">
            <p className="eyebrow">ZZ method · EOLine</p>
            <h1>Solve a cube</h1>
          </div>
          <div className="topbar__meta">
            <span
              className={`topbar__state ${validation.valid ? 'is-valid' : 'is-invalid'}`}
              data-testid="topbar-state"
            >
              <span className="topbar__dot" aria-hidden="true" />
              {validation.valid ? 'Cube is legal' : 'Cube needs fixing'}
            </span>
          </div>
        </header>

        {activeView === 'solver' ? (
          <main className="workspace" id="main-content">
            <p className="workspace__intro">
              Paint the six faces of your cube, paste a scramble, or roll a random
              one. Every sticker change is validated live against real cube
              physics before any solver touches it.
            </p>

            <div className="workspace__grid">
              <div className="workspace__col workspace__col--editor">
                <CubeEditor
                  colors={colors}
                  selectedColor={selectedColor}
                  scramble={scramble}
                  onSelectColor={setSelectedColor}
                  onPaintSticker={paintSticker}
                  onReset={reset}
                  onRandomScramble={() => {
                    randomize();
                    resetSolver();
                    setSelectedSolution(null);
                    setSelectedSolutionIndex(null);
                  }}
                  onApplyScramble={applyScrambleText}
                />

                <section
                  className={`card solver-card${cubeIsValid ? ' solver-card--active' : ''}`}
                  aria-labelledby="solver-title"
                  data-testid="solver-card"
                >
                  <header className="card__header">
                    <div>
                      <p className="eyebrow">ZZ solver</p>
                      <h2 id="solver-title" className="card__title">
                        Solutions
                      </h2>
                    </div>
                    <span className="soon-badge">Live</span>
                  </header>

                  <div className="solver-card__stages" aria-hidden="true">
                    {ZZ_STAGES.map((stage, index) => (
                      <div key={stage.name} className={`stage-chip stage-chip--${stage.tone}`}>
                        <span className="stage-chip__index">{index + 1}</span>
                        <span className="stage-chip__text">
                          <strong>{stage.name}</strong>
                          <span>{stage.detail}</span>
                        </span>
                      </div>
                    ))}
                  </div>

                  {status === 'idle' && solutions.length === 0 && (
                    <>
                      <p className="solver-card__note">
                        Generate multiple genuine ZZ solutions for your cube.
                        Every solution is fully verified by replaying it against
                        your original cube state.
                      </p>
                      <button
                        type="button"
                        className={`btn btn--primary btn--block${cubeIsValid ? '' : ' disabled'}`}
                        disabled={!cubeIsValid || isGenerating}
                        onClick={handleGenerate}
                      >
                        <Icon name="lock" size={15} />
                        {isGenerating ? 'Generating…' : 'Generate solutions'}
                      </button>
                      <p className="solver-card__hint" role="note">
                        {cubeIsValid
                          ? 'Cube state is valid. Click to generate verified solutions.'
                          : 'Solver is disabled while the cube is invalid — fix the issues above.'}
                      </p>
                    </>
                  )}

                  {status === 'generating' && (
                    <>
                      <p className="solver-card__note">Searching for solutions…</p>
                      <button
                        type="button"
                        className="btn btn--primary btn--block"
                        disabled
                        onClick={handleCancel}
                      >
                        <Icon name="lock" size={15} />
                        Cancel
                      </button>
                      {progress && (
                        <p className="solver-card__hint" role="note">
                          {progress.type === 'attempt-started'
                            ? `Attempt ${progress.attempt}…`
                            : progress.type === 'attempt-completed'
                              ? `Found ${progress.solutionIndex + 1} solution(s) so far.`
                              : progress.type === 'attempt-failed'
                                ? `Attempt ${progress.attempt} failed.`
                                : 'Working…'}
                        </p>
                      )}
                    </>
                  )}

                  {status === 'completed' && (
                    <>
                      <p className="solver-card__note">
                        Found {found} solution{(found !== 1 ? 's' : '')} of
                        {requested} requested. All are fully verified.
                      </p>
                      {error && (
                        <p className="solver-card__hint" role="note" style={{ color: 'var(--danger-soft)' }}>
                          {error}
                        </p>
                      )}
                      <SolutionList
                        solutions={solutions}
                        selectedIndex={selectedSolutionIndex}
                        onSelect={handleSelectSolution}
                      />
                      <SolutionComparison
                        solutions={solutions}
                        selectedIndex={selectedSolutionIndex}
                      />
                    </>
                  )}

                  {status === 'error' && (
                    <>
                      <p className="solver-card__note">Solver error.</p>
                      <p className="solver-card__hint" role="note" style={{ color: 'var(--danger-soft)' }}>
                        {error}
                      </p>
                      <button
                        type="button"
                        className="btn btn--primary btn--block"
                        disabled={!cubeIsValid || isGenerating}
                        onClick={handleGenerate}
                      >
                        Try again
                      </button>
                    </>
                  )}
                </section>
              </div>

              <div className="workspace__col workspace__col--side">
                <section className="card preview-card" aria-labelledby="preview-title">
                  <header className="card__header">
                    <div>
                      <p className="eyebrow">Live preview</p>
                      <h2 id="preview-title" className="card__title">
                        3D cube
                      </h2>
                    </div>
                    <p className="card__hint">
                      {selectedSolution ? 'Playing back selected solution.' : 'Mirrors the 2D net sticker for sticker.'}
                    </p>
                  </header>
                  <Suspense
                    fallback={
                      <div
                        className="cube-viewer cube-viewer--loading"
                        role="status"
                        data-testid="cube-viewer-loading"
                      >
                        Loading 3D preview…
                      </div>
                    }
                  >
                    <CubeViewer3D colors={colors} />
                  </Suspense>
                </section>

                <ValidationPanel validation={validation} />

                {selectedSolution && (
                  <SolutionPlayback
                    solution={selectedSolution}
                    initialCube={colors}
                  />
                )}
              </div>
            </div>
          </main>
        ) : (
          <main className="workspace" id="main-content">
            <EOTrainer />
          </main>
        )}

        <footer className="footer">
          <span>ZZ Studio</span>
          <span className="footer__sep" aria-hidden="true">
            ·
          </span>
          <span>ZZ Studio · Release ready</span>
        </footer>
      </div>
    </div>
  );
}
