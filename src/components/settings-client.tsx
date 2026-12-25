"use client";

import type { PricingProfile, Schedule, StoreConnector } from "@/db/schema";
import type { AIStatus } from "@/lib/ai/config";
import type { BackupSummaryReport } from "@/lib/backup/types";
import type { TorobRelayStatus } from "@/lib/torob-relay/config";
import { useSearchParams } from "next/navigation";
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
  const raw = useSearchParams().get("tab");
  const tab = raw === "ai" || raw === "torob" || raw === "profiles" || raw === "schedules" || raw === "connectors" || raw === "backup" ? raw : initialTab;
  const setTab = (next: SettingsTab) => {
    if (next !== tab) window.history.pushState(null, "", `/settings?tab=${next}`);
  };
  const [restoreEpoch, setRestoreEpoch] = useState(0);
  const activeProfile = profiles.find((profile) => profile.isDefault) ?? profiles[0];

  return (
    <div className="space-y-5 sm:space-y-6">
      <h1 className="text-xl font-extrabold sm:text-2xl">تنظیمات</h1>

      <SegmentedTabs<SettingsTab>
        value={tab}
        onChange={setTab}
        items={[
          { key: "ai", label: "هوش مصنوعی" },
          { key: "torob", label: "اتصال ترب" },
          { key: "profiles", label: "پروفایل‌ها", count: profiles.length },
          { key: "schedules", label: "زمان‌بندی", count: schedules.length },
          { key: "connectors", label: "اتصال فروشگاه", count: connectors.length },
          { key: "backup", label: "پشتیبان‌گیری" },
        ]}
      />

      {tab === "ai" && (
        <section className="space-y-3">
          <h2 className="text-base font-bold text-slate-900 sm:text-lg">
            کلیدهای هوش مصنوعی و ناظر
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
            پشتیبان‌گیری و بازیابی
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
