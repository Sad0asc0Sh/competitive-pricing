"use client";

import type {
  BackupInspectReport,
  BackupKeySummaryItem,
  BackupRestoreResult,
  BackupSummaryReport,
} from "@/lib/backup/types";
import { TABLE_INSERT_ORDER, TABLE_LABELS_FA } from "@/lib/backup/types";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  IconAlert,
  IconCheckCircle,
  IconCopy,
  IconDatabase,
  IconDownload,
  IconEye,
  IconEyeOff,
  IconRefresh,
  IconShield,
  IconSpinner,
  IconUpload,
} from "./icons";
import { ConfirmDialog, Switch, useToast } from "./ui";

function generateStrongPassphrase(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*-_";
  let out = "CPB-";
  for (let i = 0; i < bytes.length; i++) {
    if (i > 0 && i % 6 === 0) out += "-";
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "۰ بایت";
  if (bytes < 1024) return `${bytes.toLocaleString("fa-IR")} بایت`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} کیلوبایت`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} مگابایت`;
}

function formatDateFa(iso: string | undefined | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("fa-IR");
}

function keySourceBadge(source: BackupKeySummaryItem["source"]): string {
  if (source === "both") return "DB + .env";
  if (source === "db") return "دیتابیس";
  if (source === "env") return ".env";
  return "ثبت‌نشده";
}

function parseDownloadFilename(header: string | null): string {
  if (header) {
    const match = header.match(/filename\*?=(?:UTF-8''|")?([^";\r\n]+)"?/i);
    if (match?.[1]) return match[1].trim();
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  return `competitive-pricing-backup-${stamp}.cpbak`;
}

export function BackupRestorePanel({
  initialSummary,
  onRestored,
}: {
  initialSummary: BackupSummaryReport | null;
  onRestored?: () => void;
}) {
  const router = useRouter();
  const toast = useToast();

  const [summary, setSummary] = useState<BackupSummaryReport | null>(initialSummary);
  const [refreshingSummary, startRefreshSummary] = useTransition();

  // Export state
  const [exportPass, setExportPass] = useState("");
  const [exportPassConfirm, setExportPassConfirm] = useState("");
  const [showExportPass, setShowExportPass] = useState(false);
  const [includeHistory, setIncludeHistory] = useState(true);
  const [includeCatalogCache, setIncludeCatalogCache] = useState(true);
  const [includeEnvSecrets, setIncludeEnvSecrets] = useState(true);
  const [includeAuthSecrets, setIncludeAuthSecrets] = useState(true);
  const [exportPending, startExport] = useTransition();
  const [exportMsg, setExportMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Inspect & Restore state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [restorePass, setRestorePass] = useState("");
  const [showRestorePass, setShowRestorePass] = useState(false);
  const [inspectReport, setInspectReport] = useState<BackupInspectReport | null>(null);
  const [restoreResult, setRestoreResult] = useState<BackupRestoreResult | null>(null);
  const [restoreApiAndRuntimeEnv, setRestoreApiAndRuntimeEnv] = useState(true);
  const [restoreAuthAndSecurityEnv, setRestoreAuthAndSecurityEnv] = useState(false);
  const [materializeEnvKeysFallback, setMaterializeEnvKeysFallback] = useState(true);
  const [forceDuringActiveRun, setForceDuringActiveRun] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [inspectPending, startInspect] = useTransition();
  const [restorePending, startRestore] = useTransition();
  const [restoreMsg, setRestoreMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const refreshSummary = () =>
    startRefreshSummary(async () => {
      try {
        const res = await fetch("/api/backup/summary", { cache: "no-store" });
        const data = (await res.json().catch(() => null)) as
          | { ok?: boolean; summary?: BackupSummaryReport; error?: string }
          | null;
        if (!res.ok || !data?.summary) {
          toast.error(data?.error ?? "خطا در بروزرسانی آمار سیستم");
          return;
        }
        setSummary(data.summary);
      } catch {
        toast.error("خطا در ارتباط با سرور");
      }
    });

  const handleCopyPass = async () => {
    if (!exportPass) return;
    try {
      await navigator.clipboard.writeText(exportPass);
      toast.success("رمز بکاپ در کلیپ‌بورد کپی شد — در جای امن نگهداری کنید");
    } catch {
      toast.error("کپی خودکار پشتیبانی نشد — رمز را دستی یادداشت کنید");
    }
  };

  const handleExport = () =>
    startExport(async () => {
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
          const errJson = (await res.json().catch(() => null)) as { error?: string } | null;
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
      } catch (err) {
        const text = err instanceof Error ? err.message : "خطا در دریافت فایل بکاپ";
        setExportMsg({ ok: false, text });
        toast.error(text);
      }
    });

  const handleSelectFile = (file: File | null) => {
    setSelectedFile(file);
    setInspectReport(null);
    setRestoreResult(null);
    setRestoreMsg(null);
    setForceDuringActiveRun(false);
  };

  const handleInspect = () =>
    startInspect(async () => {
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
        const data = (await res.json().catch(() => null)) as
          | { ok?: boolean; error?: string; report?: BackupInspectReport }
          | null;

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
      } catch (err) {
        const text = err instanceof Error ? err.message : "خطا در بررسی بکاپ";
        setInspectReport(null);
        setRestoreMsg({ ok: false, text });
        toast.error(text);
      }
    });

  const handleRestore = () =>
    startRestore(async () => {
      if (!selectedFile || !restorePass) return;
      setRestoreMsg(null);
      try {
        const fd = new FormData();
        fd.append("file", selectedFile);
        fd.append("passphrase", restorePass);
        fd.append(
          "options",
          JSON.stringify({
            confirmRestore: true,
            restoreApiAndRuntimeEnv,
            restoreAuthAndSecurityEnv,
            materializeEnvKeysFallback,
            forceDuringActiveRun,
          }),
        );

        const res = await fetch("/api/backup/restore", {
          method: "POST",
          body: fd,
        });
        const data = (await res.json().catch(() => null)) as
          | { ok?: boolean; error?: string; result?: BackupRestoreResult }
          | null;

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
      } catch (err) {
        const text = err instanceof Error ? err.message : "خطا در اجرای بازیابی";
        setRestoreMsg({ ok: false, text });
        toast.error(text);
        setConfirmOpen(false);
      }
    });

  const configuredKeysCount = summary?.keys.filter((k) => k.configured).length ?? 0;

  return (
    <div className="space-y-5">
      {/* وضعیت لحظه‌ای دارایی‌های سیستم */}
      <div className="card space-y-3 border-indigo-200/80 bg-gradient-to-l from-indigo-50/40 via-white to-white">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs">
              <IconDatabase className="h-5 w-5" />
            </span>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 sm:text-base">
                تصویر لحظه‌ای داده‌ها و کلیدهای آماده بکاپ
              </h3>
              <p className="text-xs text-slate-500">
                تمام جداول PostgreSQL، سکانس‌ها، کلیدهای API، کانکتورها، تنظیمات پروفایل‌ها و فایل <code dir="ltr">.env</code> به‌صورت رمزنگاری‌شده (<code dir="ltr">AES-256-GCM</code>) ذخیره می‌شوند.
              </p>
            </div>
          </div>
          <button
            type="button"
            className="btn-secondary btn-sm"
            disabled={refreshingSummary}
            onClick={refreshSummary}
          >
            {refreshingSummary ? <IconSpinner className="h-3.5 w-3.5" /> : <IconRefresh className="h-3.5 w-3.5" />}
            <span>بروزرسانی آمار</span>
          </button>
        </div>

        {summary ? (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2 text-xs">
              <span className="badge bg-indigo-100 text-indigo-800 num">
                جمع کل رکوردها: {summary.totalRows.toLocaleString("fa-IR")}
              </span>
              <span className="badge bg-emerald-100 text-emerald-800 num">
                کلیدهای فعال شناسایی‌شده: {configuredKeysCount.toLocaleString("fa-IR")} از{" "}
                {summary.keys.length.toLocaleString("fa-IR")}
              </span>
              <span
                className={`badge ${
                  summary.envFileFound ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"
                }`}
              >
                فایل .env: {summary.envFileFound ? "موجود (بکاپ کامل می‌شود)" : "فقط متغیرهای حافظه"}
              </span>
              <span className="badge bg-slate-100 text-slate-700" dir="ltr">
                v{summary.appVersion}
              </span>
            </div>

            {summary.activeRunInProgress && (
              <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                <IconAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <span>
                  هم‌اکنون یک استعلام قیمت‌گذاری در حال اجرا است. بکاپ‌گیری به‌صورت اسنپ‌شات سازگار (<code dir="ltr">REPEATABLE READ</code>) انجام می‌شود، اما برای بازیابی توصیه می‌شود تا پایان اجرا صبر کنید.
                </span>
              </div>
            )}

            <details className="rounded-xl border border-slate-200/80 bg-white p-3">
              <summary className="cursor-pointer text-xs font-bold text-slate-700">
                مشاهده جزئیات ۱۲ جدول و وضعیت کلیدهای API فعلی
              </summary>
              <div className="mt-3 grid gap-4 lg:grid-cols-2">
                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold text-slate-500">تعداد رکوردهای جداول دیتابیس:</div>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {TABLE_INSERT_ORDER.map((t) => (
                      <div
                        key={t}
                        className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs"
                      >
                        <span className="truncate text-slate-600" title={TABLE_LABELS_FA[t]}>
                          {TABLE_LABELS_FA[t]}
                        </span>
                        <span className="num font-bold text-slate-900">
                          {(summary.counts[t] ?? 0).toLocaleString("fa-IR")}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold text-slate-500">کلیدها و توکن‌های قابل بکاپ (ماسک‌شده):</div>
                  <div className="space-y-1.5">
                    {summary.keys.map((k) => (
                      <div
                        key={k.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs"
                      >
                        <div className="min-w-0">
                          <span className="font-medium text-slate-800">{k.label}</span>
                          {k.hint && (
                            <code dir="ltr" className="mr-1.5 text-[11px] text-slate-500">
                              {k.hint}
                            </code>
                          )}
                        </div>
                        <span
                          className={`badge text-[10px] ${
                            k.configured ? "bg-emerald-100 text-emerald-700" : "bg-slate-200/70 text-slate-600"
                          }`}
                        >
                          {k.configured ? keySourceBadge(k.source) : "خالی"}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </details>
          </div>
        ) : (
          <div className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">
            آمار فعلی در دسترس نیست؛ روی «بروزرسانی آمار» کلیک کنید.
          </div>
        )}
      </div>

      {/* دو ستون اصلی: تهیه بکاپ | بررسی و بازیابی */}
      <div className="grid gap-5 lg:grid-cols-2">
        {/* ۱. تهیه بکاپ امن */}
        <div className="card space-y-4 border-emerald-200/80">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-base font-extrabold text-slate-900">
                <IconShield className="h-5 w-5 text-emerald-600" />
                <span>۱. تهیه بکاپ کامل و رمزنگاری‌شده</span>
              </h3>
              <p className="mt-1 text-xs leading-6 text-slate-500">
                تمام کلیدهای API، رازهای اتصال فروشگاه، پروفایل‌ها، محصولات، تاریخچه قیمت‌ها و تنظیمات `.env` با رمز شما رمزنگاری و در یک فایل <code dir="ltr">.cpbak</code> دانلود می‌شوند.
              </p>
            </div>
          </div>

          {exportMsg && (
            <div
              className={`rounded-xl border px-3 py-2.5 text-xs font-medium ${
                exportMsg.ok
                  ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                  : "border-rose-300 bg-rose-50 text-rose-800"
              }`}
            >
              {exportMsg.ok ? "✅ " : "❌ "}
              {exportMsg.text}
            </div>
          )}

          <div className="space-y-3">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="label" htmlFor="backup-export-pass">
                  رمز عبور رمزنگاری بکاپ (حداقل ۸ کاراکتر)
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-800"
                    onClick={() => {
                      const generated = generateStrongPassphrase();
                      setExportPass(generated);
                      setExportPassConfirm(generated);
                      setShowExportPass(true);
                    }}
                  >
                    🎲 ساخت رمز امن تصادفی
                  </button>
                  {exportPass && (
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-slate-900"
                      onClick={handleCopyPass}
                    >
                      <IconCopy className="h-3 w-3" />
                      <span>کپی</span>
                    </button>
                  )}
                </div>
              </div>
              <div className="relative">
                <input
                  id="backup-export-pass"
                  className="input pl-11 text-xs"
                  dir="ltr"
                  type={showExportPass ? "text" : "password"}
                  autoComplete="new-password"
                  placeholder="حداقل ۸ کاراکتر قوی..."
                  value={exportPass}
                  onChange={(e) => setExportPass(e.target.value)}
                />
                <button
                  type="button"
                  onClick={() => setShowExportPass((s) => !s)}
                  aria-label={showExportPass ? "مخفی کردن رمز" : "نمایش رمز"}
                  className="absolute top-1/2 left-2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                >
                  {showExportPass ? <IconEyeOff className="h-4 w-4" /> : <IconEye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="label" htmlFor="backup-export-pass-confirm">
                تکرار رمز عبور بکاپ
              </label>
              <input
                id="backup-export-pass-confirm"
                className="input text-xs"
                dir="ltr"
                type={showExportPass ? "text" : "password"}
                autoComplete="new-password"
                placeholder="تکرار رمز عبور..."
                value={exportPassConfirm}
                onChange={(e) => setExportPassConfirm(e.target.value)}
              />
            </div>

            <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px] leading-5 text-amber-900">
              ⚠️ رمز بکاپ در هیچ کجای سرور ذخیره نمی‌شود؛ اگر فراموش شود، فایل بکاپ حتی توسط مدیر سرور هم باز نمی‌شود.
            </div>
          </div>

          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <div className="text-xs font-bold text-slate-700">دامنه بکاپ‌گیری:</div>
            <Switch
              checked={includeHistory}
              onChange={setIncludeHistory}
              label="تاریخچه کامل اجراها، تصمیم‌ها، پیشنهادهای رقبا و لاگ فعالیت"
              description="برای بازگشت به حالت دقیقاً یکسان بدون تغییر توصیه می‌شود روشن باشد."
            />
            <Switch
              checked={includeCatalogCache}
              onChange={setIncludeCatalogCache}
              label="کش کاتالوگ ترب و گراف ارتباط کارت‌ها"
            />
            <Switch
              checked={includeEnvSecrets}
              onChange={setIncludeEnvSecrets}
              label="کلیدهای API و تنظیمات سرویس‌ها در .env / Runtime"
              description="شامل کلیدهای AI، SubQ، رله ترب، فروشگاه و تنظیمات همگام‌سازی."
            />
            <Switch
              checked={includeAuthSecrets}
              onChange={setIncludeAuthSecrets}
              label="رمز ورود پنل و کلیدهای امنیتی (ADMIN_PASSWORD, SESSION_SECRET, CRON_SECRET)"
            />
          </div>

          <button
            type="button"
            className="btn-success w-full"
            disabled={exportPending}
            onClick={handleExport}
          >
            {exportPending ? <IconSpinner className="h-4 w-4" /> : <IconDownload className="h-4 w-4" />}
            <span>{exportPending ? "در حال رمزنگاری و آماده‌سازی..." : "تهیه و دانلود فایل بکاپ امن (.cpbak)"}</span>
          </button>
        </div>

        {/* ۲. بررسی و بازیابی از همین پنل */}
        <div className="card space-y-4 border-indigo-200/80">
          <div>
            <h3 className="flex items-center gap-2 text-base font-extrabold text-slate-900">
              <IconUpload className="h-5 w-5 text-indigo-600" />
              <span>۲. بررسی و بازیابی بکاپ در فرانت پنل</span>
            </h3>
            <p className="mt-1 text-xs leading-6 text-slate-500">
              فایل بکاپ را انتخاب و رمز را وارد کنید؛ ابتدا محتوای فایل رمزگشایی و کنترل یکپارچگی می‌شود و سپس با تایید شما، کل سیستم دقیقاً به همان وضعیت برمی‌گردد.
            </p>
          </div>

          {restoreMsg && (
            <div
              className={`rounded-xl border px-3 py-2.5 text-xs font-medium ${
                restoreMsg.ok
                  ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                  : "border-rose-300 bg-rose-50 text-rose-800"
              }`}
            >
              {restoreMsg.ok ? "✅ " : "❌ "}
              {restoreMsg.text}
            </div>
          )}

          {/* انتخاب فایل با کشیدن و رها کردن */}
          <label
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              const f = e.dataTransfer.files?.[0] ?? null;
              if (f) handleSelectFile(f);
            }}
            className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed p-5 text-center transition ${
              dragActive
                ? "border-indigo-500 bg-indigo-50/80"
                : selectedFile
                  ? "border-emerald-300 bg-emerald-50/40"
                  : "border-slate-300 bg-slate-50/60 hover:border-indigo-400 hover:bg-indigo-50/30"
            }`}
          >
            <input
              type="file"
              accept=".cpbak,.json,application/json,application/octet-stream"
              className="sr-only"
              onChange={(e) => handleSelectFile(e.target.files?.[0] ?? null)}
            />
            <IconUpload className={`h-6 w-6 ${selectedFile ? "text-emerald-600" : "text-slate-400"}`} />
            {selectedFile ? (
              <div className="space-y-0.5">
                <div className="text-xs font-bold text-slate-900" dir="ltr">
                  {selectedFile.name}
                </div>
                <div className="text-[11px] text-slate-500">
                  حجم: {formatBytes(selectedFile.size)} · برای تعویض فایل کلیک کنید
                </div>
              </div>
            ) : (
              <div className="space-y-0.5">
                <div className="text-xs font-bold text-slate-700">فایل بکاپ (.cpbak) را انتخاب یا اینجا رها کنید</div>
                <div className="text-[11px] text-slate-400">رمزگشایی و اعتبارسنجی سمت سرور انجام می‌شود</div>
              </div>
            )}
          </label>

          <div>
            <label className="label" htmlFor="backup-restore-pass">
              رمز عبور فایل بکاپ
            </label>
            <div className="relative">
              <input
                id="backup-restore-pass"
                className="input pl-11 text-xs"
                dir="ltr"
                type={showRestorePass ? "text" : "password"}
                autoComplete="off"
                placeholder="رمز زمان تهیه بکاپ را وارد کنید..."
                value={restorePass}
                onChange={(e) => {
                  setRestorePass(e.target.value);
                  setInspectReport(null);
                  setRestoreResult(null);
                }}
              />
              <button
                type="button"
                onClick={() => setShowRestorePass((s) => !s)}
                aria-label={showRestorePass ? "مخفی کردن رمز" : "نمایش رمز"}
                className="absolute top-1/2 left-2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
              >
                {showRestorePass ? <IconEyeOff className="h-4 w-4" /> : <IconEye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <button
            type="button"
            className="btn-secondary w-full"
            disabled={inspectPending || restorePending || !selectedFile || !restorePass}
            onClick={handleInspect}
          >
            {inspectPending && <IconSpinner className="h-4 w-4" />}
            <span>🔍 بررسی و پیش‌نمایش محتوای بکاپ (بدون تغییر در سیستم)</span>
          </button>

          {/* پیش‌نمایش کامل پس از رمزگشایی */}
          {inspectReport && (
            <div className="space-y-3 rounded-2xl border border-indigo-200 bg-indigo-50/30 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-900">
                  <IconCheckCircle className="h-4 w-4 text-emerald-600" />
                  <span>پیش‌نمایش فایل بکاپ تاییدشده</span>
                </div>
                <div className="flex flex-wrap gap-1.5 text-[11px]">
                  <span className="badge bg-emerald-100 text-emerald-800">AES-256-GCM + SHA-256 ✓</span>
                  <span
                    className={`badge ${
                      inspectReport.schemaCompatible
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-rose-100 text-rose-800"
                    }`}
                  >
                    {inspectReport.schemaCompatible ? "اسکیما سازگار ✓" : "ناسازگاری اسکیما ✕"}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-1.5 rounded-xl bg-white p-2.5 text-xs text-slate-600 sm:grid-cols-2">
                <div>
                  تاریخ بکاپ: <b>{formatDateFa(inspectReport.createdAt)}</b>
                </div>
                <div>
                  نسخه بکاپ / فعلی:{" "}
                  <b dir="ltr">
                    v{inspectReport.appVersion} / v{inspectReport.currentAppVersion}
                  </b>
                </div>
                <div className="sm:col-span-2 truncate" dir="ltr">
                  ID: <code>{inspectReport.backupId}</code>
                </div>
              </div>

              {inspectReport.schemaErrors.length > 0 && (
                <div className="space-y-1 rounded-xl border border-rose-300 bg-rose-50 p-2.5 text-xs text-rose-800">
                  <div className="font-bold">خطاهای سازگاری دیتابیس:</div>
                  <ul className="list-disc space-y-0.5 pr-4">
                    {inspectReport.schemaErrors.map((e, idx) => (
                      <li key={idx}>{e}</li>
                    ))}
                  </ul>
                </div>
              )}

              {inspectReport.warnings.length > 0 && (
                <div className="space-y-1 rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-900">
                  <div className="font-bold">هشدارها:</div>
                  <ul className="list-disc space-y-0.5 pr-4">
                    {inspectReport.warnings.map((w, idx) => (
                      <li key={idx}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* مقایسه جدول به جدول */}
              <div className="table-scroll max-h-60 overflow-y-auto">
                <table className="data text-xs">
                  <thead>
                    <tr>
                      <th>بخش / جدول</th>
                      <th>در بکاپ</th>
                      <th>وضعیت فعلی</th>
                    </tr>
                  </thead>
                  <tbody>
                    {inspectReport.tableComparison.map((row) => (
                      <tr key={row.table}>
                        <td className="font-medium text-slate-800">{row.label}</td>
                        <td className="num font-bold text-indigo-700">
                          {row.backupCount.toLocaleString("fa-IR")}
                        </td>
                        <td className="num text-slate-500">
                          {row.currentCount.toLocaleString("fa-IR")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* کلیدهای API داخل بکاپ */}
              <div className="space-y-1.5 rounded-xl bg-white p-2.5">
                <div className="text-[11px] font-bold text-slate-600">
                  کلیدهای API و رازهای موجود در این بکاپ (ماسک‌شده):
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {inspectReport.keysInBackup
                    .filter((k) => k.configured)
                    .map((k) => (
                      <span key={k.id} className="badge bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px]">
                        <span>{k.label}</span>
                        {k.hint && (
                          <code dir="ltr" className="text-[10px] opacity-80">
                            ({k.hint})
                          </code>
                        )}
                      </span>
                    ))}
                  {inspectReport.keysInBackup.every((k) => !k.configured) && (
                    <span className="text-xs text-slate-400">هیچ کلید API فعالی در این بکاپ ثبت نشده بود.</span>
                  )}
                </div>
              </div>

              {/* گزینه‌های اعمال بازیابی */}
              <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3">
                <div className="text-xs font-bold text-slate-700">تنظیمات اعمال بازیابی:</div>
                <Switch
                  checked={restoreApiAndRuntimeEnv}
                  onChange={setRestoreApiAndRuntimeEnv}
                  label="بازگردانی کلیدهای API و تنظیمات سرویس‌ها در .env و حافظه سرور"
                  description="توکن‌های هوش مصنوعی، SubQ، رله ترب، فروشگاه و تنظیمات اجرا را بلافاصله اعمال می‌کند."
                />
                <Switch
                  checked={materializeEnvKeysFallback}
                  onChange={setMaterializeEnvKeysFallback}
                  label="ذخیره جایگزین کلیدهای .env در دیتابیس در صورت غیرقابل‌نوشتن بودن فایل .env"
                />
                <Switch
                  checked={restoreAuthAndSecurityEnv}
                  onChange={setRestoreAuthAndSecurityEnv}
                  label="بازگردانی رمز ورود پنل و کلیدهای امنیتی (ADMIN_PASSWORD, SESSION_SECRET, CRON_SECRET)"
                  description="در صورت روشن بودن، نشست فعلی شما به‌صورت خودکار با کلید جدید تمدید می‌شود تا از پنل خارج نشوید."
                />
                {inspectReport.activeRunInProgress && (
                  <Switch
                    checked={forceDuringActiveRun}
                    onChange={setForceDuringActiveRun}
                    label="اجبار بازیابی با وجود اجرای قیمت‌گذاری فعال در پس‌زمینه"
                  />
                )}
              </div>

              <button
                type="button"
                className="btn-primary w-full"
                disabled={
                  restorePending ||
                  !inspectReport.schemaCompatible ||
                  (inspectReport.activeRunInProgress && !forceDuringActiveRun)
                }
                onClick={() => setConfirmOpen(true)}
              >
                {restorePending && <IconSpinner className="h-4 w-4" />}
                <span>♻️ اعمال و بازیابی کامل بکاپ (جایگزینی دقیق کل سیستم)</span>
              </button>
            </div>
          )}

          {/* گزارش نتیجه پس از بازیابی */}
          {restoreResult && (
            <div className="space-y-2 rounded-2xl border border-emerald-300 bg-emerald-50/70 p-3.5 text-xs text-emerald-950">
              <div className="font-extrabold">✅ بازیابی کامل با موفقیت انجام شد</div>
              <div>
                زمان اعمال: <b>{formatDateFa(restoreResult.restoredAt)}</b> · شناسه بکاپ:{" "}
                <code dir="ltr">{restoreResult.backupId}</code>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <span className="badge bg-white text-emerald-800 border border-emerald-200 num">
                  محصولات: {restoreResult.restoredCounts.products.toLocaleString("fa-IR")}
                </span>
                <span className="badge bg-white text-emerald-800 border border-emerald-200 num">
                  تصمیم‌ها: {restoreResult.restoredCounts.price_decisions.toLocaleString("fa-IR")}
                </span>
                <span className="badge bg-white text-emerald-800 border border-emerald-200 num">
                  پروفایل‌ها: {restoreResult.restoredCounts.pricing_profiles.toLocaleString("fa-IR")}
                </span>
                <span className="badge bg-white text-emerald-800 border border-emerald-200 num">
                  سکانس‌ها: {restoreResult.restoredSequences.length.toLocaleString("fa-IR")}
                </span>
                <span className="badge bg-white text-emerald-800 border border-emerald-200">
                  فروشگاه/رله MCP: {restoreResult.mcpSynced ? "همگام شد" : "آفلاین/بدون نیاز"}
                </span>
                <span className="badge bg-white text-emerald-800 border border-emerald-200">
                  فایل .env:{" "}
                  {restoreResult.envResult.envFileWritten
                    ? "بروزرسانی شد"
                    : restoreResult.envResult.appliedRuntimeKeys.length > 0
                      ? "اعمال در حافظه"
                      : "بدون تغییر"}
                </span>
              </div>
              {restoreResult.envResult.materializedKeysToDb.length > 0 && (
                <div>
                  کلیدهای منتقل‌شده به دیتابیس:{" "}
                  <code dir="ltr">{restoreResult.envResult.materializedKeysToDb.join(", ")}</code>
                </div>
              )}
              {restoreResult.warnings.length > 0 && (
                <ul className="list-disc space-y-0.5 pr-4 text-[11px] text-amber-900">
                  {restoreResult.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        title="تایید بازیابی کامل سیستم از بکاپ"
        description={`تمامی داده‌های فعلی (۱۲ جدول دیتابیس، سکانس‌ها، محصولات، قیمت‌ها، پروفایل‌ها، کمپین‌ها، کانکتورها و کلیدهای API) در یک تراکنش اتمی با اسنپ‌شات تاریخ ${formatDateFa(inspectReport?.createdAt)} جایگزین می‌شوند. در صورت بروز هرگونه خطا، تمام تغییرات برگردانده می‌شوند. آیا مطمئن هستید؟`}
        confirmLabel="بله، بازیابی کامل انجام شود"
        cancelLabel="انصراف"
        tone="primary"
        busy={restorePending}
        onConfirm={handleRestore}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}
