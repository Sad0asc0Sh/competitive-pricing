"use client";
"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AppShell = AppShell;
const jsx_runtime_1 = require("react/jsx-runtime");
const link_1 = __importDefault(require("next/link"));
const navigation_1 = require("next/navigation");
const react_1 = require("react");
const format_1 = require("../lib/format");
const icons_1 = require("./icons");
const ui_1 = require("./ui");
const NAV = [
    { href: "/", label: "داشبورد", short: "داشبورد", keywords: "خانه نمای کلی", Icon: icons_1.IconDashboard },
    { href: "/products", label: "محصولات", short: "محصولات", keywords: "کالا کارت استعلام افزودن", Icon: icons_1.IconProducts },
    { href: "/review", label: "بررسی قیمت‌ها", short: "بررسی قیمت", keywords: "تأیید بازبینی قیمت گذاری صف", Icon: icons_1.IconReview },
    { href: "/campaigns", label: "کمپین‌های تخفیف", short: "کمپین‌ها", keywords: "پیشنهاد ویژه", Icon: icons_1.IconCampaigns },
    { href: "/runs", label: "تاریخچه استعلام‌ها", short: "تاریخچه", keywords: "اجرا گزارش", Icon: icons_1.IconRuns },
    { href: "/simulate", label: "شبیه‌ساز قیمت", short: "شبیه‌ساز", keywords: "آزمایش", Icon: icons_1.IconSimulate },
    { href: "/settings", label: "تنظیمات", short: "تنظیمات", keywords: "پروفایل اتصال فروشگاه رله ترب زمان بندی بکاپ پشتیبان هوش مصنوعی", Icon: icons_1.IconSettings },
    { href: "/docs", label: "مستندات", short: "مستندات", keywords: "منطق سیستم راهنما", Icon: icons_1.IconDocs },
];
const primary = NAV.slice(0, 4);
const more = NAV.slice(4);
const active = (path, href) => path === href || path.startsWith(href + "/");
function DesktopNav({ path, logout }) {
    const [open, setOpen] = (0, react_1.useState)(false);
    const rail = (0, react_1.useRef)(null);
    const toggle = (0, react_1.useRef)(null);
    (0, react_1.useEffect)(() => {
        if (!open)
            return;
        const outside = (e) => {
            if (!rail.current?.contains(e.target))
                setOpen(false);
        };
        const escape = (e) => {
            if (e.key !== "Escape")
                return;
            if (rail.current?.contains(document.activeElement))
                toggle.current?.focus();
            setOpen(false);
        };
        document.addEventListener("pointerdown", outside);
        document.addEventListener("keydown", escape);
        return () => {
            document.removeEventListener("pointerdown", outside);
            document.removeEventListener("keydown", escape);
        };
    }, [open]);
    return ((0, jsx_runtime_1.jsxs)("aside", { ref: rail, "data-open": open, className: "panel-rail fixed inset-y-0 right-0 z-50 hidden flex-col overflow-hidden lg:flex", onPointerEnter: (e) => { if (e.pointerType === "mouse")
            setOpen(true); }, onPointerLeave: (e) => { if (e.pointerType === "mouse")
            setOpen(false); }, onFocus: (e) => { if (e.target.matches(":focus-visible"))
            setOpen(true); }, onBlur: (e) => { if (!e.currentTarget.contains(e.relatedTarget))
            setOpen(false); }, children: [(0, jsx_runtime_1.jsxs)("div", { className: "flex h-16 shrink-0 items-center border-b border-white/10 px-3.5", children: [(0, jsx_runtime_1.jsx)("button", { ref: toggle, type: "button", "aria-controls": "desktop-nav", "aria-expanded": open, "aria-label": open ? "جمع کردن منو" : "باز کردن منو", className: "grid size-12 shrink-0 place-items-center rounded-xl text-white hover:bg-white/10", onClick: () => setOpen(!open), children: (0, jsx_runtime_1.jsx)(icons_1.IconMenu, { className: "size-6" }) }), (0, jsx_runtime_1.jsx)("span", { className: "rail-label mr-2 text-sm font-bold text-white", children: "\u0645\u0646\u0648\u06CC \u0627\u0635\u0644\u06CC" })] }), (0, jsx_runtime_1.jsx)("nav", { id: "desktop-nav", "aria-label": "\u0646\u0627\u0648\u0628\u0631\u06CC \u0627\u0635\u0644\u06CC", className: "no-scrollbar flex-1 space-y-2 overflow-y-auto overflow-x-hidden px-3.5 py-5", children: NAV.map(({ href, label, Icon }) => ((0, jsx_runtime_1.jsxs)(link_1.default, { href: href, "aria-label": label, "aria-current": active(path, href) ? "page" : undefined, className: `rail-link ${href === "/simulate" ? "mt-7" : ""}`, onClick: () => setOpen(false), children: [(0, jsx_runtime_1.jsx)(Icon, {}), (0, jsx_runtime_1.jsx)("span", { className: "rail-label", children: label })] }, href))) }), logout] }));
}
function subscribeDate(update) {
    const timer = window.setInterval(update, 60_000);
    return () => window.clearInterval(timer);
}
const dateFormat = new Intl.DateTimeFormat("fa-IR", {
    timeZone: "Asia/Tehran", weekday: "long", day: "numeric", month: "long", year: "numeric",
});
function PanelHeader({ onSearch }) {
    const date = (0, react_1.useSyncExternalStore)(subscribeDate, () => dateFormat.format(new Date()), () => "");
    return ((0, jsx_runtime_1.jsx)("header", { className: "safe-top sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur-lg", children: (0, jsx_runtime_1.jsxs)("div", { className: "mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-5 px-4 sm:px-6 lg:h-16 lg:px-9", children: [(0, jsx_runtime_1.jsxs)(link_1.default, { href: "/", className: "flex items-center gap-2.5 font-black text-slate-900 sm:text-lg", children: [(0, jsx_runtime_1.jsx)(icons_1.BrandMark, {}), "\u0642\u06CC\u0645\u062A\u200C\u06AF\u0630\u0627\u0631 \u0647\u0648\u0634\u0645\u0646\u062F"] }), (0, jsx_runtime_1.jsxs)("div", { className: "flex items-center gap-6", children: [(0, jsx_runtime_1.jsxs)("span", { className: "hidden items-center gap-2 text-xs text-slate-600 md:flex", children: [(0, jsx_runtime_1.jsx)(icons_1.IconCalendar, { className: "size-4" }), date] }), (0, jsx_runtime_1.jsxs)("button", { type: "button", "aria-label": "\u062C\u0633\u062A\u062C\u0648 \u062F\u0631 \u0628\u062E\u0634\u200C\u0647\u0627", "aria-keyshortcuts": "Control+k Meta+k", onClick: onSearch, className: "flex h-11 items-center gap-2 rounded-xl px-3 text-slate-600 transition hover:bg-slate-100 sm:h-10 sm:w-64 sm:border sm:border-slate-200 sm:bg-slate-50 sm:text-xs", children: [(0, jsx_runtime_1.jsx)(icons_1.IconSearch, { className: "size-5 sm:size-4" }), (0, jsx_runtime_1.jsx)("span", { className: "hidden sm:block", children: "\u062C\u0633\u062A\u062C\u0648 \u062F\u0631 \u0628\u062E\u0634\u200C\u0647\u0627" }), (0, jsx_runtime_1.jsx)("kbd", { dir: "ltr", className: "mr-auto hidden rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] sm:block", children: "Ctrl K" })] })] })] }) }));
}
function subscribeNotice(update) {
    window.addEventListener("storage", update);
    return () => window.removeEventListener("storage", update);
}
function DevNotice() {
    const [dismissed, setDismissed] = (0, react_1.useState)(false);
    const stored = (0, react_1.useSyncExternalStore)(subscribeNotice, () => {
        try {
            return sessionStorage.getItem("cp-dev-banner-dismissed") === "1";
        }
        catch {
            return false;
        }
    }, () => false);
    if (dismissed || stored)
        return null;
    return ((0, jsx_runtime_1.jsxs)("div", { className: "flex items-center justify-center gap-2 bg-amber-50 px-3 py-1 text-xs text-amber-950", children: [(0, jsx_runtime_1.jsx)(icons_1.IconShield, { className: "size-4 shrink-0" }), (0, jsx_runtime_1.jsxs)("details", { children: [(0, jsx_runtime_1.jsx)("summary", { children: "\u062D\u0627\u0644\u062A \u062A\u0648\u0633\u0639\u0647 \u0641\u0639\u0627\u0644 \u0627\u0633\u062A \u0648 \u067E\u0646\u0644 \u0628\u062F\u0648\u0646 \u0631\u0645\u0632 \u0628\u0627\u0632 \u0645\u06CC\u200C\u0634\u0648\u062F." }), "\u0628\u0631\u0627\u06CC \u0641\u0639\u0627\u0644\u200C\u0633\u0627\u0632\u06CC \u0648\u0631\u0648\u062F\u060C ", (0, jsx_runtime_1.jsx)("code", { dir: "ltr", children: "ADMIN_PASSWORD" }), " \u0648 ", (0, jsx_runtime_1.jsx)("code", { dir: "ltr", children: "SESSION_SECRET" }), " \u0631\u0627 \u062F\u0631 \u0641\u0627\u06CC\u0644 ", (0, jsx_runtime_1.jsx)("code", { dir: "ltr", children: ".env" }), " \u062A\u0646\u0638\u06CC\u0645 \u06A9\u0646\u06CC\u062F."] }), (0, jsx_runtime_1.jsx)("button", { type: "button", "aria-label": "\u0628\u0633\u062A\u0646 \u0647\u0634\u062F\u0627\u0631 \u062D\u0627\u0644\u062A \u062A\u0648\u0633\u0639\u0647", className: "p-2", onClick: () => {
                    setDismissed(true);
                    try {
                        sessionStorage.setItem("cp-dev-banner-dismissed", "1");
                    }
                    catch { /* Session only. */ }
                }, children: (0, jsx_runtime_1.jsx)(icons_1.IconClose, { className: "size-4" }) })] }));
}
function AppShell({ children, authEnabled }) {
    const path = (0, navigation_1.usePathname)() ?? "/";
    const router = (0, navigation_1.useRouter)();
    const [panel, setPanel] = (0, react_1.useState)(null);
    const [query, setQuery] = (0, react_1.useState)("");
    const [previous, setPrevious] = (0, react_1.useState)(path);
    if (previous !== path) {
        setPrevious(path);
        setPanel(null);
    }
    const openSearch = () => { setQuery(""); setPanel("search"); };
    const close = () => setPanel(null);
    (0, react_1.useEffect)(() => {
        if (path === "/login")
            return;
        const desktop = window.matchMedia("(min-width: 64rem)");
        const onResize = () => { if (desktop.matches && panel === "more")
            close(); };
        const onKey = (e) => {
            if (!(e.ctrlKey || e.metaKey) || e.code !== "KeyK")
                return;
            e.preventDefault();
            if (panel === "search")
                close();
            else if (panel || !document.querySelector("dialog[open]"))
                openSearch();
        };
        desktop.addEventListener("change", onResize);
        window.addEventListener("keydown", onKey);
        return () => {
            desktop.removeEventListener("change", onResize);
            window.removeEventListener("keydown", onKey);
        };
    }, [path, panel]);
    if (path === "/login")
        return (0, jsx_runtime_1.jsx)(ui_1.ToastProvider, { children: children });
    const logout = authEnabled && ((0, jsx_runtime_1.jsx)("form", { action: "/api/auth/logout", method: "post", className: "border-t border-current/10 pt-2 lg:p-3.5", children: (0, jsx_runtime_1.jsxs)("button", { type: "submit", "aria-label": "\u062E\u0631\u0648\u062C \u0627\u0632 \u067E\u0646\u0644", className: "rail-link max-lg:text-rose-700", children: [(0, jsx_runtime_1.jsx)(icons_1.IconLogout, {}), (0, jsx_runtime_1.jsx)("span", { className: "rail-label", children: "\u062E\u0631\u0648\u062C \u0627\u0632 \u067E\u0646\u0644" })] }) }));
    const results = panel === "more" ? more : NAV.filter(({ label, keywords, href }) => (0, format_1.searchKey)(label + keywords + href).includes((0, format_1.searchKey)(query)));
    const overflow = more.some(({ href }) => active(path, href));
    return ((0, jsx_runtime_1.jsx)(ui_1.ToastProvider, { children: (0, jsx_runtime_1.jsxs)("div", { className: "min-h-dvh lg:pr-[76px]", children: [(0, jsx_runtime_1.jsx)("a", { href: "#main", className: "sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[60] focus:bg-white focus:p-3", children: "\u0631\u0641\u062A\u0646 \u0628\u0647 \u0645\u062D\u062A\u0648\u0627" }), (0, jsx_runtime_1.jsx)(DesktopNav, { path: path, logout: logout }), (0, jsx_runtime_1.jsx)(PanelHeader, { onSearch: openSearch }), !authEnabled && (0, jsx_runtime_1.jsx)(DevNotice, {}), (0, jsx_runtime_1.jsx)("main", { id: "main", tabIndex: -1, className: "pb-nav-safe mx-auto w-full min-w-0 max-w-[1440px] px-4 pt-5 outline-none sm:px-6 sm:pt-6 lg:px-9 lg:py-8", children: children }), (0, jsx_runtime_1.jsxs)("nav", { "aria-label": "\u0646\u0627\u0648\u0628\u0631\u06CC \u067E\u0627\u06CC\u06CC\u0646", className: "safe-bottom fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-slate-200 bg-white shadow-[0_-4px_18px_#1e224507] lg:hidden", children: [primary.map(({ href, short, Icon }) => ((0, jsx_runtime_1.jsxs)(link_1.default, { href: href, className: "bottom-link", "aria-current": active(path, href) ? "page" : undefined, children: [(0, jsx_runtime_1.jsx)("span", { children: (0, jsx_runtime_1.jsx)(Icon, {}) }), short] }, href))), (0, jsx_runtime_1.jsxs)("button", { type: "button", className: "bottom-link", "aria-haspopup": "dialog", "aria-expanded": panel === "more", "data-active": overflow, onClick: () => setPanel("more"), children: [(0, jsx_runtime_1.jsx)("span", { children: (0, jsx_runtime_1.jsx)(icons_1.IconMore, {}) }), "\u0628\u06CC\u0634\u062A\u0631"] })] }), (0, jsx_runtime_1.jsxs)(ui_1.ModalSheet, { swipeToClose: panel === "more", open: panel !== null, onClose: close, title: panel === "search" ? "جستجو در بخش‌ها" : "بخش‌های بیشتر", maxWidth: "sm", children: [panel === "search" && ((0, jsx_runtime_1.jsx)("input", { "data-initial-focus": true, className: "input mb-3", type: "search", "aria-label": "\u0646\u0627\u0645 \u0628\u062E\u0634", placeholder: "\u0646\u0627\u0645 \u0628\u062E\u0634 \u0631\u0627 \u0628\u0646\u0648\u06CC\u0633\u06CC\u062F", value: query, onChange: (e) => setQuery(e.target.value), onKeyDown: (e) => {
                                if (e.key === "Enter" && results[0]) {
                                    close();
                                    router.push(results[0].href);
                                }
                            } })), (0, jsx_runtime_1.jsxs)("nav", { "aria-label": "\u0628\u062E\u0634\u200C\u0647\u0627\u06CC \u067E\u0646\u0644", className: "space-y-1", children: [results.map(({ href, label, Icon }) => ((0, jsx_runtime_1.jsxs)(link_1.default, { href: href, onClick: close, "aria-current": active(path, href) ? "page" : undefined, className: "flex min-h-12 items-center gap-3 rounded-xl px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 aria-[current=page]:bg-indigo-50 aria-[current=page]:text-indigo-700", children: [(0, jsx_runtime_1.jsx)(Icon, {}), label, (0, jsx_runtime_1.jsx)(icons_1.IconChevronLeft, { className: "mr-auto size-4 text-slate-400" })] }, href))), !results.length && (0, jsx_runtime_1.jsx)("p", { className: "p-5 text-center text-sm text-slate-600", children: "\u0628\u062E\u0634\u06CC \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F" })] }), panel === "more" && logout] })] }) }));
}
