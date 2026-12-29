import type { MoveSymbol } from '../cube';
import type {
  EoSearchInput,
  EoStageResult,
  EolineSearchInput,
  EolineStageResult,
  F2LSearchInput,
  F2LStageResult,
  LlSearchInput,
  LlStageResult,
  StageId,
} from './types';

/** The four ZZ stages, in execution order. */
export const STAGE_ORDER: readonly StageId[] = Object.freeze(['eo', 'eoline', 'f2l', 'll'] as const);

/**
 * Face-turn symbols allowed during the EO phase. All six faces are available
 * because EO search must be able to flip edges with F and B; slices and cube
 * rotations are never used.
 */
export const EO_PHASE_MOVE_SYMBOLS: readonly MoveSymbol[] = Object.freeze([
  'U',
  'R',
  'F',
  'D',
  'L',
  'B',
] as const);

/**
 * Face-turn symbols that preserve ZZ edge orientation. Once EO is solved,
 * EOLine, F2L and LL may use only these moves (no F/B quarter turns, no
 * slices, no rotations) so that all edges stay oriented.
 */
export const ZZ_EO_PRESERVING_MOVE_SYMBOLS: readonly MoveSymbol[] = Object.freeze([
  'R',
  'L',
  'U',
  'D',
] as const);

/**
 * Face-turn symbols allowed during the F2L phase. F2L is stricter than the
 * general EO-preserving set: only R, L and U turns are permitted, so the DF
 * and DB line edges and the already-oriented edge constraint are untouched.
 * D, F, B, slices and rotations are never emitted.
 */
export const F2L_MOVE_SYMBOLS: readonly MoveSymbol[] = Object.freeze([
  'R',
  'L',
  'U',
] as const);

/**
 * Face symbols used by the LL solver. F and B appear only as half turns;
 * this symbol list is intentionally supplemented by `LL_MOVE_ORDER`, whose
 * exact amounts enforce that restriction.
 */
export const LL_MOVE_SYMBOLS: readonly MoveSymbol[] = Object.freeze([
  'U',
  'D',
  'R',
  'L',
  'F',
  'B',
] as const);

export interface StageInfo {
  readonly id: StageId;
  readonly label: string;
  readonly goal: string;
  readonly status: 'implemented' | 'planned';
  /** Move symbols this stage's solver is allowed to emit. */
  readonly moveSymbols: readonly MoveSymbol[];
}

/**
 * Stage descriptions shared by docs, tests and the UI layer. All four solver
 * stages are implemented.
 */
export const STAGE_INFO: Readonly<Record<StageId, StageInfo>> = Object.freeze({
  eo: {
    id: 'eo',
    label: 'EO',
    goal: 'Orient all 12 edges (ZZ edge orientation) using face turns.',
    status: 'implemented',
    moveSymbols: EO_PHASE_MOVE_SYMBOLS,
  },
  eoline: {
    id: 'eoline',
    label: 'EOLine',
    goal: 'Keep all edges oriented and solve the DF and DB line edges using only EO-preserving moves.',
    status: 'implemented',
    moveSymbols: ZZ_EO_PRESERVING_MOVE_SYMBOLS,
  },
  f2l: {
    id: 'f2l',
    label: 'F2L',
    goal: 'Preserve EO and the DF/DB line and solve all four first-two-layer corner/edge pairs (plus DR/DL) using only R, L and U turns.',
    status: 'implemented',
    moveSymbols: F2L_MOVE_SYMBOLS,
  },
  ll: {
    id: 'll',
    label: 'LL',
    goal: 'Solve the complete cube while preserving EO, using U/D/R/L turns and F2/B2 only.',
    status: 'implemented',
    moveSymbols: LL_MOVE_SYMBOLS,
  },
});

/**
 * Typed stage solver contracts.
 *
 * `solveEo`, `solveEoline`, `solveF2L` and `solveLl` implement the four typed
 * stage contracts.
 */
export type EoStageSolver = (input: EoSearchInput) => EoStageResult;
export type EolineStageSolver = (input: EolineSearchInput) => EolineStageResult;
export type F2LStageSolver = (input: F2LSearchInput) => F2LStageResult;
export type LLStageSolver = (input: LlSearchInput) => LlStageResult;
