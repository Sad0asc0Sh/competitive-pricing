export const RUN_DECISION_STATUSES = {
  applied: ["applied"],
  pendingReview: ["pending_review"],
  failed: ["rejected", "failed", "sync_failed", "pending_sync"],
} as const;

export type RunDecisionBucket = keyof typeof RUN_DECISION_STATUSES;

export const EMPTY_RUN_DECISION_COUNTS: Record<RunDecisionBucket, number> = { applied: 0, pendingReview: 0, failed: 0 };

const DECISION_BUCKETS = new Map(
  Object.entries(RUN_DECISION_STATUSES).flatMap(([bucket, statuses]) =>
    statuses.map((status): [string, RunDecisionBucket] => [status, bucket as RunDecisionBucket])),
);

export function runDecisionBucket(status: string): RunDecisionBucket | undefined {
  return DECISION_BUCKETS.get(status);
}

export function countRunDecisions(decisions: readonly { status: string }[]) {
  const counts = { ...EMPTY_RUN_DECISION_COUNTS };
  for (const { status } of decisions) {
    const bucket = runDecisionBucket(status);
    if (bucket) counts[bucket]++;
  }
  return counts;
}
