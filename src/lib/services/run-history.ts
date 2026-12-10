import { db } from "@/db";
import { priceDecisions, priceRuns } from "@/db/schema";
import { EMPTY_RUN_DECISION_COUNTS, RUN_DECISION_STATUSES } from "@/lib/pricing/run-decision-counts";
import { desc, eq, inArray, sql } from "drizzle-orm";

export async function listRunsWithDecisionCounts(requestedRunId: number | null = null) {
  const runs = await db.select().from(priceRuns).orderBy(desc(priceRuns.startedAt)).limit(50);
  if (requestedRunId !== null && !runs.some(({ id }) => id === requestedRunId)) {
    const [requested] = await db.select().from(priceRuns).where(eq(priceRuns.id, requestedRunId));
    if (requested) runs.push(requested);
  }
  if (!runs.length) return runs;

  const countStatus = (statuses: readonly string[]) =>
    sql<number>`count(*) filter (where ${inArray(priceDecisions.status, statuses)})`.mapWith(Number);
  const totals = await db.select({
    runId: priceDecisions.runId,
    applied: countStatus(RUN_DECISION_STATUSES.applied),
    pendingReview: countStatus(RUN_DECISION_STATUSES.pendingReview),
    failed: countStatus(RUN_DECISION_STATUSES.failed),
  }).from(priceDecisions)
    .where(inArray(priceDecisions.runId, runs.map(({ id }) => id)))
    .groupBy(priceDecisions.runId);

  const countsByRun = new Map(totals.map(({ runId, ...counts }) => [runId, counts]));
  return runs.map((run) => ({ ...run, ...(countsByRun.get(run.id) ?? EMPTY_RUN_DECISION_COUNTS) }));
}
