import { invertMove } from './moves';
import { MOVE_SYMBOLS, type Move, type MoveAmount, type MoveSymbol } from './types';

/** Error thrown when text cannot be parsed as Singmaster notation. */
export class NotationError extends Error {
  readonly position: number;
  readonly token: string;

  constructor(message: string, position: number, token: string) {
    super(message);
    this.name = 'NotationError';
    this.position = position;
    this.token = token;
  }
}

const SYMBOL_SET = new Set<string>(MOVE_SYMBOLS);
const SEPARATORS = new Set([' ', '\t', '\r', '\n', ',', ';', '(', ')', '[', ']', '{', '}']);
const WIDE_FACE_LETTERS = new Set(['u', 'd', 'l', 'r', 'f', 'b']);

function normalizeInput(input: string): string {
  return input.replace(/[\u2019\u2032\u00b4`]/g, "'");
}

/** Format one move, e.g. { symbol: 'R', amount: 3 } -> "R'". */
export function formatMove(move: Move): string {
  const suffix = move.amount === 1 ? '' : move.amount === 2 ? '2' : "'";
  return `${move.symbol}${suffix}`;
}

/** Format a move list as space-separated Singmaster notation. */
export function formatAlgorithm(moves: readonly Move[]): string {
  return moves.map(formatMove).join(' ');
}

/** Parse exactly one move token such as "R", "R'", "R2", "M'", "x". */
export function parseMove(token: string): Move {
  const moves = parseAlgorithm(token);
  if (moves.length !== 1) {
    throw new NotationError(
      moves.length === 0 ? `"${token}" is not a move` : `"${token}" contains more than one move`,
      0,
      token,
    );
  }
  return moves[0];
}

/**
 * Parse an algorithm or scramble written in Singmaster notation.
 *
 * Supported symbols: U D L R F B (face turns), M E S (slices), x y z (whole
 * cube rotations). Each symbol may be followed by `'` (counter-clockwise)
 * or `2` (half turn). Whitespace, commas and brackets/parentheses are
 * ignored, so `R U R' U'`, `R,U,R',U'` and `(R U R' U')` are equivalent.
 * Wide moves (lowercase r, u, ...) are rejected explicitly.
 */
export function parseAlgorithm(input: string): Move[] {
  const text = normalizeInput(input);
  const moves: Move[] = [];
  let i = 0;

  while (i < text.length) {
    const ch = text[i];
    if (SEPARATORS.has(ch)) {
      i++;
      continue;
    }

    if (WIDE_FACE_LETTERS.has(ch)) {
      throw new NotationError(
        `Wide move "${ch}" is not supported. Use the corresponding outer-face turn (${ch.toUpperCase()}) or a cube rotation (x, y, z).`,
        i,
        ch,
      );
    }

    if (!SYMBOL_SET.has(ch)) {
      throw new NotationError(`Unexpected character "${ch}" in move sequence.`, i, ch);
    }

    const symbol = ch as MoveSymbol;
    let amount: MoveAmount = 1;
    const next = text[i + 1];

    if (next === "'") {
      amount = 3;
      i += 2;
    } else if (next === '2') {
      amount = 2;
      i += 2;
    } else {
      i += 1;
    }

    // Catch common malformed suffixes such as "R2'" or "R3" with a clear message.
    const after = text[i];
    if (after === "'" || after === '2') {
      throw new NotationError(
        `Invalid move suffix after "${symbol}${amount === 1 ? '' : amount === 2 ? '2' : "'"}". Use one modifier per move (', 2 or nothing).`,
        i,
        after,
      );
    }
    if (after !== undefined && /\d/.test(after)) {
      throw new NotationError(
        `Unsupported move amount "${after}" after "${symbol}". Only quarter turns, half turns (2) and inverses (') are supported.`,
        i,
        after,
      );
    }

    moves.push({ symbol, amount });
  }

  return moves;
}

/** Invert an algorithm: reverse the order and invert each move. */
export function invertAlgorithm(moves: readonly Move[]): Move[] {
  return moves
    .slice()
    .reverse()
    .map(invertMove);
}

const AXIS_OF_SYMBOL: Record<MoveSymbol, 'x' | 'y' | 'z'> = {
  R: 'x',
  L: 'x',
  M: 'x',
  x: 'x',
  U: 'y',
  D: 'y',
  E: 'y',
  y: 'y',
  F: 'z',
  B: 'z',
  S: 'z',
  z: 'z',
};

/**
 * The axis a move belongs to. Moves on the same axis act on disjoint layers
 * (or rotate the whole frame about that axis), so they commute pairwise.
 */
export function moveAxis(symbol: MoveSymbol): 'x' | 'y' | 'z' {
  return AXIS_OF_SYMBOL[symbol];
}

/**
 * Cancel and merge moves that act on the same axis.
 *
 * Two moves of the same symbol merge when every move between them is on the
 * same axis, e.g. `R L R'` -> `L` and `R M R'` -> `M`. The result is the
 * same cube transformation as the input (this is verified in the tests).
 */
export function simplifyAlgorithm(moves: readonly Move[]): Move[] {
  const out: Move[] = moves.map((move) => ({ symbol: move.symbol, amount: move.amount }));

  // Every merge shortens the list, so repeated sweeps always terminate and
  // the result contains no further mergeable pair (the function is idempotent).
  let changed = true;
  while (changed) {
    changed = false;

    for (let i = 0; i < out.length && !changed; i++) {
      const first = out[i];
      const axis = AXIS_OF_SYMBOL[first.symbol];

      for (let k = i + 1; k < out.length; k++) {
        const second = out[k];
        if (AXIS_OF_SYMBOL[second.symbol] !== axis) break; // different axes do not commute
        if (second.symbol !== first.symbol) continue; // same axis, different layer: commute past it

        const total = (first.amount + second.amount) % 4;
        out.splice(k, 1);
        if (total === 0) {
          out.splice(i, 1);
        } else {
          out[i] = { symbol: first.symbol, amount: total as MoveAmount };
        }
        changed = true;
        break;
      }
    }
  }

  return out;
}
