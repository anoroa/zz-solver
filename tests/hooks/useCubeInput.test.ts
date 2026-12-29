import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  applyScrambleToFacelets,
  createSolvedFacelets,
  faceletsToString,
  parseAlgorithm,
  validateFacelets,
} from '../../src/cube';
import { useCubeInput } from '../../src/hooks/useCubeInput';

const SOLVED_STRING = faceletsToString(createSolvedFacelets());

describe('useCubeInput', () => {
  it('starts from the solved cube with passing validation and no scramble', () => {
    const { result } = renderHook(() => useCubeInput());
    expect(faceletsToString(result.current.colors)).toBe(SOLVED_STRING);
    expect(result.current.validation.valid).toBe(true);
    expect(result.current.validation.cube).not.toBeNull();
    expect(result.current.scramble).toBeNull();
  });

  it('paints valid stickers immutably and ignores out-of-range or centre indices', () => {
    const { result } = renderHook(() => useCubeInput());
    const initial = result.current.colors;

    act(() => result.current.paintSticker(0, 'U')); // same colour: no-op
    expect(result.current.colors).toBe(initial);

    act(() => result.current.paintSticker(4, 'R')); // U centre
    act(() => result.current.paintSticker(13, 'U')); // R centre
    act(() => result.current.paintSticker(-1, 'R'));
    act(() => result.current.paintSticker(54, 'R'));
    expect(result.current.colors).toBe(initial);
    expect(result.current.validation.valid).toBe(true);

    act(() => result.current.paintSticker(0, 'R'));
    expect(result.current.colors).not.toBe(initial);
    expect(result.current.colors[0]).toBe('R');
    expect(initial[0]).toBe('U'); // no mutation of the previous state
    expect(result.current.validation.valid).toBe(false);
    expect(validateFacelets(result.current.colors).valid).toBe(false);
  });

  it('randomize generates a valid scramble and marks subsequent hand edits', () => {
    const { result } = renderHook(() => useCubeInput());

    let text = '';
    act(() => {
      text = result.current.randomize(12);
    });
    expect(text.split(' ')).toHaveLength(12);
    expect(result.current.scramble).toMatchObject({ text, source: 'random', edited: false });
    expect(result.current.validation.valid).toBe(true);
    expect(faceletsToString(result.current.colors)).toBe(faceletsToString(applyScrambleToFacelets(text)));

    act(() => result.current.paintSticker(0, result.current.colors[0] === 'U' ? 'R' : 'U'));
    expect(result.current.scramble?.edited).toBe(true);
    expect(result.current.scramble?.text).toBe(text);

    act(() => result.current.paintSticker(1, result.current.colors[1] === 'U' ? 'R' : 'U'));
    expect(result.current.scramble?.edited).toBe(true);
  });

  it('rejects invalid random lengths without changing the state', () => {
    const { result } = renderHook(() => useCubeInput());
    const before = result.current.colors;
    expect(() => result.current.randomize(-3)).toThrow(RangeError);
    expect(result.current.colors).toBe(before);
    expect(result.current.scramble).toBeNull();
  });

  it('applyScrambleText applies valid notation and returns helpful errors otherwise', () => {
    const { result } = renderHook(() => useCubeInput());
    const initial = result.current.colors;

    for (const bad of ['', '   ', '()', 'r U', 'R3', "R2'", 'Q', 'U2 D3']) {
      let outcome;
      act(() => {
        outcome = result.current.applyScrambleText(bad);
      });
      expect(outcome, JSON.stringify(bad)).toMatchObject({ ok: false });
      if (!outcome!.ok) expect(outcome!.error.length).toBeGreaterThan(5);
      expect(result.current.colors).toBe(initial);
      expect(result.current.scramble).toBeNull();
    }

    let outcome;
    act(() => {
      outcome = result.current.applyScrambleText(' (R U R\u2019 U\u2019) M2 x2, ');
    });
    expect(outcome).toEqual({ ok: true });
    expect(result.current.scramble).toMatchObject({
      text: "R U R' U' M2 x2",
      source: 'paste',
      edited: false,
    });
    expect(result.current.scramble?.moves).toEqual(parseAlgorithm("R U R' U' M2 x2"));
    expect(result.current.validation.valid).toBe(true);
    expect(faceletsToString(result.current.colors)).toBe(
      faceletsToString(applyScrambleToFacelets("R U R' U' M2 x2")),
    );

    act(() => result.current.paintSticker(0, result.current.colors[0] === 'U' ? 'R' : 'U'));
    expect(result.current.scramble?.edited).toBe(true);

    act(() => {
      outcome = result.current.applyScrambleText('F2');
    });
    expect(outcome).toEqual({ ok: true });
    expect(result.current.scramble?.edited).toBe(false);
  });

  it('applies odd-parity slice notation faithfully and reports the state as invalid', () => {
    const { result } = renderHook(() => useCubeInput());
    let outcome;
    act(() => {
      outcome = result.current.applyScrambleText("M'");
    });
    expect(outcome).toEqual({ ok: true });
    expect(result.current.scramble).toMatchObject({ text: "M'", source: 'paste', edited: false });
    expect(result.current.validation.valid).toBe(false);
    expect(result.current.validation.errors.map((error) => error.code)).toEqual(['PARITY']);
  });

  it('reset restores the solved cube and clears the scramble record', () => {
    const { result } = renderHook(() => useCubeInput());
    act(() => result.current.randomize(20));
    expect(result.current.scramble).not.toBeNull();
    act(() => result.current.reset());
    expect(faceletsToString(result.current.colors)).toBe(SOLVED_STRING);
    expect(result.current.scramble).toBeNull();
    expect(result.current.validation.valid).toBe(true);
  });
});
