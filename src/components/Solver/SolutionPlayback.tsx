/**
 * SolutionPlayback — interactive move-by-move playback of a verified solution.
 *
 * Integrates with the existing CubeViewer3D so the cube updates after every
 * move. Supports previous/next, play/pause, reset, move slider, speed
 * selection, and stage identification.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { FaceletCube } from '../../cube';
import { validateFacelets } from '../../cube/validation';
import { toFacelets } from '../../cube/cubie';
import {
  createPlayback,
  type PlaybackEngine,
  type VerifiedSolution,
} from '../../solver';
import { CubeViewer3D } from '../CubeViewer/CubeViewer3D';
import { MoveTimeline } from './MoveTimeline';
import './Solver.css';

interface SolutionPlaybackProps {
  solution: VerifiedSolution | null;
  initialCube: FaceletCube;
}

const SPEED_OPTIONS = [0.5, 1, 1.5, 2] as const;
type Speed = (typeof SPEED_OPTIONS)[number];

export function SolutionPlayback({ solution, initialCube }: SolutionPlaybackProps) {
  const [cubeColors, setCubeColors] = useState<FaceletCube>(initialCube);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<Speed>(1);
  const [error, setError] = useState<string | null>(null);

  const engineRef = useRef<PlaybackEngine | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Create or update the playback engine when the solution changes.
  useEffect(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setIsPlaying(false);

    if (!solution) {
      engineRef.current = null;
      setCubeColors(initialCube);
      setError(null);
      return;
    }

    try {
      const validation = validateFacelets(initialCube);
      if (!validation.cube) {
        throw new Error('Initial cube is not a legal state.');
      }
      engineRef.current = createPlayback(validation.cube, solution, 0);
      setCubeColors(initialCube);
      setError(null);
    } catch (err) {
      engineRef.current = null;
      setError(err instanceof Error ? err.message : 'Failed to initialize playback.');
    }
  }, [solution, initialCube]);

  // Clean up timer on unmount.
  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const snapshot = engineRef.current?.snapshot;

  const moveIndex = snapshot?.moveIndex ?? 0;
  const totalMoves = snapshot?.totalMoves ?? 0;
  const currentStage = snapshot?.currentStage ?? null;
  const moveInStage = snapshot?.moveInStage ?? null;
  const isAtStart = snapshot?.isAtStart ?? true;
  const isAtEnd = snapshot?.isAtEnd ?? true;

  const handlePrevious = useCallback(() => {
    if (isPlaying) setIsPlaying(false);
    if (timerRef.current) clearTimeout(timerRef.current);
    const engine = engineRef.current;
    if (!engine) return;
    const result = engine.previous();
    if (result.changed) {
      setCubeColors(toFacelets(result.snapshot.cube));
    }
  }, [isPlaying]);

  const handleNext = useCallback(() => {
    if (isPlaying) setIsPlaying(false);
    if (timerRef.current) clearTimeout(timerRef.current);
    const engine = engineRef.current;
    if (!engine) return;
    const result = engine.next();
    if (result.changed) {
      setCubeColors(toFacelets(result.snapshot.cube));
    }
  }, [isPlaying]);

  const handleReset = useCallback(() => {
    if (isPlaying) setIsPlaying(false);
    if (timerRef.current) clearTimeout(timerRef.current);
    const engine = engineRef.current;
    if (!engine) return;
    const result = engine.reset();
    setCubeColors(toFacelets(result.snapshot.cube));
  }, [isPlaying]);

  const handleJump = useCallback((moveIndex: number) => {
    if (isPlaying) setIsPlaying(false);
    if (timerRef.current) clearTimeout(timerRef.current);
    const engine = engineRef.current;
    if (!engine) return;
    const result = engine.jumpToMove(moveIndex);
    if (result.changed) {
      setCubeColors(toFacelets(result.snapshot.cube));
    }
  }, [isPlaying]);

  const handleJumpToStage = useCallback((stage: 'eo' | 'eoline' | 'f2l' | 'll') => {
    if (isPlaying) setIsPlaying(false);
    if (timerRef.current) clearTimeout(timerRef.current);
    const engine = engineRef.current;
    if (!engine) return;
    const result = engine.jumpToStage(stage);
    if (result.changed) {
      setCubeColors(toFacelets(result.snapshot.cube));
    }
  }, [isPlaying]);

  const handlePlayPause = useCallback(() => {
    setIsPlaying((prev) => !prev);
  }, []);

  // Auto-advance when playing.
  useEffect(() => {
    if (!isPlaying || !engineRef.current || isAtEnd) {
      setIsPlaying(false);
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      return;
    }

    const delay = Math.max(200, 1000 / speed);
    timerRef.current = setTimeout(() => {
      const engine = engineRef.current;
      if (!engine || engine.snapshot.isAtEnd) {
        setIsPlaying(false);
        timerRef.current = null;
        return;
      }
      const result = engine.next();
      if (result.changed) {
        setCubeColors(toFacelets(result.snapshot.cube));
      } else {
        setIsPlaying(false);
        timerRef.current = null;
      }
    }, delay);

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [isPlaying, speed, isAtEnd]);

  // Find stage end indices for disabling stage-jump buttons.
  const stageEnds: Partial<Record<'eo' | 'eoline' | 'f2l' | 'll', number>> = {};
  if (snapshot?.solution) {
    for (const stage of snapshot.solution.stages) {
      stageEnds[stage.stage] = stage.endIndex;
    }
  }

  const stageButtons: { id: 'eo' | 'eoline' | 'f2l' | 'll'; label: string }[] = [
    { id: 'eo', label: 'EO' },
    { id: 'eoline', label: 'EOLine' },
    { id: 'f2l', label: 'F2L' },
    { id: 'll', label: 'LL' },
  ];

  const currentMove =
    moveIndex > 0 && moveIndex <= totalMoves
      ? solution?.moves[moveIndex - 1]
      : null;

  return (
    <section className="playback-card" aria-label="Solution playback">
      <div className="playback-card__header">
        <span className="playback-card__title">Playback</span>
        <span className="playback-card__status">
          {error ? `Error: ${error}` : isPlaying ? 'Playing…' : isAtEnd ? 'Complete' : 'Ready'}
        </span>
      </div>

      {error && (
        <div
          style={{
            padding: 8,
            background: 'rgba(255, 107, 107, 0.1)',
            borderRadius: 6,
            fontSize: '0.72rem',
            color: 'var(--danger-soft)',
          }}
        >
          {error}
        </div>
      )}

      {!solution || !engineRef.current ? (
        <div
          style={{
            padding: 20,
            color: 'var(--muted)',
            fontSize: '0.82rem',
            textAlign: 'center',
          }}
        >
          No solution selected for playback.
        </div>
      ) : (
        <>
          <div className="playback-controls">
            {stageButtons.map((button) => (
              <button
                key={button.id}
                type="button"
                className="playback-btn"
                onClick={() => handleJumpToStage(button.id)}
                disabled={
                  isAtStart ||
                  moveIndex <= (stageEnds[button.id] ?? 0)
                }
                title={`Jump to ${button.label} stage`}
              >
                {button.label}
              </button>
            ))}

            <button
              type="button"
              className={`playback-btn playback-btn--play ${isPlaying ? 'playing' : ''}`}
              onClick={handlePlayPause}
              disabled={totalMoves === 0}
            >
              {isPlaying ? 'Pause' : 'Play'}
            </button>

            <button
              type="button"
              className="playback-btn"
              onClick={handlePrevious}
              disabled={isAtStart}
              title="Previous move"
            >
              Prev
            </button>

            <button
              type="button"
              className="playback-btn"
              onClick={handleNext}
              disabled={isAtEnd}
              title="Next move"
            >
              Next
            </button>

            <button
              type="button"
              className="playback-btn"
              onClick={handleReset}
              disabled={isAtStart || totalMoves === 0}
              title="Reset"
            >
              Reset
            </button>
          </div>

          <MoveTimeline
            solution={solution}
            moveIndex={moveIndex}
            onJump={handleJump}
          />

          <div className="playback-speed">
            <span className="playback-speed__label">Speed</span>
            <select
              className="playback-speed__select"
              value={speed}
              onChange={(event) => setSpeed(parseFloat(event.target.value) as Speed)}
            >
              {SPEED_OPTIONS.map((s) => (
                <option key={s} value={s}>
                  {s}×
                </option>
              ))}
            </select>
          </div>

          <div
            style={{
              marginTop: 8,
              fontSize: '0.72rem',
              color: 'var(--muted)',
              display: 'flex',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <span>
              Stage: {currentStage?.toUpperCase() ?? '—'}
              {moveInStage !== null ? ` · move ${moveInStage + 1}` : ''}
            </span>
            <span>
              {currentStage && currentMove ? `Move: ${currentMove.symbol}${currentMove.amount === 2 ? '2' : currentMove.amount === 3 ? "'" : ''}` : '—'}
            </span>
          </div>

          <CubeViewer3D colors={cubeColors} />
        </>
      )}
    </section>
  );
}
