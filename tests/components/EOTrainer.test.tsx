import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import EOTrainer from '../../src/components/EOTrainer/EOTrainer';

// Stub the 3D viewer so EO Trainer tests stay deterministic.
vi.mock('../../src/components/CubeViewer/CubeViewer3D', () => ({
  CubeViewer3D: ({ colors }: { colors: string[] }) => (
    <div data-testid="eo-cube-viewer-stub" data-colors={colors.join('')} />
  ),
}));

describe('EO Trainer', () => {
  it('renders the trainer with mode selection and generate button', () => {
    render(<EOTrainer />);

    expect(screen.getByRole('button', { name: /eo recognition/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /eo execution/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /practice/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /generate case/i })).toBeInTheDocument();
  });

  it('switches between training modes', () => {
    render(<EOTrainer />);

    // Start in practice mode by default
    expect(screen.getByRole('button', { name: /practice/i })).toHaveAttribute('aria-pressed', 'true');

    // Switch to recognition
    fireEvent.click(screen.getByRole('button', { name: /eo recognition/i }));
    expect(screen.getByRole('button', { name: /eo recognition/i })).toHaveAttribute('aria-pressed', 'true');

    // Switch to execution
    fireEvent.click(screen.getByRole('button', { name: /eo execution/i }));
    expect(screen.getByRole('button', { name: /eo execution/i })).toHaveAttribute('aria-pressed', 'true');
  });

  it('generates a case and displays case info', async () => {
    render(<EOTrainer />);

    // Switch to recognition mode
    fireEvent.click(screen.getByRole('button', { name: /eo recognition/i }));

    // Generate a case
    fireEvent.click(screen.getByRole('button', { name: /generate case/i }));

    // Should show case information - the stat label "Flipped edges" appears
    // after case generation (the subtitle also contains "flipped edges" so
    // we check the stat value instead)
    await waitFor(() => {
      const statLabels = screen.getAllByText(/^Flipped edges$/i);
      expect(statLabels.length).toBeGreaterThanOrEqual(1);
    });
  });

  it('recognition mode: submit assessment shows feedback', async () => {
    render(<EOTrainer />);

    fireEvent.click(screen.getByRole('button', { name: /eo recognition/i }));
    fireEvent.click(screen.getByRole('button', { name: /generate case/i }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /submit assessment/i })).toBeInTheDocument();
    });

    // Submit assessment with all edges marked as oriented
    fireEvent.click(screen.getByRole('button', { name: /submit assessment/i }));

    // Should show feedback
    await waitFor(() => {
      // Look for feedback content - "correct" or "Perfect" or "/12"
      const feedback = screen.getAllByText(/correct/i);
      expect(feedback.length).toBeGreaterThanOrEqual(1);
    });
  });

  it('execution mode: applies moves and updates move count', async () => {
    render(<EOTrainer />);

    fireEvent.click(screen.getByRole('button', { name: /eo execution/i }));
    fireEvent.click(screen.getByRole('button', { name: /generate case/i }));

    await waitFor(() => {
      expect(screen.getByText(/moves used/i)).toBeInTheDocument();
    });

    // Apply an F move (button with exact label "F")
    const fMove = screen.getByRole('button', { name: 'F' });
    expect(fMove).toBeInTheDocument();
    fireEvent.click(fMove);

    // Move count should increase to 1
    await waitFor(() => {
      const moveStat = screen.getAllByText(/moves used/i).find((el) =>
        el.closest('.eo-case-stat')
      );
      expect(moveStat).toBeInTheDocument();
      const parent = moveStat?.closest('.eo-case-stat');
      expect(parent).toHaveTextContent('1');
    });
  });

  it('shows no case state initially', () => {
    render(<EOTrainer />);

    expect(screen.getByText(/no case generated yet/i)).toBeInTheDocument();
  });

  it('retry button resets the case', async () => {
    render(<EOTrainer />);

    fireEvent.click(screen.getByRole('button', { name: /eo recognition/i }));
    fireEvent.click(screen.getByRole('button', { name: /generate case/i }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument();
    });

    // Click retry
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));

    // Should still show case info (retry generates same case)
    await waitFor(() => {
      const statLabels = screen.getAllByText(/^Flipped edges$/i);
      expect(statLabels.length).toBeGreaterThanOrEqual(1);
    });
  });
});
