/**
 * Web Worker entry point for multiple ZZ solution generation.
 *
 * Runs `generateMultipleSolutions` off the main thread so the UI stays
 * responsive. Communicates via structured-clone-safe messages only — no
 * functions, class instances or non-cloneable objects cross the boundary.
 *
 * Message protocol (main thread -> worker):
 *   { type: 'generate', requestId: string, cube: CubieCube, options: MultipleSolutionsOptions }
 *   { type: 'cancel', requestId: string }
 *
 * Message protocol (worker -> main thread):
 *   { type: 'progress', requestId: string, event: MultipleSolutionsProgressEvent }
 *   { type: 'result', requestId: string, result: MultipleSolutionsResult }
 *   { type: 'error', requestId: string, error: string }
 */

import {
  generateMultipleSolutions,
  type MultipleSolutionsProgressEvent,
  type MultipleSolutionsResult,
} from './multiple';
import type { CubieCube } from '../cube';

/** In-flight request: its abort controller and start time. */
interface InFlightRequest {
  readonly requestId: string;
  /** Set when the main thread cancels this request. */
  cancelled: boolean;
}

const inFlight = new Map<string, InFlightRequest>();

function createRequest(requestId: string): InFlightRequest {
  const request: InFlightRequest = { requestId, cancelled: false };
  inFlight.set(requestId, request);
  return request;
}

function clearRequest(requestId: string): void {
  inFlight.delete(requestId);
}

function isCancelled(requestId: string): boolean {
  const request = inFlight.get(requestId);
  return request?.cancelled ?? false;
}

/** Convert a worker progress event to a plain object for structured clone. */
function serialiseProgressEvent(
  requestId: string,
  event: MultipleSolutionsProgressEvent,
): {
  readonly type: 'progress';
  readonly requestId: string;
  readonly event: MultipleSolutionsProgressEvent;
} {
  return { type: 'progress', requestId, event };
}

/** Convert a result to a plain object for structured clone. */
function serialiseResult(
  requestId: string,
  result: MultipleSolutionsResult,
): {
  readonly type: 'result';
  readonly requestId: string;
  readonly result: MultipleSolutionsResult;
} {
  return { type: 'result', requestId, result };
}

function serialiseError(
  requestId: string,
  error: string,
): {
  readonly type: 'error';
  readonly requestId: string;
  readonly error: string;
} {
  return { type: 'error', requestId, error };
}

self.onmessage = async (event: MessageEvent<{
  readonly type: 'generate' | 'cancel';
  readonly requestId: string;
  readonly cube?: CubieCube;
  readonly options?: {
    readonly maxSolutions?: number;
    readonly limits?: {
      readonly maxDepth?: number;
      readonly maxExpandedNodes?: number;
    };
  };
}>): Promise<void> => {
  const { type, requestId, cube, options } = event.data;

  if (type === 'cancel') {
    const request = inFlight.get(requestId);
    if (request) request.cancelled = true;
    return;
  }

  if (type !== 'generate' || !cube) {
    self.postMessage(serialiseError(requestId ?? 'unknown', 'Invalid worker message.'));
    return;
  }

  void createRequest(requestId);

  try {
    const result = generateMultipleSolutions(cube, {
      maxSolutions: options?.maxSolutions,
      limits: options?.limits,
      onProgress: (event: MultipleSolutionsProgressEvent): void => {
        if (isCancelled(requestId)) return;
        self.postMessage(serialiseProgressEvent(requestId, event));
      },
    });

    if (isCancelled(requestId)) {
      self.postMessage(serialiseError(requestId, 'Cancelled by user.'));
      return;
    }

    self.postMessage(serialiseResult(requestId, result));
  } catch (error) {
    if (isCancelled(requestId)) {
      self.postMessage(serialiseError(requestId, 'Cancelled by user.'));
      return;
    }
    const message = error instanceof Error ? error.message : 'Unknown worker error.';
    self.postMessage(serialiseError(requestId, message));
  } finally {
    clearRequest(requestId);
  }
};