import type { OfferRadarStatus } from "@/lib/pricing/types";

export const radarLabels: Record<OfferRadarStatus, string> = {
  included: "بازار معتبر تحت رصد",
  own_shop: "فروشگاه خودمان",
  identity_review: "در انتظار تأیید هویت پنل یا فروشنده",
  market_excluded: "حذف بازاری",
  identity_mismatch: "عدم تطابق هویت",
};

const colors: Record<OfferRadarStatus, string> = {
  included: "bg-emerald-100 text-emerald-800",
  own_shop: "bg-indigo-100 text-indigo-800",
  identity_review: "bg-amber-100 text-amber-900",
  market_excluded: "bg-slate-200 text-slate-700",
  identity_mismatch: "bg-rose-100 text-rose-800",
};

export function isExcludedStatus(status: OfferRadarStatus) {
  return status === "market_excluded" || status === "identity_mismatch";
}

export function OfferRadarBadge({ status, reason }: { status: OfferRadarStatus; reason?: string | null }) {
  return (
    <div className="max-w-xs whitespace-normal">
      <span className={`badge ${colors[status]}`}>{radarLabels[status]}</span>
      {status !== "own_shop" && status !== "included" && reason && (
        <div className="mt-1 text-xs leading-5 text-slate-600">{reason}</div>
      )}
    </div>
  );
}
