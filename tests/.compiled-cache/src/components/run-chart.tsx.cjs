"use client";
"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.RunChart = RunChart;
const jsx_runtime_1 = require("react/jsx-runtime");
const link_1 = __importDefault(require("next/link"));
const react_1 = require("react");
const format_1 = require("../lib/format");
const icons_1 = require("./icons");
const series = [
    { key: "applied", label: "اعمال‌شده", color: "#6955e9" },
    { key: "pendingReview", label: "در انتظار بررسی", color: "#ffb453" },
    { key: "failed", label: "رد، خطا یا در صف ارسال", color: "#f47788" },
];
function RunChart({ runs }) {
    const [limit, setLimit] = (0, react_1.useState)(10);
    const visible = runs.slice(0, limit).reverse();
    const max = Math.max(1, ...visible.map(r => r.applied + r.pendingReview + r.failed));
    const step = Math.ceil(max / 4);
    const ticks = Math.ceil(max / step);
    return ((0, jsx_runtime_1.jsxs)("section", { className: "card", children: [(0, jsx_runtime_1.jsxs)("div", { className: "flex flex-wrap items-center justify-between gap-2", children: [(0, jsx_runtime_1.jsx)("h2", { className: "font-bold", children: "\u0646\u062A\u06CC\u062C\u0647 \u0627\u0633\u062A\u0639\u0644\u0627\u0645\u200C\u0647\u0627" }), runs.length > 5 && ((0, jsx_runtime_1.jsxs)("select", { "aria-label": "\u062A\u0639\u062F\u0627\u062F \u0627\u0633\u062A\u0639\u0644\u0627\u0645\u200C\u0647\u0627", className: "rounded-lg border border-slate-200 px-2 py-1.5 text-xs text-slate-600", value: limit, onChange: e => setLimit(Number(e.target.value)), children: [(0, jsx_runtime_1.jsxs)("option", { value: 10, children: [(0, format_1.faNum)(runs.length), " \u0627\u062C\u0631\u0627\u06CC \u0627\u062E\u06CC\u0631"] }), (0, jsx_runtime_1.jsx)("option", { value: 5, children: "\u06F5 \u0627\u062C\u0631\u0627\u06CC \u0627\u062E\u06CC\u0631" })] }))] }), !runs.length ? ((0, jsx_runtime_1.jsxs)("div", { className: "grid min-h-44 place-items-center content-center gap-3 text-sm text-slate-500", children: [(0, jsx_runtime_1.jsx)(icons_1.IconRuns, { className: "size-9 text-indigo-500" }), "\u0647\u0646\u0648\u0632 \u0627\u0633\u062A\u0639\u0644\u0627\u0645\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A."] })) : ((0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [(0, jsx_runtime_1.jsx)("div", { className: "mt-4 flex flex-wrap gap-x-4 gap-y-2 text-[11px] text-slate-600", children: series.map(s => (0, jsx_runtime_1.jsxs)("span", { className: "inline-flex items-center gap-1.5", children: [(0, jsx_runtime_1.jsx)("span", { className: "size-2.5 rounded-full", style: { background: s.color } }), s.label] }, s.key)) }), (0, jsx_runtime_1.jsxs)("div", { dir: "ltr", className: "relative mt-6 mb-7 ml-8 flex h-36", children: [Array.from({ length: ticks + 1 }, (_, i) => ((0, jsx_runtime_1.jsx)("div", { className: "absolute inset-x-0 border-t border-dashed border-slate-200", style: { bottom: i * 100 / ticks + "%" }, children: (0, jsx_runtime_1.jsx)("span", { className: "absolute right-full mr-2 -translate-y-1/2 text-[11px] text-slate-500", children: (0, format_1.faNum)(step * i) }) }, i))), visible.map((r, i) => {
                                const mode = r.runMode === "live" ? "عملیاتی" : r.runMode === "shadow" ? "سایه" : "شبیه‌سازی";
                                const summary = series.map(s => `${s.label} ${(0, format_1.faNum)(r[s.key])}`).join(" · ");
                                return ((0, jsx_runtime_1.jsxs)(link_1.default, { href: `/runs?run=${r.id}`, "aria-label": `اجرای ${(0, format_1.faNum)(r.id)}، ${mode}، ${r.date}، ${summary}`, className: "group relative flex min-w-0 flex-1 flex-col-reverse items-center rounded-t-lg hover:bg-indigo-50/70 focus-visible:bg-indigo-50", children: [series.map(s => r[s.key] > 0 && ((0, jsx_runtime_1.jsx)("span", { className: "w-[55%] max-w-10 last-of-type:rounded-t-md", style: { height: r[s.key] * 100 / (ticks * step) + "%", background: s.color } }, s.key))), (0, jsx_runtime_1.jsxs)("small", { className: "absolute top-full mt-2 w-full truncate text-center text-[11px] text-slate-600", children: ["#", (0, format_1.faNum)(r.id)] }), (0, jsx_runtime_1.jsxs)("div", { dir: "rtl", className: `pointer-events-none absolute bottom-1/2 z-10 hidden w-40 rounded-xl bg-slate-900 p-3 text-xs leading-6 text-white shadow-lg group-hover:block group-focus-visible:block ${i < visible.length / 2 ? "left-0" : "right-0"}`, children: [(0, jsx_runtime_1.jsxs)("b", { children: ["#", (0, format_1.faNum)(r.id), " \u00B7 ", mode] }), (0, jsx_runtime_1.jsx)("br", {}), r.date, (0, jsx_runtime_1.jsx)("br", {}), summary] })] }, r.id));
                            })] }), (0, jsx_runtime_1.jsxs)(link_1.default, { href: "/runs", className: "inline-flex items-center gap-1 pt-1 text-xs font-semibold text-indigo-700", children: ["\u062A\u0627\u0631\u06CC\u062E\u0686\u0647 \u0627\u0633\u062A\u0639\u0644\u0627\u0645\u200C\u0647\u0627", (0, jsx_runtime_1.jsx)(icons_1.IconChevronLeft, { className: "size-3.5" })] })] }))] }));
}
