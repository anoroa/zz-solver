/**
 * React hook for the EO Trainer.
 *
 * Manages training mode, current case, execution state, assessments, and
 * session statistics. All cube logic is delegated to the pure
 * `src/solver/eo-training` module; this hook only handles React state and
 * user interaction.
 *
 * Session statistics are held in memory only and are reset when the page
 * reloads. They are clearly labelled as session statistics.
 */

import { useCallback, useMemo, useState } from 'react';
import {
  cloneCubieCube,
  type FaceletCube,
  type FaceletColor,
  type Move,
} from '../cube';
import { toFacelets } from '../cube/cubie';
import {
  assessEo,
  createExecutionState,
  applyExecutionMove,
  generateEoCase,
  generateEoSolvedCase,
  updateStatsForExecution,
  updateStatsForRecognition,
  EO_ZERO_SESSION_STATS,
  type EoAssessmentResult,
  type EoCase,
  type EoExecutionState,
  type EoSessionStats,
  type EoTrainingMode,
  type GenerateEoCaseOptions,
  recognitionAccuracy,
  executionSuccessRate,
  averageExecutionMoves,
} from '../solver/eo-training';

/** Return type of useEoTrainer. */
export interface UseEoTrainerReturn {
  // Current mode
  readonly mode: EoTrainingMode;
  /** Set the training mode (resets the current case). */
  setMode: (mode: EoTrainingMode) => void;

  // Current case
  readonly currentCase: EoCase | null;
  /** Generate a new case for the current mode. */
  generateCase: (options?: GenerateEoCaseOptions) => void;
  /** Retry the current case (reset to initial state). */
  retryCase: () => void;
  /** Generate an EO-solved case for demonstration. */
  generateSolvedCase: () => void;

  // Recognition mode
  readonly userAssessment: readonly boolean[];
  /** Set the user's assessment for a specific edge. */
  setEdgeAssessment: (edgeIndex: number, oriented: boolean) => void;
  /** Set all edge assessments at once. */
  setAllAssessments: (assessments: readonly boolean[]) => void;
  /** Submit the current assessment and get feedback. */
  submitAssessment: () => EoAssessmentResult | null;
  readonly lastAssessmentResult: EoAssessmentResult | null;
  readonly assessmentSubmitted: boolean;

  // Execution mode
  readonly executionState: EoExecutionState | null;
  /** Apply a move to the current execution state. */
  applyMove: (move: Move) => void;
  /** Reset execution to the case's initial state. */
  resetExecution: () => void;
  /** Mark the current execution as complete (give up). */
  completeExecution: (solved: boolean) => void;

  // Session statistics
  readonly stats: EoSessionStats;
  /** Reset all session statistics. */
  resetStats: () => void;
  /** Recognition accuracy percentage (0-100). */
  readonly recognitionAccuracy: number;
  /** Execution success rate percentage (0-100). */
  readonly executionSuccessRate: number;
  /** Average moves per solved execution case. */
  readonly averageExecutionMoves: number;

  // Cube colours for the viewer (current state)
  readonly cubeColors: FaceletCube;
}

/**
 * Create the EO Trainer hook.
 */
export function useEoTrainer(): UseEoTrainerReturn {
  const [mode, setMode] = useState<EoTrainingMode>('practice');
  const [currentCase, setCurrentCase] = useState<EoCase | null>(null);
  const [userAssessment, setUserAssessment] = useState<boolean[]>(
    Array(12).fill(true),
  );
  const [lastAssessmentResult, setLastAssessmentResult] =
    useState<EoAssessmentResult | null>(null);
  const [assessmentSubmitted, setAssessmentSubmitted] = useState(false);
  const [executionState, setExecutionState] = useState<EoExecutionState | null>(
    null,
  );
  const [stats, setStats] = useState<EoSessionStats>(EO_ZERO_SESSION_STATS);

  // Derive cube colours for the viewer from the current state.
  const cubeColors: FaceletCube = useMemo(() => {
    const cube = executionState?.cube ?? currentCase?.initialCube;
    if (!cube) {
      // Return solved facelets as default.
      return (['U', 'R', 'F', 'D', 'L', 'B'] as const).flatMap((face) => {
        const row: FaceletColor[] = [];
        for (let i = 0; i < 9; i++) row.push(face);
        return row;
      });
    }
    // Convert cubie to facelets for display.
    return toFacelets(cube);
  }, [executionState, currentCase]);

  const setModeWithReset = useCallback((nextMode: EoTrainingMode) => {
    setMode(nextMode);
    setCurrentCase(null);
    setUserAssessment(Array(12).fill(true));
    setLastAssessmentResult(null);
    setAssessmentSubmitted(false);
    setExecutionState(null);
  }, []);

  const generateCase = useCallback(
    (options?: GenerateEoCaseOptions) => {
      const result = generateEoCase({
        difficulty: options?.difficulty ?? 'random',
        maxAttempts: 100,
        maxScrambleLength: 15,
      });

      if (result.ok && result.case) {
        setCurrentCase(result.case);
        setUserAssessment(Array(12).fill(true));
        setLastAssessmentResult(null);
        setAssessmentSubmitted(false);
        if (mode === 'execution') {
          setExecutionState(createExecutionState(result.case));
        } else {
          setExecutionState(null);
        }
      }
    },
    [mode],
  );

  const retryCase = useCallback(() => {
    if (!currentCase) return;
    setUserAssessment(Array(12).fill(true));
    setLastAssessmentResult(null);
    setAssessmentSubmitted(false);
    if (mode === 'execution') {
      setExecutionState(createExecutionState(currentCase));
    }
  }, [currentCase, mode]);

  const generateSolvedCase = useCallback(() => {
    const solved = generateEoSolvedCase();
    setCurrentCase(solved);
    setUserAssessment(Array(12).fill(true));
    setLastAssessmentResult(null);
    setAssessmentSubmitted(false);
    if (mode === 'execution') {
      setExecutionState(createExecutionState(solved));
    } else {
      setExecutionState(null);
    }
  }, [mode]);

  const setEdgeAssessment = useCallback(
    (edgeIndex: number, oriented: boolean) => {
      if (assessmentSubmitted) return;
      const next = userAssessment.slice();
      next[edgeIndex] = oriented;
      setUserAssessment(next);
    },
    [userAssessment, assessmentSubmitted],
  );

  const setAllAssessments = useCallback((assessments: readonly boolean[]) => {
    if (assessmentSubmitted) return;
    setUserAssessment(assessments.slice());
  }, [assessmentSubmitted]);

  const submitAssessment = useCallback((): EoAssessmentResult | null => {
    if (!currentCase) return null;
    if (assessmentSubmitted) return lastAssessmentResult;

    const cube = cloneCubieCube(currentCase.initialCube);
    const result = assessEo(cube, userAssessment);

    setLastAssessmentResult(result);
    setAssessmentSubmitted(true);

    // Update session statistics.
    setStats((prev) => updateStatsForRecognition(prev, result));

    return result;
  }, [currentCase, userAssessment, assessmentSubmitted, lastAssessmentResult]);

  const handleApplyMove = useCallback(
    (move: Move) => {
      if (!executionState) return;
      if (executionState.isComplete) return;

      const next = applyExecutionMove(executionState, move);
      setExecutionState(next);

      if (next.isSolved) {
        setStats((prev) => updateStatsForExecution(prev, next.moveCount, true));
      }
    },
    [executionState],
  );

  const resetExecution = useCallback(() => {
    if (!currentCase) return;
    setExecutionState(createExecutionState(currentCase));
  }, [currentCase]);

  const completeExecution = useCallback((solved: boolean) => {
    if (!executionState) return;
    const moveCount = executionState.moveCount;
    setStats((prev) => updateStatsForExecution(prev, moveCount, solved));
    setExecutionState((prev) =>
      prev ? { ...prev, isComplete: true } : null,
    );
  }, [executionState]);

  const resetStats = useCallback(() => {
    setStats(EO_ZERO_SESSION_STATS);
  }, []);

  return {
    mode,
    setMode: setModeWithReset,
    currentCase,
    generateCase,
    retryCase,
    generateSolvedCase,
    userAssessment,
    setEdgeAssessment,
    setAllAssessments,
    submitAssessment,
    lastAssessmentResult,
    assessmentSubmitted,
    executionState,
    applyMove: handleApplyMove,
    resetExecution,
    completeExecution,
    stats,
    resetStats,
    recognitionAccuracy: recognitionAccuracy(stats),
    executionSuccessRate: executionSuccessRate(stats),
    averageExecutionMoves: averageExecutionMoves(stats),
    cubeColors,
  };
}
