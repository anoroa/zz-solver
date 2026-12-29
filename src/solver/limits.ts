import type { SearchLimits, SearchStats } from './types';

/**
 * Default budgets. `maxDepth: 30` covers the tested EO/EOLine/F2L stages and
 * leaves room for the LL two-phase decomposition (phase-1 diameter 10 plus
 * the phase-2 subgroup solve). `maxExpandedNodes: 5_000_000` accommodates the
 * LL IDA* runs on representative legal inputs; smaller caller budgets still
 * fail explicitly rather than returning a partial solution.
 */
export const DEFAULT_SEARCH_LIMITS: Readonly<SearchLimits> = Object.freeze({
  maxDepth: 30,
  maxExpandedNodes: 5_000_000,
});

/** Zeroed counters, used when a stage never started or did no work. */
export const ZERO_SEARCH_STATS: Readonly<SearchStats> = Object.freeze({
  expandedNodes: 0,
  transitionChecks: 0,
  visitedStates: 0,
  maxDepthReached: 0,
  frontierSize: 0,
});

export type ResolveSearchLimitsResult =
  | { readonly ok: true; readonly limits: SearchLimits }
  | { readonly ok: false; readonly message: string };

/**
 * Merge caller limits with the defaults and validate them.
 *
 * `maxDepth` must be a non-negative integer (0 allows only an already-goal
 * state) and `maxExpandedNodes` must be a positive integer.
 */
export function resolveSearchLimits(partial: Partial<SearchLimits> | undefined): ResolveSearchLimitsResult {
  if (partial !== undefined && (partial === null || typeof partial !== 'object')) {
    return {
      ok: false,
      message: 'Search limits must be an object with optional maxDepth and maxExpandedNodes fields.',
    };
  }

  const maxDepth = partial?.maxDepth ?? DEFAULT_SEARCH_LIMITS.maxDepth;
  const maxExpandedNodes = partial?.maxExpandedNodes ?? DEFAULT_SEARCH_LIMITS.maxExpandedNodes;

  if (!Number.isInteger(maxDepth) || maxDepth < 0) {
    return { ok: false, message: 'maxDepth must be a non-negative integer.' };
  }
  if (!Number.isInteger(maxExpandedNodes) || maxExpandedNodes < 1) {
    return { ok: false, message: 'maxExpandedNodes must be a positive integer.' };
  }

  return { ok: true, limits: { maxDepth, maxExpandedNodes } };
}
