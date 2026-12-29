import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import App from '../../src/App';
import {
  applyScrambleToFacelets,
  createSolvedFacelets,
  faceletsToString,
  parseAlgorithm,
} from '../../src/cube';

// jsdom has no WebGL. Stub the 3D preview so App tests stay deterministic and
// assert that the preview receives the exact sticker state; the real
// CubeViewer3D fallback is covered in CubeViewer3D.test.tsx.
vi.mock('../../src/components/CubeViewer/CubeViewer3D', () => ({
  CubeViewer3D: ({ colors }: { colors: string[] }) => (
    <div data-testid="cube-viewer-stub" data-colors={colors.join('')} />
  ),
}));

const SOLVED_STRING = faceletsToString(createSolvedFacelets());
const FACES = ['U', 'R', 'F', 'D', 'L', 'B'] as const;

function readStickers(): string {
  return Array.from({ length: 54 }, (_, index) => {
    const element = screen.getByTestId(`sticker-${index}`);
    return element.getAttribute('data-color') ?? '?';
  }).join('');
}

function previewColors(): string | null {
  return screen.getByTestId('cube-viewer-stub').getAttribute('data-colors');
}

function validChecks() {
  return Array.from(document.querySelectorAll('[data-testid^="check-"]'));
}

function paletteCount(color: string): string | null {
  return screen
    .getByTestId(`palette-${color}`)
    .querySelector('.palette__count')
    ?.getAttribute('aria-label') ?? null;
}

describe('App shell and initial state', () => {
  it('renders the six-face editor, live validation, preview and locked solver', async () => {
    render(<App />);

    // The 3D viewer is lazy-loaded; wait for its chunk (stubbed here).
    expect(await screen.findByTestId('cube-viewer-stub')).toBeInTheDocument();

    const net = screen.getByTestId('cube-net');
    for (const face of FACES) {
      const faceEl = within(net).getByTestId(`face-${face}`);
      expect(within(faceEl).getAllByTestId(/^sticker-/)).toHaveLength(9);
    }

    expect(readStickers()).toBe(SOLVED_STRING);
    expect(previewColors()).toBe(SOLVED_STRING);

    // Paintable stickers are buttons; the six centre stickers are fixed,
    // non-interactive elements marked as images.
    expect(screen.getByTestId('sticker-0').tagName).toBe('BUTTON');
    for (const [face, center] of [
      ['U', 4],
      ['R', 13],
      ['F', 22],
      ['D', 31],
      ['L', 40],
      ['B', 49],
    ] as const) {
      const element = screen.getByTestId(`sticker-${center}`);
      expect(element.tagName, `${face} centre`).toBe('DIV');
      expect(element).toHaveAttribute('role', 'img');
      expect(element).toHaveAttribute('aria-label', expect.stringContaining('fixed'));
      expect(within(net).getByTestId(`face-${face}`)).toContainElement(element);
    }

    // Palette: white is selected by default and every colour has 9/9.
    expect(screen.getByTestId('palette-U')).toHaveAttribute('aria-pressed', 'true');
    for (const face of FACES) {
      expect(paletteCount(face), face).toBe('9 of 9');
      if (face !== 'U') expect(screen.getByTestId(`palette-${face}`)).toHaveAttribute('aria-pressed', 'false');
    }

    // Validator reports all seven checks passing.
    expect(screen.getByTestId('validation-status')).toHaveTextContent('Valid state');
    expect(screen.getByTestId('topbar-state')).toHaveTextContent('Cube is legal');
    expect(screen.getByTestId('validation-lead')).toHaveTextContent('All legality checks pass');
    expect(validChecks()).toHaveLength(7);
    for (const check of validChecks()) {
      expect(check).toHaveAttribute('data-status', 'pass');
    }
    expect(screen.queryByTestId('validation-issues')).not.toBeInTheDocument();

    // Solver is live and enabled for legal cubes.
    const solver = screen.getByTestId('solver-card');
    expect(within(solver).getByText('Live')).toBeInTheDocument();
    expect(within(solver).getByRole('button', { name: /generate solutions/i })).not.toBeDisabled();
    expect(solver).not.toHaveTextContent(/not wired up yet/i);
    expect(screen.queryByTestId('scramble-strip')).not.toBeInTheDocument();
  });

  it('keeps unreleased navigation items disabled and labelled "Soon"', () => {
    render(<App />);
    const nav = screen.getByRole('navigation', { name: /tools/i });
    const active = within(nav).getByRole('link', { name: /cube solver/i });
    expect(active).toHaveAttribute('aria-current', 'page');
    // EO Trainer is now active (Milestone 4).
    const eoTrainer = within(nav).getByRole('button', { name: /eo trainer/i });
    expect(eoTrainer).not.toBeDisabled();
    for (const label of [/scramble generator/i, /settings/i]) {
      const item = within(nav).getByRole('button', { name: label });
      expect(item).toBeDisabled();
      expect(item).toHaveTextContent('Soon');
    }
  });
});

describe('painting stickers', () => {
  it('paints with the selected colour and updates counts, preview and validation live', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByTestId('palette-R'));
    expect(screen.getByTestId('palette-R')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('palette-U')).toHaveAttribute('aria-pressed', 'false');
    // Hover/accessible labels reflect the newly selected paint colour.
    expect(screen.getByTestId('sticker-0')).toHaveAttribute(
      'aria-label',
      expect.stringContaining('Click to paint Red'),
    );

    await user.click(screen.getByTestId('sticker-0')); // U1: white -> red

    expect(screen.getByTestId('sticker-0')).toHaveAttribute('data-color', 'R');
    expect(readStickers().slice(0, 9)).toBe('RUUUUUUUU');
    const expectedColors = createSolvedFacelets();
    expectedColors[0] = 'R';
    expect(previewColors()).toBe(expectedColors.join(''));
    expect(paletteCount('U')).toBe('8 of 9');
    expect(paletteCount('R')).toBe('10 of 9');
    expect(paletteCount('F')).toBe('9 of 9');

    expect(screen.getByTestId('validation-status')).toHaveTextContent('Invalid state');
    expect(screen.getByTestId('topbar-state')).toHaveTextContent('Cube needs fixing');
    expect(screen.getByTestId('check-counts')).toHaveAttribute('data-status', 'fail');
    expect(screen.getByTestId('check-counts')).toHaveTextContent('U ×8');
    expect(screen.getByTestId('check-counts')).toHaveTextContent('R ×10');
    expect(screen.getByTestId('check-corners')).toHaveAttribute('data-status', 'fail');
    expect(screen.getByTestId('check-corners')).toHaveTextContent(
      /Corners are impossible, missing or repeated/i,
    );
    expect(screen.getByTestId('check-cornerOrientation')).toHaveAttribute('data-status', 'skipped');
    expect(screen.getByTestId('check-parity')).toHaveAttribute('data-status', 'skipped');
    expect(screen.getByTestId('validation-issues')).toHaveTextContent('Corner position ULB');
    // Two issues overall: the colour-count mismatch plus the impossible corner
    // triple at ULB (only piece-decoding details are listed there).
    expect(screen.getByTestId('validation-issues').querySelectorAll('li')).toHaveLength(1);
    expect(screen.getByTestId('validation-lead')).toHaveTextContent('2 issues found');
    expect(screen.getByTestId('solver-card')).toHaveTextContent(/disabled while the cube is invalid/i);
    expect(screen.getByRole('button', { name: /generate solutions/i })).toBeDisabled();

    // Painting the sticker back restores legality live.
    await user.click(screen.getByTestId('palette-U'));
    await user.click(screen.getByTestId('sticker-0'));
    expect(readStickers()).toBe(SOLVED_STRING);
    expect(screen.getByTestId('validation-status')).toHaveTextContent('Valid state');
    expect(screen.getByTestId('check-corners')).toHaveAttribute('data-status', 'pass');
    expect(screen.queryByTestId('validation-issues')).not.toBeInTheDocument();
  });

  it('never lets a user paint a centre sticker', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByTestId('palette-R'));
    for (const center of [4, 13, 22, 31, 40, 49]) {
      const element = screen.getByTestId(`sticker-${center}`);
      await user.click(element);
      fireEvent.click(element);
      expect(element).toHaveAttribute('data-color', FACES[[4, 13, 22, 31, 40, 49].indexOf(center)]);
    }
    expect(readStickers()).toBe(SOLVED_STRING);
    expect(screen.getByTestId('validation-status')).toHaveTextContent('Valid state');
  });

  it('clears the active scramble label as soon as the scrambled state is hand-edited', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByTestId('random-scramble-button'));
    expect(screen.getByTestId('scramble-strip')).toHaveTextContent('Random scramble');
    expect(screen.getByTestId('scramble-strip')).not.toHaveTextContent('edited by hand');

    // Pick a colour that differs from the current sticker so the edit is real.
    const current = screen.getByTestId('sticker-0').getAttribute('data-color');
    await user.click(screen.getByTestId(current === 'R' ? 'palette-B' : 'palette-R'));
    await user.click(screen.getByTestId('sticker-0'));
    expect(screen.getByTestId('scramble-strip')).toHaveTextContent('edited by hand');
  });
});

describe('reset and random scramble', () => {
  it('Reset restores the solved cube and clears the scramble', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByTestId('palette-F'));
    await user.click(screen.getByTestId('sticker-0'));
    expect(screen.getByTestId('validation-status')).toHaveTextContent('Invalid state');

    await user.click(screen.getByTestId('reset-button'));
    expect(readStickers()).toBe(SOLVED_STRING);
    expect(previewColors()).toBe(SOLVED_STRING);
    expect(screen.getByTestId('validation-status')).toHaveTextContent('Valid state');
    expect(screen.queryByTestId('scramble-strip')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('random-scramble-button'));
    expect(screen.getByTestId('scramble-strip')).toBeInTheDocument();
    await user.click(screen.getByTestId('reset-button'));
    expect(readStickers()).toBe(SOLVED_STRING);
    expect(screen.queryByTestId('scramble-strip')).not.toBeInTheDocument();
    expect(screen.getByTestId('validation-status')).toHaveTextContent('Valid state');
  });

  it('Random scramble applies a legal 20-move scramble to the cube', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByTestId('random-scramble-button'));

    const strip = screen.getByTestId('scramble-strip');
    expect(strip).toHaveTextContent('Random scramble');
    const text = screen.getByTestId('scramble-text').textContent ?? '';
    const tokens = text.split(/\s+/).filter(Boolean);
    expect(tokens).toHaveLength(20);
    const parsed = parseAlgorithm(text);
    expect(parsed).toHaveLength(20);
    expect(parsed.every((move) => ['U', 'R', 'F', 'D', 'L', 'B'].includes(move.symbol))).toBe(true);

    // The displayed stickers are exactly the engine result of the shown scramble.
    const expected = faceletsToString(applyScrambleToFacelets(parsed));
    expect(readStickers()).toBe(expected);
    expect(previewColors()).toBe(expected);
    expect(expected).not.toBe(SOLVED_STRING);

    // A random scramble is always a legal cube state.
    expect(screen.getByTestId('validation-status')).toHaveTextContent('Valid state');
    expect(screen.getByTestId('topbar-state')).toHaveTextContent('Cube is legal');
    for (const check of validChecks()) expect(check).toHaveAttribute('data-status', 'pass');
    for (const face of FACES) expect(paletteCount(face), face).toBe('9 of 9');
    expect(screen.queryByTestId('validation-issues')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /generate solutions/i })).not.toBeDisabled();

    // Rolling again replaces the scramble and resets the "edited" marker.
    const current = screen.getByTestId('sticker-0').getAttribute('data-color');
    await user.click(screen.getByTestId(current === 'B' ? 'palette-R' : 'palette-B'));
    await user.click(screen.getByTestId('sticker-0'));
    expect(screen.getByTestId('scramble-strip')).toHaveTextContent('edited by hand');
    await user.click(screen.getByTestId('random-scramble-button'));
    expect(screen.getByTestId('scramble-strip')).not.toHaveTextContent('edited by hand');
    expect(screen.getByTestId('validation-status')).toHaveTextContent('Valid state');
  });
});

describe('pasting a scramble', () => {
  async function openPastePanel(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByTestId('paste-toggle'));
    const textarea = screen.getByTestId('paste-input');
    await waitFor(() => expect(textarea).toHaveFocus());
    return textarea;
  }

  it('applies a pasted scramble, normalising its notation', async () => {
    const user = userEvent.setup();
    render(<App />);

    const textarea = await openPastePanel(user);
    expect(screen.getByTestId('paste-toggle')).toHaveAttribute('aria-expanded', 'true');
    await user.type(textarea, " (R U R\u2019 U\u2019) F2, L' ");
    await user.click(screen.getByTestId('paste-apply'));

    expect(screen.queryByTestId('paste-input')).not.toBeInTheDocument();
    expect(screen.getByTestId('paste-toggle')).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByTestId('scramble-strip')).toHaveTextContent('Pasted scramble');
    expect(screen.getByTestId('scramble-text')).toHaveTextContent("R U R' U' F2 L'");

    const expected = faceletsToString(applyScrambleToFacelets("R U R' U' F2 L'"));
    expect(readStickers()).toBe(expected);
    expect(previewColors()).toBe(expected);
    expect(screen.getByTestId('validation-status')).toHaveTextContent('Valid state');
    expect(screen.getByTestId('topbar-state')).toHaveTextContent('Cube is legal');
  });

  it('applies the H-perm (M2 slice moves) as a legal cube state', async () => {
    const user = userEvent.setup();
    render(<App />);

    const textarea = await openPastePanel(user);
    await user.type(textarea, 'M2 U M2 U2 M2 U M2');
    await user.click(screen.getByTestId('paste-apply'));

    const expected = faceletsToString(applyScrambleToFacelets('M2 U M2 U2 M2 U M2'));
    expect(readStickers()).toBe(expected);
    expect(screen.getByTestId('scramble-text')).toHaveTextContent('M2 U M2 U2 M2 U M2');
    expect(screen.getByTestId('validation-status')).toHaveTextContent('Valid state');
    expect(screen.getByTestId('validation-checks').querySelectorAll('[data-status="skipped"]')).toHaveLength(0);
    // The H-perm is a non-trivial edge-only permutation, so the cube is not
    // solved yet every fixed-centre legality check passes.
    expect(readStickers()).not.toBe(SOLVED_STRING);
  });

  it('applies a pasted sequence with odd slice/rotation parity and flags it as unreachable', async () => {
    const user = userEvent.setup();
    render(<App />);

    const textarea = await openPastePanel(user);
    await user.type(textarea, "R U M'");
    await user.click(screen.getByTestId('paste-apply'));

    // The notation is valid and is applied exactly; with fixed centres a lone
    // slice quarter-turn leaves corner and edge parity mismatched, which the
    // live validator reports instead of pretending the state is solvable.
    const expected = faceletsToString(applyScrambleToFacelets("R U M'"));
    expect(readStickers()).toBe(expected);
    expect(screen.getByTestId('scramble-text')).toHaveTextContent("R U M'");
    expect(screen.getByTestId('validation-status')).toHaveTextContent('Invalid state');
    expect(screen.getByTestId('check-parity')).toHaveAttribute('data-status', 'fail');
    expect(screen.getByTestId('validation-lead')).toHaveTextContent('1 issue found');
    expect(screen.getByTestId('solver-card')).toHaveTextContent(/disabled while the cube is invalid/i);
    expect(screen.getByRole('button', { name: /generate solutions/i })).toBeDisabled();

    // Resetting clears the unreachable state.
    await user.click(screen.getByTestId('reset-button'));
    expect(readStickers()).toBe(SOLVED_STRING);
    expect(screen.getByTestId('validation-status')).toHaveTextContent('Valid state');
  });

  it('shows a clear error and keeps the cube unchanged for empty input', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByTestId('random-scramble-button'));
    const before = readStickers();

    const textarea = await openPastePanel(user);
    await user.click(screen.getByTestId('paste-apply'));
    expect(screen.getByTestId('paste-error')).toHaveTextContent(/Enter a scramble first/);
    expect(textarea).toHaveAttribute('aria-invalid', 'true');
    expect(textarea).toHaveAttribute('aria-describedby', 'scramble-error');
    expect(readStickers()).toBe(before);

    await user.type(textarea, '   ');
    await user.click(screen.getByTestId('paste-apply'));
    expect(screen.getByTestId('paste-error')).toHaveTextContent(/Enter a scramble first/);
    expect(readStickers()).toBe(before);
  });

  it('rejects malformed moves with notation errors and leaves the cube untouched', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByTestId('random-scramble-button'));
    const before = readStickers();
    const beforeText = screen.getByTestId('scramble-text').textContent;

    const textarea = await openPastePanel(user);

    await user.type(textarea, 'r U');
    await user.click(screen.getByTestId('paste-apply'));
    expect(screen.getByTestId('paste-error')).toHaveTextContent(/Wide move "r" is not supported/);
    expect(readStickers()).toBe(before);
    expect(screen.getByTestId('scramble-text')).toHaveTextContent(beforeText ?? '');
    expect(screen.getByTestId('paste-input')).toBeInTheDocument();

    await user.clear(textarea);
    await user.type(textarea, 'R3');
    await user.click(screen.getByTestId('paste-apply'));
    expect(screen.getByTestId('paste-error')).toHaveTextContent(/Unsupported move amount "3"/);
    expect(readStickers()).toBe(before);

    // Typing again clears the stale error.
    await user.clear(textarea);
    await user.type(textarea, "R U R' U'");
    expect(screen.queryByTestId('paste-error')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('paste-apply'));
    expect(screen.queryByTestId('paste-error')).not.toBeInTheDocument();
    expect(screen.getByTestId('scramble-text')).toHaveTextContent("R U R' U'");
    expect(readStickers()).not.toBe(before);
  });

  it('accepts parentheses-only input as an empty error, closes on Cancel and Escape', async () => {
    const user = userEvent.setup();
    render(<App />);

    const textarea = await openPastePanel(user);
    await user.type(textarea, '()');
    await user.click(screen.getByTestId('paste-apply'));
    expect(screen.getByTestId('paste-error')).toHaveTextContent(/does not contain any moves/);

    await user.click(screen.getByRole('button', { name: /^cancel$/i }));
    expect(screen.queryByTestId('paste-input')).not.toBeInTheDocument();
    expect(readStickers()).toBe(SOLVED_STRING);

    await openPastePanel(user);
    await user.keyboard('{Escape}');
    expect(screen.queryByTestId('paste-input')).not.toBeInTheDocument();
    expect(screen.getByTestId('paste-toggle')).toHaveAttribute('aria-expanded', 'false');
  });
});

describe('copying the scramble', () => {
  it('copies the active scramble to the clipboard and confirms it', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    render(<App />);

    await user.click(screen.getByTestId('random-scramble-button'));
    const text = screen.getByTestId('scramble-text').textContent ?? '';
    const copyButton = screen.getByTestId('copy-scramble');
    expect(copyButton).toHaveAttribute('aria-label', 'Copy scramble');

    await user.click(copyButton);
    expect(writeText).toHaveBeenCalledWith(text);
    await waitFor(() =>
      expect(screen.getByTestId('copy-scramble')).toHaveAttribute('aria-label', 'Scramble copied'),
    );
    expect(screen.getByTestId('copy-scramble')).toHaveTextContent('');
  });
});

describe('solver cancellation', () => {
  it('keeps the Cancel button enabled while generating and returns to idle when clicked', async () => {
    class HangingWorker {
      addEventListener(): void {}
      removeEventListener(): void {}
      postMessage(): void {}
      terminate(): void {}
    }

    vi.stubGlobal('Worker', HangingWorker);
    try {
      const user = userEvent.setup();
      render(<App />);

      await user.click(screen.getByTestId('random-scramble-button'));
      await user.click(screen.getByRole('button', { name: /generate solutions/i }));

      const cancel = await screen.findByRole('button', { name: /^cancel$/i });
      expect(cancel).not.toBeDisabled();

      await user.click(cancel);

      expect(await screen.findByRole('button', { name: /generate solutions/i })).toBeInTheDocument();
      expect(screen.queryByText(/searching for solutions/i)).not.toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
