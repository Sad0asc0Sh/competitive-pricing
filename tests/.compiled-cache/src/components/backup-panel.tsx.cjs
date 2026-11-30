"use client";
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.BackupRestorePanel = BackupRestorePanel;
const jsx_runtime_1 = require("react/jsx-runtime");
const types_1 = require("../lib/backup/types");
const navigation_1 = require("next/navigation");
const react_1 = require("react");
const icons_1 = require("./icons");
const ui_1 = require("./ui");
function generateStrongPassphrase() {
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*-_";
    let out = "CPB-";
    for (let i = 0; i < bytes.length; i++) {
        if (i > 0 && i % 6 === 0)
            out += "-";
        out += alphabet[bytes[i] % alphabet.length];
    }
    return out;
}
function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0)
        return "۰ بایت";
    if (bytes < 1024)
        return `${bytes.toLocaleString("fa-IR")} بایت`;
    if (bytes < 1024 * 1024)
        return `${(bytes / 1024).toFixed(1)} کیلوبایت`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} مگابایت`;
}
function formatDateFa(iso) {
    if (!iso)
        return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime()))
        return iso;
    return d.toLocaleString("fa-IR");
}
function keySourceBadge(source) {
    if (source === "both")
        return "DB + .env";
    if (source === "db")
        return "دیتابیس";
    if (source === "env")
        return ".env";
    return "ثبت‌نشده";
}
function parseDownloadFilename(header) {
    if (header) {
        const match = header.match(/filename\*?=(?:UTF-8''|")?([^";\r\n]+)"?/i);
        if (match?.[1])
            return match[1].trim();
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    return `competitive-pricing-backup-${stamp}.cpbak`;
}
function BackupRestorePanel({ initialSummary, onRestored, }) {
    const router = (0, navigation_1.useRouter)();
    const toast = (0, ui_1.useToast)();
    const [summary, setSummary] = (0, react_1.useState)(initialSummary);
    const [refreshingSummary, startRefreshSummary] = (0, react_1.useTransition)();
    // Export state
    const [exportPass, setExportPass] = (0, react_1.useState)("");
    const [exportPassConfirm, setExportPassConfirm] = (0, react_1.useState)("");
    const [showExportPass, setShowExportPass] = (0, react_1.useState)(false);
    const [includeHistory, setIncludeHistory] = (0, react_1.useState)(true);
    const [includeCatalogCache, setIncludeCatalogCache] = (0, react_1.useState)(true);
    const [includeEnvSecrets, setIncludeEnvSecrets] = (0, react_1.useState)(true);
    const [includeAuthSecrets, setIncludeAuthSecrets] = (0, react_1.useState)(true);
    const [exportPending, startExport] = (0, react_1.useTransition)();
    const [exportMsg, setExportMsg] = (0, react_1.useState)(null);
    // Inspect & Restore state
    const [selectedFile, setSelectedFile] = (0, react_1.useState)(null);
    const [dragActive, setDragActive] = (0, react_1.useState)(false);
    const [restorePass, setRestorePass] = (0, react_1.useState)("");
    const [showRestorePass, setShowRestorePass] = (0, react_1.useState)(false);
    const [inspectReport, setInspectReport] = (0, react_1.useState)(null);
    const [restoreResult, setRestoreResult] = (0, react_1.useState)(null);
    const [restoreApiAndRuntimeEnv, setRestoreApiAndRuntimeEnv] = (0, react_1.useState)(true);
    const [restoreAuthAndSecurityEnv, setRestoreAuthAndSecurityEnv] = (0, react_1.useState)(false);
    const [materializeEnvKeysFallback, setMaterializeEnvKeysFallback] = (0, react_1.useState)(true);
    const [forceDuringActiveRun, setForceDuringActiveRun] = (0, react_1.useState)(false);
    const [confirmOpen, setConfirmOpen] = (0, react_1.useState)(false);
    const [inspectPending, startInspect] = (0, react_1.useTransition)();
    const [restorePending, startRestore] = (0, react_1.useTransition)();
    const [restoreMsg, setRestoreMsg] = (0, react_1.useState)(null);
    const refreshSummary = () => startRefreshSummary(async () => {
        try {
            const res = await fetch("/api/backup/summary", { cache: "no-store" });
            const data = (await res.json().catch(() => null));
            if (!res.ok || !data?.summary) {
                toast.error(data?.error ?? "خطا در بروزرسانی آمار سیستم");
                return;
            }
            setSummary(data.summary);
        }
        catch {
            toast.error("خطا در ارتباط با سرور");
        }
    });
    const handleCopyPass = async () => {
        if (!exportPass)
            return;
        try {
            await navigator.clipboard.writeText(exportPass);
            toast.success("رمز بکاپ در کلیپ‌بورد کپی شد — در جای امن نگهداری کنید");
        }
        catch {
            toast.error("کپی خودکار پشتیبانی نشد — رمز را دستی یادداشت کنید");
        }
    };
    const handleExport = () => startExport(async () => {
        setExportMsg(null);
        if (exportPass.length < 8) {
            const text = "رمز عبور بکاپ باید دست‌کم ۸ کاراکتر باشد.";
            setExportMsg({ ok: false, text });
            toast.error(text);
            return;
        }
        if (exportPass !== exportPassConfirm) {
            const text = "رمز عبور بکاپ و تکرار آن یکسان نیستند.";
            setExportMsg({ ok: false, text });
            toast.error(text);
            return;
        }
        try {
            const res = await fetch("/api/backup/export", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    passphrase: exportPass,
                    includeHistory,
                    includeCatalogCache,
                    includeEnvSecrets,
                    includeAuthSecrets,
                }),
            });
            if (!res.ok) {
                const errJson = (await res.json().catch(() => null));
                const text = errJson?.error ?? "خطا در تهیه فایل بکاپ";
                setExportMsg({ ok: false, text });
                toast.error(text);
                return;
            }
            const blob = await res.blob();
            const filename = parseDownloadFilename(res.headers.get("content-disposition"));
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(url);
            const text = `بکاپ کامل و رمزنگاری‌شده (${formatBytes(blob.size)}) با موفقیت دانلود شد.`;
            setExportMsg({ ok: true, text });
            toast.success(text);
            refreshSummary();
        }
        catch (err) {
            const text = err instanceof Error ? err.message : "خطا در دریافت فایل بکاپ";
            setExportMsg({ ok: false, text });
            toast.error(text);
        }
    });
    const handleSelectFile = (file) => {
        setSelectedFile(file);
        setInspectReport(null);
        setRestoreResult(null);
        setRestoreMsg(null);
        setForceDuringActiveRun(false);
    };
    const handleInspect = () => startInspect(async () => {
        setRestoreMsg(null);
        setRestoreResult(null);
        if (!selectedFile) {
            const text = "ابتدا فایل بکاپ (.cpbak) را انتخاب کنید.";
            setRestoreMsg({ ok: false, text });
            toast.error(text);
            return;
        }
        if (!restorePass) {
            const text = "رمز عبور فایل بکاپ را وارد کنید.";
            setRestoreMsg({ ok: false, text });
            toast.error(text);
            return;
        }
        try {
            const fd = new FormData();
            fd.append("file", selectedFile);
            fd.append("passphrase", restorePass);
            const res = await fetch("/api/backup/inspect", {
                method: "POST",
                body: fd,
            });
            const data = (await res.json().catch(() => null));
            if (!res.ok || !data?.report) {
                const text = data?.error ?? "بررسی فایل بکاپ ناموفق بود.";
                setInspectReport(null);
                setRestoreMsg({ ok: false, text });
                toast.error(text);
                return;
            }
            setInspectReport(data.report);
            const text = "رمزگشایی و کنترل یکپارچگی SHA-256 با موفقیت تایید شد.";
            setRestoreMsg({ ok: true, text });
            toast.success(text);
        }
        catch (err) {
            const text = err instanceof Error ? err.message : "خطا در بررسی بکاپ";
            setInspectReport(null);
            setRestoreMsg({ ok: false, text });
            toast.error(text);
        }
    });
    const handleRestore = () => startRestore(async () => {
        if (!selectedFile || !restorePass)
            return;
        setRestoreMsg(null);
        try {
            const fd = new FormData();
            fd.append("file", selectedFile);
            fd.append("passphrase", restorePass);
            fd.append("options", JSON.stringify({
                confirmRestore: true,
                restoreApiAndRuntimeEnv,
                restoreAuthAndSecurityEnv,
                materializeEnvKeysFallback,
                forceDuringActiveRun,
            }));
            const res = await fetch("/api/backup/restore", {
                method: "POST",
                body: fd,
            });
            const data = (await res.json().catch(() => null));
            if (!res.ok || !data?.result) {
                const text = data?.error ?? "بازیابی بکاپ ناموفق بود (تغییری در دیتابیس اعمال نشد).";
                setRestoreMsg({ ok: false, text });
                toast.error(text);
                setConfirmOpen(false);
                return;
            }
            setRestoreResult(data.result);
            setConfirmOpen(false);
            const text = "✅ کل سیستم، داده‌ها، کلیدهای API و تنظیمات دقیقاً مطابق بکاپ بازیابی شد.";
            setRestoreMsg({ ok: true, text });
            toast.success(text);
            refreshSummary();
            onRestored?.();
            router.refresh();
        }
        catch (err) {
            const text = err instanceof Error ? err.message : "خطا در اجرای بازیابی";
            setRestoreMsg({ ok: false, text });
            toast.error(text);
            setConfirmOpen(false);
        }
    });
    const configuredKeysCount = summary?.keys.filter((k) => k.configured).length ?? 0;
    return ((0, jsx_runtime_1.jsxs)("div", { className: "space-y-5", children: [(0, jsx_runtime_1.jsxs)("div", { className: "card space-y-3 border-indigo-200/80 bg-gradient-to-l from-indigo-50/40 via-white to-white", children: [(0, jsx_runtime_1.jsxs)("div", { className: "flex flex-wrap items-center justify-between gap-2", children: [(0, jsx_runtime_1.jsxs)("div", { className: "flex items-center gap-2.5", children: [(0, jsx_runtime_1.jsx)("span", { className: "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs", children: (0, jsx_runtime_1.jsx)(icons_1.IconDatabase, { className: "h-5 w-5" }) }), (0, jsx_runtime_1.jsxs)("div", { children: [(0, jsx_runtime_1.jsx)("h3", { className: "text-sm font-extrabold text-slate-900 sm:text-base", children: "\u062A\u0635\u0648\u06CC\u0631 \u0644\u062D\u0638\u0647\u200C\u0627\u06CC \u062F\u0627\u062F\u0647\u200C\u0647\u0627 \u0648 \u06A9\u0644\u06CC\u062F\u0647\u0627\u06CC \u0622\u0645\u0627\u062F\u0647 \u0628\u06A9\u0627\u067E" }), (0, jsx_runtime_1.jsxs)("p", { className: "text-xs text-slate-500", children: ["\u062A\u0645\u0627\u0645 \u062C\u062F\u0627\u0648\u0644 PostgreSQL\u060C \u0633\u06A9\u0627\u0646\u0633\u200C\u0647\u0627\u060C \u06A9\u0644\u06CC\u062F\u0647\u0627\u06CC API\u060C \u06A9\u0627\u0646\u06A9\u062A\u0648\u0631\u0647\u0627\u060C \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u067E\u0631\u0648\u0641\u0627\u06CC\u0644\u200C\u0647\u0627 \u0648 \u0641\u0627\u06CC\u0644 ", (0, jsx_runtime_1.jsx)("code", { dir: "ltr", children: ".env" }), " \u0628\u0647\u200C\u0635\u0648\u0631\u062A \u0631\u0645\u0632\u0646\u06AF\u0627\u0631\u06CC\u200C\u0634\u062F\u0647 (", (0, jsx_runtime_1.jsx)("code", { dir: "ltr", children: "AES-256-GCM" }), ") \u0630\u062E\u06CC\u0631\u0647 \u0645\u06CC\u200C\u0634\u0648\u0646\u062F."] })] })] }), (0, jsx_runtime_1.jsxs)("button", { type: "button", className: "btn-secondary btn-sm", disabled: refreshingSummary, onClick: refreshSummary, children: [refreshingSummary ? (0, jsx_runtime_1.jsx)(icons_1.IconSpinner, { className: "h-3.5 w-3.5" }) : (0, jsx_runtime_1.jsx)(icons_1.IconRefresh, { className: "h-3.5 w-3.5" }), (0, jsx_runtime_1.jsx)("span", { children: "\u0628\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0622\u0645\u0627\u0631" })] })] }), summary ? ((0, jsx_runtime_1.jsxs)("div", { className: "space-y-3", children: [(0, jsx_runtime_1.jsxs)("div", { className: "flex flex-wrap gap-2 text-xs", children: [(0, jsx_runtime_1.jsxs)("span", { className: "badge bg-indigo-100 text-indigo-800 num", children: ["\u062C\u0645\u0639 \u06A9\u0644 \u0631\u06A9\u0648\u0631\u062F\u0647\u0627: ", summary.totalRows.toLocaleString("fa-IR")] }), (0, jsx_runtime_1.jsxs)("span", { className: "badge bg-emerald-100 text-emerald-800 num", children: ["\u06A9\u0644\u06CC\u062F\u0647\u0627\u06CC \u0641\u0639\u0627\u0644 \u0634\u0646\u0627\u0633\u0627\u06CC\u06CC\u200C\u0634\u062F\u0647: ", configuredKeysCount.toLocaleString("fa-IR"), " \u0627\u0632", " ", summary.keys.length.toLocaleString("fa-IR")] }), (0, jsx_runtime_1.jsxs)("span", { className: `badge ${summary.envFileFound ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`, children: ["\u0641\u0627\u06CC\u0644 .env: ", summary.envFileFound ? "موجود (بکاپ کامل می‌شود)" : "فقط متغیرهای حافظه"] }), (0, jsx_runtime_1.jsxs)("span", { className: "badge bg-slate-100 text-slate-700", dir: "ltr", children: ["v", summary.appVersion] })] }), summary.activeRunInProgress && ((0, jsx_runtime_1.jsxs)("div", { className: "flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900", children: [(0, jsx_runtime_1.jsx)(icons_1.IconAlert, { className: "mt-0.5 h-4 w-4 shrink-0 text-amber-600" }), (0, jsx_runtime_1.jsxs)("span", { children: ["\u0647\u0645\u200C\u0627\u06A9\u0646\u0648\u0646 \u06CC\u06A9 \u0627\u0633\u062A\u0639\u0644\u0627\u0645 \u0642\u06CC\u0645\u062A\u200C\u06AF\u0630\u0627\u0631\u06CC \u062F\u0631 \u062D\u0627\u0644 \u0627\u062C\u0631\u0627 \u0627\u0633\u062A. \u0628\u06A9\u0627\u067E\u200C\u06AF\u06CC\u0631\u06CC \u0628\u0647\u200C\u0635\u0648\u0631\u062A \u0627\u0633\u0646\u067E\u200C\u0634\u0627\u062A \u0633\u0627\u0632\u06AF\u0627\u0631 (", (0, jsx_runtime_1.jsx)("code", { dir: "ltr", children: "REPEATABLE READ" }), ") \u0627\u0646\u062C\u0627\u0645 \u0645\u06CC\u200C\u0634\u0648\u062F\u060C \u0627\u0645\u0627 \u0628\u0631\u0627\u06CC \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u062A\u0648\u0635\u06CC\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F \u062A\u0627 \u067E\u0627\u06CC\u0627\u0646 \u0627\u062C\u0631\u0627 \u0635\u0628\u0631 \u06A9\u0646\u06CC\u062F."] })] })), (0, jsx_runtime_1.jsxs)("details", { className: "rounded-xl border border-slate-200/80 bg-white p-3", children: [(0, jsx_runtime_1.jsx)("summary", { className: "cursor-pointer text-xs font-bold text-slate-700", children: "\u0645\u0634\u0627\u0647\u062F\u0647 \u062C\u0632\u0626\u06CC\u0627\u062A \u06F1\u06F2 \u062C\u062F\u0648\u0644 \u0648 \u0648\u0636\u0639\u06CC\u062A \u06A9\u0644\u06CC\u062F\u0647\u0627\u06CC API \u0641\u0639\u0644\u06CC" }), (0, jsx_runtime_1.jsxs)("div", { className: "mt-3 grid gap-4 lg:grid-cols-2", children: [(0, jsx_runtime_1.jsxs)("div", { className: "space-y-1.5", children: [(0, jsx_runtime_1.jsx)("div", { className: "text-[11px] font-bold text-slate-500", children: "\u062A\u0639\u062F\u0627\u062F \u0631\u06A9\u0648\u0631\u062F\u0647\u0627\u06CC \u062C\u062F\u0627\u0648\u0644 \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633:" }), (0, jsx_runtime_1.jsx)("div", { className: "grid grid-cols-1 gap-1.5 sm:grid-cols-2", children: types_1.TABLE_INSERT_ORDER.map((t) => ((0, jsx_runtime_1.jsxs)("div", { className: "flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs", children: [(0, jsx_runtime_1.jsx)("span", { className: "truncate text-slate-600", title: types_1.TABLE_LABELS_FA[t], children: types_1.TABLE_LABELS_FA[t] }), (0, jsx_runtime_1.jsx)("span", { className: "num font-bold text-slate-900", children: (summary.counts[t] ?? 0).toLocaleString("fa-IR") })] }, t))) })] }), (0, jsx_runtime_1.jsxs)("div", { className: "space-y-1.5", children: [(0, jsx_runtime_1.jsx)("div", { className: "text-[11px] font-bold text-slate-500", children: "\u06A9\u0644\u06CC\u062F\u0647\u0627 \u0648 \u062A\u0648\u06A9\u0646\u200C\u0647\u0627\u06CC \u0642\u0627\u0628\u0644 \u0628\u06A9\u0627\u067E (\u0645\u0627\u0633\u06A9\u200C\u0634\u062F\u0647):" }), (0, jsx_runtime_1.jsx)("div", { className: "space-y-1.5", children: summary.keys.map((k) => ((0, jsx_runtime_1.jsxs)("div", { className: "flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs", children: [(0, jsx_runtime_1.jsxs)("div", { className: "min-w-0", children: [(0, jsx_runtime_1.jsx)("span", { className: "font-medium text-slate-800", children: k.label }), k.hint && ((0, jsx_runtime_1.jsx)("code", { dir: "ltr", className: "mr-1.5 text-[11px] text-slate-500", children: k.hint }))] }), (0, jsx_runtime_1.jsx)("span", { className: `badge text-[10px] ${k.configured ? "bg-emerald-100 text-emerald-700" : "bg-slate-200/70 text-slate-600"}`, children: k.configured ? keySourceBadge(k.source) : "خالی" })] }, k.id))) })] })] })] })] })) : ((0, jsx_runtime_1.jsx)("div", { className: "rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800", children: "\u0622\u0645\u0627\u0631 \u0641\u0639\u0644\u06CC \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A\u061B \u0631\u0648\u06CC \u00AB\u0628\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0622\u0645\u0627\u0631\u00BB \u06A9\u0644\u06CC\u06A9 \u06A9\u0646\u06CC\u062F." }))] }), (0, jsx_runtime_1.jsxs)("div", { className: "grid gap-5 lg:grid-cols-2", children: [(0, jsx_runtime_1.jsxs)("div", { className: "card space-y-4 border-emerald-200/80", children: [(0, jsx_runtime_1.jsx)("div", { className: "flex items-start justify-between gap-2", children: (0, jsx_runtime_1.jsxs)("div", { children: [(0, jsx_runtime_1.jsxs)("h3", { className: "flex items-center gap-2 text-base font-extrabold text-slate-900", children: [(0, jsx_runtime_1.jsx)(icons_1.IconShield, { className: "h-5 w-5 text-emerald-600" }), (0, jsx_runtime_1.jsx)("span", { children: "\u06F1. \u062A\u0647\u06CC\u0647 \u0628\u06A9\u0627\u067E \u06A9\u0627\u0645\u0644 \u0648 \u0631\u0645\u0632\u0646\u06AF\u0627\u0631\u06CC\u200C\u0634\u062F\u0647" })] }), (0, jsx_runtime_1.jsxs)("p", { className: "mt-1 text-xs leading-6 text-slate-500", children: ["\u062A\u0645\u0627\u0645 \u06A9\u0644\u06CC\u062F\u0647\u0627\u06CC API\u060C \u0631\u0627\u0632\u0647\u0627\u06CC \u0627\u062A\u0635\u0627\u0644 \u0641\u0631\u0648\u0634\u06AF\u0627\u0647\u060C \u067E\u0631\u0648\u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u060C \u0645\u062D\u0635\u0648\u0644\u0627\u062A\u060C \u062A\u0627\u0631\u06CC\u062E\u0686\u0647 \u0642\u06CC\u0645\u062A\u200C\u0647\u0627 \u0648 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A `.env` \u0628\u0627 \u0631\u0645\u0632 \u0634\u0645\u0627 \u0631\u0645\u0632\u0646\u06AF\u0627\u0631\u06CC \u0648 \u062F\u0631 \u06CC\u06A9 \u0641\u0627\u06CC\u0644 ", (0, jsx_runtime_1.jsx)("code", { dir: "ltr", children: ".cpbak" }), " \u062F\u0627\u0646\u0644\u0648\u062F \u0645\u06CC\u200C\u0634\u0648\u0646\u062F."] })] }) }), exportMsg && ((0, jsx_runtime_1.jsxs)("div", { className: `rounded-xl border px-3 py-2.5 text-xs font-medium ${exportMsg.ok
                                    ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                                    : "border-rose-300 bg-rose-50 text-rose-800"}`, children: [exportMsg.ok ? "✅ " : "❌ ", exportMsg.text] })), (0, jsx_runtime_1.jsxs)("div", { className: "space-y-3", children: [(0, jsx_runtime_1.jsxs)("div", { children: [(0, jsx_runtime_1.jsxs)("div", { className: "flex flex-wrap items-center justify-between gap-2", children: [(0, jsx_runtime_1.jsx)("label", { className: "label", htmlFor: "backup-export-pass", children: "\u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0631\u0645\u0632\u0646\u06AF\u0627\u0631\u06CC \u0628\u06A9\u0627\u067E (\u062D\u062F\u0627\u0642\u0644 \u06F8 \u06A9\u0627\u0631\u0627\u06A9\u062A\u0631)" }), (0, jsx_runtime_1.jsxs)("div", { className: "flex items-center gap-2", children: [(0, jsx_runtime_1.jsx)("button", { type: "button", className: "text-[11px] font-semibold text-indigo-600 hover:text-indigo-800", onClick: () => {
                                                                    const generated = generateStrongPassphrase();
                                                                    setExportPass(generated);
                                                                    setExportPassConfirm(generated);
                                                                    setShowExportPass(true);
                                                                }, children: "\uD83C\uDFB2 \u0633\u0627\u062E\u062A \u0631\u0645\u0632 \u0627\u0645\u0646 \u062A\u0635\u0627\u062F\u0641\u06CC" }), exportPass && ((0, jsx_runtime_1.jsxs)("button", { type: "button", className: "inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-slate-900", onClick: handleCopyPass, children: [(0, jsx_runtime_1.jsx)(icons_1.IconCopy, { className: "h-3 w-3" }), (0, jsx_runtime_1.jsx)("span", { children: "\u06A9\u067E\u06CC" })] }))] })] }), (0, jsx_runtime_1.jsxs)("div", { className: "relative", children: [(0, jsx_runtime_1.jsx)("input", { id: "backup-export-pass", className: "input pl-11 text-xs", dir: "ltr", type: showExportPass ? "text" : "password", autoComplete: "new-password", placeholder: "\u062D\u062F\u0627\u0642\u0644 \u06F8 \u06A9\u0627\u0631\u0627\u06A9\u062A\u0631 \u0642\u0648\u06CC...", value: exportPass, onChange: (e) => setExportPass(e.target.value) }), (0, jsx_runtime_1.jsx)("button", { type: "button", onClick: () => setShowExportPass((s) => !s), "aria-label": showExportPass ? "مخفی کردن رمز" : "نمایش رمز", className: "absolute top-1/2 left-2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700", children: showExportPass ? (0, jsx_runtime_1.jsx)(icons_1.IconEyeOff, { className: "h-4 w-4" }) : (0, jsx_runtime_1.jsx)(icons_1.IconEye, { className: "h-4 w-4" }) })] })] }), (0, jsx_runtime_1.jsxs)("div", { children: [(0, jsx_runtime_1.jsx)("label", { className: "label", htmlFor: "backup-export-pass-confirm", children: "\u062A\u06A9\u0631\u0627\u0631 \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0628\u06A9\u0627\u067E" }), (0, jsx_runtime_1.jsx)("input", { id: "backup-export-pass-confirm", className: "input text-xs", dir: "ltr", type: showExportPass ? "text" : "password", autoComplete: "new-password", placeholder: "\u062A\u06A9\u0631\u0627\u0631 \u0631\u0645\u0632 \u0639\u0628\u0648\u0631...", value: exportPassConfirm, onChange: (e) => setExportPassConfirm(e.target.value) })] }), (0, jsx_runtime_1.jsx)("div", { className: "rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px] leading-5 text-amber-900", children: "\u26A0\uFE0F \u0631\u0645\u0632 \u0628\u06A9\u0627\u067E \u062F\u0631 \u0647\u06CC\u0686 \u06A9\u062C\u0627\u06CC \u0633\u0631\u0648\u0631 \u0630\u062E\u06CC\u0631\u0647 \u0646\u0645\u06CC\u200C\u0634\u0648\u062F\u061B \u0627\u06AF\u0631 \u0641\u0631\u0627\u0645\u0648\u0634 \u0634\u0648\u062F\u060C \u0641\u0627\u06CC\u0644 \u0628\u06A9\u0627\u067E \u062D\u062A\u06CC \u062A\u0648\u0633\u0637 \u0645\u062F\u06CC\u0631 \u0633\u0631\u0648\u0631 \u0647\u0645 \u0628\u0627\u0632 \u0646\u0645\u06CC\u200C\u0634\u0648\u062F." })] }), (0, jsx_runtime_1.jsxs)("div", { className: "space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3", children: [(0, jsx_runtime_1.jsx)("div", { className: "text-xs font-bold text-slate-700", children: "\u062F\u0627\u0645\u0646\u0647 \u0628\u06A9\u0627\u067E\u200C\u06AF\u06CC\u0631\u06CC:" }), (0, jsx_runtime_1.jsx)(ui_1.Switch, { checked: includeHistory, onChange: setIncludeHistory, label: "\u062A\u0627\u0631\u06CC\u062E\u0686\u0647 \u06A9\u0627\u0645\u0644 \u0627\u062C\u0631\u0627\u0647\u0627\u060C \u062A\u0635\u0645\u06CC\u0645\u200C\u0647\u0627\u060C \u067E\u06CC\u0634\u0646\u0647\u0627\u062F\u0647\u0627\u06CC \u0631\u0642\u0628\u0627 \u0648 \u0644\u0627\u06AF \u0641\u0639\u0627\u0644\u06CC\u062A", description: "\u0628\u0631\u0627\u06CC \u0628\u0627\u0632\u06AF\u0634\u062A \u0628\u0647 \u062D\u0627\u0644\u062A \u062F\u0642\u06CC\u0642\u0627\u064B \u06CC\u06A9\u0633\u0627\u0646 \u0628\u062F\u0648\u0646 \u062A\u063A\u06CC\u06CC\u0631 \u062A\u0648\u0635\u06CC\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F \u0631\u0648\u0634\u0646 \u0628\u0627\u0634\u062F." }), (0, jsx_runtime_1.jsx)(ui_1.Switch, { checked: includeCatalogCache, onChange: setIncludeCatalogCache, label: "\u06A9\u0634 \u06A9\u0627\u062A\u0627\u0644\u0648\u06AF \u062A\u0631\u0628 \u0648 \u06AF\u0631\u0627\u0641 \u0627\u0631\u062A\u0628\u0627\u0637 \u06A9\u0627\u0631\u062A\u200C\u0647\u0627" }), (0, jsx_runtime_1.jsx)(ui_1.Switch, { checked: includeEnvSecrets, onChange: setIncludeEnvSecrets, label: "\u06A9\u0644\u06CC\u062F\u0647\u0627\u06CC API \u0648 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0633\u0631\u0648\u06CC\u0633\u200C\u0647\u0627 \u062F\u0631 .env / Runtime", description: "\u0634\u0627\u0645\u0644 \u06A9\u0644\u06CC\u062F\u0647\u0627\u06CC AI\u060C SubQ\u060C \u0631\u0644\u0647 \u062A\u0631\u0628\u060C \u0641\u0631\u0648\u0634\u06AF\u0627\u0647 \u0648 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC." }), (0, jsx_runtime_1.jsx)(ui_1.Switch, { checked: includeAuthSecrets, onChange: setIncludeAuthSecrets, label: "\u0631\u0645\u0632 \u0648\u0631\u0648\u062F \u067E\u0646\u0644 \u0648 \u06A9\u0644\u06CC\u062F\u0647\u0627\u06CC \u0627\u0645\u0646\u06CC\u062A\u06CC (ADMIN_PASSWORD, SESSION_SECRET, CRON_SECRET)" })] }), (0, jsx_runtime_1.jsxs)("button", { type: "button", className: "btn-success w-full", disabled: exportPending, onClick: handleExport, children: [exportPending ? (0, jsx_runtime_1.jsx)(icons_1.IconSpinner, { className: "h-4 w-4" }) : (0, jsx_runtime_1.jsx)(icons_1.IconDownload, { className: "h-4 w-4" }), (0, jsx_runtime_1.jsx)("span", { children: exportPending ? "در حال رمزنگاری و آماده‌سازی..." : "تهیه و دانلود فایل بکاپ امن (.cpbak)" })] })] }), (0, jsx_runtime_1.jsxs)("div", { className: "card space-y-4 border-indigo-200/80", children: [(0, jsx_runtime_1.jsxs)("div", { children: [(0, jsx_runtime_1.jsxs)("h3", { className: "flex items-center gap-2 text-base font-extrabold text-slate-900", children: [(0, jsx_runtime_1.jsx)(icons_1.IconUpload, { className: "h-5 w-5 text-indigo-600" }), (0, jsx_runtime_1.jsx)("span", { children: "\u06F2. \u0628\u0631\u0631\u0633\u06CC \u0648 \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u0628\u06A9\u0627\u067E \u062F\u0631 \u0641\u0631\u0627\u0646\u062A \u067E\u0646\u0644" })] }), (0, jsx_runtime_1.jsx)("p", { className: "mt-1 text-xs leading-6 text-slate-500", children: "\u0641\u0627\u06CC\u0644 \u0628\u06A9\u0627\u067E \u0631\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u0648 \u0631\u0645\u0632 \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F\u061B \u0627\u0628\u062A\u062F\u0627 \u0645\u062D\u062A\u0648\u0627\u06CC \u0641\u0627\u06CC\u0644 \u0631\u0645\u0632\u06AF\u0634\u0627\u06CC\u06CC \u0648 \u06A9\u0646\u062A\u0631\u0644 \u06CC\u06A9\u067E\u0627\u0631\u0686\u06AF\u06CC \u0645\u06CC\u200C\u0634\u0648\u062F \u0648 \u0633\u067E\u0633 \u0628\u0627 \u062A\u0627\u06CC\u06CC\u062F \u0634\u0645\u0627\u060C \u06A9\u0644 \u0633\u06CC\u0633\u062A\u0645 \u062F\u0642\u06CC\u0642\u0627\u064B \u0628\u0647 \u0647\u0645\u0627\u0646 \u0648\u0636\u0639\u06CC\u062A \u0628\u0631\u0645\u06CC\u200C\u06AF\u0631\u062F\u062F." })] }), restoreMsg && ((0, jsx_runtime_1.jsxs)("div", { className: `rounded-xl border px-3 py-2.5 text-xs font-medium ${restoreMsg.ok
                                    ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                                    : "border-rose-300 bg-rose-50 text-rose-800"}`, children: [restoreMsg.ok ? "✅ " : "❌ ", restoreMsg.text] })), (0, jsx_runtime_1.jsxs)("label", { onDragOver: (e) => {
                                    e.preventDefault();
                                    setDragActive(true);
                                }, onDragLeave: () => setDragActive(false), onDrop: (e) => {
                                    e.preventDefault();
                                    setDragActive(false);
                                    const f = e.dataTransfer.files?.[0] ?? null;
                                    if (f)
                                        handleSelectFile(f);
                                }, className: `flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed p-5 text-center transition ${dragActive
                                    ? "border-indigo-500 bg-indigo-50/80"
                                    : selectedFile
                                        ? "border-emerald-300 bg-emerald-50/40"
                                        : "border-slate-300 bg-slate-50/60 hover:border-indigo-400 hover:bg-indigo-50/30"}`, children: [(0, jsx_runtime_1.jsx)("input", { type: "file", accept: ".cpbak,.json,application/json,application/octet-stream", className: "sr-only", onChange: (e) => handleSelectFile(e.target.files?.[0] ?? null) }), (0, jsx_runtime_1.jsx)(icons_1.IconUpload, { className: `h-6 w-6 ${selectedFile ? "text-emerald-600" : "text-slate-400"}` }), selectedFile ? ((0, jsx_runtime_1.jsxs)("div", { className: "space-y-0.5", children: [(0, jsx_runtime_1.jsx)("div", { className: "text-xs font-bold text-slate-900", dir: "ltr", children: selectedFile.name }), (0, jsx_runtime_1.jsxs)("div", { className: "text-[11px] text-slate-500", children: ["\u062D\u062C\u0645: ", formatBytes(selectedFile.size), " \u00B7 \u0628\u0631\u0627\u06CC \u062A\u0639\u0648\u06CC\u0636 \u0641\u0627\u06CC\u0644 \u06A9\u0644\u06CC\u06A9 \u06A9\u0646\u06CC\u062F"] })] })) : ((0, jsx_runtime_1.jsxs)("div", { className: "space-y-0.5", children: [(0, jsx_runtime_1.jsx)("div", { className: "text-xs font-bold text-slate-700", children: "\u0641\u0627\u06CC\u0644 \u0628\u06A9\u0627\u067E (.cpbak) \u0631\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u06CC\u0627 \u0627\u06CC\u0646\u062C\u0627 \u0631\u0647\u0627 \u06A9\u0646\u06CC\u062F" }), (0, jsx_runtime_1.jsx)("div", { className: "text-[11px] text-slate-400", children: "\u0631\u0645\u0632\u06AF\u0634\u0627\u06CC\u06CC \u0648 \u0627\u0639\u062A\u0628\u0627\u0631\u0633\u0646\u062C\u06CC \u0633\u0645\u062A \u0633\u0631\u0648\u0631 \u0627\u0646\u062C\u0627\u0645 \u0645\u06CC\u200C\u0634\u0648\u062F" })] }))] }), (0, jsx_runtime_1.jsxs)("div", { children: [(0, jsx_runtime_1.jsx)("label", { className: "label", htmlFor: "backup-restore-pass", children: "\u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0641\u0627\u06CC\u0644 \u0628\u06A9\u0627\u067E" }), (0, jsx_runtime_1.jsxs)("div", { className: "relative", children: [(0, jsx_runtime_1.jsx)("input", { id: "backup-restore-pass", className: "input pl-11 text-xs", dir: "ltr", type: showRestorePass ? "text" : "password", autoComplete: "off", placeholder: "\u0631\u0645\u0632 \u0632\u0645\u0627\u0646 \u062A\u0647\u06CC\u0647 \u0628\u06A9\u0627\u067E \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F...", value: restorePass, onChange: (e) => {
                                                    setRestorePass(e.target.value);
                                                    setInspectReport(null);
                                                    setRestoreResult(null);
                                                } }), (0, jsx_runtime_1.jsx)("button", { type: "button", onClick: () => setShowRestorePass((s) => !s), "aria-label": showRestorePass ? "مخفی کردن رمز" : "نمایش رمز", className: "absolute top-1/2 left-2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700", children: showRestorePass ? (0, jsx_runtime_1.jsx)(icons_1.IconEyeOff, { className: "h-4 w-4" }) : (0, jsx_runtime_1.jsx)(icons_1.IconEye, { className: "h-4 w-4" }) })] })] }), (0, jsx_runtime_1.jsxs)("button", { type: "button", className: "btn-secondary w-full", disabled: inspectPending || restorePending || !selectedFile || !restorePass, onClick: handleInspect, children: [inspectPending && (0, jsx_runtime_1.jsx)(icons_1.IconSpinner, { className: "h-4 w-4" }), (0, jsx_runtime_1.jsx)("span", { children: "\uD83D\uDD0D \u0628\u0631\u0631\u0633\u06CC \u0648 \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u0645\u062D\u062A\u0648\u0627\u06CC \u0628\u06A9\u0627\u067E (\u0628\u062F\u0648\u0646 \u062A\u063A\u06CC\u06CC\u0631 \u062F\u0631 \u0633\u06CC\u0633\u062A\u0645)" })] }), inspectReport && ((0, jsx_runtime_1.jsxs)("div", { className: "space-y-3 rounded-2xl border border-indigo-200 bg-indigo-50/30 p-3.5", children: [(0, jsx_runtime_1.jsxs)("div", { className: "flex flex-wrap items-center justify-between gap-2", children: [(0, jsx_runtime_1.jsxs)("div", { className: "flex items-center gap-1.5 text-xs font-extrabold text-slate-900", children: [(0, jsx_runtime_1.jsx)(icons_1.IconCheckCircle, { className: "h-4 w-4 text-emerald-600" }), (0, jsx_runtime_1.jsx)("span", { children: "\u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u0641\u0627\u06CC\u0644 \u0628\u06A9\u0627\u067E \u062A\u0627\u06CC\u06CC\u062F\u0634\u062F\u0647" })] }), (0, jsx_runtime_1.jsxs)("div", { className: "flex flex-wrap gap-1.5 text-[11px]", children: [(0, jsx_runtime_1.jsx)("span", { className: "badge bg-emerald-100 text-emerald-800", children: "AES-256-GCM + SHA-256 \u2713" }), (0, jsx_runtime_1.jsx)("span", { className: `badge ${inspectReport.schemaCompatible
                                                            ? "bg-emerald-100 text-emerald-800"
                                                            : "bg-rose-100 text-rose-800"}`, children: inspectReport.schemaCompatible ? "اسکیما سازگار ✓" : "ناسازگاری اسکیما ✕" })] })] }), (0, jsx_runtime_1.jsxs)("div", { className: "grid grid-cols-1 gap-1.5 rounded-xl bg-white p-2.5 text-xs text-slate-600 sm:grid-cols-2", children: [(0, jsx_runtime_1.jsxs)("div", { children: ["\u062A\u0627\u0631\u06CC\u062E \u0628\u06A9\u0627\u067E: ", (0, jsx_runtime_1.jsx)("b", { children: formatDateFa(inspectReport.createdAt) })] }), (0, jsx_runtime_1.jsxs)("div", { children: ["\u0646\u0633\u062E\u0647 \u0628\u06A9\u0627\u067E / \u0641\u0639\u0644\u06CC:", " ", (0, jsx_runtime_1.jsxs)("b", { dir: "ltr", children: ["v", inspectReport.appVersion, " / v", inspectReport.currentAppVersion] })] }), (0, jsx_runtime_1.jsxs)("div", { className: "sm:col-span-2 truncate", dir: "ltr", children: ["ID: ", (0, jsx_runtime_1.jsx)("code", { children: inspectReport.backupId })] })] }), inspectReport.schemaErrors.length > 0 && ((0, jsx_runtime_1.jsxs)("div", { className: "space-y-1 rounded-xl border border-rose-300 bg-rose-50 p-2.5 text-xs text-rose-800", children: [(0, jsx_runtime_1.jsx)("div", { className: "font-bold", children: "\u062E\u0637\u0627\u0647\u0627\u06CC \u0633\u0627\u0632\u06AF\u0627\u0631\u06CC \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633:" }), (0, jsx_runtime_1.jsx)("ul", { className: "list-disc space-y-0.5 pr-4", children: inspectReport.schemaErrors.map((e, idx) => ((0, jsx_runtime_1.jsx)("li", { children: e }, idx))) })] })), inspectReport.warnings.length > 0 && ((0, jsx_runtime_1.jsxs)("div", { className: "space-y-1 rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-900", children: [(0, jsx_runtime_1.jsx)("div", { className: "font-bold", children: "\u0647\u0634\u062F\u0627\u0631\u0647\u0627:" }), (0, jsx_runtime_1.jsx)("ul", { className: "list-disc space-y-0.5 pr-4", children: inspectReport.warnings.map((w, idx) => ((0, jsx_runtime_1.jsx)("li", { children: w }, idx))) })] })), (0, jsx_runtime_1.jsx)("div", { className: "table-scroll max-h-60 overflow-y-auto", children: (0, jsx_runtime_1.jsxs)("table", { className: "data text-xs", children: [(0, jsx_runtime_1.jsx)("thead", { children: (0, jsx_runtime_1.jsxs)("tr", { children: [(0, jsx_runtime_1.jsx)("th", { children: "\u0628\u062E\u0634 / \u062C\u062F\u0648\u0644" }), (0, jsx_runtime_1.jsx)("th", { children: "\u062F\u0631 \u0628\u06A9\u0627\u067E" }), (0, jsx_runtime_1.jsx)("th", { children: "\u0648\u0636\u0639\u06CC\u062A \u0641\u0639\u0644\u06CC" })] }) }), (0, jsx_runtime_1.jsx)("tbody", { children: inspectReport.tableComparison.map((row) => ((0, jsx_runtime_1.jsxs)("tr", { children: [(0, jsx_runtime_1.jsx)("td", { className: "font-medium text-slate-800", children: row.label }), (0, jsx_runtime_1.jsx)("td", { className: "num font-bold text-indigo-700", children: row.backupCount.toLocaleString("fa-IR") }), (0, jsx_runtime_1.jsx)("td", { className: "num text-slate-500", children: row.currentCount.toLocaleString("fa-IR") })] }, row.table))) })] }) }), (0, jsx_runtime_1.jsxs)("div", { className: "space-y-1.5 rounded-xl bg-white p-2.5", children: [(0, jsx_runtime_1.jsx)("div", { className: "text-[11px] font-bold text-slate-600", children: "\u06A9\u0644\u06CC\u062F\u0647\u0627\u06CC API \u0648 \u0631\u0627\u0632\u0647\u0627\u06CC \u0645\u0648\u062C\u0648\u062F \u062F\u0631 \u0627\u06CC\u0646 \u0628\u06A9\u0627\u067E (\u0645\u0627\u0633\u06A9\u200C\u0634\u062F\u0647):" }), (0, jsx_runtime_1.jsxs)("div", { className: "flex flex-wrap gap-1.5", children: [inspectReport.keysInBackup
                                                        .filter((k) => k.configured)
                                                        .map((k) => ((0, jsx_runtime_1.jsxs)("span", { className: "badge bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px]", children: [(0, jsx_runtime_1.jsx)("span", { children: k.label }), k.hint && ((0, jsx_runtime_1.jsxs)("code", { dir: "ltr", className: "text-[10px] opacity-80", children: ["(", k.hint, ")"] }))] }, k.id))), inspectReport.keysInBackup.every((k) => !k.configured) && ((0, jsx_runtime_1.jsx)("span", { className: "text-xs text-slate-400", children: "\u0647\u06CC\u0686 \u06A9\u0644\u06CC\u062F API \u0641\u0639\u0627\u0644\u06CC \u062F\u0631 \u0627\u06CC\u0646 \u0628\u06A9\u0627\u067E \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0628\u0648\u062F." }))] })] }), (0, jsx_runtime_1.jsxs)("div", { className: "space-y-2 rounded-xl border border-slate-200 bg-white p-3", children: [(0, jsx_runtime_1.jsx)("div", { className: "text-xs font-bold text-slate-700", children: "\u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0627\u0639\u0645\u0627\u0644 \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC:" }), (0, jsx_runtime_1.jsx)(ui_1.Switch, { checked: restoreApiAndRuntimeEnv, onChange: setRestoreApiAndRuntimeEnv, label: "\u0628\u0627\u0632\u06AF\u0631\u062F\u0627\u0646\u06CC \u06A9\u0644\u06CC\u062F\u0647\u0627\u06CC API \u0648 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0633\u0631\u0648\u06CC\u0633\u200C\u0647\u0627 \u062F\u0631 .env \u0648 \u062D\u0627\u0641\u0638\u0647 \u0633\u0631\u0648\u0631", description: "\u062A\u0648\u06A9\u0646\u200C\u0647\u0627\u06CC \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC\u060C SubQ\u060C \u0631\u0644\u0647 \u062A\u0631\u0628\u060C \u0641\u0631\u0648\u0634\u06AF\u0627\u0647 \u0648 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0627\u062C\u0631\u0627 \u0631\u0627 \u0628\u0644\u0627\u0641\u0627\u0635\u0644\u0647 \u0627\u0639\u0645\u0627\u0644 \u0645\u06CC\u200C\u06A9\u0646\u062F." }), (0, jsx_runtime_1.jsx)(ui_1.Switch, { checked: materializeEnvKeysFallback, onChange: setMaterializeEnvKeysFallback, label: "\u0630\u062E\u06CC\u0631\u0647 \u062C\u0627\u06CC\u06AF\u0632\u06CC\u0646 \u06A9\u0644\u06CC\u062F\u0647\u0627\u06CC .env \u062F\u0631 \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633 \u062F\u0631 \u0635\u0648\u0631\u062A \u063A\u06CC\u0631\u0642\u0627\u0628\u0644\u200C\u0646\u0648\u0634\u062A\u0646 \u0628\u0648\u062F\u0646 \u0641\u0627\u06CC\u0644 .env" }), (0, jsx_runtime_1.jsx)(ui_1.Switch, { checked: restoreAuthAndSecurityEnv, onChange: setRestoreAuthAndSecurityEnv, label: "\u0628\u0627\u0632\u06AF\u0631\u062F\u0627\u0646\u06CC \u0631\u0645\u0632 \u0648\u0631\u0648\u062F \u067E\u0646\u0644 \u0648 \u06A9\u0644\u06CC\u062F\u0647\u0627\u06CC \u0627\u0645\u0646\u06CC\u062A\u06CC (ADMIN_PASSWORD, SESSION_SECRET, CRON_SECRET)", description: "\u062F\u0631 \u0635\u0648\u0631\u062A \u0631\u0648\u0634\u0646 \u0628\u0648\u062F\u0646\u060C \u0646\u0634\u0633\u062A \u0641\u0639\u0644\u06CC \u0634\u0645\u0627 \u0628\u0647\u200C\u0635\u0648\u0631\u062A \u062E\u0648\u062F\u06A9\u0627\u0631 \u0628\u0627 \u06A9\u0644\u06CC\u062F \u062C\u062F\u06CC\u062F \u062A\u0645\u062F\u06CC\u062F \u0645\u06CC\u200C\u0634\u0648\u062F \u062A\u0627 \u0627\u0632 \u067E\u0646\u0644 \u062E\u0627\u0631\u062C \u0646\u0634\u0648\u06CC\u062F." }), inspectReport.activeRunInProgress && ((0, jsx_runtime_1.jsx)(ui_1.Switch, { checked: forceDuringActiveRun, onChange: setForceDuringActiveRun, label: "\u0627\u062C\u0628\u0627\u0631 \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u0628\u0627 \u0648\u062C\u0648\u062F \u0627\u062C\u0631\u0627\u06CC \u0642\u06CC\u0645\u062A\u200C\u06AF\u0630\u0627\u0631\u06CC \u0641\u0639\u0627\u0644 \u062F\u0631 \u067E\u0633\u200C\u0632\u0645\u06CC\u0646\u0647" }))] }), (0, jsx_runtime_1.jsxs)("button", { type: "button", className: "btn-primary w-full", disabled: restorePending ||
                                            !inspectReport.schemaCompatible ||
                                            (inspectReport.activeRunInProgress && !forceDuringActiveRun), onClick: () => setConfirmOpen(true), children: [restorePending && (0, jsx_runtime_1.jsx)(icons_1.IconSpinner, { className: "h-4 w-4" }), (0, jsx_runtime_1.jsx)("span", { children: "\u267B\uFE0F \u0627\u0639\u0645\u0627\u0644 \u0648 \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u06A9\u0627\u0645\u0644 \u0628\u06A9\u0627\u067E (\u062C\u0627\u06CC\u06AF\u0632\u06CC\u0646\u06CC \u062F\u0642\u06CC\u0642 \u06A9\u0644 \u0633\u06CC\u0633\u062A\u0645)" })] })] })), restoreResult && ((0, jsx_runtime_1.jsxs)("div", { className: "space-y-2 rounded-2xl border border-emerald-300 bg-emerald-50/70 p-3.5 text-xs text-emerald-950", children: [(0, jsx_runtime_1.jsx)("div", { className: "font-extrabold", children: "\u2705 \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u06A9\u0627\u0645\u0644 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0627\u0646\u062C\u0627\u0645 \u0634\u062F" }), (0, jsx_runtime_1.jsxs)("div", { children: ["\u0632\u0645\u0627\u0646 \u0627\u0639\u0645\u0627\u0644: ", (0, jsx_runtime_1.jsx)("b", { children: formatDateFa(restoreResult.restoredAt) }), " \u00B7 \u0634\u0646\u0627\u0633\u0647 \u0628\u06A9\u0627\u067E:", " ", (0, jsx_runtime_1.jsx)("code", { dir: "ltr", children: restoreResult.backupId })] }), (0, jsx_runtime_1.jsxs)("div", { className: "flex flex-wrap gap-1.5", children: [(0, jsx_runtime_1.jsxs)("span", { className: "badge bg-white text-emerald-800 border border-emerald-200 num", children: ["\u0645\u062D\u0635\u0648\u0644\u0627\u062A: ", restoreResult.restoredCounts.products.toLocaleString("fa-IR")] }), (0, jsx_runtime_1.jsxs)("span", { className: "badge bg-white text-emerald-800 border border-emerald-200 num", children: ["\u062A\u0635\u0645\u06CC\u0645\u200C\u0647\u0627: ", restoreResult.restoredCounts.price_decisions.toLocaleString("fa-IR")] }), (0, jsx_runtime_1.jsxs)("span", { className: "badge bg-white text-emerald-800 border border-emerald-200 num", children: ["\u067E\u0631\u0648\u0641\u0627\u06CC\u0644\u200C\u0647\u0627: ", restoreResult.restoredCounts.pricing_profiles.toLocaleString("fa-IR")] }), (0, jsx_runtime_1.jsxs)("span", { className: "badge bg-white text-emerald-800 border border-emerald-200 num", children: ["\u0633\u06A9\u0627\u0646\u0633\u200C\u0647\u0627: ", restoreResult.restoredSequences.length.toLocaleString("fa-IR")] }), (0, jsx_runtime_1.jsxs)("span", { className: "badge bg-white text-emerald-800 border border-emerald-200", children: ["\u0641\u0631\u0648\u0634\u06AF\u0627\u0647/\u0631\u0644\u0647 MCP: ", restoreResult.mcpSynced ? "همگام شد" : "آفلاین/بدون نیاز"] }), (0, jsx_runtime_1.jsxs)("span", { className: "badge bg-white text-emerald-800 border border-emerald-200", children: ["\u0641\u0627\u06CC\u0644 .env:", " ", restoreResult.envResult.envFileWritten
                                                        ? "بروزرسانی شد"
                                                        : restoreResult.envResult.appliedRuntimeKeys.length > 0
                                                            ? "اعمال در حافظه"
                                                            : "بدون تغییر"] })] }), restoreResult.envResult.materializedKeysToDb.length > 0 && ((0, jsx_runtime_1.jsxs)("div", { children: ["\u06A9\u0644\u06CC\u062F\u0647\u0627\u06CC \u0645\u0646\u062A\u0642\u0644\u200C\u0634\u062F\u0647 \u0628\u0647 \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633:", " ", (0, jsx_runtime_1.jsx)("code", { dir: "ltr", children: restoreResult.envResult.materializedKeysToDb.join(", ") })] })), restoreResult.warnings.length > 0 && ((0, jsx_runtime_1.jsx)("ul", { className: "list-disc space-y-0.5 pr-4 text-[11px] text-amber-900", children: restoreResult.warnings.map((w, i) => ((0, jsx_runtime_1.jsx)("li", { children: w }, i))) }))] }))] })] }), (0, jsx_runtime_1.jsx)(ui_1.ConfirmDialog, { open: confirmOpen, title: "\u062A\u0627\u06CC\u06CC\u062F \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u06A9\u0627\u0645\u0644 \u0633\u06CC\u0633\u062A\u0645 \u0627\u0632 \u0628\u06A9\u0627\u067E", description: `تمامی داده‌های فعلی (۱۲ جدول دیتابیس، سکانس‌ها، محصولات، قیمت‌ها، پروفایل‌ها، کمپین‌ها، کانکتورها و کلیدهای API) در یک تراکنش اتمی با اسنپ‌شات تاریخ ${formatDateFa(inspectReport?.createdAt)} جایگزین می‌شوند. در صورت بروز هرگونه خطا، تمام تغییرات برگردانده می‌شوند. آیا مطمئن هستید؟`, confirmLabel: "\u0628\u0644\u0647\u060C \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u06A9\u0627\u0645\u0644 \u0627\u0646\u062C\u0627\u0645 \u0634\u0648\u062F", cancelLabel: "\u0627\u0646\u0635\u0631\u0627\u0641", tone: "primary", busy: restorePending, onConfirm: handleRestore, onCancel: () => setConfirmOpen(false) })] }));
}
