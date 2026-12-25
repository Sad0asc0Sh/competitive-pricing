import { db } from "@/db";
import { activityLogs, priceDecisions, products, schedules } from "@/db/schema";
import { CardRangeRunner } from "@/components/actions";
import { DashboardDecisionsSection, type DashboardDecisionItem } from "@/components/dashboard-client";
import { faDate, faNum, pct, toIsoString } from "@/lib/format";
import { ensureDefaults } from "@/lib/services/bootstrap";
import { operationalDecisionFilter } from "@/lib/services/runner";
import { getAIStatus } from "@/lib/ai/config";
import { getStoreStatus } from "@/lib/store/connectors";
import { getTorobRelayStatus } from "@/lib/torob-relay/config";
import { and, count, countDistinct, desc, eq, inArray, sql } from "drizzle-orm";
import { IconAlert, IconCalendar, IconChevronLeft, IconPlus, IconProducts, IconReview } from "@/components/icons";
import { RunChart } from "@/components/run-chart";
import { listRunsWithDecisionCounts } from "@/lib/services/run-history";
import Link from "next/link";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  await ensureDefaults();
  const [[{ total }], [{ needsReview }], [{ pending }], recentDecisions, recentRuns, logs, sch, campaignStats] =
    await Promise.all([
      db.select({ total: count() }).from(products),
      db.select({ needsReview: count() }).from(products).where(eq(products.status, "needs_review")),
      db.select({ pending: countDistinct(priceDecisions.productId) }).from(priceDecisions).where(and(operationalDecisionFilter, inArray(priceDecisions.status, ["pending_review", "sync_failed", "pending_sync"]))),
      db
        .select({ d: priceDecisions, name: products.name, sku: products.sku })
        .from(priceDecisions)
        .innerJoin(products, eq(products.id, priceDecisions.productId))
        .where(operationalDecisionFilter)
        .orderBy(desc(priceDecisions.createdAt))
        .limit(10),
      listRunsWithDecisionCounts(),
      db.select().from(activityLogs).orderBy(desc(activityLogs.createdAt)).limit(8),
      db.select().from(schedules).where(eq(schedules.active, true)),
      db
        .select({ campaign: sql<string>`coalesce(${products.currentCampaign}, 'none')`, c: count(), avg: sql<number>`avg(${products.currentDiscountPct})` })
        .from(products)
        .groupBy(sql`coalesce(${products.currentCampaign}, 'none')`),
    ]);

  const nextRun = sch
    .map((s) => s.nextRunAt)
    .filter((d): d is Date => Boolean(d))
    .sort((a, b) => new Date(a).getTime() - new Date(b).getTime())[0];
  const [aiStatus, torobRelayStatus] = await Promise.all([getAIStatus(), getTorobRelayStatus()]);
  let storeStatus = null;
  try {
    storeStatus = await getStoreStatus();
  } catch {
    storeStatus = null;
  }

  const serializedDecisions: DashboardDecisionItem[] = recentDecisions.map(({ d, name, sku }) => ({
    id: d.id,
    productId: d.productId,
    name,
    sku,
    status: d.status,
    finalPrice: d.finalPrice,
    basePrice: d.basePrice,
    discountPct: d.discountPct,
    campaignType: d.campaignType,
    campaignName: d.campaignName,
    showInFeatured: d.showInFeatured,
    localLowestValid: d.localLowestValid,
    lowestValid: d.lowestValid,
    hardFloorPrice: d.hardFloorPrice,
    effectiveCostPrice: d.effectiveCostPrice,
    projectedLocalRank: d.projectedLocalRank,
    projectedNationalRank: d.projectedNationalRank,
    netProfitToman: d.netProfitToman,
    netMarginPct: d.netMarginPct,
    createdAt: toIsoString(d.createdAt),
  }));

  const storeConnected = Boolean(storeStatus?.activeType || storeStatus?.envFallback);

  const stats = [
    { title: "کل محصولات", count: total, href: "/products", Icon: IconProducts, tone: "bg-indigo-50 text-indigo-600" },
    { title: "صف بررسی قیمت", count: pending, href: "/review", Icon: IconReview, tone: "bg-amber-50 text-amber-700" },
    { title: "محصولات نیازمند بررسی", count: needsReview, href: "/products?status=needs_review", Icon: IconAlert, tone: "bg-rose-50 text-rose-600" },
    { title: "زمان‌بندی فعال", count: sch.length, href: "/settings?tab=schedules", Icon: IconCalendar, tone: "bg-teal-50 text-teal-700" },
  ];
  const services = [
    ["فروشگاه", storeConnected ? storeStatus?.activeType || "تنظیم از سرور" : "تنظیم نشده", "connectors"],
    ["هوش مصنوعی", aiStatus.ai.configured ? aiStatus.ai.model : "غیرفعال", "ai"],
    ["ناظر", aiStatus.subq.configured ? aiStatus.subq.model : "محلی", "ai"],
    ["ترب", torobRelayStatus.configured && torobRelayStatus.enabled
      ? torobRelayStatus.mode === "encrypted_relay" ? "رله رمزنگاری‌شده" : "رله HTTPS"
      : "مستقیم", "torob"],
  ];
  const groups = [
    { key: "flash", label: "لحظه‌ای", color: "#6955e9" },
    { key: "featured", label: "شگفت‌انگیز", color: "#19b6a3" },
    { key: "timed_sale", label: "زمان‌دار", color: "#ffb453" },
    { key: "none", label: "بدون کمپین", color: "#dce2f0" },
  ].map((group) => {
    const row = campaignStats.find((c) => c.campaign === group.key);
    return { ...group, count: row?.c ?? 0, avg: row?.avg };
  });

  return (
    <div className="space-y-5 sm:space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black sm:text-2xl">داشبورد قیمت‌گذاری</h1>
          <Link href="/settings?tab=schedules" className="mt-1 inline-flex items-center gap-1.5 text-xs text-slate-600 hover:text-indigo-700">
            {nextRun ? `استعلام بعدی · ${faDate(nextRun)}` : "تنظیم زمان استعلام خودکار"}
            <IconChevronLeft className="size-3.5" />
          </Link>
        </div>
        <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
          {pending > 0 && <Link href="/review" className="btn-secondary max-sm:flex-1">بررسی قیمت‌ها ({faNum(pending)})</Link>}
          {total > 0 ? <CardRangeRunner totalCards={total} /> : (
            <Link href="/products" className="btn-primary max-sm:flex-1"><IconPlus className="size-4" />افزودن محصولات</Link>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {stats.map(({ title, href, count, Icon, tone }) => (
          <Link href={href} key={href} className="card group relative flex flex-col gap-2 p-3.5 transition hover:border-indigo-200 hover:shadow-md sm:flex-row sm:items-center sm:gap-3.5 sm:p-5">
            <span className={`grid size-9 shrink-0 place-items-center rounded-xl sm:size-12 sm:rounded-2xl ${tone}`}><Icon className="size-5 sm:size-6" /></span>
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-slate-600 sm:text-[13px]">{title}</span>
              <strong className="num text-2xl leading-none font-black sm:text-3xl">{faNum(count)}</strong>
            </div>
            <IconChevronLeft className="absolute top-4 left-3 size-4 text-slate-400 group-hover:text-indigo-600" />
          </Link>
        ))}
      </div>

      {total > 0 && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.55fr)_minmax(360px,1fr)]">
          <RunChart runs={recentRuns.slice(0, 10).map(({ id, startedAt, applied, pendingReview, failed, runMode }) =>
            ({ id, date: faDate(startedAt), applied, pendingReview, failed, runMode }))} />
          <section className="card flex flex-col">
            <div className="flex items-center justify-between">
              <h2 className="font-bold">توزیع محصولات در کمپین‌ها</h2>
              <Link className="inline-flex items-center gap-1 py-2 text-xs font-semibold text-indigo-700" href="/campaigns">مدیریت <IconChevronLeft className="size-3.5" /></Link>
            </div>
            <div className="mt-4 flex flex-1 flex-wrap items-center justify-evenly gap-4">
              <div className="relative w-[42%] min-w-28 max-w-44">
                <svg viewBox="0 0 120 120" aria-hidden="true" className="-rotate-90">
                  {groups.map((g, index) => {
                    const before = groups.slice(0, index).reduce((sum, item) => sum + item.count, 0);
                    const portion = g.count * 100 / total;
                    const gap = portion === 100 ? 0 : Math.min(0.7, portion / 4);
                    return g.count > 0 && <circle key={g.key} cx="60" cy="60" r="49" pathLength="100" fill="none" stroke={g.color}
                      strokeWidth="15" strokeDasharray={`${portion - gap} 100`} strokeDashoffset={-before * 100 / total} />;
                  })}
                </svg>
                <div className="absolute inset-0 grid place-content-center text-center">
                  <strong className="num text-2xl font-black">{faNum(total)}</strong><span className="text-xs text-slate-500">محصول</span>
                </div>
              </div>
              <div className="min-w-32 flex-1 text-xs">
                {groups.map((g) => (
                  <Link key={g.key} href={`/products?campaign=${g.key}`} className="flex items-center gap-2 rounded-lg px-1.5 py-2.5 hover:bg-slate-50">
                    <span className="size-2.5 rounded-full" style={{ background: g.color }} />
                    <span className="text-slate-600">{g.label}</span>
                    <b className="num mr-auto text-sm">{faNum(g.count)}</b>
                  </Link>
                ))}
              </div>
            </div>
            {groups.some(g => g.key !== "none" && g.avg != null) && (
              <details className="mt-3 text-xs text-slate-600">
                <summary>میانگین تخفیف هر کمپین</summary>
                {groups.filter(g => g.key !== "none" && g.avg != null).map(g =>
                  <p key={g.key} className="mt-2">{g.label} · {pct(Number(g.avg))}</p>)}
              </details>
            )}
          </section>
        </div>
      )}

      {(serializedDecisions.length > 0 || !total) && <DashboardDecisionsSection decisions={serializedDecisions} />}
      <div className="grid items-start gap-4 md:grid-cols-2">
        <details className="card">
          <summary className="text-sm font-bold">تنظیمات اتصال سرویس‌ها</summary>
          <div className="mt-3 divide-y divide-slate-100">
            {services.map(([label, value, tab]) => (
              <Link key={label} href={`/settings?tab=${tab}`} className="flex items-center gap-3 py-3 text-sm hover:text-indigo-700">
                {label}<span className="mr-auto text-xs text-slate-600">{value}</span><IconChevronLeft className="size-4" />
              </Link>
            ))}
          </div>
        </details>
        <details className="card">
          <summary className="text-sm font-bold">فعالیت‌های اخیر</summary>
          <ul className="mt-4 space-y-3 text-xs">
            {logs.map(l => (
              <li key={l.id}>
                <span className={l.level === "error" ? "text-rose-700" : l.level === "warn" ? "text-amber-700" : "text-slate-500"}>
                  {l.scope} · {faDate(l.createdAt)}
                </span>
                <p className="mt-1 leading-5">{l.message}</p>
              </li>
            ))}
            {!logs.length && <li>هنوز فعالیتی ثبت نشده است.</li>}
          </ul>
        </details>
      </div>
    </div>
  );
}
