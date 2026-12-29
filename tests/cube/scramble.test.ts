import { describe, expect, it } from 'vitest';
import {
  applyMoves,
  applyScrambleToFacelets,
  createSolvedCube,
  createSolvedFacelets,
  formatAlgorithm,
  generateScramble,
  generateScrambleString,
  isSolvedCube,
  isSolvedFacelets,
  moveAxis,
  parseAlgorithm,
  toFacelets,
  validateFacelets,
  type Move,
  type RandomSource,
} from '../../src/cube';
import { createSeededRandom } from '../../src/utils/random';

const FACES = new Set(['U', 'R', 'F', 'D', 'L', 'B']);

describe('random scramble generation', () => {
  it('is deterministic for a given seed', () => {
    const a = generateScramble(20, createSeededRandom(42));
    const b = generateScramble(20, createSeededRandom(42));
    expect(a).toEqual(b);
    expect(generateScramble(20, createSeededRandom(43))).not.toEqual(a);
  });

  it('matches a recorded snapshot for seed 42', () => {
    // Snapshot guards against accidental changes to the scramble model:
    // axis is chosen first (never repeating the previous axis), then one of
    // the two faces on that axis, then a quarter, half or three-quarter turn.
    expect(generateScrambleString(20, createSeededRandom(42))).toBe(
      "R' F2 D' R' F L2 U' F U' R F' U B R B2 U B' D2 F U2",
    );
  });

  it('produces the requested length with no consecutive moves on the same axis', () => {
    for (let seed = 1; seed <= 40; seed++) {
      for (const length of [0, 1, 5, 20, 25]) {
        const scramble = generateScramble(length, createSeededRandom(seed * 1000 + length));
        expect(scramble).toHaveLength(length);
        for (let i = 0; i < scramble.length; i++) {
          const move = scramble[i];
          expect(FACES.has(move.symbol), move.symbol).toBe(true);
          expect([1, 2, 3]).toContain(move.amount);
          if (i > 0) {
            expect(moveAxis(move.symbol), `seed ${seed} move ${i}`).not.toBe(
              moveAxis(scramble[i - 1].symbol),
            );
          }
        }
      }
    }
  });

  it('uses all six faces and all three amounts over many moves', () => {
    const scramble = generateScramble(600, createSeededRandom(7));
    expect(new Set(scramble.map((m) => m.symbol))).toEqual(FACES);
    expect(new Set(scramble.map((m) => m.amount))).toEqual(new Set([1, 2, 3]));
  });

  it('rejects invalid lengths', () => {
    expect(() => generateScramble(-1)).toThrow(RangeError);
    expect(() => generateScramble(2.5)).toThrow(RangeError);
    expect(() => generateScramble(Number.NaN)).toThrow(RangeError);
  });

  it('tolerates a random source that returns boundary values', () => {
    const constantZero: RandomSource = () => 0;
    const scramble = generateScramble(10, constantZero);
    expect(scramble).toHaveLength(10);
    for (let i = 1; i < scramble.length; i++) {
      expect(moveAxis(scramble[i].symbol)).not.toBe(moveAxis(scramble[i - 1].symbol));
    }
  });
});

describe('applying scrambles', () => {
  it('default 20-move scrambles give legal, non-solved cubes', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const scramble = generateScramble(20, createSeededRandom(seed));
      const facelets = applyScrambleToFacelets(scramble);
      expect(facelets).toHaveLength(54);
      expect(isSolvedFacelets(facelets)).toBe(false);
      const validation = validateFacelets(facelets);
      expect(validation.valid, formatAlgorithm(scramble)).toBe(true);
      expect(validation.cube).toEqual(applyMoves(createSolvedCube(), scramble));
    }
  });

  it('applies a pasted scramble string relative to the solved cube', () => {
    const text = "R U R' U' F2 L' D";
    const facelets = applyScrambleToFacelets(text);
    expect(facelets).toEqual(toFacelets(applyMoves(createSolvedCube(), parseAlgorithm(text))));
    expect(validateFacelets(facelets).valid).toBe(true);
  });

  it('an empty scramble leaves the cube solved', () => {
    expect(applyScrambleToFacelets('')).toEqual(createSolvedFacelets());
    expect(applyScrambleToFacelets([])).toEqual(createSolvedFacelets());
  });

  it('applying (R U R\' U\') six times returns to solved', () => {
    const sexy: Move[] = parseAlgorithm("R U R' U'");
    let state = createSolvedCube();
    for (let i = 0; i < 5; i++) state = applyMoves(state, sexy);
    expect(isSolvedCube(state)).toBe(false);
    state = applyMoves(state, sexy);
    expect(isSolvedCube(state)).toBe(true);
  });

  it('a fixed seed produces a reproducible known scramble and state', () => {
    const scramble = generateScramble(12, createSeededRandom(1234));
    const text = formatAlgorithm(scramble);
    // Round-trip through text gives the same cubie state.
    const fromList = applyScrambleToFacelets(scramble);
    const fromText = applyScrambleToFacelets(text);
    expect(fromText).toEqual(fromList);
    expect(parseAlgorithm(text)).toEqual(scramble);
    // Scramble and its inverse cancel out.
    const inverse = parseAlgorithm(
      text
        .split(' ')
        .reverse()
        .map((token) => (token.endsWith("'") ? token[0] : token.endsWith('2') ? token : `${token}'`))
        .join(' '),
    );
    const state = applyMoves(applyMoves(createSolvedCube(), scramble), inverse);
    expect(isSolvedCube(state)).toBe(true);
  });
});
