import { useCallback, useMemo, useState } from 'react';
import {
  applyScrambleToFacelets,
  createSolvedFacelets,
  formatAlgorithm,
  generateScramble,
  isCenterFacelet,
  parseAlgorithm,
  validateFacelets,
  type FaceletColor,
  type FaceletCube,
  type Move,
  type ValidationResult,
} from '../cube';

export interface ScrambleRecord {
  readonly text: string;
  readonly moves: readonly Move[];
  readonly source: 'random' | 'paste';
  /** True once the user has painted over the scrambled state by hand. */
  readonly edited: boolean;
}

export type ApplyScrambleResult = { ok: true } | { ok: false; error: string };

export interface CubeInputController {
  colors: FaceletCube;
  validation: ValidationResult;
  scramble: ScrambleRecord | null;
  paintSticker: (index: number, color: FaceletColor) => void;
  reset: () => void;
  randomize: (length?: number) => string;
  applyScrambleText: (text: string) => ApplyScrambleResult;
}

/**
 * UI state for the sticker editor: the 54 sticker colours, the last applied
 * scramble and the live legality validation. All cube logic is delegated to
 * the pure engine in `src/cube`.
 */
export function useCubeInput(): CubeInputController {
  const [colors, setColors] = useState<FaceletCube>(() => createSolvedFacelets());
  const [scramble, setScramble] = useState<ScrambleRecord | null>(null);

  const validation = useMemo(() => validateFacelets(colors), [colors]);

  const paintSticker = useCallback(
    (index: number, color: FaceletColor) => {
      if (index < 0 || index >= colors.length) return;
      if (isCenterFacelet(index)) return; // centres are fixed
      if (colors[index] === color) return;

      const next = colors.slice();
      next[index] = color;
      setColors(next);
      setScramble((previous) =>
        previous && !previous.edited ? { ...previous, edited: true } : previous,
      );
    },
    [colors],
  );

  const reset = useCallback(() => {
    setColors(createSolvedFacelets());
    setScramble(null);
  }, []);

  const randomize = useCallback((length = 20): string => {
    const moves = generateScramble(length);
    const text = formatAlgorithm(moves);
    setColors(applyScrambleToFacelets(moves));
    setScramble({ text, moves, source: 'random', edited: false });
    return text;
  }, []);

  const applyScrambleText = useCallback((rawText: string): ApplyScrambleResult => {
    const text = rawText.trim();
    if (!text) {
      return { ok: false, error: 'Enter a scramble first, for example: R U R\u2019 U\u2019 F2 L D.' };
    }

    let moves: Move[];
    try {
      moves = parseAlgorithm(text);
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'Could not read that scramble.',
      };
    }

    if (moves.length === 0) {
      return { ok: false, error: 'That input does not contain any moves.' };
    }

    setColors(applyScrambleToFacelets(moves));
    setScramble({ text: formatAlgorithm(moves), moves, source: 'paste', edited: false });
    return { ok: true };
  }, []);

  return { colors, validation, scramble, paintSticker, reset, randomize, applyScrambleText };
}
