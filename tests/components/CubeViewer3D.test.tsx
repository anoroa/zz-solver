import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CubeViewer3D } from '../../src/components/CubeViewer/CubeViewer3D';
import { createSolvedFacelets } from '../../src/cube';

describe('CubeViewer3D', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows a clear fallback when WebGL is unavailable and still lets the app work', () => {
    // jsdom canvas has no WebGL context. Make getContext return null like a
    // browser with WebGL disabled; Three.js logs an error before throwing.
    // Silence that expected diagnostic and assert the fallback.
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);

    const { container } = render(<CubeViewer3D colors={createSolvedFacelets()} />);

    const fallback = screen.getByTestId('cube-viewer-fallback');
    expect(fallback).toHaveTextContent('3D preview unavailable');
    expect(fallback).toHaveTextContent(/2D editor and validation still work/i);
    expect(container.querySelector('canvas')).toBeNull();
    // The accessible stage is still present.
    expect(screen.getByTestId('cube-viewer-stage')).toHaveAttribute('role', 'img');
    errorSpy.mockRestore();
    warnSpy.mockRestore();
  });

  it('survives colour updates while in fallback mode', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const colors = createSolvedFacelets();
    const { rerender } = render(<CubeViewer3D colors={colors} />);
    colors[0] = 'R';
    rerender(<CubeViewer3D colors={colors.slice()} />);
    expect(screen.getByTestId('cube-viewer-fallback')).toBeInTheDocument();
  });
});
