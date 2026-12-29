import { solveEo } from './eo';
import { solveEoline } from './eoline';
import { solveF2L } from './f2l';
import { solveLl } from './ll';
import { buildSolution, createStageAlgorithm } from './solution';
import { verifySolution } from './verify';
import type { SolverInput, SolverOutput } from './types';

/**
 * Full ZZ solver orchestrator: validate/solve EO → EOLine → F2L → LL, preserve
 * contiguous stage boundaries, then verify the complete flattened candidate
 * against the original input before returning a branded success.
 */
export function solveZZ(input: SolverInput): SolverOutput {
  const eo = solveEo(input);
  if (!eo.ok) {
    return {
      ok: false,
      stage: 'eo',
      reason: eo.reason,
      message: eo.message,
      completedStages: [],
      cubeAfter: null,
      stats: eo.stats,
    };
  }

  const eoline = solveEoline({
    cube: eo.cubeAfter,
    limits: input.limits,
    moveOrder: input.moveOrder,
    onProgress: input.onProgress,
  });
  if (!eoline.ok) {
    return {
      ok: false,
      stage: 'eoline',
      reason: eoline.reason,
      message: eoline.message,
      completedStages: [eo.algorithm],
      cubeAfter: eo.cubeAfter,
      stats: eoline.stats,
    };
  }

  const eolineStage = createStageAlgorithm('eoline', eoline.moves, eo.algorithm.endIndex);
  const eoAndEoline = buildSolution([eo.algorithm, eolineStage]);
  const f2l = solveF2L({
    cube: eoline.cubeAfter,
    limits: input.limits,
    moveOrder: input.moveOrder,
    blockOrder: input.blockOrder,
    onProgress: input.onProgress,
  });
  if (!f2l.ok) {
    return {
      ok: false,
      stage: 'f2l',
      reason: f2l.reason,
      message: f2l.message,
      completedStages: eoAndEoline.stages,
      cubeAfter: eoline.cubeAfter,
      stats: f2l.stats,
    };
  }

  const f2lStage = createStageAlgorithm('f2l', f2l.moves, eolineStage.endIndex);
  const eoEolineF2l = buildSolution([eo.algorithm, eolineStage, f2lStage]);
  const ll = solveLl({
    cube: f2l.cubeAfter,
    limits: input.limits,
    moveOrder: input.moveOrder,
    onProgress: input.onProgress,
  });
  if (!ll.ok) {
    return {
      ok: false,
      stage: 'll',
      reason: ll.reason,
      message: ll.message,
      completedStages: eoEolineF2l.stages,
      cubeAfter: f2l.cubeAfter,
      stats: ll.stats,
    };
  }

  const llStage = createStageAlgorithm('ll', ll.moves, f2lStage.endIndex);
  const candidate = buildSolution([eo.algorithm, eolineStage, f2lStage, llStage]);
  const verification = verifySolution(input.cube, candidate);
  if (!verification.verified) {
    const message =
      `The complete ZZ candidate failed final verification (${verification.reason}): ${verification.message}`;
    input.onProgress?.({
      type: 'stage-failed',
      stage: 'll',
      reason: 'VERIFICATION_FAILED',
      message,
      stats: ll.stats,
    });
    return {
      ok: false,
      stage: 'll',
      reason: 'VERIFICATION_FAILED',
      message,
      completedStages: candidate.stages,
      cubeAfter: ll.cubeAfter,
      stats: ll.stats,
    };
  }

  return {
    ok: true,
    solution: verification.solution,
    stages: verification.solution.stages,
    cubeAfter: verification.finalCube,
  };
}

