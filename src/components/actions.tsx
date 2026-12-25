"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { IconBolt, IconSpinner } from "./icons";
import { ConfirmDialog, ModalSheet, useToast } from "./ui";

export async function safeJsonFetch(
  url: string,
  init: RequestInit,
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  try {
    const res = await fetch(url, init);
    if (res.status === 401 && typeof window !== "undefined") {
      window.location.href = `/login?next=${encodeURIComponent(window.location.pathname)}`;
      return { ok: false, status: 401, data: { error: "نشست شما منقضی شده است — در حال انتقال به صفحه ورود…" } };
    }
    const text = await res.text();
    let data: Record<string, unknown> = {};
    try {
      data = JSON.parse(text) as Record<string, unknown>;
      if (!data || typeof data !== "object") throw new Error();
    } catch {
      return { ok: false, status: res.status, data: { error: `پاسخ نامعتبر سرور (HTTP ${res.status})` } };
    }
    return { ok: res.ok && data.ok !== false, status: res.status, data };
  } catch (e) {
    return {
      ok: false,
      status: 0,
      data: { error: `خطا در ارسال درخواست به سرور: ${e instanceof Error ? e.message : String(e)}` },
    };
  }
}

export function RunButton({
  productIds,
  forceDeepDiscovery,
  discoveryMode,
  category,
  disabled,
  cardRangeFrom,
  cardRangeTo,
  label = "اجرای استعلام",
  className = "btn-primary",
  onDone,
}: {
  productIds?: number[];
  forceDeepDiscovery?: boolean;
  discoveryMode?: "interactive" | "extended";
  category?: string;
  disabled?: boolean;
  cardRangeFrom?: number;
  cardRangeTo?: number;
  label?: string;
  className?: string;
  onDone?: () => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string; runId?: number; target: string } | null>(null);
  const target = JSON.stringify({ productIds, cardRangeFrom, cardRangeTo, category });

  return (
    <span className="inline-flex max-w-full flex-wrap items-center gap-2">
      <button
        type="button"
        className={className}
        disabled={pending || disabled || (!productIds?.length && (cardRangeFrom == null || cardRangeTo == null))}
        onClick={() =>
          start(async () => {
            setMsg(null);
            const bodyPayload = { productIds, cardRangeFrom, cardRangeTo, category };
            const { ok, data } = await safeJsonFetch("/api/runs", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ ...bodyPayload, forceDeepDiscovery, discoveryMode }),
            });
            if (ok) {
              const runId = typeof data.runId === "number" ? data.runId : undefined;
              const applied = Number(data.applied ?? 0);
              const pendingReview = Number(data.pendingReview ?? 0);
              const failed = Number(data.failed ?? 0);
              const total = Number(data.total ?? 0);
              const skippedLocked = Number(data.skippedLocked ?? 0);
              const lastErr = typeof data.lastError === "string" && data.lastError ? ` — علت: ${data.lastError}` : "";
              const lockNote = skippedLocked > 0 ? ` | ردشده (قفل): ${skippedLocked}` : "";
              const text = `اعمال: ${applied} | بازبینی: ${pendingReview} | رد/خطا: ${failed}${lockNote}${lastErr}`;
              const isSuccess =
                total > 0 &&
                (failed === 0 || applied + pendingReview > 0) &&
                !(skippedLocked > 0 && applied + pendingReview + failed === 0);
              setMsg({ ok: isSuccess, text, runId, target });
              if (isSuccess && onDone) {
                toast.success(text);
                onDone();
              }
            } else {
              const errText = String(data.error ?? "خطا در اجرای استعلام");
              setMsg({ ok: false, text: errText, target });
            }
            router.refresh();
          })
        }
      >
        {pending && <IconSpinner className="h-4 w-4 shrink-0" />}
        <span>{pending ? "در حال استعلام…" : label}</span>
      </button>
      {msg?.target === target && (
        <span role="status" className={`text-xs font-medium break-words ${msg.ok ? "text-emerald-700" : "text-rose-700"}`}>
          {msg.text}
          {msg.runId && (
            <>
              {" · "}
              <Link href={`/runs?run=${msg.runId}`} className="underline hover:opacity-80">
                مشاهده نتیجه
              </Link>
            </>
          )}
        </span>
      )}
    </span>
  );
}

export function CardRangeRunner({ totalCards, secondary = false }: { totalCards: number; secondary?: boolean }) {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState("1");
  const [to, setTo] = useState(String(Math.min(5, totalCards)));
  const [category, setCategory] = useState("");
  const start = Number(from);
  const end = Number(to);
  const valid = Number.isInteger(start) && Number.isInteger(end) && start > 0 && start <= end && end <= totalCards;
  const presets = [[1, 3], [1, 5], [6, 10], [11, 15]].filter(([f, t]) => f <= totalCards && (t !== 5 || totalCards > 3));
  if (!totalCards) return null;
  return (
    <>
      <button type="button" className={`${secondary ? "btn-secondary" : "btn-primary"} max-sm:flex-1`}
        aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <IconBolt className="size-4" />{secondary ? "استعلام بازه‌ای" : "استعلام قیمت"}
      </button>
      <ModalSheet open={open} onClose={() => setOpen(false)} title="استعلام قیمت محصولات" maxWidth="sm">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {presets.map(([f, t]) => {
              const last = Math.min(t, totalCards);
              const selected = start === f && end === last;
              return (
                <button type="button" key={t} aria-pressed={selected} className={`chip ${selected ? "chip-active" : ""}`}
                  onClick={() => { setFrom(String(f)); setTo(String(last)); }}>
                  {f.toLocaleString("fa-IR")}{f !== last && ` تا ${last.toLocaleString("fa-IR")}`}
                </button>
              );
            })}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label><span className="label">از شماره کارت</span>
              <input className="input" type="number" min={1} max={totalCards} value={from} onChange={e => setFrom(e.target.value)} />
            </label>
            <label><span className="label">تا شماره کارت</span>
              <input className="input" type="number" min={1} max={totalCards} value={to} onChange={e => setTo(e.target.value)} />
            </label>
          </div>
          {!valid && <p role="alert" className="text-xs text-rose-700">بازه را به ترتیب از ۱ تا {totalCards.toLocaleString("fa-IR")} وارد کنید.</p>}
          <label className="block"><span className="label">نام دقیق دسته‌بندی (اختیاری)</span>
            <input className="input" placeholder="همه دسته‌ها" value={category} onChange={e => setCategory(e.target.value)} />
          </label>
          <p className="text-xs leading-6 text-slate-600">
            {category.trim() ? "شماره‌ها در این بازه بر اساس محصولات فعال و نیازمند بررسی در همین دسته محاسبه می‌شوند." : "شماره‌ها مربوط به فهرست کامل محصولات هستند. محصولات متوقف استعلام نمی‌شوند."}
          </p>
          <RunButton cardRangeFrom={start} cardRangeTo={end} category={category.trim() || undefined}
            label="شروع استعلام" disabled={!valid} />
        </div>
      </ModalSheet>
    </>
  );
}

export function DecisionActions({
  decisionId,
  id,
  force = false,
  isBelowFloor = false,
  syncFailed = false,
  initialFinalPrice,
  initialBasePrice,
  initialDiscountPct,
  initialCampaignType,
  effectiveCost,
  hardFloor,
  quickPrices,
  onEditingChange,
  editing,
}: {
  editing?: boolean;
  onEditingChange?: (open: boolean) => void;
  decisionId?: number;
  id?: number;
  force?: boolean;
  isBelowFloor?: boolean;
  syncFailed?: boolean;
  initialFinalPrice?: number | null;
  initialBasePrice?: number | null;
  initialDiscountPct?: number | null;
  initialCampaignType?: string | null;
  effectiveCost?: number | null;
  hardFloor?: number | null;
  quickPrices?: Array<{ label: string; price: number }>;
}) {
  const targetId = decisionId ?? id ?? 0;
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [internalEdit, setShowEditPanel] = useState(false);
  const showEditPanel = !syncFailed && (editing ?? internalEdit);
  const toggleEdit = (open: boolean) => {
    setShowEditPanel(open);
    onEditingChange?.(open);
  };
  const [editFinalPrice, setEditFinalPrice] = useState(
    initialFinalPrice && initialFinalPrice > 0 ? String(Math.round(initialFinalPrice)) : "",
  );
  const [useDiscount, setUseDiscount] = useState(Boolean((initialDiscountPct ?? 0) > 0 && (initialBasePrice ?? 0) > (initialFinalPrice ?? 0)));
  const [editDiscountPct, setEditDiscountPct] = useState(
    initialDiscountPct && initialDiscountPct > 0 ? String(Math.round(initialDiscountPct)) : "10",
  );
  const [editCampaignType, setEditCampaignType] = useState(initialCampaignType ?? "none");

  const parsedFinal = Math.round(Number(editFinalPrice) || 0);
  const parsedPct = useDiscount ? Number(editDiscountPct) : 0;
  const invalidDiscount = useDiscount && (!Number.isInteger(parsedPct) || parsedPct < 1 || parsedPct > 60);
  const previewBasePrice =
    useDiscount && !invalidDiscount && parsedFinal > 0
      ? Math.round(parsedFinal / (1 - parsedPct / 100))
      : parsedFinal;
  const previewProfit =
    effectiveCost && effectiveCost > 0 && parsedFinal > 0 ? parsedFinal - effectiveCost : null;
  const effectiveBelowFloor = showEditPanel
    ? invalidDiscount || !parsedFinal || !Number.isInteger(Number(editFinalPrice)) || !effectiveCost || parsedFinal <= effectiveCost || parsedFinal < (hardFloor ?? 0)
    : isBelowFloor || !initialFinalPrice;
  const act = (action: "approve" | "reject" | "retry_sync") => {
    if (action !== "reject" && effectiveBelowFloor) return;
    const editPayload =
      action === "approve" && showEditPanel && parsedFinal > 0
        ? {
            finalPrice: parsedFinal,
            useDisplayDiscount: useDiscount,
            discountPct: useDiscount ? parsedPct : 0,
            campaignType: useDiscount ? editCampaignType : "none",
          }
        : {};

    start(async () => {
      setMsg(null);
      const { ok, data } = await safeJsonFetch(`/api/decisions/${targetId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          force,
          ...editPayload,
        }),
      });
      if (ok) toggleEdit(false);
      const text = String(data.message ?? (ok ? "انجام شد" : data.error ?? "خطا"));
      setMsg({ ok, text });
      if (ok) toast.success(text);
      else toast.error(text);
      router.refresh();
    });
  };

  return (
    <div className="flex w-full flex-col items-stretch gap-2 sm:w-auto sm:items-end">
      {!showEditPanel && <div className="flex flex-wrap items-center gap-2">
        {syncFailed ? (
          <button
            type="button"
            className="btn-primary flex-1 text-xs sm:flex-initial"
            disabled={pending || effectiveBelowFloor}
            onClick={() => act("retry_sync")}
          >
            {pending && <IconSpinner className="h-3.5 w-3.5" />}
            <span>تلاش مجدد ارسال به فروشگاه</span>
          </button>
        ) : (
          <button
            type="button"
            className={`flex-1 sm:flex-initial ${effectiveBelowFloor ? "btn-danger text-xs" : "btn-success"}`}
            disabled={pending || effectiveBelowFloor}
            onClick={() => act("approve")}
          >
            {pending && <IconSpinner className="h-3.5 w-3.5" />}
            <span>
              {effectiveBelowFloor ? "قیمت نیاز به اصلاح دارد" : "تأیید و اعمال"}
            </span>
          </button>
        )}
        {!syncFailed && (
          <button
            type="button"
            className="btn-secondary flex-1 text-xs sm:flex-initial"
            disabled={pending}
            onClick={() => toggleEdit(true)}
          >
            ویرایش قیمت و تخفیف
          </button>
        )}
        <button
          type="button"
          className="btn-secondary flex-1 sm:flex-initial"
          disabled={pending}
          onClick={() => act("reject")}
        >
          رد
        </button>
      </div>}

      {msg && (
        <span className={`text-xs font-medium break-words ${msg.ok ? "text-emerald-700" : "text-rose-700"}`}>
          {msg.text}
        </span>
      )}

      {showEditPanel && (
        <div className="w-full space-y-2.5 rounded-xl border border-indigo-200 bg-indigo-50/70 p-3 text-right sm:w-96">
          <div className="text-xs font-bold text-indigo-900">
            ویرایش قیمت و تخفیف
          </div>
          {quickPrices && quickPrices.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {quickPrices.map((qp) => (
                <button
                  key={`${qp.label}-${qp.price}`}
                  type="button"
                  onClick={() => setEditFinalPrice(String(Math.round(qp.price)))}
                  className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                    parsedFinal === Math.round(qp.price)
                      ? "border-indigo-500 bg-indigo-600 text-white"
                      : "border-indigo-200 bg-white text-indigo-900 hover:bg-indigo-100"
                  }`}
                >
                  {qp.label}: {Math.round(qp.price).toLocaleString("fa-IR")}
                </button>
              ))}
            </div>
          )}
          <div>
            <label className="label text-[11px]">قیمت فروش (تومان)</label>
            <input
              aria-label="قیمت فروش (تومان)"
              type="number"
              min={1}
              className="input num text-xs"
              value={editFinalPrice}
              onChange={(e) => setEditFinalPrice(e.target.value)}
            />
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-800">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-slate-300 text-indigo-600"
              checked={useDiscount}
              onChange={(e) => setUseDiscount(e.target.checked)}
            />
            <span>نمایش تخفیف خط‌خورده (سقف معیار + درصد تخفیف) در سایت</span>
          </label>
          {useDiscount && (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="label text-[11px]">درصد تخفیف نمایشی (٪)</label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  aria-label="درصد تخفیف"
                  className="input num text-xs"
                  value={editDiscountPct}
                  onChange={(e) => setEditDiscountPct(e.target.value)}
                />
              </div>
              <div>
                <label className="label text-[11px]">نوع کمپین سایت</label>
                <select
                  className="input text-xs"
                  aria-label="نوع کمپین"
                  value={editCampaignType}
                  onChange={(e) => setEditCampaignType(e.target.value)}
                >
                  <option value="none">عادی (خط‌خورده بدون کمپین)</option>
                  <option value="flash">پیشنهاد لحظه‌ای</option>
                  <option value="featured">پیشنهاد شگفت‌انگیز</option>
                  <option value="timed_sale">فرصت زمان‌دار</option>
                </select>
              </div>
            </div>
          )}
          <div className="rounded-lg bg-white/80 px-2.5 py-2 text-[11px] leading-5 text-slate-700">
            <div>
              سقف خط‌خورده محاسبه‌شده:{" "}
              <strong className="num text-slate-900">
                {previewBasePrice > 0 ? `${previewBasePrice.toLocaleString("fa-IR")} تومان` : "—"}
              </strong>{" "}
              {useDiscount ? `(${parsedPct.toLocaleString("fa-IR")}٪ تخفیف)` : "(بدون تخفیف نمایشی)"}
            </div>
            {previewProfit !== null && (
              <div>
                اختلاف با بهای خرید:{" "}
                <strong className={`num ${previewProfit > 0 ? "text-emerald-700" : "text-rose-700"}`}>
                  {previewProfit.toLocaleString("fa-IR")} تومان
                </strong>
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {effectiveBelowFloor && <p role="alert" className="w-full text-xs leading-6 text-rose-700">
              {invalidDiscount ? "درصد تخفیف باید عدد صحیح بین ۱ و ۶۰ باشد." : !effectiveCost ? "ابتدا بهای خرید را ثبت کنید." :
              `حداقل قیمت فروش ${Math.max(effectiveCost + 1, hardFloor ?? 0).toLocaleString("fa-IR")} تومان است. قیمت را به تومان و بدون اعشار وارد کنید.`}
            </p>}
            <button
              type="button"
              className={`flex-1 text-xs sm:flex-initial ${effectiveBelowFloor ? "btn-danger" : "btn-success"}`}
              disabled={pending || effectiveBelowFloor}
              onClick={() => act("approve")}
            >
              {pending && <IconSpinner className="h-3.5 w-3.5" />}
              <span>ذخیره و تأیید نهایی</span>
            </button>
            <button
              type="button"
              className="btn-secondary flex-1 text-xs sm:flex-initial"
              disabled={pending}
              onClick={() => toggleEdit(false)}
            >
              بستن
            </button>
          </div>
        </div>
      )}

    </div>
  );
}

export function RelinkTorobAction({
  decisionId,
  initialTorobUrl,
  canConfirmCurrent = false,
}: {
  decisionId: number;
  initialTorobUrl?: string | null;
  canConfirmCurrent?: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [torobUrl, setTorobUrl] = useState(initialTorobUrl ?? "");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const submitRelink = (overrideUrl?: string, confirmIdentity = false) => {
    const clean = (overrideUrl ?? torobUrl).trim();
    if (!clean) return;
    start(async () => {
      setMsg(null);
      const { ok, data } = await safeJsonFetch(`/api/decisions/${decisionId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "relink_torob",
          torobUrl: clean,
          confirmIdentity,
        }),
      });
      const text = String(data.message ?? (ok ? "لینک ترب اصلاح و استعلام مجدد انجام شد" : data.error ?? "خطا در اصلاح لینک ترب"));
      setMsg({ ok, text });
      if (ok) toast.success(text);
      else toast.error(text);
      router.refresh();
    });
  };

  return (
    <div className="mt-2.5 space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-slate-700">
          لینک کارت ترب برای استعلام مجدد
        </span>
        {canConfirmCurrent && initialTorobUrl && (
          <button
            type="button"
            className="btn-success btn-sm text-[11px]"
            disabled={pending}
            onClick={() => submitRelink(initialTorobUrl, true)}
          >
            {pending && <IconSpinner className="h-3 w-3" />}
            <span>تأیید هویت این کارت و استعلام مجدد</span>
          </button>
        )}
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          className="input flex-1 text-xs"
          dir="ltr"
          placeholder="https://torob.com/p/..."
          value={torobUrl}
          onChange={(e) => setTorobUrl(e.target.value)}
        />
        <button
          type="button"
          className="btn-primary shrink-0 text-xs"
          disabled={pending || !torobUrl.trim()}
          onClick={() => submitRelink()}
        >
          {pending && <IconSpinner className="h-3.5 w-3.5" />}
          <span>اتصال و استعلام مجدد</span>
        </button>
      </div>
      {msg && (
        <div className={`text-xs font-medium ${msg.ok ? "text-emerald-700" : "text-rose-700"}`}>{msg.text}</div>
      )}
    </div>
  );
}

export function ProductStatusToggle({ id, status }: { id: number; status: string }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const next = status === "paused" ? "active" : "paused";
  return (
    <button
      type="button"
      className="btn-secondary"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const { ok, data } = await safeJsonFetch(`/api/products/${id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ status: next }),
          });
          if (ok) {
            toast.success(next === "active" ? "قیمت‌گذاری محصول فعال شد" : "قیمت‌گذاری محصول متوقف شد");
          } else {
            toast.error(String(data.error ?? "خطا در تغییر وضعیت محصول"));
          }
          router.refresh();
        })
      }
    >
      {pending && <IconSpinner className="h-4 w-4" />}
      <span className="max-sm:text-xs">{status === "paused" ? "فعال‌سازی" : "توقف قیمت‌گذاری"}</span>
    </button>
  );
}

export function DeleteProductButton({ id, name }: { id: number; name?: string }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [confirmOpen, setConfirmOpen] = useState(false);

  const remove = () =>
    start(async () => {
      const { ok, data } = await safeJsonFetch(`/api/products/${id}`, { method: "DELETE" });
      if (ok) {
        toast.success("محصول با موفقیت حذف شد");
        setConfirmOpen(false);
        router.push("/products");
        router.refresh();
      } else {
        toast.error(String(data.error ?? "خطا در حذف محصول"));
      }
    });

  return (
    <>
      <button
        type="button"
        className="btn-secondary border-rose-200 text-rose-700 hover:bg-rose-50"
        disabled={pending}
        onClick={() => setConfirmOpen(true)}
      >
        {pending && <IconSpinner className="h-4 w-4" />}
        <span>حذف محصول</span>
      </button>

      <ConfirmDialog
        open={confirmOpen}
        title="حذف کارت محصول"
        description={`آیا از حذف ${name ? `«${name}»` : "این محصول"} و تمام تاریخچه تصمیم‌های آن مطمئن هستید؟ این عمل قابل بازگشت نیست.`}
        confirmLabel="بله، حذف شود"
        tone="danger"
        busy={pending}
        onConfirm={remove}
        onCancel={() => setConfirmOpen(false)}
      />
    </>
  );
}
