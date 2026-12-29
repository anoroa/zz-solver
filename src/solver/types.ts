import type { CubieCube, Move } from '../cube';

/**
 * Public types for the ZZ solver module.
 *
 * Everything in `src/solver` is pure TypeScript with no React or DOM
 * dependency, so the same code can run on the main thread or inside a Web
 * Worker once the worker layer is added.
 */

/** The four stages of a ZZ solve, in execution order. */
export type StageId = 'eo' | 'eoline' | 'f2l' | 'll';

/**
 * A stage's algorithm together with its cumulative boundary in the flattened
 * solution. `moves` is the stage's own algorithm and is preserved as-is;
 * `startIndex` (inclusive) and `endIndex` (exclusive) locate it in
 * `Solution.moves`, with `endIndex === startIndex + moves.length`.
 */
export interface StageAlgorithm {
  readonly stage: StageId;
  readonly moves: readonly Move[];
  /** Inclusive index of the stage's first move in `Solution.moves`. */
  readonly startIndex: number;
  /** Exclusive end index in `Solution.moves`. */
  readonly endIndex: number;
}

/** A complete, ordered ZZ solution before it has been verified. */
export interface Solution {
  /** Half-turn metric: every face turn, including a double turn, counts as one move. */
  readonly metric: 'HTM';
  /** Stage algorithms in execution order. Boundaries are contiguous from 0. */
  readonly stages: readonly StageAlgorithm[];
  /** Flattened concatenation of all stage algorithms, in execution order. */
  readonly moves: readonly Move[];
  /** `moves.length`. */
  readonly length: number;
}

/** Proof attached to a `VerifiedSolution` by `verifySolution`. */
export interface SolutionVerificationSummary {
  readonly verified: true;
  readonly movesApplied: number;
  readonly finalCube: CubieCube;
}

declare const verifiedSolutionBrand: unique symbol;

/**
 * A solution that has been replayed against the original cubie state and
 * reached the exact solved state. The private brand prevents callers from
 * constructing this type directly; only `verifySolution` can mint one.
 */
export interface VerifiedSolution extends Solution {
  readonly [verifiedSolutionBrand]: true;
  readonly verification: SolutionVerificationSummary;
}

export type VerificationFailureReason = 'INVALID_CUBE' | 'INVALID_SOLUTION' | 'NOT_SOLVED';

export interface VerificationSuccess {
  readonly verified: true;
  readonly message: string;
  readonly finalCube: CubieCube;
  readonly movesApplied: number;
  readonly solution: VerifiedSolution;
}

export interface VerificationFailure {
  readonly verified: false;
  readonly reason: VerificationFailureReason;
  readonly message: string;
  /** State after applying the candidate algorithm, or null if nothing was applied. */
  readonly finalCube: CubieCube | null;
  readonly movesApplied: number;
}

export type VerificationResult = VerificationSuccess | VerificationFailure;

/** Caller-supplied search budgets. Omitted fields fall back to defaults. */
export interface SearchLimits {
  /** Maximum number of moves (HTM) accepted in a stage algorithm. */
  readonly maxDepth: number;
  /** Maximum number of search nodes that may be expanded. */
  readonly maxExpandedNodes: number;
}

/** Deterministic counters describing one search run. */
export interface SearchStats {
  /** States taken from the frontier and expanded (outgoing moves enumerated). */
  readonly expandedNodes: number;
  /** Move transitions evaluated while expanding nodes. */
  readonly transitionChecks: number;
  /** States discovered, including the start state. */
  readonly visitedStates: number;
  /** Deepest search depth at which a state was reached (0 for the start state). */
  readonly maxDepthReached: number;
  /** Discovered, non-goal states still waiting to be expanded when the search stopped. */
  readonly frontierSize: number;
}

/** Reasons a single stage can fail to produce a verified result. */
export type StageFailureReason =
  /** Illegal cubie state, including states violating a stage's preconditions. */
  | 'INVALID_STATE'
  /** Limits are not valid (negative, non-integer, etc.). */
  | 'INVALID_LIMITS'
  /** EO precondition failed: the input cube is legal but not EO-complete. */
  | 'EO_NOT_SOLVED'
  /** EOLine precondition failed: the input cube is legal and EO-complete but DF/DB are not solved. */
  | 'EOLINE_NOT_SOLVED'
  /** F2L precondition failed: EO and EOLine are solved but one or more F2L pairs are not. */
  | 'F2L_NOT_SOLVED'
  /** No algorithm exists within the configured depth budget. */
  | 'DEPTH_LIMIT'
  /** The search would need to expand more nodes than the configured budget. */
  | 'NODE_LIMIT'
  /** No algorithm exists for this state under the stage's move set (defensive). */
  | 'UNSOLVABLE'
  /** Replaying the found algorithm failed the stage's own goal/anchor checks. */
  | 'VERIFICATION_FAILED';

/** Reasons a full solver run can stop. */
export type SolverFailureReason = StageFailureReason | 'STAGE_NOT_IMPLEMENTED';

/** Input shared by every stage search. */
export interface StageSearchInput {
  /** Legal cubie state at the start of the stage. The solver never mutates it. */
  readonly cube: CubieCube;
  /** Optional overrides for the stage search budgets. */
  readonly limits?: Partial<SearchLimits>;
  /** Optional progress listener; receives deterministic events synchronously. */
  readonly onProgress?: SolverProgressListener;
  /**
   * Optional custom move order for the stage search. Used by EO, EOLine and
   * LL phase 1. When omitted, the stage's standard move order is used.
   * Supplying a different order makes the deterministic search explore a
   * different (still verified) path, which is how `generateMultipleSolutions`
   * produces genuinely distinct alternatives.
   */
  readonly moveOrder?: readonly Move[];
  /**
   * For F2L only: force a specific block construction order. When omitted,
   * both left-first and right-first orders are tried and the shorter is
   * returned (existing behavior). When set, only that order is attempted.
   */
  readonly blockOrder?: 'leftFirst' | 'rightFirst';
}

export type EoSearchInput = StageSearchInput;
export type EolineSearchInput = StageSearchInput;
export type F2LSearchInput = StageSearchInput;
export type LlSearchInput = StageSearchInput;

/** Input for the full `solveZZ` orchestrator. */
export type SolverInput = StageSearchInput;

/**
 * Result of a single stage.
 *
 * On success `algorithm` is the stage algorithm with cumulative boundaries,
 * `moves` is the same move list, and `cubeAfter` is exactly the state obtained
 * by applying `moves` to the stage input. On failure no partial or unverified
 * algorithm is returned.
 */
export interface StageSuccess<S extends StageId> {
  readonly ok: true;
  readonly stage: S;
  readonly algorithm: StageAlgorithm;
  readonly moves: readonly Move[];
  readonly cubeAfter: CubieCube;
  readonly stats: SearchStats;
}

export interface StageFailure<S extends StageId> {
  readonly ok: false;
  readonly stage: S;
  readonly reason: StageFailureReason;
  readonly message: string;
  readonly stats: SearchStats;
}

export type StageResult<S extends StageId> = StageSuccess<S> | StageFailure<S>;

export type EoStageResult = StageResult<'eo'>;
export type EolineStageResult = StageResult<'eoline'>;
export type F2LStageResult = StageResult<'f2l'>;
export type LlStageResult = StageResult<'ll'>;

export interface StageStartedEvent {
  readonly type: 'stage-started';
  readonly stage: StageId;
  readonly limits: SearchLimits;
}

export interface SearchProgressEvent {
  readonly type: 'search-progress';
  readonly stage: StageId;
  readonly stats: SearchStats;
}

export interface StageCompletedEvent {
  readonly type: 'stage-completed';
  readonly stage: StageId;
  readonly moves: readonly Move[];
  readonly stats: SearchStats;
}

export interface StageFailedEvent {
  readonly type: 'stage-failed';
  readonly stage: StageId;
  readonly reason: SolverFailureReason;
  readonly message: string;
  readonly stats: SearchStats;
}

export type SolverProgressEvent =
  | StageStartedEvent
  | SearchProgressEvent
  | StageCompletedEvent
  | StageFailedEvent;

export type SolverProgressListener = (event: SolverProgressEvent) => void;

/**
 * Result of a full ZZ solve. A `SolverSuccess` is only ever constructed after
 * `verifySolution` accepts the complete algorithm against the original cube.
 */
export interface SolverSuccess {
  readonly ok: true;
  readonly solution: VerifiedSolution;
  readonly stages: readonly StageAlgorithm[];
  readonly cubeAfter: CubieCube;
}

export interface SolverFailure {
  readonly ok: false;
  /** Stage at which solving stopped. */
  readonly stage: StageId;
  readonly reason: SolverFailureReason;
  readonly message: string;
  /** Algorithms of stages that completed successfully, in execution order. */
  readonly completedStages: readonly StageAlgorithm[];
  /** State after the completed stages, or null if no stage completed. */
  readonly cubeAfter: CubieCube | null;
  /** Stats of the stopping stage (zeroed when the stage never started). */
  readonly stats: SearchStats;
}

export type SolverOutput = SolverSuccess | SolverFailure;
