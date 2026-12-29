import { describe, expect, it } from 'vitest';
import {
  CORNER_FACELETS,
  EDGE_FACELETS,
  FACELET_GEOMETRY,
  buildCubieMoveFromGeometry,
  faceletIndexAt,
  getMoveCube,
  rotateVector,
  type Axis,
  type MoveAmount,
  type MoveSymbol,
  type Vec3,
} from '../../src/cube';
import { ORACLE_TURNS, oracleCubieMove } from './helpers';

function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

describe('facelet geometry table', () => {
  it('contains 54 unique sticker positions/normals in facelet order', () => {
    expect(FACELET_GEOMETRY).toHaveLength(54);
    FACELET_GEOMETRY.forEach((facelet, index) => {
      expect(facelet.index).toBe(index);
      expect(facelet.normal.filter((component) => component !== 0)).toHaveLength(1);
      expect(Math.abs(facelet.normal[0]) + Math.abs(facelet.normal[1]) + Math.abs(facelet.normal[2])).toBe(1);
    });
    const keys = new Set(
      FACELET_GEOMETRY.map((facelet) => `${facelet.position.join(',')}|${facelet.normal.join(',')}`),
    );
    expect(keys.size).toBe(54);
  });

  it('places key facelets at the expected 3D coordinates', () => {
    // U face: top row touches the back of the cube, bottom row the front.
    expect(FACELET_GEOMETRY[0]).toMatchObject({ face: 'U', row: 0, col: 0, position: [-1, 1, -1], normal: [0, 1, 0] });
    expect(FACELET_GEOMETRY[8]).toMatchObject({ face: 'U', row: 2, col: 2, position: [1, 1, 1], normal: [0, 1, 0] });
    // R face: left column touches the front, right column the back.
    expect(FACELET_GEOMETRY[9]).toMatchObject({ face: 'R', row: 0, col: 0, position: [1, 1, 1], normal: [1, 0, 0] });
    expect(FACELET_GEOMETRY[17]).toMatchObject({ face: 'R', row: 2, col: 2, position: [1, -1, -1], normal: [1, 0, 0] });
    // F face: standard front view, rows top to bottom = y +1..-1.
    expect(FACELET_GEOMETRY[18]).toMatchObject({ face: 'F', row: 0, col: 0, position: [-1, 1, 1], normal: [0, 0, 1] });
    expect(FACELET_GEOMETRY[26]).toMatchObject({ face: 'F', row: 2, col: 2, position: [1, -1, 1], normal: [0, 0, 1] });
    // B face is drawn as seen from behind: screen-right is world -x.
    expect(FACELET_GEOMETRY[45]).toMatchObject({ face: 'B', row: 0, col: 0, position: [1, 1, -1], normal: [0, 0, -1] });
    expect(FACELET_GEOMETRY[53]).toMatchObject({ face: 'B', row: 2, col: 2, position: [-1, -1, -1], normal: [0, 0, -1] });
    // L face: screen-right is the front (+z).
    expect(FACELET_GEOMETRY[36]).toMatchObject({ face: 'L', row: 0, col: 0, position: [-1, 1, -1], normal: [-1, 0, 0] });
    // D face: top row touches F, bottom row touches B.
    expect(FACELET_GEOMETRY[27]).toMatchObject({ face: 'D', row: 0, col: 0, position: [-1, -1, 1], normal: [0, -1, 0] });
    expect(FACELET_GEOMETRY[35]).toMatchObject({ face: 'D', row: 2, col: 2, position: [1, -1, -1], normal: [0, -1, 0] });
  });

  it('every corner triple shares one position with three perpendicular normals', () => {
    expect(CORNER_FACELETS).toHaveLength(8);
    for (const triple of CORNER_FACELETS) {
      const facelets = triple.map((index) => FACELET_GEOMETRY[index]);
      const positions = new Set(facelets.map((f) => f.position.join(',')));
      expect(positions.size, `corner ${triple.join(',')}`).toBe(1);
      for (let a = 0; a < 3; a++) {
        for (let b = a + 1; b < 3; b++) {
          expect(dot(facelets[a].normal, facelets[b].normal)).toBe(0);
        }
      }
    }
  });

  it('every edge pair shares one position with two perpendicular normals', () => {
    expect(EDGE_FACELETS).toHaveLength(12);
    for (const pair of EDGE_FACELETS) {
      const facelets = pair.map((index) => FACELET_GEOMETRY[index]);
      expect(new Set(facelets.map((f) => f.position.join(','))).size).toBe(1);
      expect(dot(facelets[0].normal, facelets[1].normal)).toBe(0);
    }
  });

  it('faceletIndexAt finds sticker faces and rejects inner faces', () => {
    expect(faceletIndexAt([1, 1, 1], [0, 1, 0])).toBe(8); // U9
    expect(faceletIndexAt([1, 1, 1], [1, 0, 0])).toBe(9); // R1
    expect(faceletIndexAt([1, 1, 1], [0, 0, 1])).toBe(20); // F3
    expect(faceletIndexAt([0, 1, 1], [0, 0, 1])).toBe(19); // F2
    expect(faceletIndexAt([0, 1, 1], [-1, 0, 0])).toBeUndefined(); // inner face
    expect(faceletIndexAt([0, 0, 0], [0, 1, 0])).toBeUndefined();
  });
});

describe('geometry-derived rotation vectors', () => {
  it('four quarter turns about any axis return the original vector', () => {
    const samples: Vec3[] = [
      [1, 1, 1],
      [1, 0, -1],
      [-1, 1, 0],
      [0, 1, 1],
    ];
    for (const axis of ['x', 'y', 'z'] as Axis[]) {
      for (const sample of samples) {
        let v = sample;
        for (let i = 0; i < 4; i++) v = rotateVector(v, axis, 1);
        expect(v).toEqual(sample);
      }
    }
  });

  it('clockwise and counter-clockwise rotations are inverses and preserve coordinates', () => {
    const sample: Vec3 = [1, -1, 0];
    for (const axis of ['x', 'y', 'z'] as Axis[]) {
      const there = rotateVector(sample, axis, 1);
      expect(rotateVector(there, axis, -1)).toEqual(sample);
      expect(dot(there, there)).toBe(dot(sample, sample));
    }
  });
});

describe('geometry-derived cubie move tables agree with the engine move tables', () => {
  it('all 18 face turns', () => {
    for (const symbol of ['U', 'R', 'F', 'D', 'L', 'B'] as const) {
      const info = ORACLE_TURNS[symbol];
      const layer = info.layer as -1 | 1;
      for (const amount of [1, 2, 3] as MoveAmount[]) {
        const derived =
          amount === 1
            ? buildCubieMoveFromGeometry(info.axis, info.direction, layer)
            : amount === 3
              ? buildCubieMoveFromGeometry(info.axis, (-info.direction) as 1 | -1, layer)
              : oracleCubieMove(symbol, 2); // independent square of a quarter turn
        expect(derived, `${symbol} amount ${amount}`).toEqual(getMoveCube({ symbol, amount }));
      }
    }
  });

  it('slices M, E, S', () => {
    expect(buildCubieMoveFromGeometry('x', -1, 0)).toEqual(getMoveCube({ symbol: 'M', amount: 1 }));
    expect(buildCubieMoveFromGeometry('y', -1, 0)).toEqual(getMoveCube({ symbol: 'E', amount: 1 }));
    expect(buildCubieMoveFromGeometry('z', 1, 0)).toEqual(getMoveCube({ symbol: 'S', amount: 1 }));
  });

  it('whole-cube rotations x, y, z', () => {
    const rotationAxes: readonly ['x' | 'y' | 'z', MoveSymbol][] = [
      ['x', 'x'],
      ['y', 'y'],
      ['z', 'z'],
    ];
    for (const [axis, symbol] of rotationAxes) {
      expect(buildCubieMoveFromGeometry(axis, 1, null)).toEqual(getMoveCube({ symbol, amount: 1 }));
    }
  });
});
