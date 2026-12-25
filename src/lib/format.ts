import type { TorobInquiryStatus } from "./pricing/types";

export const toman = (n: number | null | undefined) => (n == null ? "—" : `${Math.round(n).toLocaleString("fa-IR")} تومان`);
export const faNum = (n: number | null | undefined, digits = 0) => (n == null ? "—" : Number(n).toLocaleString("fa-IR", { maximumFractionDigits: digits }));
export const pct = (n: number | null | undefined, digits = 1) => (n == null ? "—" : `${Number(n).toLocaleString("fa-IR", { maximumFractionDigits: digits })}٪`);
export const faDate = (d: Date | string | null | undefined) => {
  if (!d) return "—";
  const dt = d instanceof Date ? d : new Date(d);
  return Number.isNaN(dt.getTime()) ? "—" : dt.toLocaleString("fa-IR", { dateStyle: "short", timeStyle: "short" });
};

const PG_INT4_MAX = 2_147_483_647;

export function parsePositiveInt(raw: string | number | null | undefined): number | null {
  if (typeof raw === "number") {
    return Number.isSafeInteger(raw) && raw > 0 && raw <= PG_INT4_MAX ? raw : null;
  }
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const n = Number(trimmed);
  return Number.isSafeInteger(n) && n > 0 && n <= PG_INT4_MAX ? n : null;
}

export function toIsoString(d: Date | string | null | undefined, fallback = ""): string {
  if (!d) return fallback;
  const dt = d instanceof Date ? d : new Date(d);
  return Number.isNaN(dt.getTime()) ? fallback : dt.toISOString();
}

export const statusLabel: Record<string, string> = {
  applied: "اعمال شد",
  pending_review: "در انتظار بازبینی",
  pending_sync: "در صف ارسال",
  sync_failed: "خطای همگام‌سازی",
  superseded: "جایگزین‌شده",
  rejected: "رد شد",
  failed: "ناموفق",
  skipped: "صرف‌نظر شد",
  active: "فعال",
  paused: "متوقف",
  needs_review: "نیاز به بازبینی",
  running: "در حال اجرا",
  in_progress: "در حال اجرا",
  done: "پایان یافته",
};

export const torobStatusLabel: Record<TorobInquiryStatus, string> = {
  MATCH_CONFIRMED: "هویت تأیید شد",
  REVIEW_REQUIRED: "نیاز به بررسی هویت",
  IDENTITY_MISMATCH: "عدم تطابق هویت",
  EXTRACTION_INCOMPLETE: "استخراج ناقص",
  SOURCE_UNAVAILABLE: "منبع در دسترس نیست",
  NO_VALID_OFFERS: "پیشنهاد معتبر موجود نیست",
};

export const statusColor: Record<string, string> = {
  applied: "bg-emerald-100 text-emerald-800",
  pending_review: "bg-amber-100 text-amber-800",
  pending_sync: "bg-sky-100 text-sky-800",
  sync_failed: "bg-rose-100 text-rose-800",
  superseded: "bg-slate-100 text-slate-500",
  rejected: "bg-slate-200 text-slate-700",
  failed: "bg-rose-100 text-rose-800",
  skipped: "bg-slate-200 text-slate-700",
  active: "bg-emerald-100 text-emerald-800",
  paused: "bg-slate-200 text-slate-700",
  needs_review: "bg-amber-100 text-amber-800",
  running: "bg-sky-100 text-sky-800",
  in_progress: "bg-sky-100 text-sky-800",
  done: "bg-emerald-100 text-emerald-800",
};

export const campaignLabel: Record<string, string> = {
  flash: "پیشنهاد لحظه‌ای (صفحه اصلی)",
  featured: "پیشنهاد شگفت‌انگیز (صفحه اصلی)",
  timed_sale: "فرصت زمان‌دار (مالی و تخفیف / منتخب‌ها)",
  none: "بدون کمپین",
  auto: "تشخیص خودکار موتور",
};

export const campaignShortLabel: Record<string, string> = {
  flash: "لحظه‌ای",
  featured: "شگفت‌انگیز",
  timed_sale: "فرصت زمان‌دار",
  none: "عادی",
  auto: "خودکار",
};

export const campaignColor: Record<string, string> = {
  flash: "bg-amber-100 text-amber-900 border-amber-300",
  featured: "bg-rose-100 text-rose-800 border-rose-300",
  timed_sale: "bg-emerald-100 text-emerald-900 border-emerald-300",
  none: "bg-slate-100 text-slate-600 border-slate-200",
};

export const badgeThemeLabel: Record<string, string> = {
  "green-orange": "سبز - نارنجی (فروش ویژه)",
  "gold-red": "طلایی - قرمز (پیشنهاد لحظه‌ای)",
  "red-purple": "قرمز - بنفش (جشنواره / شگفت‌انگیز)",
};

export const strategyLabel: Record<string, string> = {
  single_competitor: "مقایسه با تنها رقیب معتبر",
  hold_own_price: "حفظ قیمت فروشگاه",
  national_rank1_undercut: "رتبه ۱ کل ترب و مشهد",
  local_city_rank1_undercut: "رتبه ۱ شهر مشهد",
  local_cluster_rank1: "صدر گروه فروشندگان مشهد",
  national_cluster_rank1: "صدر گروه فروشندگان ترب (سود کم، فروش زیاد)",
  high_trust_cluster_rank1: "صدر فروشندگان خوش‌امتیاز ترب",
  local_monopoly_leader: "تک‌فروشنده برتر مشهد",
  leader_sole_gap: "تبعیت از رهبر منفرد بازار (سقف شکاف)",
  market_maker_consensus: "قیمت‌گذار معیار بازار (کشف هوشمند بدون لیست خرید)",
  provisional_market_percentile: "قیمت موقت از صدک بازار (بدون قیمت خرید)",
  volume_floor_min_margin: "کف مجاز تامین (بیشترین فروش بدون ضرر)",
  rank1_undercut: "رتبه اول (زیر کف معتبر)",
  match_lowest: "برابر کف",
  reference: "قیمت مرجع بازار",
  cost_plus: "تمام‌شده همکار + سود هدف",
  no_data: "بدون داده",
  identity_unconfirmed: "نیازمند تأیید هویت",
};


/** Match Persian and Arabic keyboard variants and Latin product codes. */
export function searchKey(value: string) {
  return value.toLowerCase()
    .replace(/[يى]/g, "ی").replace(/ك/g, "ک")
    .replace(/[۰-۹٠-٩]/g, (digit) => String(digit.charCodeAt(0) & 15))
    .replace(/[\s\u200c]+/g, "");
}


/** Empty selections mean all hours/days, while an explicit zero is a valid selection. */
export function parseSelection(value: string, min: number, max: number): number[] | null {
  const tokens = value.split(/[,،]/).map(item => item.trim()).filter(Boolean);
  const result: number[] = [];
  for (const token of tokens) {
    if (!/^[0-9۰-۹٠-٩]+$/.test(token)) return null;
    const n = Number(searchKey(token));
    if (!Number.isSafeInteger(n) || n < min || n > max) return null;
    result.push(n);
  }
  return [...new Set(result)];
}
