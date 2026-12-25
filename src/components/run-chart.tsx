"use client";

import Link from "next/link";
import { useState } from "react";
import { faNum } from "@/lib/format";
import { IconChevronLeft, IconRuns } from "./icons";

type Run = {
  id: number;
  date: string;
  applied: number;
  pendingReview: number;
  failed: number;
  runMode: string;
};

const series = [
  { key: "applied", label: "اعمال‌شده", color: "#6955e9" },
  { key: "pendingReview", label: "در انتظار بررسی", color: "#ffb453" },
  { key: "failed", label: "رد، خطا یا در صف ارسال", color: "#f47788" },
] as const;

export function RunChart({ runs }: { runs: Run[] }) {
  const [limit, setLimit] = useState(10);
  const visible = runs.slice(0, limit).reverse();
  const max = Math.max(1, ...visible.map(r => r.applied + r.pendingReview + r.failed));
  const step = Math.ceil(max / 4);
  const ticks = Math.ceil(max / step);
  return (
    <section className="card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold">نتیجه استعلام‌ها</h2>
        {runs.length > 5 && (
          <select aria-label="تعداد استعلام‌ها" className="rounded-lg border border-slate-200 px-2 py-1.5 text-xs text-slate-600"
            value={limit} onChange={e => setLimit(Number(e.target.value))}>
            <option value={10}>{faNum(runs.length)} اجرای اخیر</option>
            <option value={5}>۵ اجرای اخیر</option>
          </select>
        )}
      </div>
      {!runs.length ? (
        <div className="grid min-h-44 place-items-center content-center gap-3 text-sm text-slate-500">
          <IconRuns className="size-9 text-indigo-500" />هنوز استعلامی ثبت نشده است.
        </div>
      ) : (
        <>
          <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-[11px] text-slate-600">
            {series.map(s => <span className="inline-flex items-center gap-1.5" key={s.key}>
              <span className="size-2.5 rounded-full" style={{background: s.color}} />{s.label}
            </span>)}
          </div>
          <div dir="ltr" className="relative mt-6 mb-7 ml-8 flex h-36">
            {Array.from({length: ticks + 1}, (_, i) => (
              <div key={i} className="absolute inset-x-0 border-t border-dashed border-slate-200" style={{bottom: i * 100 / ticks + "%"}}>
                <span className="absolute right-full mr-2 -translate-y-1/2 text-[11px] text-slate-500">{faNum(step * i)}</span>
              </div>
            ))}
            {visible.map((r, i) => {
              const mode = r.runMode === "live" ? "عملیاتی" : r.runMode === "shadow" ? "سایه" : "شبیه‌سازی";
              const summary = series.map(s => `${s.label} ${faNum(r[s.key])}`).join(" · ");
              return (
                <Link key={r.id} href={`/runs?run=${r.id}`}
                  aria-label={`اجرای ${faNum(r.id)}، ${mode}، ${r.date}، ${summary}`}
                  className="group relative flex min-w-0 flex-1 flex-col-reverse items-center rounded-t-lg hover:bg-indigo-50/70 focus-visible:bg-indigo-50">
                  {series.map(s => r[s.key] > 0 && (
                    <span key={s.key} className="w-[55%] max-w-10 last-of-type:rounded-t-md"
                      style={{height: r[s.key] * 100 / (ticks * step) + "%", background: s.color}} />
                  ))}
                  <small className="absolute top-full mt-2 w-full truncate text-center text-[11px] text-slate-600">#{faNum(r.id)}</small>
                  <div dir="rtl" className={`pointer-events-none absolute bottom-1/2 z-10 hidden w-40 rounded-xl bg-slate-900 p-3 text-xs leading-6 text-white shadow-lg group-hover:block group-focus-visible:block ${i < visible.length / 2 ? "left-0" : "right-0"}`}>
                    <b>#{faNum(r.id)} · {mode}</b><br />{r.date}<br />{summary}
                  </div>
                </Link>
              );
            })}
          </div>
          <Link href="/runs" className="inline-flex items-center gap-1 pt-1 text-xs font-semibold text-indigo-700">
            تاریخچه استعلام‌ها<IconChevronLeft className="size-3.5" />
          </Link>
        </>
      )}
    </section>
  );
}
