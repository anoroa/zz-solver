/**
 * React hook for communicating with the ZZ solver Web Worker.
 *
 * Provides:
 *   - generateSolutions(cube, options) — start a generation request
 *   - cancel() — cancel the in-flight request
 *   - solutions — latest results (empty array until generation completes)
 *   - status — 'idle' | 'generating' | 'completed' | 'error'
 *   - progress — latest progress event
 *   - error — error message if status === 'error'
 *
 * Prevents stale results: if a new request is started before the previous
 * one finishes, the previous request is cancelled and its result is
 * discarded.
 *
 * The worker is lazily created on first use. If Web Workers are not
 * available (e.g. some test environments), generation falls back to running
 * `generateMultipleSolutions` synchronously on the main thread.
 */

import { useCallback, useRef, useState, useEffect } from 'react';
import {
  generateMultipleSolutions,
  type MultipleSolutionsResult,
  type MultipleSolutionsProgressEvent,
} from '../solver/multiple';
import type { CubieCube, Move } from '../cube';

export type SolverStatus = 'idle' | 'generating' | 'completed' | 'error';

export interface SolverOptions {
  readonly maxSolutions?: number;
  readonly limits?: {
    readonly maxDepth?: number;
    readonly maxExpandedNodes?: number;
  };
}

export interface UseSolverWorkerReturn {
  readonly status: SolverStatus;
  readonly solutions: MultipleSolutionsResult['solutions'];
  readonly requested: number;
  readonly found: number;
  readonly progress: MultipleSolutionsProgressEvent | null;
  readonly error: string | null;
  readonly isGenerating: boolean;
  generateSolutions: (
    cube: CubieCube,
    options?: SolverOptions,
  ) => Promise<MultipleSolutionsResult>;
  cancel: () => void;
  reset: () => void;
  /** Format a solution's moves as Singmaster notation. */
  formatAlgorithm: (moves: readonly Move[]) => string;
}

/** Fallback: run generation synchronously on the main thread. */
async function runOnMainThread(
  cube: CubieCube,
  options: SolverOptions,
  onProgress?: (event: MultipleSolutionsProgressEvent) => void,
): Promise<MultipleSolutionsResult> {
  return generateMultipleSolutions(cube, {
    maxSolutions: options.maxSolutions,
    limits: options.limits,
    onProgress,
  });
}

export function useSolverWorker(): UseSolverWorkerReturn {
  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef<string | null>(null);
  const controllerRef = useRef<AbortController | null>(null);

  const [status, setStatus] = useState<SolverStatus>('idle');
  const [solutions, setSolutions] = useState<MultipleSolutionsResult['solutions']>([]);
  const [requested, setRequested] = useState(0);
  const [found, setFound] = useState(0);
  const [progress, setProgress] = useState<MultipleSolutionsProgressEvent | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Clean up on unmount.
  useEffect(() => {
    return () => {
      if (workerRef.current) {
        workerRef.current.terminate();
        workerRef.current = null;
      }
      if (controllerRef.current) {
        controllerRef.current.abort();
      }
    };
  }, []);

  const formatAlgorithm = useCallback((moves: readonly Move[]): string => {
    return moves.map((move) => {
      const prime = move.amount === 3 ? "'" : move.amount === 2 ? "2" : "";
      return `${move.symbol}${prime}`;
    }).join(' ');
  }, []);

  const generateSolutions = useCallback(
    async (cube: CubieCube, options?: SolverOptions): Promise<MultipleSolutionsResult> => {
      // Cancel any in-flight request.
      if (controllerRef.current) controllerRef.current.abort();
      if (workerRef?.current) {
        const oldId = requestIdRef.current;
        if (oldId) workerRef.current.postMessage({ type: 'cancel', requestId: oldId });
      }

      const newRequestId = crypto.randomUUID();
      requestIdRef.current = newRequestId;
      const controller = new AbortController();
      controllerRef.current = controller;

      setStatus('generating');
      setError(null);
      setProgress(null);

      const maxSolutions = options?.maxSolutions ?? 4;
      setRequested(maxSolutions);

      // Ensure a worker exists if the browser supports Web Workers.
      if (
        typeof Worker !== 'undefined' &&
        !workerRef.current &&
        !controller.signal.aborted
      ) {
        try {
          workerRef.current = new Worker(
            new URL('../solver/worker.ts', import.meta.url),
          );
        } catch {
          // Worker creation failed; leave workerRef.current as null.
        }
      }

      // Use the worker if available.
      if (
        typeof Worker !== 'undefined' &&
        workerRef.current &&
        !controller.signal.aborted
      ) {
        const worker = workerRef.current;

        const result = await new Promise<MultipleSolutionsResult>((resolve, reject) => {
          const onMessage = (event: MessageEvent<{
            readonly type: 'progress' | 'result' | 'error';
            readonly requestId: string;
            readonly event?: MultipleSolutionsProgressEvent;
            readonly result?: MultipleSolutionsResult;
            readonly error?: string;
          }>): void => {
            if (event.data.requestId !== newRequestId) return;

            if (event.data.type === 'progress') {
              setProgress(event.data.event ?? null);
              return;
            }
            if (event.data.type === 'result') {
              const result = event.data.result;
              if (!result) {
                reject(new Error('Worker returned an empty result.'));
                worker.removeEventListener('message', onMessage);
                return;
              }
              setStatus('completed');
              setFound(result.found);
              setSolutions(result.solutions);
              setProgress(null);
              resolve(result);
              worker.removeEventListener('message', onMessage);
              return;
            }
            if (event.data.type === 'error') {
              setStatus('error');
              setError(event.data.error ?? 'Worker error.');
              setProgress(null);
              reject(new Error(event.data.error ?? 'Worker error.'));
              worker.removeEventListener('message', onMessage);
              return;
            }
          };

          worker.addEventListener('message', onMessage);

          worker.postMessage({
            type: 'generate',
            requestId: newRequestId,
            cube,
            options: {
              maxSolutions,
              limits: options?.limits,
            },
          });

          // Abort handler for cancellation.
          controller.signal.addEventListener('abort', () => {
            worker.postMessage({ type: 'cancel', requestId: newRequestId });
            worker.removeEventListener('message', onMessage);
            setStatus('idle');
            setProgress(null);
            reject(new Error('Cancelled by user.'));
          });
        });

        return result;
      }

      // Main-thread fallback (Worker unavailable or creation failed).
      try {
        const result = await runOnMainThread(cube, {
          maxSolutions,
          limits: options?.limits,
        }, (event) => {
          if (controller.signal.aborted) return;
          setProgress(event);
        });

        if (controller.signal.aborted) {
          setStatus('idle');
          throw new Error('Cancelled by user.');
        }

        setStatus('completed');
        setFound(result.found);
        setSolutions(result.solutions);
        return result;
      } catch (err) {
        if (controller.signal.aborted) {
          setStatus('idle');
          throw new Error('Cancelled by user.');
        }
        setStatus('error');
        setError(err instanceof Error ? err.message : 'Unknown error.');
        throw err;
      }
    },
    [formatAlgorithm],
  );

  const cancel = useCallback(() => {
    if (controllerRef.current) controllerRef.current.abort();
    if (workerRef?.current && requestIdRef.current) {
      workerRef.current.postMessage({ type: 'cancel', requestId: requestIdRef.current });
    }
    setStatus('idle');
    setProgress(null);
    setError(null);
  }, []);

  const reset = useCallback(() => {
    cancel();
    setSolutions([]);
    setRequested(0);
    setFound(0);
    setProgress(null);
    setError(null);
  }, [cancel]);

  return {
    status,
    solutions,
    requested,
    found,
    progress,
    error,
    isGenerating: status === 'generating',
    generateSolutions,
    cancel,
    reset,
    formatAlgorithm,
  };
}
