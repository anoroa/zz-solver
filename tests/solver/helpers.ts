import { EDGE_FACELETS, faceOfFacelet, faceletName } from '../../src/cube/constants';
import { toFacelets } from '../../src/cube/cubie';
import { FACELET_GEOMETRY } from '../../src/cube/geometry';
import type { FaceletGeometry } from '../../src/cube/geometry';
import type { CubieCube, FaceletColor, Vec3 } from '../../src/cube/types';

/**
 * Independent ZZ edge-orientation checker for solver tests.
 *
 * It deliberately does NOT read `cube.eo`, `EDGE_COLORS`, `EDGE_FACELETS`
 * ordering, or any move table. It rebuilds edge positions purely from the 3D
 * facelet geometry (positions shared by exactly two stickers), then applies
 * the physical ZZ rule directly to sticker colours:
 *
 *   - the primary colour of an edge is its U/D colour if it has one,
 *     otherwise its F/B colour;
 *   - the primary slot of an edge position is the U/D-facing sticker when the
 *     position lies in the U/D layer (y ≠ 0), and the F/B-facing sticker when
 *     it lies in the E slice (y = 0);
 *   - the edge is oriented iff its primary colour sits in the primary slot.
 */
export interface IndependentEdgePosition {
  /** Geometry position key "x,y,z". */
  readonly key: string;
  readonly position: Vec3;
  readonly layer: 'UD' | 'E';
  /** Facelet index of the position's primary slot. */
  readonly primarySlot: number;
  /** Human-readable name of the primary-slot facelet, e.g. "U8". */
  readonly primarySlotName: string;
}

function buildEdgePositions(): IndependentEdgePosition[] {
  const byPosition = new Map<string, FaceletGeometry[]>();
  for (const facelet of FACELET_GEOMETRY) {
    const key = facelet.position.join(',');
    const group = byPosition.get(key) ?? [];
    group.push(facelet);
    byPosition.set(key, group);
  }

  const edges: IndependentEdgePosition[] = [];
  for (const [key, stickers] of byPosition) {
    // Corners have three stickers, centres one, edges exactly two.
    if (stickers.length !== 2) continue;

    const position = stickers[0].position;
    const layer: 'UD' | 'E' = position[1] !== 0 ? 'UD' : 'E';
    // U/D layer positions have a facelet normal along ±y; E-slice positions
    // have a facelet normal along ±z (the F/B faces).
    const primary = stickers.find((sticker) =>
      layer === 'UD' ? Math.abs(sticker.normal[1]) === 1 : Math.abs(sticker.normal[2]) === 1,
    );
    const secondary = stickers.find((sticker) => sticker !== primary);
    if (!primary || !secondary) {
      throw new Error(`Independent helper: edge position ${key} has no primary/secondary slot`);
    }

    edges.push({
      key,
      position,
      layer,
      primarySlot: primary.index,
      primarySlotName: faceletName(primary.index),
    });
  }

  return edges.sort((a, b) => a.key.localeCompare(b.key));
}

export const INDEPENDENT_EDGE_POSITIONS: readonly IndependentEdgePosition[] = buildEdgePositions();

function primaryColourOfEdge(colourA: FaceletColor, colourB: FaceletColor): FaceletColor {
  if (colourA === 'U' || colourA === 'D') return colourA;
  if (colourB === 'U' || colourB === 'D') return colourB;
  if (colourA === 'F' || colourA === 'B') return colourA;
  if (colourB === 'F' || colourB === 'B') return colourB;
  throw new Error(`Independent helper: sticker pair ${colourA}/${colourB} is not a cube edge`);
}

export interface IndependentEoReport {
  /** Oriented flag for every edge position, keyed by "x,y,z". */
  readonly byPosition: ReadonlyMap<string, boolean>;
  readonly orientedCount: number;
  /** Primary-slot facelet names of the misoriented edge positions, sorted. */
  readonly flippedPrimarySlots: readonly string[];
  readonly allOriented: boolean;
}

/** Independent ZZ EO check directly on the 54 sticker colours. */
export function independentEoFromFacelets(facelets: readonly FaceletColor[]): IndependentEoReport {
  const byPosition = new Map<string, boolean>();
  const flippedPrimarySlots: string[] = [];
  let orientedCount = 0;

  for (const edge of INDEPENDENT_EDGE_POSITIONS) {
    const primarySlotGeometry = FACELET_GEOMETRY[edge.primarySlot];
    const positionKey = edge.key;
    const otherSlot = FACELET_GEOMETRY.find(
      (facelet) =>
        facelet.position.join(',') === positionKey && facelet.index !== edge.primarySlot,
    );
    if (!otherSlot) throw new Error(`Independent helper: missing second sticker at ${positionKey}`);

    const colourAtPrimarySlot = facelets[primarySlotGeometry.index];
    const colourAtOtherSlot = facelets[otherSlot.index];
    const primaryColour = primaryColourOfEdge(colourAtPrimarySlot, colourAtOtherSlot);
    const oriented = colourAtPrimarySlot === primaryColour;

    byPosition.set(positionKey, oriented);
    if (oriented) {
      orientedCount++;
    } else {
      flippedPrimarySlots.push(edge.primarySlotName);
    }
  }

  return {
    byPosition,
    orientedCount,
    flippedPrimarySlots: flippedPrimarySlots.slice().sort(),
    allOriented: orientedCount === 12,
  };
}

/** Independent check after converting a cubie state to facelets. */
export function independentEoFromCube(cube: CubieCube): IndependentEoReport {
  return independentEoFromFacelets(toFacelets(cube));
}

const POSITION_KEY_TO_ENGINE_EDGE_INDEX = new Map<string, number>(
  EDGE_FACELETS.map((slots, index) => [
    FACELET_GEOMETRY[slots[0]].position.join(','),
    index,
  ]),
);

/**
 * Compare the independent facelet rule against the engine's `cube.eo` array.
 * Returns a list of human-readable disagreements (empty means agreement).
 */
export function independentEoMismatches(cube: CubieCube): string[] {
  const report = independentEoFromCube(cube);
  const mismatches: string[] = [];

  for (const [positionKey, independentOriented] of report.byPosition) {
    const engineIndex = POSITION_KEY_TO_ENGINE_EDGE_INDEX.get(positionKey);
    if (engineIndex === undefined) {
      mismatches.push(`No engine edge index maps to position ${positionKey}`);
      continue;
    }
    const engineOriented = cube.eo[engineIndex] === 0;
    if (engineOriented !== independentOriented) {
      mismatches.push(
        `Position ${positionKey}: independent=${independentOriented}, engine eo[${engineIndex}]=${cube.eo[engineIndex]}`,
      );
    }
  }

  return mismatches;
}

/** All 4 M-slice edge positions by primary-slot facelet names (UF, UB, DF, DB). */
export const M_SLICE_PRIMARY_SLOTS: readonly string[] = (() => {
  // M-slice edge positions are the four edges with x = 0: UF, UB, DF, DB.
  return INDEPENDENT_EDGE_POSITIONS.filter((edge) => edge.position[0] === 0)
    .map((edge) => edge.primarySlotName)
    .sort();
})();

/**
 * Independent EOLine checker.
 *
 * Like the EO checker above, this works only from 3D facelet geometry and
 * sticker colours; it never reads `cube.ep`, `cube.eo`, `EDGE_FACELETS`,
 * `EDGE_COLORS` or any move table.
 *
 * The DF edge position is the lattice position (0, -1, 1) and the DB edge
 * position is (0, -1, -1). A line position is solved when **both** of its
 * stickers show the colour of the face they lie on (the D sticker on the D
 * face and the F sticker on the F face for DF; D on D and B on B for DB).
 * With the fixed centre colour scheme, each face is named after its centre
 * colour, so comparing a sticker with `faceOfFacelet` of its own slot checks
 * piece identity and orientation together purely from the visible colours.
 */
export const DF_LINE_POSITION_KEY = '0,-1,1';
export const DB_LINE_POSITION_KEY = '0,-1,-1';

export interface IndependentLineEdgeReport {
  readonly name: 'DF' | 'DB';
  readonly positionKey: string;
  readonly solved: boolean;
  /** Facelet names of the two slots, e.g. ["D2", "F8"]. */
  readonly slotNames: readonly string[];
  readonly observedColours: readonly FaceletColor[];
  readonly expectedColours: readonly FaceletColor[];
}

function buildLineEdgeReport(
  facelets: readonly FaceletColor[],
  name: 'DF' | 'DB',
  positionKey: string,
): IndependentLineEdgeReport {
  const stickers = FACELET_GEOMETRY.filter(
    (facelet) => facelet.position.join(',') === positionKey,
  ).sort((a, b) => a.index - b.index);
  if (stickers.length !== 2) {
    throw new Error(`Independent helper: line position ${positionKey} has ${stickers.length} stickers`);
  }

  const slotNames = stickers.map((sticker) => faceletName(sticker.index));
  const observedColours = stickers.map((sticker) => facelets[sticker.index]);
  // The expected colour of a facelet is the centre colour of its face.
  const expectedColours = stickers.map((sticker) => faceOfFacelet(sticker.index));
  const solved = stickers.every(
    (sticker, index) => facelets[sticker.index] === expectedColours[index],
  );

  return { name, positionKey, solved, slotNames, observedColours, expectedColours };
}

export interface IndependentEolineReport {
  readonly eo: IndependentEoReport;
  readonly df: IndependentLineEdgeReport;
  readonly db: IndependentLineEdgeReport;
  readonly lineSolved: boolean;
  readonly allEdgesOriented: boolean;
  /** True iff all 12 edges are oriented and DF and DB are solved. */
  readonly solved: boolean;
}

/** Independent ZZ EOLine check directly on the 54 sticker colours. */
export function independentEolineFromFacelets(
  facelets: readonly FaceletColor[],
): IndependentEolineReport {
  const eo = independentEoFromFacelets(facelets);
  const df = buildLineEdgeReport(facelets, 'DF', DF_LINE_POSITION_KEY);
  const db = buildLineEdgeReport(facelets, 'DB', DB_LINE_POSITION_KEY);
  const lineSolved = df.solved && db.solved;
  return {
    eo,
    df,
    db,
    lineSolved,
    allEdgesOriented: eo.allOriented,
    solved: eo.allOriented && lineSolved,
  };
}

/** Independent EOLine check after converting a cubie state to facelets. */
export function independentEolineFromCube(cube: CubieCube): IndependentEolineReport {
  return independentEolineFromFacelets(toFacelets(cube));
}

/**
 * Independent F2L (first two layers) checker.
 *
 * Like the EO/EOLine checkers above, it reads ONLY the 54 sticker colours and
 * 3D facelet geometry; it never reads `cube.cp`, `cube.co`, `cube.ep`,
 * `cube.eo`, `CORNER_FACELETS`, `EDGE_FACELETS` or any move table. A position
 * is identified solely by the set of face normals of its stickers (e.g. the
 * three stickers on faces D/F/R form the DFR corner position), and it is
 * solved exactly when every sticker at that position shows the colour of its
 * own face (the fixed-centre colour scheme names each face after its centre
 * colour).
 *
 * The full ZZ F2L goal checked here is the EOLine convention preserved plus
 * the complete first two layers:
 *   - every edge remains ZZ-oriented (independent facelet EO);
 *   - DF and DB line edges are solved (D/F and D/B stickers on their faces);
 *   - corners DFR, DLF, DBL, DRB are solved (all three stickers match faces);
 *   - the four pair edges FR, FL, BL, BR are solved.
 * The four named pairs are (FR: corner DFR + edge FR), (FL: DLF + edge FL),
 * (BL: DBL + edge BL), (BR: DRB + edge BR). The U layer is unconstrained.
 */
export interface IndependentF2LSlotReport {
  readonly name: string;
  readonly kind: 'corner' | 'edge';
  readonly positionKey: string;
  readonly solved: boolean;
  /** Facelet names of the slots, sorted by facelet index. */
  readonly slotNames: readonly string[];
  readonly observedColours: readonly FaceletColor[];
  readonly expectedColours: readonly FaceletColor[];
}

export interface IndependentF2LPairReport {
  readonly name: 'FR' | 'FL' | 'BL' | 'BR';
  readonly corner: IndependentF2LSlotReport;
  readonly edge: IndependentF2LSlotReport;
  readonly solved: boolean;
}

export interface IndependentF2LReport {
  readonly eo: IndependentEoReport;
  readonly df: IndependentLineEdgeReport;
  readonly db: IndependentLineEdgeReport;
  readonly lineSolved: boolean;
  readonly corners: Readonly<Record<'DFR' | 'DLF' | 'DBL' | 'DRB', IndependentF2LSlotReport>>;
  readonly edges: Readonly<
    Record<'DF' | 'DB' | 'FR' | 'FL' | 'BL' | 'BR', IndependentF2LSlotReport>
  >;
  readonly pairs: readonly IndependentF2LPairReport[];
  readonly allPairsSolved: boolean;
  /** EO + four pairs + line: the requested F2L goal. */
  readonly solved: boolean;
}

interface IndependentSlotGeometry {
  readonly name: string;
  readonly kind: 'corner' | 'edge';
  readonly positionKey: string;
  readonly slotNames: readonly string[];
  readonly expectedColours: readonly FaceletColor[];
  readonly stickerIndices: readonly number[];
}

function buildIndependentSlotGeometry(
  name: string,
  kind: 'corner' | 'edge',
  faceLetters: readonly FaceletColor[],
  byPosition: ReadonlyMap<string, readonly FaceletGeometry[]>,
): IndependentSlotGeometry {
  const wanted = [...faceLetters].sort().join('');
  const matches: Array<{ key: string; stickers: readonly FaceletGeometry[] }> = [];
  for (const [key, stickers] of byPosition) {
    if (stickers.length !== (kind === 'corner' ? 3 : 2)) continue;
    const faces = stickers
      .map((sticker) => faceOfFacelet(sticker.index))
      .sort()
      .join('');
    if (faces === wanted) matches.push({ key, stickers });
  }
  if (matches.length !== 1) {
    throw new Error(
      `Independent F2L helper: expected exactly one ${kind} slot for faces ${faceLetters.join('')}, found ${matches.length}`,
    );
  }
  const { key, stickers } = matches[0];
  const sorted = stickers.slice().sort((a, b) => a.index - b.index);
  return {
    name,
    kind,
    positionKey: key,
    slotNames: sorted.map((sticker) => faceletName(sticker.index)),
    expectedColours: sorted.map((sticker) => faceOfFacelet(sticker.index)),
    stickerIndices: sorted.map((sticker) => sticker.index),
  };
}

const INDEPENDENT_CORNER_SLOT_NAMES = ['DFR', 'DLF', 'DBL', 'DRB'] as const;
const INDEPENDENT_EDGE_SLOT_NAMES = ['DF', 'DB', 'FR', 'FL', 'BL', 'BR'] as const;

const INDEPENDENT_SLOT_GEOMETRY: ReadonlyMap<string, IndependentSlotGeometry> = (() => {
  const byPosition = new Map<string, FaceletGeometry[]>();
  for (const facelet of FACELET_GEOMETRY) {
    const key = facelet.position.join(',');
    const group = byPosition.get(key) ?? [];
    group.push(facelet);
    byPosition.set(key, group);
  }
  const map = new Map<string, IndependentSlotGeometry>();
  for (const name of INDEPENDENT_CORNER_SLOT_NAMES) {
    map.set(
      name,
      buildIndependentSlotGeometry(name, 'corner', [...name] as FaceletColor[], byPosition),
    );
  }
  for (const name of INDEPENDENT_EDGE_SLOT_NAMES) {
    map.set(
      name,
      buildIndependentSlotGeometry(name, 'edge', [...name] as FaceletColor[], byPosition),
    );
  }
  return map;
})();

function buildIndependentSlotReport(
  facelets: readonly FaceletColor[],
  name: string,
): IndependentF2LSlotReport {
  const geometry = INDEPENDENT_SLOT_GEOMETRY.get(name);
  if (!geometry) throw new Error(`Independent F2L helper: unknown slot ${name}`);
  const observedColours = geometry.stickerIndices.map((index) => facelets[index]);
  const solved = observedColours.every(
    (colour, index) => colour === geometry.expectedColours[index],
  );
  return {
    name,
    kind: geometry.kind,
    positionKey: geometry.positionKey,
    solved,
    slotNames: geometry.slotNames,
    observedColours,
    expectedColours: geometry.expectedColours,
  };
}

/** Independent F2L check directly on the 54 sticker colours. */
export function independentF2LFromFacelets(facelets: readonly FaceletColor[]): IndependentF2LReport {
  const eo = independentEoFromFacelets(facelets);
  const df = buildLineEdgeReport(facelets, 'DF', DF_LINE_POSITION_KEY);
  const db = buildLineEdgeReport(facelets, 'DB', DB_LINE_POSITION_KEY);
  const lineSolved = df.solved && db.solved;

  const corners = {
    DFR: buildIndependentSlotReport(facelets, 'DFR'),
    DLF: buildIndependentSlotReport(facelets, 'DLF'),
    DBL: buildIndependentSlotReport(facelets, 'DBL'),
    DRB: buildIndependentSlotReport(facelets, 'DRB'),
  };
  const edges = {
    DF: buildIndependentSlotReport(facelets, 'DF'),
    DB: buildIndependentSlotReport(facelets, 'DB'),
    FR: buildIndependentSlotReport(facelets, 'FR'),
    FL: buildIndependentSlotReport(facelets, 'FL'),
    BL: buildIndependentSlotReport(facelets, 'BL'),
    BR: buildIndependentSlotReport(facelets, 'BR'),
  };

  const pairDefinitions = [
    { name: 'FR', corner: 'DFR', edge: 'FR' },
    { name: 'FL', corner: 'DLF', edge: 'FL' },
    { name: 'BL', corner: 'DBL', edge: 'BL' },
    { name: 'BR', corner: 'DRB', edge: 'BR' },
  ] as const;
  const pairs: IndependentF2LPairReport[] = pairDefinitions.map((definition) => {
    const corner = corners[definition.corner];
    const edge = edges[definition.edge];
    return {
      name: definition.name,
      corner,
      edge,
      solved: corner.solved && edge.solved,
    };
  });
  const allPairsSolved = pairs.every((pair) => pair.solved);
  const solved = eo.allOriented && lineSolved && allPairsSolved;

  return {
    eo,
    df,
    db,
    lineSolved,
    corners,
    edges,
    pairs,
    allPairsSolved,
    solved,
  };
}

/** Independent F2L check after converting a cubie state to facelets. */
export function independentF2LFromCube(cube: CubieCube): IndependentF2LReport {
  return independentF2LFromFacelets(toFacelets(cube));
}

/**
 * Independent fully-solved LL checker from facelet colours and sticker
 * geometry. It does not inspect cp/co/ep/eo: each sticker must show the colour
 * of the face normal at its geometric slot, exactly the fixed-centre solved
 * facelet string.
 */
export interface IndependentLlReport {
  readonly solved: boolean;
  readonly mismatches: readonly {
    readonly facelet: string;
    readonly observed: FaceletColor;
    readonly expected: FaceletColor;
  }[];
}

export function independentLlFromFacelets(facelets: readonly FaceletColor[]): IndependentLlReport {
  const mismatches = FACELET_GEOMETRY.flatMap((geometry) => {
    const expected = geometry.face;
    const observed = facelets[geometry.index];
    return observed === expected
      ? []
      : [{ facelet: faceletName(geometry.index), observed, expected }];
  });
  return { solved: mismatches.length === 0, mismatches };
}

export function independentLlFromCube(cube: CubieCube): IndependentLlReport {
  return independentLlFromFacelets(toFacelets(cube));
}
