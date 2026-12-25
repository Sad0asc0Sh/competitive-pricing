"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.dynamic = void 0;
exports.default = DashboardPage;
const jsx_runtime_1 = require("react/jsx-runtime");
const index_ts_1 = require("../db/index.ts");
const schema_1 = require("../db/schema");
const actions_1 = require("@/components/actions");
const dashboard_client_1 = require("@/components/dashboard-client");
const format_1 = require("../lib/format");
const bootstrap_1 = require("../lib/services/bootstrap");
const runner_1 = require("../lib/services/runner");
const config_1 = require("../lib/ai/config");
const connectors_1 = require("../lib/store/connectors");
const config_2 = require("../lib/torob-relay/config");
const drizzle_orm_1 = require("drizzle-orm");
const icons_1 = require("@/components/icons");
const run_chart_1 = require("@/components/run-chart");
const run_history_1 = require("../lib/services/run-history");
const link_1 = __importDefault(require("next/link"));
exports.dynamic = "force-dynamic";
async function DashboardPage() {
    await (0, bootstrap_1.ensureDefaults)();
    const [[{ total }], [{ needsReview }], [{ pending }], recentDecisions, recentRuns, logs, sch, campaignStats] = await Promise.all([
        index_ts_1.db.select({ total: (0, drizzle_orm_1.count)() }).from(schema_1.products),
        index_ts_1.db.select({ needsReview: (0, drizzle_orm_1.count)() }).from(schema_1.products).where((0, drizzle_orm_1.eq)(schema_1.products.status, "needs_review")),
        index_ts_1.db.select({ pending: (0, drizzle_orm_1.countDistinct)(schema_1.priceDecisions.productId) }).from(schema_1.priceDecisions).where((0, drizzle_orm_1.and)(runner_1.operationalDecisionFilter, (0, drizzle_orm_1.inArray)(schema_1.priceDecisions.status, ["pending_review", "sync_failed", "pending_sync"]))),
        index_ts_1.db
            .select({ d: schema_1.priceDecisions, name: schema_1.products.name, sku: schema_1.products.sku })
            .from(schema_1.priceDecisions)
            .innerJoin(schema_1.products, (0, drizzle_orm_1.eq)(schema_1.products.id, schema_1.priceDecisions.productId))
            .where(runner_1.operationalDecisionFilter)
            .orderBy((0, drizzle_orm_1.desc)(schema_1.priceDecisions.createdAt))
            .limit(10),
        (0, run_history_1.listRunsWithDecisionCounts)(),
        index_ts_1.db.select().from(schema_1.activityLogs).orderBy((0, drizzle_orm_1.desc)(schema_1.activityLogs.createdAt)).limit(8),
        index_ts_1.db.select().from(schema_1.schedules).where((0, drizzle_orm_1.eq)(schema_1.schedules.active, true)),
        index_ts_1.db
            .select({ campaign: (0, drizzle_orm_1.sql) `coalesce(${schema_1.products.currentCampaign}, 'none')`, c: (0, drizzle_orm_1.count)(), avg: (0, drizzle_orm_1.sql) `avg(${schema_1.products.currentDiscountPct})` })
            .from(schema_1.products)
            .groupBy((0, drizzle_orm_1.sql) `coalesce(${schema_1.products.currentCampaign}, 'none')`),
    ]);
    const nextRun = sch
        .map((s) => s.nextRunAt)
        .filter((d) => Boolean(d))
        .sort((a, b) => new Date(a).getTime() - new Date(b).getTime())[0];
    const [aiStatus, torobRelayStatus] = await Promise.all([(0, config_1.getAIStatus)(), (0, config_2.getTorobRelayStatus)()]);
    let storeStatus = null;
    try {
        storeStatus = await (0, connectors_1.getStoreStatus)();
    }
    catch {
        storeStatus = null;
    }
    const serializedDecisions = recentDecisions.map(({ d, name, sku }) => ({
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
        createdAt: (0, format_1.toIsoString)(d.createdAt),
    }));
    const storeConnected = Boolean(storeStatus?.activeType || storeStatus?.envFallback);
    const stats = [
        { title: "کل محصولات", count: total, href: "/products", Icon: icons_1.IconProducts, tone: "bg-indigo-50 text-indigo-600" },
        { title: "صف بررسی قیمت", count: pending, href: "/review", Icon: icons_1.IconReview, tone: "bg-amber-50 text-amber-700" },
        { title: "محصولات نیازمند بررسی", count: needsReview, href: "/products?status=needs_review", Icon: icons_1.IconAlert, tone: "bg-rose-50 text-rose-600" },
        { title: "زمان‌بندی فعال", count: sch.length, href: "/settings?tab=schedules", Icon: icons_1.IconCalendar, tone: "bg-teal-50 text-teal-700" },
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
    return ((0, jsx_runtime_1.jsxs)("div", { className: "space-y-5 sm:space-y-6", children: [(0, jsx_runtime_1.jsxs)("div", { className: "flex flex-wrap items-center justify-between gap-3", children: [(0, jsx_runtime_1.jsxs)("div", { children: [(0, jsx_runtime_1.jsx)("h1", { className: "text-xl font-black sm:text-2xl", children: "\u062F\u0627\u0634\u0628\u0648\u0631\u062F \u0642\u06CC\u0645\u062A\u200C\u06AF\u0630\u0627\u0631\u06CC" }), (0, jsx_runtime_1.jsxs)(link_1.default, { href: "/settings?tab=schedules", className: "mt-1 inline-flex items-center gap-1.5 text-xs text-slate-600 hover:text-indigo-700", children: [nextRun ? `استعلام بعدی · ${(0, format_1.faDate)(nextRun)}` : "تنظیم زمان استعلام خودکار", (0, jsx_runtime_1.jsx)(icons_1.IconChevronLeft, { className: "size-3.5" })] })] }), (0, jsx_runtime_1.jsxs)("div", { className: "flex flex-wrap items-center gap-2 max-sm:w-full", children: [pending > 0 && (0, jsx_runtime_1.jsxs)(link_1.default, { href: "/review", className: "btn-secondary max-sm:flex-1", children: ["\u0628\u0631\u0631\u0633\u06CC \u0642\u06CC\u0645\u062A\u200C\u0647\u0627 (", (0, format_1.faNum)(pending), ")"] }), total > 0 ? (0, jsx_runtime_1.jsx)(actions_1.CardRangeRunner, { totalCards: total }) : ((0, jsx_runtime_1.jsxs)(link_1.default, { href: "/products", className: "btn-primary max-sm:flex-1", children: [(0, jsx_runtime_1.jsx)(icons_1.IconPlus, { className: "size-4" }), "\u0627\u0641\u0632\u0648\u062F\u0646 \u0645\u062D\u0635\u0648\u0644\u0627\u062A"] }))] })] }), (0, jsx_runtime_1.jsx)("div", { className: "grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4", children: stats.map(({ title, href, count, Icon, tone }) => ((0, jsx_runtime_1.jsxs)(link_1.default, { href: href, className: "card group relative flex flex-col gap-2 p-3.5 transition hover:border-indigo-200 hover:shadow-md sm:flex-row sm:items-center sm:gap-3.5 sm:p-5", children: [(0, jsx_runtime_1.jsx)("span", { className: `grid size-9 shrink-0 place-items-center rounded-xl sm:size-12 sm:rounded-2xl ${tone}`, children: (0, jsx_runtime_1.jsx)(Icon, { className: "size-5 sm:size-6" }) }), (0, jsx_runtime_1.jsxs)("div", { className: "flex flex-col gap-1.5", children: [(0, jsx_runtime_1.jsx)("span", { className: "text-xs font-medium text-slate-600 sm:text-[13px]", children: title }), (0, jsx_runtime_1.jsx)("strong", { className: "num text-2xl leading-none font-black sm:text-3xl", children: (0, format_1.faNum)(count) })] }), (0, jsx_runtime_1.jsx)(icons_1.IconChevronLeft, { className: "absolute top-4 left-3 size-4 text-slate-400 group-hover:text-indigo-600" })] }, href))) }), total > 0 && ((0, jsx_runtime_1.jsxs)("div", { className: "grid gap-4 lg:grid-cols-[minmax(0,1.55fr)_minmax(360px,1fr)]", children: [(0, jsx_runtime_1.jsx)(run_chart_1.RunChart, { runs: recentRuns.slice(0, 10).map(({ id, startedAt, applied, pendingReview, failed, runMode }) => ({ id, date: (0, format_1.faDate)(startedAt), applied, pendingReview, failed, runMode })) }), (0, jsx_runtime_1.jsxs)("section", { className: "card flex flex-col", children: [(0, jsx_runtime_1.jsxs)("div", { className: "flex items-center justify-between", children: [(0, jsx_runtime_1.jsx)("h2", { className: "font-bold", children: "\u062A\u0648\u0632\u06CC\u0639 \u0645\u062D\u0635\u0648\u0644\u0627\u062A \u062F\u0631 \u06A9\u0645\u067E\u06CC\u0646\u200C\u0647\u0627" }), (0, jsx_runtime_1.jsxs)(link_1.default, { className: "inline-flex items-center gap-1 py-2 text-xs font-semibold text-indigo-700", href: "/campaigns", children: ["\u0645\u062F\u06CC\u0631\u06CC\u062A ", (0, jsx_runtime_1.jsx)(icons_1.IconChevronLeft, { className: "size-3.5" })] })] }), (0, jsx_runtime_1.jsxs)("div", { className: "mt-4 flex flex-1 flex-wrap items-center justify-evenly gap-4", children: [(0, jsx_runtime_1.jsxs)("div", { className: "relative w-[42%] min-w-28 max-w-44", children: [(0, jsx_runtime_1.jsx)("svg", { viewBox: "0 0 120 120", "aria-hidden": "true", className: "-rotate-90", children: groups.map((g, index) => {
                                                    const before = groups.slice(0, index).reduce((sum, item) => sum + item.count, 0);
                                                    const portion = g.count * 100 / total;
                                                    const gap = portion === 100 ? 0 : Math.min(0.7, portion / 4);
                                                    return g.count > 0 && (0, jsx_runtime_1.jsx)("circle", { cx: "60", cy: "60", r: "49", pathLength: "100", fill: "none", stroke: g.color, strokeWidth: "15", strokeDasharray: `${portion - gap} 100`, strokeDashoffset: -before * 100 / total }, g.key);
                                                }) }), (0, jsx_runtime_1.jsxs)("div", { className: "absolute inset-0 grid place-content-center text-center", children: [(0, jsx_runtime_1.jsx)("strong", { className: "num text-2xl font-black", children: (0, format_1.faNum)(total) }), (0, jsx_runtime_1.jsx)("span", { className: "text-xs text-slate-500", children: "\u0645\u062D\u0635\u0648\u0644" })] })] }), (0, jsx_runtime_1.jsx)("div", { className: "min-w-32 flex-1 text-xs", children: groups.map((g) => ((0, jsx_runtime_1.jsxs)(link_1.default, { href: `/products?campaign=${g.key}`, className: "flex items-center gap-2 rounded-lg px-1.5 py-2.5 hover:bg-slate-50", children: [(0, jsx_runtime_1.jsx)("span", { className: "size-2.5 rounded-full", style: { background: g.color } }), (0, jsx_runtime_1.jsx)("span", { className: "text-slate-600", children: g.label }), (0, jsx_runtime_1.jsx)("b", { className: "num mr-auto text-sm", children: (0, format_1.faNum)(g.count) })] }, g.key))) })] }), groups.some(g => g.key !== "none" && g.avg != null) && ((0, jsx_runtime_1.jsxs)("details", { className: "mt-3 text-xs text-slate-600", children: [(0, jsx_runtime_1.jsx)("summary", { children: "\u0645\u06CC\u0627\u0646\u06AF\u06CC\u0646 \u062A\u062E\u0641\u06CC\u0641 \u0647\u0631 \u06A9\u0645\u067E\u06CC\u0646" }), groups.filter(g => g.key !== "none" && g.avg != null).map(g => (0, jsx_runtime_1.jsxs)("p", { className: "mt-2", children: [g.label, " \u00B7 ", (0, format_1.pct)(Number(g.avg))] }, g.key))] }))] })] })), (serializedDecisions.length > 0 || !total) && (0, jsx_runtime_1.jsx)(dashboard_client_1.DashboardDecisionsSection, { decisions: serializedDecisions }), (0, jsx_runtime_1.jsxs)("div", { className: "grid items-start gap-4 md:grid-cols-2", children: [(0, jsx_runtime_1.jsxs)("details", { className: "card", children: [(0, jsx_runtime_1.jsx)("summary", { className: "text-sm font-bold", children: "\u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0627\u062A\u0635\u0627\u0644 \u0633\u0631\u0648\u06CC\u0633\u200C\u0647\u0627" }), (0, jsx_runtime_1.jsx)("div", { className: "mt-3 divide-y divide-slate-100", children: services.map(([label, value, tab]) => ((0, jsx_runtime_1.jsxs)(link_1.default, { href: `/settings?tab=${tab}`, className: "flex items-center gap-3 py-3 text-sm hover:text-indigo-700", children: [label, (0, jsx_runtime_1.jsx)("span", { className: "mr-auto text-xs text-slate-600", children: value }), (0, jsx_runtime_1.jsx)(icons_1.IconChevronLeft, { className: "size-4" })] }, label))) })] }), (0, jsx_runtime_1.jsxs)("details", { className: "card", children: [(0, jsx_runtime_1.jsx)("summary", { className: "text-sm font-bold", children: "\u0641\u0639\u0627\u0644\u06CC\u062A\u200C\u0647\u0627\u06CC \u0627\u062E\u06CC\u0631" }), (0, jsx_runtime_1.jsxs)("ul", { className: "mt-4 space-y-3 text-xs", children: [logs.map(l => ((0, jsx_runtime_1.jsxs)("li", { children: [(0, jsx_runtime_1.jsxs)("span", { className: l.level === "error" ? "text-rose-700" : l.level === "warn" ? "text-amber-700" : "text-slate-500", children: [l.scope, " \u00B7 ", (0, format_1.faDate)(l.createdAt)] }), (0, jsx_runtime_1.jsx)("p", { className: "mt-1 leading-5", children: l.message })] }, l.id))), !logs.length && (0, jsx_runtime_1.jsx)("li", { children: "\u0647\u0646\u0648\u0632 \u0641\u0639\u0627\u0644\u06CC\u062A\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A." })] })] })] })] }));
}
