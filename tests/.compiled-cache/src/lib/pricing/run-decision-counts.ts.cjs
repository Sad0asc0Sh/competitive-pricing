"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.EMPTY_RUN_DECISION_COUNTS = exports.RUN_DECISION_STATUSES = void 0;
exports.runDecisionBucket = runDecisionBucket;
exports.countRunDecisions = countRunDecisions;
exports.RUN_DECISION_STATUSES = {
    applied: ["applied"],
    pendingReview: ["pending_review"],
    failed: ["rejected", "failed", "sync_failed", "pending_sync"],
};
exports.EMPTY_RUN_DECISION_COUNTS = { applied: 0, pendingReview: 0, failed: 0 };
const DECISION_BUCKETS = new Map(Object.entries(exports.RUN_DECISION_STATUSES).flatMap(([bucket, statuses]) => statuses.map((status) => [status, bucket])));
function runDecisionBucket(status) {
    return DECISION_BUCKETS.get(status);
}
function countRunDecisions(decisions) {
    const counts = { ...exports.EMPTY_RUN_DECISION_COUNTS };
    for (const { status } of decisions) {
        const bucket = runDecisionBucket(status);
        if (bucket)
            counts[bucket]++;
    }
    return counts;
}
