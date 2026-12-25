"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { searchKey } from "@/lib/format";
import {
  BrandMark, IconCalendar, IconCampaigns, IconChevronLeft, IconClose, IconDashboard,
  IconDocs, IconLogout, IconMenu, IconMore, IconProducts, IconReview, IconRuns,
  IconSearch, IconSettings, IconShield, IconSimulate,
} from "./icons";
import { ModalSheet, ToastProvider } from "./ui";

const NAV = [
  { href: "/", label: "داشبورد", short: "داشبورد", keywords: "خانه نمای کلی", Icon: IconDashboard },
  { href: "/products", label: "محصولات", short: "محصولات", keywords: "کالا کارت استعلام افزودن", Icon: IconProducts },
  { href: "/review", label: "بررسی قیمت‌ها", short: "بررسی قیمت", keywords: "تأیید بازبینی قیمت گذاری صف", Icon: IconReview },
  { href: "/campaigns", label: "کمپین‌های تخفیف", short: "کمپین‌ها", keywords: "پیشنهاد ویژه", Icon: IconCampaigns },
  { href: "/runs", label: "تاریخچه استعلام‌ها", short: "تاریخچه", keywords: "اجرا گزارش", Icon: IconRuns },
  { href: "/simulate", label: "شبیه‌ساز قیمت", short: "شبیه‌ساز", keywords: "آزمایش", Icon: IconSimulate },
  { href: "/settings", label: "تنظیمات", short: "تنظیمات", keywords: "پروفایل اتصال فروشگاه رله ترب زمان بندی بکاپ پشتیبان هوش مصنوعی", Icon: IconSettings },
  { href: "/docs", label: "مستندات", short: "مستندات", keywords: "منطق سیستم راهنما", Icon: IconDocs },
];
const primary = NAV.slice(0, 4);
const more = NAV.slice(4);
const active = (path: string, href: string) => path === href || path.startsWith(href + "/");

function DesktopNav({ path, logout }: { path: string; logout: ReactNode }) {
  const [open, setOpen] = useState(false);
  const rail = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!rail.current?.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (rail.current?.contains(document.activeElement)) toggle.current?.focus();
      setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  return (
    <aside ref={rail} data-open={open}
      className="panel-rail fixed inset-y-0 right-0 z-50 hidden flex-col overflow-hidden lg:flex"
      onPointerEnter={(e) => { if (e.pointerType === "mouse") setOpen(true); }}
      onPointerLeave={(e) => { if (e.pointerType === "mouse") setOpen(false); }}
      onFocus={(e) => { if (e.target.matches(":focus-visible")) setOpen(true); }}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}
    >
      <div className="flex h-16 shrink-0 items-center border-b border-white/10 px-3.5">
        <button ref={toggle} type="button" aria-controls="desktop-nav" aria-expanded={open}
          aria-label={open ? "جمع کردن منو" : "باز کردن منو"}
          className="grid size-12 shrink-0 place-items-center rounded-xl text-white hover:bg-white/10"
          onClick={() => setOpen(!open)}>
          <IconMenu className="size-6" />
        </button>
        <span className="rail-label mr-2 text-sm font-bold text-white">منوی اصلی</span>
      </div>
      <nav id="desktop-nav" aria-label="ناوبری اصلی" className="no-scrollbar flex-1 space-y-2 overflow-y-auto overflow-x-hidden px-3.5 py-5">
        {NAV.map(({href, label, Icon}) => (
          <Link key={href} href={href} aria-label={label} aria-current={active(path, href) ? "page" : undefined}
            className={`rail-link ${href === "/simulate" ? "mt-7" : ""}`} onClick={() => setOpen(false)}>
            <Icon /><span className="rail-label">{label}</span>
          </Link>
        ))}
      </nav>
      {logout}
    </aside>
  );
}

function subscribeDate(update: () => void) {
  const timer = window.setInterval(update, 60_000);
  return () => window.clearInterval(timer);
}
const dateFormat = new Intl.DateTimeFormat("fa-IR", {
  timeZone: "Asia/Tehran", weekday: "long", day: "numeric", month: "long", year: "numeric",
});

function PanelHeader({ onSearch }: { onSearch: () => void }) {
  const date = useSyncExternalStore(subscribeDate, () => dateFormat.format(new Date()), () => "");
  return (
    <header className="safe-top sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur-lg">
      <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-5 px-4 sm:px-6 lg:h-16 lg:px-9">
        <Link href="/" className="flex items-center gap-2.5 font-black text-slate-900 sm:text-lg">
          <BrandMark />قیمت‌گذار هوشمند
        </Link>
        <div className="flex items-center gap-6">
          <span className="hidden items-center gap-2 text-xs text-slate-600 md:flex"><IconCalendar className="size-4" />{date}</span>
          <button type="button" aria-label="جستجو در بخش‌ها" aria-keyshortcuts="Control+k Meta+k" onClick={onSearch}
            className="flex h-11 items-center gap-2 rounded-xl px-3 text-slate-600 transition hover:bg-slate-100 sm:h-10 sm:w-64 sm:border sm:border-slate-200 sm:bg-slate-50 sm:text-xs">
            <IconSearch className="size-5 sm:size-4" />
            <span className="hidden sm:block">جستجو در بخش‌ها</span>
            <kbd dir="ltr" className="mr-auto hidden rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] sm:block">Ctrl K</kbd>
          </button>
        </div>
      </div>
    </header>
  );
}

function subscribeNotice(update: () => void) {
  window.addEventListener("storage", update);
  return () => window.removeEventListener("storage", update);
}

function DevNotice() {
  const [dismissed, setDismissed] = useState(false);
  const stored = useSyncExternalStore(subscribeNotice, () => {
    try { return sessionStorage.getItem("cp-dev-banner-dismissed") === "1"; }
    catch { return false; }
  }, () => false);
  if (dismissed || stored) return null;
  return (
    <div className="flex items-center justify-center gap-2 bg-amber-50 px-3 py-1 text-xs text-amber-950">
      <IconShield className="size-4 shrink-0" />
      <details>
        <summary>حالت توسعه فعال است و پنل بدون رمز باز می‌شود.</summary>
        برای فعال‌سازی ورود، <code dir="ltr">ADMIN_PASSWORD</code> و <code dir="ltr">SESSION_SECRET</code> را در فایل <code dir="ltr">.env</code> تنظیم کنید.
      </details>
      <button type="button" aria-label="بستن هشدار حالت توسعه" className="p-2"
        onClick={() => {
          setDismissed(true);
          try { sessionStorage.setItem("cp-dev-banner-dismissed", "1"); } catch { /* Session only. */ }
        }}><IconClose className="size-4" /></button>
    </div>
  );
}

export function AppShell({ children, authEnabled }: { children: ReactNode; authEnabled: boolean }) {
  const path = usePathname() ?? "/";
  const router = useRouter();
  const [panel, setPanel] = useState<"more" | "search" | null>(null);
  const [query, setQuery] = useState("");
  const [previous, setPrevious] = useState(path);
  if (previous !== path) {
    setPrevious(path);
    setPanel(null);
  }
  const openSearch = () => { setQuery(""); setPanel("search"); };
  const close = () => setPanel(null);

  useEffect(() => {
    if (path === "/login") return;
    const desktop = window.matchMedia("(min-width: 64rem)");
    const onResize = () => { if (desktop.matches && panel === "more") close(); };
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.code !== "KeyK") return;
      e.preventDefault();
      if (panel === "search") close();
      else if (panel || !document.querySelector("dialog[open]")) openSearch();
    };
    desktop.addEventListener("change", onResize);
    window.addEventListener("keydown", onKey);
    return () => {
      desktop.removeEventListener("change", onResize);
      window.removeEventListener("keydown", onKey);
    };
  }, [path, panel]);

  if (path === "/login") return <ToastProvider>{children}</ToastProvider>;

  const logout = authEnabled && (
    <form action="/api/auth/logout" method="post" className="border-t border-current/10 pt-2 lg:p-3.5">
      <button type="submit" aria-label="خروج از پنل" className="rail-link max-lg:text-rose-700">
        <IconLogout /><span className="rail-label">خروج از پنل</span>
      </button>
    </form>
  );
  const results = panel === "more" ? more : NAV.filter(({label, keywords, href}) =>
    searchKey(label + keywords + href).includes(searchKey(query)));
  const overflow = more.some(({href}) => active(path, href));
  return (
    <ToastProvider>
      <div className="min-h-dvh lg:pr-[76px]">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[60] focus:bg-white focus:p-3">رفتن به محتوا</a>
        <DesktopNav path={path} logout={logout} />
        <PanelHeader onSearch={openSearch} />
        {!authEnabled && <DevNotice />}
        <main id="main" tabIndex={-1} className="pb-nav-safe mx-auto w-full min-w-0 max-w-[1440px] px-4 pt-5 outline-none sm:px-6 sm:pt-6 lg:px-9 lg:py-8">
          {children}
        </main>
        <nav aria-label="ناوبری پایین" className="safe-bottom fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-slate-200 bg-white shadow-[0_-4px_18px_#1e224507] lg:hidden">
          {primary.map(({href, short, Icon}) => (
            <Link key={href} href={href} className="bottom-link" aria-current={active(path, href) ? "page" : undefined}>
              <span><Icon /></span>{short}
            </Link>
          ))}
          <button type="button" className="bottom-link" aria-haspopup="dialog" aria-expanded={panel === "more"}
            data-active={overflow} onClick={() => setPanel("more")}>
            <span><IconMore /></span>بیشتر
          </button>
        </nav>
        <ModalSheet swipeToClose={panel === "more"} open={panel !== null} onClose={close} title={panel === "search" ? "جستجو در بخش‌ها" : "بخش‌های بیشتر"} maxWidth="sm">
          {panel === "search" && (
            <input data-initial-focus className="input mb-3" type="search" aria-label="نام بخش" placeholder="نام بخش را بنویسید"
              value={query} onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && results[0]) { close(); router.push(results[0].href); }
              }} />
          )}
          <nav aria-label="بخش‌های پنل" className="space-y-1">
            {results.map(({href, label, Icon}) => (
              <Link key={href} href={href} onClick={close} aria-current={active(path, href) ? "page" : undefined}
                className="flex min-h-12 items-center gap-3 rounded-xl px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 aria-[current=page]:bg-indigo-50 aria-[current=page]:text-indigo-700">
                <Icon />{label}<IconChevronLeft className="mr-auto size-4 text-slate-400" />
              </Link>
            ))}
            {!results.length && <p className="p-5 text-center text-sm text-slate-600">بخشی پیدا نشد</p>}
          </nav>
          {panel === "more" && logout}
        </ModalSheet>
      </div>
    </ToastProvider>
  );
}
