import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useSolverWorker } from '../../src/hooks/useSolverWorker';
import { createSolvedCube, applyMoves, parseAlgorithm } from '../../src/cube';
import type { CubieCube } from '../../src/cube';

// Mock generateMultipleSolutions to control timing and behavior.
vi.mock('../../src/solver/multiple', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/solver/multiple')>();
  return {
    ...actual,
    generateMultipleSolutions: vi.fn(actual.generateMultipleSolutions),
  };
});

import { generateMultipleSolutions } from '../../src/solver/multiple';
import type { MultipleSolutionsResult } from '../../src/solver/multiple';

const mockGenerate = generateMultipleSolutions as unknown as ReturnType<typeof vi.fn>;

function createTestCube(): CubieCube {
  const moves = parseAlgorithm("R U R' U' F2");
  return applyMoves(createSolvedCube(), moves);
}

function createMockResult(found = 2): MultipleSolutionsResult {
  const solved = {
    metric: 'HTM' as const,
    stages: [
      { stage: 'eo', moves: [], startIndex: 0, endIndex: 0 },
      { stage: 'eoline', moves: [], startIndex: 0, endIndex: 0 },
      { stage: 'f2l', moves: [], startIndex: 0, endIndex: 0 },
      { stage: 'll', moves: [], startIndex: 0, endIndex: 0 },
    ],
    moves: [],
    length: 0,
    verification: {
      verified: true,
      movesApplied: 0,
      finalCube: createSolvedCube(),
    },
  } as unknown as MultipleSolutionsResult['solutions'][number];

  return {
    solutions: Array.from({ length: found }, () => solved),
    requested: found,
    found,
    stats: {
      totalAttempts: found,
      successfulAttempts: found,
      failedAttempts: 0,
      distinctSolutions: found,
      stageStats: {},
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('useSolverWorker — cancellation', () => {
  it('sets status to idle when cancel is called during generation', async () => {
    let resolveMock!: (value: MultipleSolutionsResult) => void;
    mockGenerate.mockImplementation(() =>
      new Promise<MultipleSolutionsResult>((resolve) => {
        resolveMock = resolve;
      }),
    );

    const hook = renderHook(() => useSolverWorker());

    // Start generation — runs synchronously until first await.
    const promise = hook.result.current.generateSolutions(createTestCube(), {
      maxSolutions: 1,
    });

    // Wait for React to process the setStatus('generating') update.
    await vi.waitFor(() => {
      expect(hook.result.current.status).toBe('generating');
    });

    // Cancel and resolve the mock to unblock generateSolutions.
    hook.result.current.cancel();
    resolveMock(createMockResult(1));

    try {
      await promise;
    } catch {
      // Expected — cancelled.
    }

    await vi.waitFor(() => {
      expect(hook.result.current.status).toBe('idle');
    });
  });

  it('rejects the generateSolutions promise when cancelled', async () => {
    let resolveMock!: (value: MultipleSolutionsResult) => void;
    mockGenerate.mockImplementation(() =>
      new Promise<MultipleSolutionsResult>((resolve) => {
        resolveMock = resolve;
      }),
    );

    const hook = renderHook(() => useSolverWorker());

    const promise = hook.result.current.generateSolutions(createTestCube(), {
      maxSolutions: 1,
    });
    await vi.waitFor(() => {
      expect(hook.result.current.status).toBe('generating');
    });
    hook.result.current.cancel();
    resolveMock(createMockResult(1));

    let generateError: unknown = null;
    try {
      await promise;
    } catch (err) {
      generateError = err;
    }

    await vi.waitFor(() => {
      expect(hook.result.current.status).toBe('idle');
    });

    expect(generateError).toBeInstanceOf(Error);
    expect((generateError as Error).message).toBe('Cancelled by user.');
  });
});

describe('useSolverWorker — rapid consecutive requests', () => {
  it('does not let a stale slower result overwrite a newer result', async () => {
    let resolveFirst!: (value: MultipleSolutionsResult) => void;
    let resolveSecond!: (value: MultipleSolutionsResult) => void;

    mockGenerate
      .mockImplementationOnce(() =>
        new Promise<MultipleSolutionsResult>((resolve) => {
          resolveFirst = resolve;
        }),
      )
      .mockImplementationOnce(() =>
        new Promise<MultipleSolutionsResult>((resolve) => {
          resolveSecond = resolve;
        }),
      );

    const hook = renderHook(() => useSolverWorker());

    // Attach catch handlers immediately to avoid unhandled rejections.
    const p1 = hook.result.current.generateSolutions(createTestCube(), {
      maxSolutions: 1,
    }).catch(() => {});
    await vi.waitFor(() => {
      expect(hook.result.current.status).toBe('generating');
    });

    // Start second request before first completes.
    const p2 = hook.result.current.generateSolutions(createTestCube(), {
      maxSolutions: 2,
    }).catch(() => {});
    await vi.waitFor(() => {
      expect(hook.result.current.status).toBe('generating');
      expect(hook.result.current.requested).toBe(2);
    });

    // Resolve the first (stale) request first.
    resolveFirst(createMockResult(1));
    await vi.waitFor(() => {
      expect(hook.result.current.status).toBe('generating');
      expect(hook.result.current.requested).toBe(2);
    });

    // Resolve the second (newer) request.
    resolveSecond(createMockResult(2));
    await vi.waitFor(() => {
      expect(hook.result.current.status).toBe('completed');
      expect(hook.result.current.found).toBe(2);
      expect(hook.result.current.requested).toBe(2);
    });

    await p1;
    await p2;
  });

  it('cancels the previous request when a new one starts', async () => {
    let resolveFirst!: (value: MultipleSolutionsResult) => void;
    let resolveSecond!: (value: MultipleSolutionsResult) => void;

    mockGenerate
      .mockImplementationOnce(() =>
        new Promise<MultipleSolutionsResult>((resolve) => {
          resolveFirst = resolve;
        }),
      )
      .mockImplementationOnce(() =>
        new Promise<MultipleSolutionsResult>((resolve) => {
          resolveSecond = resolve;
        }),
      );

    const hook = renderHook(() => useSolverWorker());

    // Attach catch handlers immediately to avoid unhandled rejections.
    const p1 = hook.result.current.generateSolutions(createTestCube(), {
      maxSolutions: 1,
    }).catch(() => {});
    await vi.waitFor(() => {
      expect(hook.result.current.status).toBe('generating');
    });

    // Start a new request — should cancel the first.
    const p2 = hook.result.current.generateSolutions(createTestCube(), {
      maxSolutions: 2,
    }).catch(() => {});
    await vi.waitFor(() => {
      expect(hook.result.current.status).toBe('generating');
      expect(hook.result.current.requested).toBe(2);
    });

    // Resolving the first (now-cancelled) request should have no effect.
    resolveFirst(createMockResult(1));
    await vi.waitFor(() => {
      expect(hook.result.current.status).toBe('generating');
      expect(hook.result.current.requested).toBe(2);
    });

    // Resolve the second (newer) request.
    resolveSecond(createMockResult(2));
    await vi.waitFor(() => {
      expect(hook.result.current.status).toBe('completed');
      expect(hook.result.current.found).toBe(2);
      expect(hook.result.current.requested).toBe(2);
    });

    await p1;
    await p2;
  });
});

describe('useSolverWorker — error handling', () => {
  it('surfaces errors clearly', async () => {
    mockGenerate.mockRejectedValue(new Error('Solver failed internally.'));

    const hook = renderHook(() => useSolverWorker());

    try {
      await hook.result.current.generateSolutions(createTestCube(), {
        maxSolutions: 1,
      });
    } catch {
      // Expected — error is surfaced via hook.result.current.error
    }

    await vi.waitFor(() => {
      expect(hook.result.current.status).toBe('error');
    });

    expect(hook.result.current.error).toBe('Solver failed internally.');
  });
});

describe('useSolverWorker — reset', () => {
  it('clears all state on reset', async () => {
    mockGenerate.mockResolvedValue(createMockResult(3));

    const hook = renderHook(() => useSolverWorker());

    await hook.result.current.generateSolutions(createTestCube(), {
      maxSolutions: 3,
    });
    await vi.waitFor(() => {
      expect(hook.result.current.status).toBe('completed');
    });

    expect(hook.result.current.found).toBe(3);
    expect(hook.result.current.solutions.length).toBe(3);

    hook.result.current.reset();
    await vi.waitFor(() => {
      expect(hook.result.current.status).toBe('idle');
    });

    expect(hook.result.current.solutions).toHaveLength(0);
    expect(hook.result.current.requested).toBe(0);
    expect(hook.result.current.found).toBe(0);
    expect(hook.result.current.error).toBeNull();
  });
});

describe('useSolverWorker — web worker integration', () => {
  class FakeWorker {
    static instances: FakeWorker[] = [];
    static lastOptions: WorkerOptions | undefined;

    readonly url: string | URL;
    readonly listeners = new Map<string, Set<(event: any) => void>>();
    readonly posted: any[] = [];
    terminated = false;

    constructor(url: string | URL, options?: WorkerOptions) {
      this.url = url;
      FakeWorker.lastOptions = options;
      FakeWorker.instances.push(this);
    }

    addEventListener(type: string, listener: (event: any) => void): void {
      let set = this.listeners.get(type);
      if (!set) {
        set = new Set();
        this.listeners.set(type, set);
      }
      set.add(listener);
    }

    removeEventListener(type: string, listener: (event: any) => void): void {
      this.listeners.get(type)?.delete(listener);
    }

    postMessage(message: any): void {
      this.posted.push(message);
    }

    terminate(): void {
      this.terminated = true;
    }

    emit(type: string, event: any): void {
      for (const listener of this.listeners.get(type) ?? []) listener(event);
    }
  }

  beforeEach(() => {
    FakeWorker.instances = [];
    FakeWorker.lastOptions = undefined;
    vi.stubGlobal('Worker', FakeWorker);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('creates a module worker and completes when the worker responds', async () => {
    const hook = renderHook(() => useSolverWorker());
    const promise = hook.result.current.generateSolutions(createTestCube(), {
      maxSolutions: 1,
    });

    expect(FakeWorker.instances).toHaveLength(1);
    expect(FakeWorker.lastOptions).toEqual({ type: 'module' });

    const worker = FakeWorker.instances[0];
    await vi.waitFor(() => expect(worker.posted).toHaveLength(1));
    const request = worker.posted[0];
    expect(request.type).toBe('generate');

    worker.emit('message', {
      data: {
        type: 'result',
        requestId: request.requestId,
        result: createMockResult(1),
      },
    });

    await promise;
    await vi.waitFor(() => {
      expect(hook.result.current.status).toBe('completed');
    });
    expect(hook.result.current.found).toBe(1);
    expect(hook.result.current.solutions).toHaveLength(1);
  });

  it('surfaces worker load/runtime errors instead of hanging', async () => {
    const hook = renderHook(() => useSolverWorker());
    const promise = hook.result.current.generateSolutions(createTestCube(), {
      maxSolutions: 1,
    });

    const worker = FakeWorker.instances[0];
    await vi.waitFor(() => expect(worker.posted).toHaveLength(1));

    worker.emit('error', { message: 'Cannot use import statement outside a module' });

    await expect(promise).rejects.toThrow(
      'Cannot use import statement outside a module',
    );
    await vi.waitFor(() => {
      expect(hook.result.current.status).toBe('error');
    });
    expect(hook.result.current.error).toBe(
      'Cannot use import statement outside a module',
    );
    expect(worker.terminated).toBe(true);
  });

  it('cancels an in-flight worker request', async () => {
    const hook = renderHook(() => useSolverWorker());
    const promise = hook.result.current.generateSolutions(createTestCube(), {
      maxSolutions: 1,
    });

    const worker = FakeWorker.instances[0];
    await vi.waitFor(() => expect(worker.posted).toHaveLength(1));
    const request = worker.posted[0];

    hook.result.current.cancel();

    await expect(promise).rejects.toThrow('Cancelled by user.');
    await vi.waitFor(() => {
      expect(hook.result.current.status).toBe('idle');
    });
    expect(
      worker.posted.some(
        (message) => message.type === 'cancel' && message.requestId === request.requestId,
      ),
    ).toBe(true);
  });
});
