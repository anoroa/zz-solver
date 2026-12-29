import { describe, expect, it } from 'vitest';
import {
  MOVE_SYMBOLS,
  NotationError,
  applyMoves,
  createSolvedCube,
  formatAlgorithm,
  formatMove,
  invertAlgorithm,
  isSolvedCube,
  moveAxis,
  parseAlgorithm,
  parseMove,
  simplifyAlgorithm,
  type Move,
  type MoveAmount,
  type MoveSymbol,
} from '../../src/cube';
import { createSeededRandom } from '../../src/utils/random';

function moves(notation: string): Move[] {
  return parseAlgorithm(notation);
}

describe('move formatting and parsing', () => {
  it('formats and parses every symbol and amount losslessly', () => {
    for (const symbol of MOVE_SYMBOLS) {
      for (const amount of [1, 2, 3] as const) {
        const move: Move = { symbol, amount };
        const text = formatMove(move);
        const suffix = amount === 1 ? '' : amount === 2 ? '2' : "'";
        expect(text).toBe(`${symbol}${suffix}`);
        expect(parseMove(text)).toEqual(move);
      }
    }
  });

  it('formats and parses multi-move algorithms', () => {
    const text = "R U R' U' F2 L2 B' M2 x y' D";
    const parsed = moves(text);
    expect(parsed.map(formatMove)).toEqual(text.split(' '));
    expect(formatAlgorithm(parsed)).toBe(text);
  });

  it('ignores whitespace, commas, parentheses and brackets', () => {
    const expected = moves("R U R' U'");
    expect(moves("  R   U\tR'\nU'  ")).toEqual(expected);
    expect(moves("R,U,R',U'")).toEqual(expected);
    expect(moves("(R U R' U')")).toEqual(expected);
    expect(moves("[R U][R' U']")).toEqual(expected);
    expect(moves("R U R' U'")).toEqual(expected);
  });

  it('accepts unicode prime marks and moves without spaces', () => {
    expect(moves('R\u2019 U\u2032 F\u00b4')).toEqual(moves("R' U' F'"));
    expect(moves("R2U'M'x")).toEqual(moves("R2 U' M' x"));
  });

  it('returns an empty array for empty input', () => {
    expect(moves('')).toEqual([]);
    expect(moves('   ()  ')).toEqual([]);
  });

  it('parses slices and rotations as first-class moves', () => {
    expect(parseMove('M')).toEqual({ symbol: 'M', amount: 1 });
    expect(parseMove("E'")).toEqual({ symbol: 'E', amount: 3 });
    expect(parseMove('S2')).toEqual({ symbol: 'S', amount: 2 });
    expect(parseMove('x')).toEqual({ symbol: 'x', amount: 1 });
    expect(parseMove("y'")).toEqual({ symbol: 'y', amount: 3 });
    expect(parseMove('z2')).toEqual({ symbol: 'z', amount: 2 });
  });

  it('rejects wide moves explicitly', () => {
    for (const token of ['r', 'u', "f'", 'Rw']) {
      expect(() => parseAlgorithm(token), token).toThrow(NotationError);
    }
    expect(() => parseAlgorithm('r U')).toThrow(/Wide move "r" is not supported/);
  });

  it('rejects malformed tokens with helpful errors', () => {
    expect(() => parseAlgorithm('Q')).toThrow(/Unexpected character "Q"/);
    expect(() => parseAlgorithm("R2'")).toThrow(/Invalid move suffix/);
    expect(() => parseAlgorithm("R''")).toThrow(NotationError);
    expect(() => parseAlgorithm('R3')).toThrow(/Unsupported move amount "3"/);
    expect(() => parseAlgorithm('2R')).toThrow(NotationError);
    expect(() => parseAlgorithm("R U '")).toThrow(NotationError);
    expect(() => parseMove('')).toThrow(NotationError);
    expect(() => parseMove('R U')).toThrow(/more than one move/);
  });
});

describe('algorithm inversion', () => {
  it('reverses order and inverts each move', () => {
    expect(formatAlgorithm(invertAlgorithm(moves("R U2 F'")))).toBe("F U2 R'");
    expect(invertAlgorithm([])).toEqual([]);
  });

  it('is an involution on every single move', () => {
    for (const symbol of MOVE_SYMBOLS) {
      for (const amount of [1, 2, 3] as const) {
        const move: Move = { symbol, amount };
        expect(invertAlgorithm([move])).toEqual([
          { symbol, amount: amount === 2 ? 2 : amount === 1 ? 3 : 1 } as Move,
        ]);
        expect(invertAlgorithm(invertAlgorithm([move]))).toEqual([move]);
      }
    }
  });

  it('undoes any algorithm from any starting state', () => {
    const random = createSeededRandom(99);
    for (let trial = 0; trial < 25; trial++) {
      const scramble: Move[] = [];
      const algorithm: Move[] = [];
      for (let i = 0; i < 12; i++) {
        const symbol = MOVE_SYMBOLS[Math.floor(random() * MOVE_SYMBOLS.length)];
        const amount = (1 + Math.floor(random() * 3)) as MoveAmount;
        scramble.push({ symbol, amount });
      }
      for (let i = 0; i < 10; i++) {
        const symbol = MOVE_SYMBOLS[Math.floor(random() * MOVE_SYMBOLS.length)];
        const amount = (1 + Math.floor(random() * 3)) as MoveAmount;
        algorithm.push({ symbol, amount });
      }
      const start = applyMoves(createSolvedCube(), scramble);
      const after = applyMoves(start, [...algorithm, ...invertAlgorithm(algorithm)]);
      expect(after).toEqual(start);
    }
  });
});

describe('move axes and simplification', () => {
  it('groups moves by rotation axis', () => {
    for (const symbol of ['R', 'L', 'M', 'x'] as const) expect(moveAxis(symbol)).toBe('x');
    for (const symbol of ['U', 'D', 'E', 'y'] as const) expect(moveAxis(symbol)).toBe('y');
    for (const symbol of ['F', 'B', 'S', 'z'] as const) expect(moveAxis(symbol)).toBe('z');
  });

  it('merges identical adjacent moves modulo four quarter turns', () => {
    expect(formatAlgorithm(simplifyAlgorithm(moves('R R')))).toBe('R2');
    expect(formatAlgorithm(simplifyAlgorithm(moves('R R R')))).toBe("R'");
    expect(formatAlgorithm(simplifyAlgorithm(moves('R R R R')))).toBe('');
    expect(formatAlgorithm(simplifyAlgorithm(moves('R2 R2')))).toBe('');
    expect(formatAlgorithm(simplifyAlgorithm(moves("R R'")))).toBe('');
    expect(formatAlgorithm(simplifyAlgorithm(moves("R2 R'")))).toBe('R');
  });

  it('cancels commuting moves on the same axis', () => {
    expect(formatAlgorithm(simplifyAlgorithm(moves("R L R'")))).toBe('L');
    expect(formatAlgorithm(simplifyAlgorithm(moves("R M R'")))).toBe('M');
    expect(formatAlgorithm(simplifyAlgorithm(moves("R L R' L'")))).toBe('');
    expect(formatAlgorithm(simplifyAlgorithm(moves("U D U'")))).toBe('D');
    expect(formatAlgorithm(simplifyAlgorithm(moves("F B F'")))).toBe('B');
    expect(formatAlgorithm(simplifyAlgorithm(moves("x R x'")))).toBe('R');
  });

  it('does not merge moves separated by a different axis', () => {
    for (const notation of ["R U R'", "R2 U R", "x U x'", 'F R F']) {
      expect(formatAlgorithm(simplifyAlgorithm(moves(notation))), notation).toBe(notation);
    }
  });

  it('preserves the cube transformation and never grows an algorithm (randomised)', () => {
    const random = createSeededRandom(2026);
    for (let trial = 0; trial < 300; trial++) {
      const length = 1 + Math.floor(random() * 16);
      const original: Move[] = [];
      for (let i = 0; i < length; i++) {
        // Bias towards repeated symbols so that merges actually happen.
        const symbol: MoveSymbol =
          random() < 0.5 && original.length > 0
            ? original[Math.floor(random() * original.length)].symbol
            : MOVE_SYMBOLS[Math.floor(random() * MOVE_SYMBOLS.length)];
        const amount = (1 + Math.floor(random() * 3)) as MoveAmount;
        original.push({ symbol, amount });
      }
      const simplified = simplifyAlgorithm(original);
      expect(simplified.length).toBeLessThanOrEqual(original.length);
      expect(applyMoves(createSolvedCube(), simplified), formatAlgorithm(original)).toEqual(
        applyMoves(createSolvedCube(), original),
      );
      // Idempotent: simplifying again changes nothing.
      expect(simplifyAlgorithm(simplified)).toEqual(simplified);
    }
  });

  it('does not mutate the input list', () => {
    const input = moves('R R L R');
    const snapshot = input.map((m) => ({ ...m }));
    simplifyAlgorithm(input);
    expect(input).toEqual(snapshot);
  });
});

describe('rotation-aware sanity', () => {
  it('inverting a scramble built from slices and rotations undoes it', () => {
    const algorithm = moves("x M' U E' R2 S y' F");
    const start = createSolvedCube();
    const scrambled = applyMoves(start, algorithm);
    expect(isSolvedCube(scrambled)).toBe(false);
    expect(isSolvedCube(applyMoves(scrambled, invertAlgorithm(algorithm)))).toBe(true);
  });
});
