"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.listRunsWithDecisionCounts = listRunsWithDecisionCounts;
const index_ts_1 = require("../../db/index.ts");
const schema_1 = require("../../db/schema");
const run_decision_counts_1 = require("../pricing/run-decision-counts");
const drizzle_orm_1 = require("drizzle-orm");
async function listRunsWithDecisionCounts(requestedRunId = null) {
    const runs = await index_ts_1.db.select().from(schema_1.priceRuns).orderBy((0, drizzle_orm_1.desc)(schema_1.priceRuns.startedAt)).limit(50);
    if (requestedRunId !== null && !runs.some(({ id }) => id === requestedRunId)) {
        const [requested] = await index_ts_1.db.select().from(schema_1.priceRuns).where((0, drizzle_orm_1.eq)(schema_1.priceRuns.id, requestedRunId));
        if (requested)
            runs.push(requested);
    }
    if (!runs.length)
        return runs;
    const countStatus = (statuses) => (0, drizzle_orm_1.sql) `count(*) filter (where ${(0, drizzle_orm_1.inArray)(schema_1.priceDecisions.status, statuses)})`.mapWith(Number);
    const totals = await index_ts_1.db.select({
        runId: schema_1.priceDecisions.runId,
        applied: countStatus(run_decision_counts_1.RUN_DECISION_STATUSES.applied),
        pendingReview: countStatus(run_decision_counts_1.RUN_DECISION_STATUSES.pendingReview),
        failed: countStatus(run_decision_counts_1.RUN_DECISION_STATUSES.failed),
    }).from(schema_1.priceDecisions)
        .where((0, drizzle_orm_1.inArray)(schema_1.priceDecisions.runId, runs.map(({ id }) => id)))
        .groupBy(schema_1.priceDecisions.runId);
    const countsByRun = new Map(totals.map(({ runId, ...counts }) => [runId, counts]));
    return runs.map((run) => ({ ...run, ...(countsByRun.get(run.id) ?? run_decision_counts_1.EMPTY_RUN_DECISION_COUNTS) }));
}
