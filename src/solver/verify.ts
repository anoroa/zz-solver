import { applyMoves, checkCubieLegality, cloneCubieCube, isSolvedCube } from '../cube';
import type { CubieCube } from '../cube';
import { validateSolution } from './solution';
import type { Solution, VerificationResult, VerifiedSolution } from './types';

function describeUnsolved(finalCube: CubieCube): string {
  let badCorners = 0;
  for (let i = 0; i < 8; i++) {
    if (finalCube.cp[i] !== i || finalCube.co[i] !== 0) badCorners++;
  }
  let badEdges = 0;
  for (let i = 0; i < 12; i++) {
    if (finalCube.ep[i] !== i || finalCube.eo[i] !== 0) badEdges++;
  }
  return `${badCorners} corner position(s) and ${badEdges} edge position(s) are not in their solved state.`;
}

/**
 * Independently verify a candidate solution against the original cube.
 *
 * The candidate's structure is validated first (valid stage ids in ZZ order,
 * contiguous cumulative move boundaries, flattened moves matching the stage
 * algorithms). Then the **complete** flattened algorithm is applied to a clone
 * of `initialCube`; the solution is accepted only if the resulting cubie state
 * is exactly the solved cube (identity corner/edge permutations and all
 * orientations zero). Nothing is cached or inferred from stage goals.
 *
 * Rejection reasons:
 *   - `INVALID_CUBE`     – `initialCube` is not a legal cubie state;
 *   - `INVALID_SOLUTION` – malformed stages, boundaries, moves or lengths;
 *   - `NOT_SOLVED`       – the algorithm ran but the final state is not solved.
 *
 * A `VerifiedSolution` is created only on success and is the only place the
 * private brand on that type is attached.
 */
export function verifySolution(initialCube: CubieCube, candidate: Solution): VerificationResult {
  const legality = checkCubieLegality(initialCube);
  if (!legality.valid) {
    return {
      verified: false,
      reason: 'INVALID_CUBE',
      message: `Cannot verify a solution on an illegal cube state. ${legality.problems.join(' ')}`,
      finalCube: null,
      movesApplied: 0,
    };
  }

  const structure = validateSolution(candidate);
  if (!structure.ok) {
    return {
      verified: false,
      reason: 'INVALID_SOLUTION',
      message: structure.message,
      finalCube: null,
      movesApplied: 0,
    };
  }

  const normalized = structure.solution;
  const finalCube = applyMoves(cloneCubieCube(initialCube), normalized.moves);
  const movesApplied = normalized.moves.length;

  if (!isSolvedCube(finalCube)) {
    return {
      verified: false,
      reason: 'NOT_SOLVED',
      message: `Solution does not solve the cube: ${describeUnsolved(finalCube)}`,
      finalCube,
      movesApplied,
    };
  }

  const verifiedSolution = {
    metric: normalized.metric,
    stages: normalized.stages,
    moves: normalized.moves,
    length: normalized.length,
    verification: {
      verified: true,
      movesApplied,
      finalCube: cloneCubieCube(finalCube),
    },
  } as VerifiedSolution;

  return {
    verified: true,
    message: `Verified: ${movesApplied} move(s) applied to the original state reach the exact solved cubie state.`,
    finalCube,
    movesApplied,
    solution: verifiedSolution,
  };
}
