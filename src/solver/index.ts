/**
 * ZZ Studio solver module — public entry point.
 *
 * Pure TypeScript, UI-independent and browser/Web-Worker compatible.
 *
 * Milestone 2 provides the solver architecture, solution verification, stage
 * metadata and all four ZZ phases: EO, EOLine, F2L and LL.
 */
export * from './types';
export * from './limits';
export * from './stages';
export * from './solution';
export * from './verify';
export * from './eo';
export * from './eoline';
export * from './f2l';
export * from './ll';
export * from './solve';
export {
  generateMultipleSolutions,
  compareSolutions,
  rankSolutions,
  formatMove,
  formatAlgorithm,
  getStageMoves,
  stageMoveCounts,
  type MultipleSolutionsResult,
  type MultipleSolutionsStats,
  type MultipleSolutionsProgressEvent,
  type MultipleSolutionsProgressListener,
  type SolutionComparison,
} from './multiple';
export {
  createPlayback,
  createSnapshot,
  getMoveAt,
  stageBoundaries,
  type PlaybackEngine,
  type PlaybackSnapshot,
  type PlaybackStepResult,
} from './playback';
