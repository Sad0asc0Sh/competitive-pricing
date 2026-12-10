"use client";

import type { PricingProfile, Schedule, StoreConnector } from "@/db/schema";
import type { AIStatus } from "@/lib/ai/config";
import type { BackupSummaryReport } from "@/lib/backup/types";
import type { TorobRelayStatus } from "@/lib/torob-relay/config";
import { useState } from "react";
import { BackupRestorePanel } from "./backup-panel";
import { AISettingsPanel, ConnectorEditor, ProfileEditor, ScheduleEditor, TorobRelayPanel } from "./settings-panels";
import { SegmentedTabs } from "./ui";

export type SettingsTab = "ai" | "torob" | "profiles" | "schedules" | "connectors" | "backup";

export function SettingsClient({
  aiStatus,
  torobRelayStatus,
  backupSummary,
  initialTab = "ai",
  profiles,
  schedules,
  connectors,
}: {
  aiStatus: AIStatus;
  torobRelayStatus: TorobRelayStatus;
  backupSummary: BackupSummaryReport | null;
  initialTab?: SettingsTab;
  profiles: PricingProfile[];
  schedules: Schedule[];
  connectors: StoreConnector[];
}) {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [restoreEpoch, setRestoreEpoch] = useState(0);
  const activeProfile = profiles.find((profile) => profile.isDefault) ?? profiles[0];

  return (
    <div className="space-y-5 sm:space-y-6">
      <div className="min-w-0 space-y-2">
        <h1 className="text-lg font-extrabold text-slate-900 sm:text-2xl">تنظیمات موتور قیمت‌گذاری</h1>
        <p className="text-xs leading-6 text-slate-500 sm:text-sm">
          همه پارامترهای الگوریتم، رله اتصال به ترب، کلیدهای هوش مصنوعی، زمان‌بندی‌ها، اتصال به فروشگاه و بکاپ و بازیابی امن کل سیستم از این بخش قابل مدیریت است.
        </p>
        <div className="flex flex-wrap gap-2 text-xs">
          <span
            className={`badge ${
              aiStatus.ai.configured ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"
            }`}
          >
            هوش مصنوعی: {aiStatus.ai.configured ? `فعال (${aiStatus.ai.model})` : "غیرفعال"}
          </span>
          <span
            className={`badge ${
              aiStatus.subq.configured ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-700"
            }`}
          >
            ناظر SubQ SystemOne: {aiStatus.subq.configured ? `متصل (${aiStatus.subq.model})` : "موتور آنی محلی"}
          </span>
          <span
            className={`badge ${
              torobRelayStatus.configured && torobRelayStatus.enabled
                ? "bg-emerald-100 text-emerald-800"
                : "bg-slate-100 text-slate-700"
            }`}
          >
            رله ترب:{" "}
            {torobRelayStatus.configured && torobRelayStatus.enabled
              ? torobRelayStatus.mode === "encrypted_relay"
                ? "رله امن (کلید)"
                : "رله HTTPS"
              : "مستقیم"}
          </span>
          <button
            type="button"
            onClick={() => setTab("backup")}
            className="badge bg-indigo-50 text-indigo-800 border border-indigo-200 transition hover:bg-indigo-100"
          >
            🛡️ بکاپ و بازیابی امن
          </button>
        </div>
      </div>

      <SegmentedTabs<SettingsTab>
        value={tab}
        onChange={setTab}
        items={[
          { key: "ai", label: "هوش مصنوعی و ناظر" },
          { key: "torob", label: "رله ایران (ترب)" },
          { key: "profiles", label: "پروفایل‌های موتور", count: profiles.length },
          { key: "schedules", label: "زمان‌بندی خودکار", count: schedules.length },
          { key: "connectors", label: "اتصال فروشگاه", count: connectors.length },
          { key: "backup", label: "بکاپ و بازیابی امن" },
        ]}
      />

      {tab === "ai" && (
        <section className="space-y-3">
          <h2 className="text-base font-bold text-slate-900 sm:text-lg">
            هوش مصنوعی و توکن‌های API (ذخیره امن در دیتابیس)
          </h2>
          {activeProfile?.config.supervisor?.mode === "local_instant_only" && (
            <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-6 text-amber-950 sm:text-sm">
              <p>
                پروفایل «{activeProfile.name}» در حالت فقط محلی است. برای استفاده از SubQ، در پروفایل ناظر را فعال کنید،
                حالت «ترکیبی SubQ API + موتور آنی محلی» را انتخاب کنید و پروفایل را ذخیره کنید.
                {!aiStatus.subq.configured && " کلید API ناظر را در همین صفحه ثبت کنید."}
              </p>
              <button type="button" onClick={() => setTab("profiles")} className="font-semibold underline underline-offset-2">
                رفتن به پروفایل‌های موتور
              </button>
            </div>
          )}
          <AISettingsPanel key={`ai-${restoreEpoch}-${aiStatus.ai.apiKeyHint}-${aiStatus.subq.apiKeyHint}`} initial={aiStatus} />
        </section>
      )}

      {tab === "torob" && (
        <section className="space-y-3">
          <h2 className="text-base font-bold text-slate-900 sm:text-lg">
            رله اتصال امن به ترب (سرور مسکونی ایران)
          </h2>
          <TorobRelayPanel key={`torob-${restoreEpoch}-${torobRelayStatus.url}-${torobRelayStatus.keyHint}`} initial={torobRelayStatus} />
        </section>
      )}

      {tab === "profiles" && (
        <section className="space-y-3">
          <h2 className="text-base font-bold text-slate-900 sm:text-lg">پروفایل‌های قیمت‌گذاری</h2>
          <ProfileEditor key={`profiles-${restoreEpoch}-${profiles.length}`} profiles={profiles} />
        </section>
      )}

      {tab === "schedules" && (
        <section className="card space-y-3">
          <h2 className="text-base font-bold text-slate-900 sm:text-lg">زمان‌بندی استعلام خودکار</h2>
          <ScheduleEditor key={`schedules-${restoreEpoch}-${schedules.length}`} items={schedules} />
        </section>
      )}

      {tab === "connectors" && (
        <section className="space-y-3">
          <h2 className="text-base font-bold text-slate-900 sm:text-lg">اتصال به فروشگاه (وب‌سرویس)</h2>
          <ConnectorEditor key={`connectors-${restoreEpoch}-${connectors.length}`} items={connectors} />
          <p className="text-xs leading-6 text-slate-500">
            مقادیر می‌توانند از متغیرهای محیطی هم خوانده شوند:{" "}
            <code dir="ltr" className="rounded bg-slate-100 px-1 py-0.5 text-[11px] break-all">
              WC_BASE_URL, WC_CONSUMER_KEY, WC_CONSUMER_SECRET
            </code>{" "}
            یا{" "}
            <code dir="ltr" className="rounded bg-slate-100 px-1 py-0.5 text-[11px] break-all">
              STORE_WEBHOOK_URL, STORE_WEBHOOK_SECRET
            </code>
            .
          </p>
        </section>
      )}

      {tab === "backup" && (
        <section className="space-y-3">
          <h2 className="text-base font-bold text-slate-900 sm:text-lg">
            بکاپ کامل و بازیابی امن کل سیستم (دیتابیس، کلیدهای API و تنظیمات)
          </h2>
          <BackupRestorePanel
            initialSummary={backupSummary}
            onRestored={() => setRestoreEpoch((n) => n + 1)}
          />
        </section>
      )}
    </div>
  );
}
