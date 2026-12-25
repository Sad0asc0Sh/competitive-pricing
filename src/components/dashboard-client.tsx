"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  searchKey,
  campaignShortLabel,
  campaignColor,
  faNum,
  pct,
  statusColor,
  statusLabel,
  toman,
} from "@/lib/format";
import { IconChevronDown, IconSearch, IconProducts } from "./icons";
import { EmptyState } from "./ui";

export interface DashboardDecisionItem {
  id: number;
  productId: number;
  name: string;
  sku: string;
  status: string;
  finalPrice: number | null;
  basePrice: number | null;
  discountPct: number | null;
  campaignType: string | null;
  campaignName: string | null;
  showInFeatured: boolean;
  localLowestValid: number | null;
  lowestValid: number | null;
  hardFloorPrice: number | null;
  effectiveCostPrice: number | null;
  projectedLocalRank: number | null;
  projectedNationalRank: number | null;
  netProfitToman: number | null;
  netMarginPct: number | null;
  createdAt: string;
}

type StatusFilter = "all" | "applied" | "pending_review" | "issues";

export function DashboardDecisionsSection({ decisions }: { decisions: DashboardDecisionItem[] }) {
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [query, setQuery] = useState("");
  const [expandedId, setExpandedId] = useState<number | null>(null);

  const counts = useMemo(() => {
    let applied = 0;
    let pending = 0;
    let issues = 0;
    for (const d of decisions) {
      if (d.status === "applied") applied++;
      else if (d.status === "pending_review") pending++;
      else if (["rejected", "failed", "sync_failed", "pending_sync"].includes(d.status)) issues++;
    }
    return { all: decisions.length, applied, pending, issues };
  }, [decisions]);

  const filtered = useMemo(() => {
    const q = searchKey(query);
    return decisions.filter((d) => {
      if (filter === "applied" && d.status !== "applied") return false;
      if (filter === "pending_review" && d.status !== "pending_review") return false;
      if (filter === "issues" && !["rejected", "failed", "sync_failed", "pending_sync"].includes(d.status)) return false;
      if (q && !searchKey(d.name).includes(q) && !searchKey(d.sku).includes(q)) return false;
      return true;
    });
  }, [decisions, filter, query]);

  if (!decisions.length) return (
    <section className="card">
      <EmptyState icon={<IconProducts />} title="هنوز محصولی برای قیمت‌گذاری ندارید"
        action={<Link href="/settings?tab=connectors" className="btn-secondary">تنظیم اتصال فروشگاه</Link>} />
    </section>
  );

  const chips: { key: StatusFilter; label: string; count: number }[] = [
    { key: "all", label: "همه", count: counts.all },
    { key: "applied", label: "اعمال‌شده", count: counts.applied },
    { key: "pending_review", label: "در انتظار بازبینی", count: counts.pending },
    { key: "issues", label: "رد، خطا یا صف ارسال", count: counts.issues },
  ];

  return (
    <section className="card space-y-4">
      <div className="flex flex-wrap items-center gap-2 sm:justify-between">
        <div>
          <h2 className="text-base font-bold text-slate-900">آخرین پیشنهادهای قیمت</h2>
        </div>
        <span className="text-xs text-slate-500">{faNum(decisions.length)} تصمیم اخیر</span>
      </div>

      {/* فیلتر چیپی + جستجو */}
      <div className="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap items-center gap-1.5 pb-0.5">
          {chips.map((c) => (
            <button
              key={c.key}
              type="button"
              aria-pressed={filter === c.key}
              onClick={() => setFilter(c.key)}
              className={`chip ${filter === c.key ? "chip-active" : ""}`}
            >
              <span>{c.label}</span>
              <span className={`num text-[11px] ${filter === c.key ? "text-indigo-100" : "text-slate-500"}`}>
                ({faNum(c.count)})
              </span>
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-64">
          <IconSearch className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            className="input pr-9 text-xs"
            type="search" aria-label="جستجو در تصمیم‌های اخیر" placeholder="نام یا کد محصول"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="تصمیمی مطابق فیلتر فعلی یافت نشد"
          action={<button type="button" className="btn-secondary btn-sm" onClick={() => { setQuery(""); setFilter("all"); }}>پاک کردن فیلترها</button>}
        />
      ) : (
        <>
          {/* نمای موبایل و تبلت */}
          <div className="space-y-3 lg:hidden">
            {filtered.map((d) => {
              const isExpanded = expandedId === d.id;
              return (
                <div key={d.id} className="m-row space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <Link href={`/products/${d.productId}`} className="block text-sm leading-6 font-bold text-indigo-700">
                        {d.name}
                      </Link>
                      <div className="mt-0.5 text-xs text-slate-500">{d.sku}</div>
                    </div>
                    <span className={`badge shrink-0 ${statusColor[d.status] ?? "bg-slate-100 text-slate-700"}`}>
                      {statusLabel[d.status] ?? d.status}
                    </span>
                  </div>

                  {/* باکس قیمت برجسته */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2">
                    <div>
                      <div className="text-[11px] text-slate-500">قیمت پیشنهادی</div>
                      <div className="num text-base font-extrabold text-emerald-700">{toman(d.finalPrice)}</div>
                    </div>
                    <div className="text-left">
                      {(d.discountPct ?? 0) > 0 && <div className="num text-xs text-slate-500 line-through">{toman(d.basePrice)}</div>}
                      <div className="mt-0.5 flex items-center justify-end gap-1.5">
                        {(d.discountPct ?? 0) > 0 && <span className="num rounded-md bg-rose-100 px-1.5 py-0.5 text-[11px] font-bold text-rose-700">
                          {pct(d.discountPct, 0)}
                        </span>}
                        <span
                          className={`badge border text-[11px] ${campaignColor[d.campaignType ?? "none"] ?? "bg-slate-100"}`}
                        >
                          {d.campaignName || campaignShortLabel[d.campaignType ?? "none"] || "عادی"}
                        </span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    onClick={() => setExpandedId(isExpanded ? null : d.id)}
                    className="flex w-full items-center justify-between rounded-lg px-1 py-3 text-xs font-medium text-indigo-700 hover:bg-indigo-50/60"
                  >
                    <span>{isExpanded ? "بستن جزئیات بازار و سود" : "نمایش کف مشهد/ترب، رتبه و سود"}</span>
                    <IconChevronDown className={`h-4 w-4 transition-transform ${isExpanded ? "rotate-180" : ""}`} />
                  </button>

                  {isExpanded && (
                    <div className="space-y-1 border-t border-slate-100 pt-2">
                      <div className="m-row-kv">
                        <span>کف مجاز فروش</span>
                        <span className="num text-slate-700">{toman(d.hardFloorPrice)}</span>
                      </div>
                      <div className="m-row-kv">
                        <span>کف مشهد / ترب</span>
                        <span className="num text-xs">
                          {toman(d.localLowestValid)} / {toman(d.lowestValid)}
                        </span>
                      </div>
                      <div className="m-row-kv">
                        <span>رتبه مشهد / ترب</span>
                        <span className="num text-xs">
                          مشهد {d.projectedLocalRank != null ? `#${faNum(d.projectedLocalRank)}` : "—"} | ترب{" "}
                          {d.projectedNationalRank != null ? `#${faNum(d.projectedNationalRank)}` : "—"}
                        </span>
                      </div>
                      <div className="m-row-kv">
                        <span>سود خالص</span>
                        <span className="num text-xs">
                          {toman(d.netProfitToman)} ({pct(d.netMarginPct)})
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* جدول دسکتاپ با اسکرول ایمن */}
          <div className="table-scroll hidden lg:block">
            <table className="data">
              <thead>
                <tr>
                  <th>محصول</th>
                  <th>کف مجاز فروش</th>
                  <th>کمترین قیمت رقیب</th>
                  <th>قیمت پیشنهادی</th>
                  <th>تخفیف و کمپین</th>
                  <th>سود خالص</th>
                  <th>وضعیت</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((d) => (
                  <tr key={d.id}>
                    <td className="min-w-32 max-w-[240px]">
                      <Link href={`/products/${d.productId}`} className="block font-semibold leading-6 text-slate-800 hover:text-indigo-700 hover:underline">
                        {d.name}
                      </Link>
                      <div className="text-xs text-slate-500">{d.sku}</div>
                    </td>
                    <td className="num font-medium text-slate-700">{toman(d.hardFloorPrice)}</td>
                    <td className="num">{toman(d.lowestValid)}</td>
                    <td className="num font-bold text-emerald-700">{toman(d.finalPrice)}</td>
                    <td>
                      <span className={`badge border ${campaignColor[d.campaignType ?? "none"] ?? "bg-slate-100"}`}>
                        {(d.discountPct ?? 0) > 0 && `${pct(d.discountPct, 0)} · `}{d.campaignName || campaignShortLabel[d.campaignType ?? "none"]}
                      </span>
                      {d.showInFeatured && (
                        <div className="mt-0.5 text-[10px] font-medium text-indigo-700">★ منتخب صفحه اصلی</div>
                      )}
                    </td>
                    <td className="num text-xs font-medium">
                      {toman(d.netProfitToman)} ({pct(d.netMarginPct)})
                    </td>
                    <td>
                      <span className={`badge ${statusColor[d.status] ?? "bg-slate-100 text-slate-700"}`}>
                        {statusLabel[d.status] ?? d.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
