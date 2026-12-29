import {
  CENTER_INDEX,
  CORNER_COLORS,
  CORNER_FACELETS,
  EDGE_COLORS,
  EDGE_FACELETS,
  FACELET_COUNT,
  STICKERS_PER_FACE,
  faceletName,
} from './constants';
import {
  cornerOrientationSum,
  cornerPermutationParity,
  edgeOrientationSum,
  edgePermutationParity,
  isPermutation,
} from './cubie';
import {
  CORNER_NAMES,
  EDGE_NAMES,
  FACES,
  type CubieCube,
  type Face,
  type FaceletColor,
  type ValidationCheck,
  type ValidationIssue,
  type ValidationResult,
} from './types';

interface WorkingCube {
  cp: number[];
  co: number[];
  ep: number[];
  eo: number[];
}

function colorCounts(colors: readonly FaceletColor[]): Record<Face, number> {
  const counts: Record<Face, number> = { U: 0, R: 0, F: 0, D: 0, L: 0, B: 0 };
  for (const color of colors) counts[color]++;
  return counts;
}

function formatCounts(counts: Record<Face, number>): string {
  return FACES.map((face) => `${face} ×${counts[face]}`).join(', ');
}

/**
 * Validate that the sticker colours form a physically reachable 3x3 cube.
 *
 * Checks, in order:
 *   1. centre stickers match the fixed colour scheme (U R F D L B),
 *   2. each colour appears exactly nine times,
 *   3. the 8 corner pieces appear exactly once each,
 *   4. the 12 edge pieces appear exactly once each,
 *   5. corner twist sum is 0 (mod 3),
 *   6. edge flip sum is 0 (mod 2),
 *   7. corner and edge permutation parity agree.
 *
 * These conditions are necessary and sufficient for a 3x3 cube state to be
 * reachable by legal moves.
 */
export function validateFacelets(colors: readonly FaceletColor[]): ValidationResult {
  const checks: ValidationCheck[] = [];
  const errors: ValidationIssue[] = [];

  // ---- 0. Structural sanity -------------------------------------------------
  const structurallyValid =
    Array.isArray(colors) &&
    colors.length === FACELET_COUNT &&
    colors.every((color) => (FACES as readonly string[]).includes(color));

  if (!structurallyValid) {
    const message = `A cube must have exactly ${FACELET_COUNT} stickers, each coloured U, R, F, D, L or B.`;
    checks.push({ id: 'structure', label: 'Sticker data', status: 'fail', message });
    errors.push({ code: 'STRUCTURE', check: 'structure', message });
    return { valid: false, checks, errors, cube: null };
  }

  // ---- 1. Centres -----------------------------------------------------------
  const actualCenters = FACES.map((face) => colors[CENTER_INDEX[face]]);
  const centersOk = FACES.every((face, index) => actualCenters[index] === face);
  checks.push({
    id: 'centers',
    label: 'Centre configuration',
    status: centersOk ? 'pass' : 'fail',
    message: centersOk
      ? 'Fixed colour scheme in place: U (white), R (red), F (green), D (yellow), L (orange), B (blue).'
      : `Centres must read ${FACES.join(', ')} on faces U, R, F, D, L, B, but read ${actualCenters.join(', ')}. Centre stickers are fixed in ZZ Studio.`,
  });
  if (!centersOk) {
    errors.push({
      code: 'CENTERS',
      check: 'centers',
      message: 'The centre stickers are not in the fixed U/R/F/D/L/B colour scheme.',
    });
  }

  // ---- 2. Colour counts -----------------------------------------------------
  const counts = colorCounts(colors);
  const countsOk = FACES.every((face) => counts[face] === STICKERS_PER_FACE);
  checks.push({
    id: 'counts',
    label: 'Colour counts',
    status: countsOk ? 'pass' : 'fail',
    message: countsOk
      ? 'Exactly 9 stickers of each colour.'
      : `Each colour must appear exactly 9 times, found: ${formatCounts(counts)}.`,
  });
  if (!countsOk) {
    errors.push({
      code: 'COLOR_COUNTS',
      check: 'counts',
      message: `Colour counts must be 9 each, found: ${formatCounts(counts)}.`,
    });
  }

  if (!centersOk) {
    const skipMessage = 'Skipped: pieces can only be decoded once the centre configuration is fixed.';
    for (const [id, label] of [
      ['corners', 'Corner pieces'],
      ['edges', 'Edge pieces'],
      ['cornerOrientation', 'Corner twist sum'],
      ['edgeOrientation', 'Edge flip sum'],
      ['parity', 'Permutation parity'],
    ] as const) {
      checks.push({ id, label, status: 'skipped', message: skipMessage });
    }
    return { valid: false, checks, errors, cube: null };
  }

  // ---- 3. Corners: decode, uniqueness ---------------------------------------
  const working: WorkingCube = {
    cp: new Array<number>(8).fill(-1),
    co: new Array<number>(8).fill(0),
    ep: new Array<number>(12).fill(-1),
    eo: new Array<number>(12).fill(0),
  };

  let allCornersDecoded = true;
  for (let i = 0; i < 8; i++) {
    const slots = CORNER_FACELETS[i];
    const cols = slots.map((slot) => colors[slot]);
    let matched = false;
    for (let j = 0; j < 8 && !matched; j++) {
      for (let ori = 0; ori < 3; ori++) {
        const home = CORNER_COLORS[j];
        if (
          cols[(0 + ori) % 3] === home[0] &&
          cols[(1 + ori) % 3] === home[1] &&
          cols[(2 + ori) % 3] === home[2]
        ) {
          working.cp[i] = j;
          working.co[i] = ori;
          matched = true;
          break;
        }
      }
    }
    if (!matched) {
      allCornersDecoded = false;
      const detail = slots.map((slot, n) => `${faceletName(slot)}=${cols[n]}`).join(', ');
      errors.push({
        code: 'CORNER_IMPOSSIBLE',
        check: 'corners',
        message: `Corner position ${CORNER_NAMES[i]} (${detail}) does not match any corner piece.`,
      });
    }
  }

  const cornerPositionsByPiece: number[][] = CORNER_NAMES.map(() => []);
  if (allCornersDecoded) {
    working.cp.forEach((piece, position) => cornerPositionsByPiece[piece].push(position));
    for (let piece = 0; piece < 8; piece++) {
      const positions = cornerPositionsByPiece[piece];
      if (positions.length === 0) {
        errors.push({
          code: 'CORNER_MISSING',
          check: 'corners',
          message: `Corner piece ${CORNER_NAMES[piece]} is missing.`,
        });
      } else if (positions.length > 1) {
        const where = positions.map((p) => CORNER_NAMES[p]).join(', ');
        errors.push({
          code: 'CORNER_DUPLICATE',
          check: 'corners',
          message: `Corner piece ${CORNER_NAMES[piece]} appears ${positions.length} times (in positions ${where}).`,
        });
      }
    }
  }
  const cornersOk = allCornersDecoded && cornerPositionsByPiece.every((positions) => positions.length === 1);
  checks.push({
    id: 'corners',
    label: 'Corner pieces',
    status: cornersOk ? 'pass' : 'fail',
    message: cornersOk
      ? 'All 8 corner pieces appear exactly once.'
      : 'Corners are impossible, missing or repeated — see the details below.',
  });

  // ---- 4. Edges: decode, uniqueness -----------------------------------------
  let allEdgesDecoded = true;
  for (let i = 0; i < 12; i++) {
    const [slotA, slotB] = EDGE_FACELETS[i];
    const colA = colors[slotA];
    const colB = colors[slotB];
    let matched = false;
    for (let j = 0; j < 12 && !matched; j++) {
      const home = EDGE_COLORS[j];
      if (colA === home[0] && colB === home[1]) {
        working.ep[i] = j;
        working.eo[i] = 0;
        matched = true;
      } else if (colB === home[0] && colA === home[1]) {
        working.ep[i] = j;
        working.eo[i] = 1;
        matched = true;
      }
    }
    if (!matched) {
      allEdgesDecoded = false;
      errors.push({
        code: 'EDGE_IMPOSSIBLE',
        check: 'edges',
        message: `Edge position ${EDGE_NAMES[i]} (${faceletName(slotA)}=${colA}, ${faceletName(slotB)}=${colB}) does not match any edge piece.`,
      });
    }
  }

  const edgePositionsByPiece: number[][] = EDGE_NAMES.map(() => []);
  if (allEdgesDecoded) {
    working.ep.forEach((piece, position) => edgePositionsByPiece[piece].push(position));
    for (let piece = 0; piece < 12; piece++) {
      const positions = edgePositionsByPiece[piece];
      if (positions.length === 0) {
        errors.push({
          code: 'EDGE_MISSING',
          check: 'edges',
          message: `Edge piece ${EDGE_NAMES[piece]} is missing.`,
        });
      } else if (positions.length > 1) {
        const where = positions.map((p) => EDGE_NAMES[p]).join(', ');
        errors.push({
          code: 'EDGE_DUPLICATE',
          check: 'edges',
          message: `Edge piece ${EDGE_NAMES[piece]} appears ${positions.length} times (in positions ${where}).`,
        });
      }
    }
  }
  const edgesOk = allEdgesDecoded && edgePositionsByPiece.every((positions) => positions.length === 1);
  checks.push({
    id: 'edges',
    label: 'Edge pieces',
    status: edgesOk ? 'pass' : 'fail',
    message: edgesOk
      ? 'All 12 edge pieces appear exactly once.'
      : 'Edges are impossible, missing or repeated — see the details below.',
  });

  // ---- 5. Corner orientation (twist) sum ------------------------------------
  const fullCornerCube: CubieCube = {
    cp: working.cp,
    co: working.co,
    ep: working.ep,
    eo: working.eo,
  };
  let cornerTwistOk = false;
  if (allCornersDecoded) {
    const sum = cornerOrientationSum(fullCornerCube);
    cornerTwistOk = sum % 3 === 0;
    checks.push({
      id: 'cornerOrientation',
      label: 'Corner twist sum',
      status: cornerTwistOk ? 'pass' : 'fail',
      message: cornerTwistOk
        ? `Sum of corner twists is ${sum} ≡ 0 (mod 3).`
        : `Sum of corner twists is ${sum} ≡ ${sum % 3} (mod 3); it must be divisible by 3. A single twisted corner is physically impossible.`,
    });
    if (!cornerTwistOk) {
      errors.push({
        code: 'CORNER_TWIST',
        check: 'cornerOrientation',
        message: `Corner twist sum is ${sum} (must be ≡ 0 mod 3).`,
      });
    }
  } else {
    checks.push({
      id: 'cornerOrientation',
      label: 'Corner twist sum',
      status: 'skipped',
      message: 'Skipped: not all corners could be decoded.',
    });
  }

  // ---- 6. Edge orientation (flip) sum ---------------------------------------
  let edgeFlipOk = false;
  if (allEdgesDecoded) {
    const sum = edgeOrientationSum(fullCornerCube);
    edgeFlipOk = sum % 2 === 0;
    checks.push({
      id: 'edgeOrientation',
      label: 'Edge flip sum',
      status: edgeFlipOk ? 'pass' : 'fail',
      message: edgeFlipOk
        ? `Sum of edge flips is ${sum} ≡ 0 (mod 2).`
        : `Sum of edge flips is ${sum}; it must be even. A single flipped edge is physically impossible.`,
    });
    if (!edgeFlipOk) {
      errors.push({
        code: 'EDGE_FLIP',
        check: 'edgeOrientation',
        message: `Edge flip sum is ${sum} (must be even).`,
      });
    }
  } else {
    checks.push({
      id: 'edgeOrientation',
      label: 'Edge flip sum',
      status: 'skipped',
      message: 'Skipped: not all edges could be decoded.',
    });
  }

  // ---- 7. Permutation parity ------------------------------------------------
  // Parity is only meaningful once both permutations are complete
  // permutations, i.e. every piece appears exactly once.
  let parityOk = false;
  if (allCornersDecoded && allEdgesDecoded && cornersOk && edgesOk) {
    const cornerParity = cornerPermutationParity(fullCornerCube);
    const edgeParity = edgePermutationParity(fullCornerCube);
    parityOk = cornerParity === edgeParity;
    const parityName = (p: 0 | 1) => (p === 0 ? 'even' : 'odd');
    checks.push({
      id: 'parity',
      label: 'Permutation parity',
      status: parityOk ? 'pass' : 'fail',
      message: parityOk
        ? `Corner permutation (${parityName(cornerParity)}) and edge permutation (${parityName(edgeParity)}) have matching parity.`
        : `Corner permutation is ${parityName(cornerParity)} but edge permutation is ${parityName(edgeParity)}. Exchanging exactly two pieces is physically impossible.`,
    });
    if (!parityOk) {
      errors.push({
        code: 'PARITY',
        check: 'parity',
        message: `Permutation parity mismatch: corners are ${parityName(cornerParity)}, edges are ${parityName(edgeParity)}.`,
      });
    }
  } else {
    checks.push({
      id: 'parity',
      label: 'Permutation parity',
      status: 'skipped',
      message: 'Skipped: parity is only defined once every corner and edge piece appears exactly once.',
    });
  }

  const valid = checks.every((check) => check.status === 'pass');
  const cube: CubieCube | null = valid
    ? {
        cp: working.cp.slice(),
        co: working.co.slice(),
        ep: working.ep.slice(),
        eo: working.eo.slice(),
      }
    : null;

  return { valid, checks, errors, cube };
}

export interface CubieLegalityResult {
  readonly valid: boolean;
  readonly problems: string[];
}

/**
 * Low-level legality check for an already-decoded cubie cube. Useful for
 * solver output checks and tests; the UI uses `validateFacelets`.
 */
export function checkCubieLegality(cube: CubieCube): CubieLegalityResult {
  const problems: string[] = [];

  if (cube.cp.length !== 8 || cube.co.length !== 8) {
    problems.push('Corner arrays must each have 8 entries.');
  } else {
    if (!isPermutation(cube.cp)) problems.push('Corner permutation is not a permutation of 0..7.');
    if (!cube.co.every((o) => o === 0 || o === 1 || o === 2)) {
      problems.push('Corner orientation values must be 0, 1 or 2.');
    } else if (cornerOrientationSum(cube) % 3 !== 0) {
      problems.push('Corner orientation sum is not divisible by 3.');
    }
  }

  if (cube.ep.length !== 12 || cube.eo.length !== 12) {
    problems.push('Edge arrays must each have 12 entries.');
  } else {
    if (!isPermutation(cube.ep)) problems.push('Edge permutation is not a permutation of 0..11.');
    if (!cube.eo.every((o) => o === 0 || o === 1)) {
      problems.push('Edge orientation values must be 0 or 1.');
    } else if (edgeOrientationSum(cube) % 2 !== 0) {
      problems.push('Edge orientation sum is not even.');
    }
  }

  if (problems.length === 0) {
    if (cornerPermutationParity(cube) !== edgePermutationParity(cube)) {
      problems.push('Corner and edge permutation parities differ.');
    }
  }

  return { valid: problems.length === 0, problems };
}
