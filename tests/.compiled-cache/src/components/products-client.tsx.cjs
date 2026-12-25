"use client";
"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ProductsClient = ProductsClient;
const jsx_runtime_1 = require("react/jsx-runtime");
const link_1 = __importDefault(require("next/link"));
const navigation_1 = require("next/navigation");
const react_1 = require("react");
const format_1 = require("../lib/format");
const actions_1 = require("./actions");
const icons_1 = require("./icons");
const product_form_1 = require("./product-form");
const ui_1 = require("./ui");
function ProductsClient({ products }) {
    const router = (0, navigation_1.useRouter)();
    const toast = (0, ui_1.useToast)();
    const [syncPending, startSync] = (0, react_1.useTransition)();
    const [addOpen, setAddOpen] = (0, react_1.useState)(false);
    const syncFromStore = () => startSync(async () => {
        try {
            const res = await fetch("/api/connectors/import-products", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({}),
            });
            const json = (await res.json().catch(() => null));
            if (res.ok && json?.ok) {
                toast.success(json.message || "محصولات از فروشگاه دریافت شدند");
                router.refresh();
            }
            else {
                toast.error(json?.message || "خطا در همگام‌سازی با فروشگاه (تنظیمات اتصال را بررسی کنید)");
            }
        }
        catch {
            toast.error("خطا در ارتباط با سرور هنگام همگام‌سازی محصولات");
        }
    });
    const [query, setQuery] = (0, react_1.useState)("");
    const params = (0, navigation_1.useSearchParams)();
    const rawStatus = params.get("status");
    const statusFilter = rawStatus === "needs_review" || rawStatus === "active" || rawStatus === "paused" ? rawStatus : "all";
    const rawCampaign = params.get("campaign");
    const campaignFilter = rawCampaign && ["flash", "featured", "timed_sale", "none"].includes(rawCampaign) ? rawCampaign : "all";
    const updateFilter = (key, value) => {
        const url = new URL(window.location.href);
        if (value === "all")
            url.searchParams.delete(key);
        else
            url.searchParams.set(key, value);
        window.history.replaceState(null, "", url);
        setSelectedIds([]);
    };
    const [filtersOpen, setFiltersOpen] = (0, react_1.useState)(campaignFilter !== "all");
    const [categoryFilter, setCategoryFilter] = (0, react_1.useState)("all");
    const [sortBy, setSortBy] = (0, react_1.useState)("card");
    const [viewMode, setViewMode] = (0, react_1.useState)("table");
    const [selectedIds, setSelectedIds] = (0, react_1.useState)([]);
    const categories = (0, react_1.useMemo)(() => {
        const set = new Set();
        for (const p of products) {
            if (p.category?.trim())
                set.add(p.category.trim());
        }
        return Array.from(set).sort((a, b) => a.localeCompare(b, "fa"));
    }, [products]);
    const counts = (0, react_1.useMemo)(() => {
        let active = 0;
        let paused = 0;
        let needsReview = 0;
        for (const p of products) {
            if (p.status === "active")
                active++;
            else if (p.status === "paused")
                paused++;
            else if (p.status === "needs_review")
                needsReview++;
        }
        return { all: products.length, active, paused, needsReview };
    }, [products]);
    const filtered = (0, react_1.useMemo)(() => {
        const q = (0, format_1.searchKey)(query);
        const list = products.filter((p) => {
            if (statusFilter !== "all" && p.status !== statusFilter)
                return false;
            if (campaignFilter !== "all" && (p.currentCampaign ?? "none") !== campaignFilter)
                return false;
            if (categoryFilter !== "all" && (p.category?.trim() ?? "") !== categoryFilter)
                return false;
            if (q) {
                const hay = (0, format_1.searchKey)(`${p.name} ${p.sku} ${p.category ?? ""} #${p.cardIndex}`);
                if (!hay.includes(q))
                    return false;
            }
            return true;
        });
        return [...list].sort((a, b) => {
            if (sortBy === "price_asc")
                return (a.currentFinalPrice ?? Infinity) - (b.currentFinalPrice ?? Infinity);
            if (sortBy === "price_desc")
                return (b.currentFinalPrice ?? -1) - (a.currentFinalPrice ?? -1);
            if (sortBy === "discount_desc")
                return (b.currentDiscountPct ?? -1) - (a.currentDiscountPct ?? -1);
            if (sortBy === "recent") {
                const ta = a.lastCheckedAt ? new Date(a.lastCheckedAt).getTime() : 0;
                const tb = b.lastCheckedAt ? new Date(b.lastCheckedAt).getTime() : 0;
                return tb - ta;
            }
            return a.cardIndex - b.cardIndex;
        });
    }, [products, query, statusFilter, campaignFilter, categoryFilter, sortBy]);
    const selectedSet = (0, react_1.useMemo)(() => new Set(selectedIds), [selectedIds]);
    const toggleSelect = (id) => setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    const available = filtered.filter(p => p.status !== "paused").map(p => p.id);
    const selected = available.filter(id => selectedSet.has(id));
    const selectAllFiltered = () => setSelectedIds(available);
    const hasFilters = Boolean(query || sortBy !== "card" || categoryFilter !== "all" || campaignFilter !== "all" || statusFilter !== "all");
    const resetFilters = () => {
        setQuery("");
        setCategoryFilter("all");
        setSortBy("card");
        updateFilter("status", "all");
        updateFilter("campaign", "all");
    };
    const clearSelection = () => setSelectedIds([]);
    const statusChips = [
        { key: "all", label: "همه", count: counts.all },
        { key: "active", label: "فعال", count: counts.active },
        { key: "needs_review", label: "نیاز به بازبینی", count: counts.needsReview },
        { key: "paused", label: "متوقف", count: counts.paused },
    ];
    return ((0, jsx_runtime_1.jsxs)("div", { className: "space-y-5", children: [(0, jsx_runtime_1.jsxs)("div", { className: "flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between", children: [(0, jsx_runtime_1.jsx)("div", { className: "min-w-0", children: (0, jsx_runtime_1.jsxs)("div", { className: "flex flex-wrap items-center gap-2", children: [(0, jsx_runtime_1.jsx)("h1", { className: "text-lg font-extrabold text-slate-900 sm:text-2xl", children: "\u0645\u062D\u0635\u0648\u0644\u0627\u062A" }), (0, jsx_runtime_1.jsxs)("span", { className: "badge bg-indigo-50 text-indigo-700 num", children: [(0, format_1.faNum)(products.length), " \u06A9\u0627\u0644\u0627"] })] }) }), (0, jsx_runtime_1.jsxs)("div", { className: "grid grid-cols-2 items-center gap-2 sm:flex sm:flex-wrap", children: [(0, jsx_runtime_1.jsxs)("button", { type: "button", onClick: syncFromStore, disabled: syncPending, className: "btn-secondary px-2 max-sm:text-xs sm:flex-initial", children: [syncPending ? (0, jsx_runtime_1.jsx)(icons_1.IconSpinner, { className: "size-4" }) : (0, jsx_runtime_1.jsx)(icons_1.IconRefresh, { className: "size-4" }), (0, jsx_runtime_1.jsx)("span", { children: syncPending ? "در حال دریافت…" : "دریافت از فروشگاه" })] }), (0, jsx_runtime_1.jsxs)("button", { type: "button", onClick: () => setAddOpen(true), className: "btn-primary px-2 max-sm:text-xs sm:flex-initial", children: [(0, jsx_runtime_1.jsx)(icons_1.IconPlus, { className: "h-4 w-4" }), (0, jsx_runtime_1.jsx)("span", { children: "\u0627\u0641\u0632\u0648\u062F\u0646 \u0645\u062D\u0635\u0648\u0644" })] }), products.length > 0 && (0, jsx_runtime_1.jsx)("div", { className: "col-span-2 flex", children: (0, jsx_runtime_1.jsx)(actions_1.CardRangeRunner, { totalCards: products.length, secondary: true }) })] })] }), products.length > 0 && (0, jsx_runtime_1.jsxs)("div", { className: "card space-y-3", children: [(0, jsx_runtime_1.jsxs)("div", { className: "flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between", children: [(0, jsx_runtime_1.jsx)("div", { className: "grid grid-cols-2 items-center gap-1.5 sm:flex sm:flex-wrap", children: statusChips.map((c) => ((0, jsx_runtime_1.jsxs)("button", { type: "button", "aria-pressed": statusFilter === c.key, onClick: () => updateFilter("status", c.key), className: `chip justify-center px-1 sm:px-3 ${statusFilter === c.key ? "chip-active" : ""}`, children: [(0, jsx_runtime_1.jsx)("span", { children: c.label }), (0, jsx_runtime_1.jsxs)("span", { className: `num text-[11px] ${statusFilter === c.key ? "text-indigo-100" : "text-slate-500"}`, children: ["(", (0, format_1.faNum)(c.count), ")"] })] }, c.key))) }), (0, jsx_runtime_1.jsxs)("div", { className: "hidden items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1 lg:inline-flex", children: [(0, jsx_runtime_1.jsxs)("button", { type: "button", onClick: () => setViewMode("table"), "aria-pressed": viewMode === "table", "aria-label": "\u0646\u0645\u0627\u06CC \u062C\u062F\u0648\u0644", className: `inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition ${viewMode === "table" ? "bg-white text-indigo-700 shadow-xs" : "text-slate-500 hover:text-slate-800"}`, children: [(0, jsx_runtime_1.jsx)(icons_1.IconTable, { className: "h-3.5 w-3.5" }), (0, jsx_runtime_1.jsx)("span", { children: "\u062C\u062F\u0648\u0644" })] }), (0, jsx_runtime_1.jsxs)("button", { type: "button", onClick: () => setViewMode("grid"), "aria-pressed": viewMode === "grid", "aria-label": "\u0646\u0645\u0627\u06CC \u06A9\u0627\u0631\u062A\u06CC", className: `inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition ${viewMode === "grid" ? "bg-white text-indigo-700 shadow-xs" : "text-slate-500 hover:text-slate-800"}`, children: [(0, jsx_runtime_1.jsx)(icons_1.IconGrid, { className: "h-3.5 w-3.5" }), (0, jsx_runtime_1.jsx)("span", { children: "\u06A9\u0627\u0631\u062A\u06CC" })] })] })] }), (0, jsx_runtime_1.jsxs)("div", { className: "grid grid-cols-[1fr_auto] gap-2.5 sm:grid-cols-2 lg:grid-cols-4", children: [(0, jsx_runtime_1.jsxs)("div", { className: "relative sm:col-span-2 lg:col-span-1", children: [(0, jsx_runtime_1.jsx)(icons_1.IconSearch, { className: "pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-slate-500" }), (0, jsx_runtime_1.jsx)("input", { className: "input pr-9 text-xs", type: "search", "aria-label": "\u062C\u0633\u062A\u062C\u0648\u06CC \u0645\u062D\u0635\u0648\u0644\u0627\u062A", placeholder: "\u0646\u0627\u0645\u060C \u06A9\u062F\u060C \u062F\u0633\u062A\u0647 \u06CC\u0627 \u0634\u0645\u0627\u0631\u0647 \u06A9\u0627\u0631\u062A", value: query, onChange: (e) => { setQuery(e.target.value); clearSelection(); } })] }), (0, jsx_runtime_1.jsxs)("button", { type: "button", "aria-expanded": filtersOpen, onClick: () => setFiltersOpen(!filtersOpen), className: "btn-secondary px-3 text-xs sm:hidden", children: [(0, jsx_runtime_1.jsx)(icons_1.IconFilter, { className: "size-4" }), filtersOpen ? "بستن" : campaignFilter !== "all" || categoryFilter !== "all" || sortBy !== "card" ? "فیلتر فعال" : "فیلتر"] }), (0, jsx_runtime_1.jsxs)("div", { className: filtersOpen ? "contents" : "hidden sm:contents", children: [(0, jsx_runtime_1.jsxs)("select", { className: "input col-span-2 text-xs sm:col-span-1", value: campaignFilter, onChange: (e) => updateFilter("campaign", e.target.value), "aria-label": "\u0641\u06CC\u0644\u062A\u0631 \u06A9\u0645\u067E\u06CC\u0646", children: [(0, jsx_runtime_1.jsx)("option", { value: "all", children: "\u0647\u0645\u0647 \u06A9\u0645\u067E\u06CC\u0646\u200C\u0647\u0627" }), (0, jsx_runtime_1.jsx)("option", { value: "flash", children: "\u067E\u06CC\u0634\u0646\u0647\u0627\u062F \u0644\u062D\u0638\u0647\u200C\u0627\u06CC" }), (0, jsx_runtime_1.jsx)("option", { value: "featured", children: "\u067E\u06CC\u0634\u0646\u0647\u0627\u062F \u0634\u06AF\u0641\u062A\u200C\u0627\u0646\u06AF\u06CC\u0632" }), (0, jsx_runtime_1.jsx)("option", { value: "timed_sale", children: "\u0641\u0631\u0635\u062A \u0632\u0645\u0627\u0646\u200C\u062F\u0627\u0631" }), (0, jsx_runtime_1.jsx)("option", { value: "none", children: "\u0628\u062F\u0648\u0646 \u06A9\u0645\u067E\u06CC\u0646" })] }), (0, jsx_runtime_1.jsxs)("select", { className: "input col-span-2 text-xs sm:col-span-1", value: categoryFilter, onChange: (e) => { setCategoryFilter(e.target.value); clearSelection(); }, "aria-label": "\u0641\u06CC\u0644\u062A\u0631 \u062F\u0633\u062A\u0647\u200C\u0628\u0646\u062F\u06CC", children: [(0, jsx_runtime_1.jsx)("option", { value: "all", children: "\u0647\u0645\u0647 \u062F\u0633\u062A\u0647\u200C\u0628\u0646\u062F\u06CC\u200C\u0647\u0627" }), categories.map((cat) => ((0, jsx_runtime_1.jsx)("option", { value: cat, children: cat }, cat)))] }), (0, jsx_runtime_1.jsxs)("select", { className: "input col-span-2 text-xs sm:col-span-1", value: sortBy, onChange: (e) => setSortBy(e.target.value), "aria-label": "\u0645\u0631\u062A\u0628\u200C\u0633\u0627\u0632\u06CC", children: [(0, jsx_runtime_1.jsx)("option", { value: "card", children: "\u0645\u0631\u062A\u0628\u200C\u0633\u0627\u0632\u06CC: \u0634\u0645\u0627\u0631\u0647 \u06A9\u0627\u0631\u062A" }), (0, jsx_runtime_1.jsx)("option", { value: "price_asc", children: "\u0627\u0631\u0632\u0627\u0646\u200C\u062A\u0631\u06CC\u0646 \u0642\u06CC\u0645\u062A \u0641\u0631\u0648\u0634" }), (0, jsx_runtime_1.jsx)("option", { value: "price_desc", children: "\u06AF\u0631\u0627\u0646\u200C\u062A\u0631\u06CC\u0646 \u0642\u06CC\u0645\u062A \u0641\u0631\u0648\u0634" }), (0, jsx_runtime_1.jsx)("option", { value: "discount_desc", children: "\u0628\u06CC\u0634\u062A\u0631\u06CC\u0646 \u062F\u0631\u0635\u062F \u062A\u062E\u0641\u06CC\u0641" }), (0, jsx_runtime_1.jsx)("option", { value: "recent", children: "\u062C\u062F\u06CC\u062F\u062A\u0631\u06CC\u0646 \u0627\u0633\u062A\u0639\u0644\u0627\u0645" })] })] })] }), hasFilters && ((0, jsx_runtime_1.jsxs)("div", { className: "flex items-center justify-between gap-3 text-xs", children: [(0, jsx_runtime_1.jsxs)("span", { role: "status", children: [(0, format_1.faNum)(filtered.length), " \u0645\u062D\u0635\u0648\u0644 \u067E\u06CC\u062F\u0627 \u0634\u062F"] }), (0, jsx_runtime_1.jsx)("button", { type: "button", className: "btn-ghost btn-sm text-indigo-700", onClick: resetFilters, children: "\u067E\u0627\u06A9 \u06A9\u0631\u062F\u0646 \u0641\u06CC\u0644\u062A\u0631\u0647\u0627" })] }))] }), selected.length > 0 && ((0, jsx_runtime_1.jsxs)("div", { className: "sticky top-[calc(4rem+env(safe-area-inset-top))] z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-300 bg-indigo-50 px-4 py-3 shadow-md", children: [(0, jsx_runtime_1.jsxs)("div", { className: "text-xs font-bold text-indigo-950 sm:text-sm", children: [(0, jsx_runtime_1.jsx)("span", { className: "num", children: (0, format_1.faNum)(selected.length) }), " \u06A9\u0627\u0631\u062A \u0627\u0646\u062A\u062E\u0627\u0628 \u0634\u062F\u0647 \u0627\u0633\u062A"] }), (0, jsx_runtime_1.jsxs)("div", { className: "flex flex-wrap items-center gap-2", children: [(0, jsx_runtime_1.jsx)(actions_1.RunButton, { productIds: selected, label: `استعلام ${(0, format_1.faNum)(selected.length)} کارت انتخابی`, className: "btn-primary btn-sm", onDone: clearSelection }), (0, jsx_runtime_1.jsxs)("button", { type: "button", onClick: selectAllFiltered, className: "btn-secondary btn-sm", children: ["\u0627\u0646\u062A\u062E\u0627\u0628 \u0647\u0645\u0647\u0654 \u0645\u062C\u0627\u0632 (", (0, format_1.faNum)(available.length), ")"] }), (0, jsx_runtime_1.jsx)("button", { type: "button", onClick: clearSelection, className: "btn-ghost btn-sm", children: "\u0644\u063A\u0648 \u0627\u0646\u062A\u062E\u0627\u0628" })] })] })), filtered.length === 0 ?
                ((0, jsx_runtime_1.jsx)(ui_1.EmptyState, { icon: (0, jsx_runtime_1.jsx)(icons_1.IconGrid, {}), title: products.length ? "محصولی با این مشخصات پیدا نشد" : "هنوز محصولی ندارید", description: products.length ? undefined : "اولین محصول را اضافه کنید یا محصولات فروشگاه را دریافت کنید." })) : ((0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [(0, jsx_runtime_1.jsx)("div", { className: `grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 ${viewMode === "grid" ? "" : "lg:hidden"}`, children: filtered.map((p) => {
                            const checked = selectedSet.has(p.id);
                            return ((0, jsx_runtime_1.jsxs)("div", { className: `m-row flex flex-col justify-between gap-3 transition ${checked ? "border-indigo-400 ring-2 ring-indigo-100" : ""}`, children: [(0, jsx_runtime_1.jsxs)("div", { className: "space-y-2.5", children: [(0, jsx_runtime_1.jsxs)("div", { className: "flex items-start justify-between gap-2", children: [(0, jsx_runtime_1.jsxs)("div", { className: "flex min-w-0 flex-1 items-start gap-2.5", children: [(0, jsx_runtime_1.jsx)("input", { type: "checkbox", disabled: p.status === "paused", checked: checked && p.status !== "paused", onChange: () => toggleSelect(p.id), "aria-label": `انتخاب ${p.name}`, className: "mt-1 h-4 w-4 shrink-0 rounded border-slate-300 text-indigo-600" }), (0, jsx_runtime_1.jsxs)("span", { className: "min-w-0 flex-1", children: [(0, jsx_runtime_1.jsx)(link_1.default, { href: `/products/${p.id}`, className: "block text-sm leading-6 font-bold text-indigo-700 hover:underline", children: p.name }), (0, jsx_runtime_1.jsxs)("span", { className: "mt-0.5 block text-xs text-slate-500", children: ["\u06A9\u0627\u0631\u062A #", (0, format_1.faNum)(p.cardIndex), " \u00B7 ", p.sku, p.category ? ` · ${p.category}` : ""] })] })] }), (0, jsx_runtime_1.jsx)("span", { className: `badge shrink-0 ${format_1.statusColor[p.status] ?? "bg-slate-100"}`, children: format_1.statusLabel[p.status] ?? p.status })] }), (0, jsx_runtime_1.jsxs)("div", { className: "flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2", children: [(0, jsx_runtime_1.jsxs)("div", { children: [(0, jsx_runtime_1.jsx)("div", { className: "text-[11px] text-slate-500", children: "\u0642\u06CC\u0645\u062A \u0641\u0631\u0648\u0634" }), (0, jsx_runtime_1.jsx)("div", { className: "num text-base font-extrabold text-emerald-700", children: (0, format_1.toman)(p.currentFinalPrice) })] }), (p.currentDiscountPct ?? 0) > 0 && (0, jsx_runtime_1.jsxs)("div", { className: "text-left", children: [(0, jsx_runtime_1.jsx)("div", { className: "num text-xs text-slate-500 line-through", children: (0, format_1.toman)(p.currentBasePrice) }), (0, jsx_runtime_1.jsxs)("span", { className: "num mt-0.5 inline-block rounded-md bg-rose-100 px-1.5 py-0.5 text-[11px] font-bold text-rose-700", children: [(0, format_1.pct)(p.currentDiscountPct, 0), " \u062A\u062E\u0641\u06CC\u0641"] })] })] }), (0, jsx_runtime_1.jsxs)("div", { className: "space-y-1", children: [(0, jsx_runtime_1.jsxs)("div", { className: "m-row-kv", children: [(0, jsx_runtime_1.jsx)("span", { children: "\u0628\u0647\u0627\u06CC \u062E\u0631\u06CC\u062F" }), (0, jsx_runtime_1.jsx)("span", { children: (0, format_1.toman)(p.costPrice || null) })] }), (0, jsx_runtime_1.jsxs)("div", { className: "m-row-kv", children: [(0, jsx_runtime_1.jsx)("span", { children: "\u06A9\u0641 \u0645\u062C\u0627\u0632 \u0641\u0631\u0648\u0634" }), (0, jsx_runtime_1.jsx)("span", { className: "num text-xs", children: (0, format_1.toman)(p.currentHardFloorPrice) })] }), (0, jsx_runtime_1.jsxs)("div", { className: "m-row-kv", children: [(0, jsx_runtime_1.jsx)("span", { children: "\u0633\u06CC\u0633\u062A\u0645 \u062A\u062E\u0641\u06CC\u0641" }), (0, jsx_runtime_1.jsxs)("span", { className: "flex items-center gap-1", children: [(0, jsx_runtime_1.jsx)("span", { className: `badge border text-[11px] ${format_1.campaignColor[p.currentCampaign ?? "none"] ?? "bg-slate-100"}`, children: p.currentCampaignName || format_1.campaignShortLabel[p.currentCampaign ?? "none"] || "عادی" }), p.currentShowInFeatured && (0, jsx_runtime_1.jsx)("span", { className: "text-[11px] text-indigo-700", children: "\u2605" })] })] }), (0, jsx_runtime_1.jsxs)("div", { className: "m-row-kv", children: [(0, jsx_runtime_1.jsx)("span", { children: "\u0622\u062E\u0631\u06CC\u0646 \u0627\u0633\u062A\u0639\u0644\u0627\u0645" }), (0, jsx_runtime_1.jsx)("span", { className: "text-xs", children: (0, format_1.faDate)(p.lastCheckedAt) })] })] })] }), (0, jsx_runtime_1.jsxs)("div", { className: "flex items-center gap-2 border-t border-slate-100 pt-2.5", children: [(0, jsx_runtime_1.jsx)(link_1.default, { href: `/products/${p.id}`, className: "btn-secondary btn-sm flex-1", children: "\u062C\u0632\u0626\u06CC\u0627\u062A \u0648 \u0648\u06CC\u0631\u0627\u06CC\u0634" }), p.status !== "paused" && (0, jsx_runtime_1.jsx)(actions_1.RunButton, { productIds: [p.id], label: "\u0627\u0633\u062A\u0639\u0644\u0627\u0645 \u0642\u06CC\u0645\u062A", className: "btn-primary btn-sm" })] })] }, p.id));
                        }) }), viewMode === "table" && ((0, jsx_runtime_1.jsx)("div", { className: "card hidden p-0 lg:block", children: (0, jsx_runtime_1.jsx)("div", { className: "table-scroll border-0", children: (0, jsx_runtime_1.jsxs)("table", { className: "data", children: [(0, jsx_runtime_1.jsx)("thead", { children: (0, jsx_runtime_1.jsxs)("tr", { children: [(0, jsx_runtime_1.jsx)("th", { className: "w-10", children: (0, jsx_runtime_1.jsx)("input", { type: "checkbox", "aria-label": "\u0627\u0646\u062A\u062E\u0627\u0628 \u0647\u0645\u0647", disabled: !available.length, ref: node => { if (node)
                                                            node.indeterminate = selected.length > 0 && selected.length < available.length; }, checked: available.length > 0 && selected.length === available.length, onChange: (e) => (e.target.checked ? selectAllFiltered() : clearSelection()), className: "h-4 w-4 rounded border-slate-300 text-indigo-600" }) }), (0, jsx_runtime_1.jsx)("th", { children: "\u0645\u062D\u0635\u0648\u0644" }), (0, jsx_runtime_1.jsx)("th", { children: "\u062E\u0631\u06CC\u062F / \u06A9\u0641 \u0645\u062C\u0627\u0632" }), (0, jsx_runtime_1.jsx)("th", { children: "\u0642\u06CC\u0645\u062A \u0641\u0631\u0648\u0634" }), (0, jsx_runtime_1.jsx)("th", { children: "\u062A\u062E\u0641\u06CC\u0641 \u0648 \u06A9\u0645\u067E\u06CC\u0646" }), (0, jsx_runtime_1.jsx)("th", { children: "\u0622\u062E\u0631\u06CC\u0646 \u0627\u0633\u062A\u0639\u0644\u0627\u0645" }), (0, jsx_runtime_1.jsx)("th", { children: "\u0648\u0636\u0639\u06CC\u062A" }), (0, jsx_runtime_1.jsx)("th", { children: "\u0639\u0645\u0644\u06CC\u0627\u062A" })] }) }), (0, jsx_runtime_1.jsx)("tbody", { children: filtered.map((p) => {
                                            const checked = selectedSet.has(p.id);
                                            return ((0, jsx_runtime_1.jsxs)("tr", { className: checked ? "bg-indigo-50/50" : "", children: [(0, jsx_runtime_1.jsx)("td", { children: (0, jsx_runtime_1.jsx)("input", { type: "checkbox", disabled: p.status === "paused", checked: checked && p.status !== "paused", onChange: () => toggleSelect(p.id), "aria-label": `انتخاب ${p.name}`, className: "h-4 w-4 rounded border-slate-300 text-indigo-600" }) }), (0, jsx_runtime_1.jsxs)("td", { className: "max-w-[260px] min-w-32", children: [(0, jsx_runtime_1.jsx)(link_1.default, { href: `/products/${p.id}`, className: "block leading-6 font-semibold text-slate-800 hover:text-indigo-700 hover:underline", children: p.name }), (0, jsx_runtime_1.jsxs)("div", { className: "truncate text-xs text-slate-500", children: ["#", (0, format_1.faNum)(p.cardIndex), " \u00B7 ", p.sku, " \u00B7 ", p.sourceType === "torob" ? "ترب" : p.sourceType, p.category ? ` · ${p.category}` : ""] })] }), (0, jsx_runtime_1.jsxs)("td", { className: "num text-xs", children: [(0, format_1.toman)(p.costPrice || null), (0, jsx_runtime_1.jsx)("div", { className: "text-slate-500", children: (0, format_1.toman)(p.currentHardFloorPrice) })] }), (0, jsx_runtime_1.jsxs)("td", { className: "num font-bold", children: [(0, format_1.toman)(p.currentFinalPrice), (p.currentDiscountPct ?? 0) > 0 && (0, jsx_runtime_1.jsx)("div", { className: "text-xs font-normal text-slate-500 line-through", children: (0, format_1.toman)(p.currentBasePrice) })] }), (0, jsx_runtime_1.jsx)("td", { children: (0, jsx_runtime_1.jsxs)("div", { className: "flex flex-wrap items-center gap-1", children: [(p.currentDiscountPct ?? 0) > 0 && (0, jsx_runtime_1.jsx)("b", { className: "text-xs text-rose-700", children: (0, format_1.pct)(p.currentDiscountPct, 0) }), (0, jsx_runtime_1.jsx)("span", { className: `badge border ${format_1.campaignColor[p.currentCampaign ?? "none"] ?? "bg-slate-100"}`, children: p.currentCampaignName || format_1.campaignShortLabel[p.currentCampaign ?? "none"] }), p.currentShowInFeatured && ((0, jsx_runtime_1.jsx)("span", { className: "text-[10px] font-medium text-indigo-700", children: "\u2605 \u062F\u0631 \u0645\u0646\u062A\u062E\u0628\u200C\u0647\u0627\u06CC \u0635\u0641\u062D\u0647 \u0627\u0635\u0644\u06CC" }))] }) }), (0, jsx_runtime_1.jsx)("td", { className: "text-xs whitespace-nowrap", children: (0, format_1.faDate)(p.lastCheckedAt) }), (0, jsx_runtime_1.jsx)("td", { children: (0, jsx_runtime_1.jsx)("span", { className: `badge ${format_1.statusColor[p.status] ?? "bg-slate-100"}`, children: format_1.statusLabel[p.status] ?? p.status }) }), (0, jsx_runtime_1.jsx)("td", { children: p.status === "paused" ? (0, jsx_runtime_1.jsx)(link_1.default, { href: `/products/${p.id}`, className: "btn-secondary btn-sm", children: "\u0645\u062F\u06CC\u0631\u06CC\u062A" }) : (0, jsx_runtime_1.jsx)(actions_1.RunButton, { productIds: [p.id], label: "\u0627\u0633\u062A\u0639\u0644\u0627\u0645", className: "btn-secondary btn-sm" }) })] }, p.id));
                                        }) })] }) }) }))] })), (0, jsx_runtime_1.jsx)(ui_1.ModalSheet, { open: addOpen, onClose: () => setAddOpen(false), title: "\u0627\u0641\u0632\u0648\u062F\u0646 \u0645\u062D\u0635\u0648\u0644", maxWidth: "lg", children: (0, jsx_runtime_1.jsx)(product_form_1.ProductForm, { onDone: () => setAddOpen(false) }) })] }));
}
