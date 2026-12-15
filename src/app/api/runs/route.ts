import { requireAdminAuth } from "@/lib/auth";
import type { RawOffer } from "@/lib/pricing/types";
import { ProfileNotFoundError, requireProfile } from "@/lib/services/bootstrap";
import { listRunsWithDecisionCounts } from "@/lib/services/run-history";
import { isSingleShadowProfileRun, runPricing, type RunOptions } from "@/lib/services/runner";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(req: Request) {
  const denied = await requireAdminAuth(req);
  if (denied) return denied;

  try {
    const rows = await listRunsWithDecisionCounts();
    return NextResponse.json(rows);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "خطا در خواندن تاریخچه اجراها" },
      { status: 500 },
    );
  }
}

/**
 * POST /api/runs
 * Manual forced or extended discovery is limited to one explicit product.
 * اجرای دستی موتور قیمت (همه محصولات فعال، رنج مشخصی از کارت‌ها یا زیرمجموعه انتخابی)
 */
export async function POST(req: Request) {
  const denied = await requireAdminAuth(req);
  if (denied) return denied;

  try {
    const body = (await req.json().catch(() => null)) as {
      productIds?: number[];
      category?: string;
      cardRangeFrom?: number;
      cardRangeTo?: number;
      runMode?: "live" | "shadow" | "simulate";
      profileId?: number;
      forceDeepDiscovery?: boolean;
      discoveryMode?: "interactive" | "extended";
      isSimulated?: boolean;
      manualOffers?: { shopName: string; price: number; lastChangedDaysAgo?: number; isAd?: boolean; inStock?: boolean }[];
    };
    if (!body || typeof body !== "object" || Array.isArray(body) ||
        (body.runMode !== undefined && !["live", "shadow", "simulate"].includes(body.runMode)) ||
        (body.isSimulated !== undefined && typeof body.isSimulated !== "boolean") ||
        (body.manualOffers !== undefined && !Array.isArray(body.manualOffers)) ||
        (body.forceDeepDiscovery !== undefined && typeof body.forceDeepDiscovery !== "boolean") ||
        (body.discoveryMode !== undefined && !["interactive", "extended"].includes(body.discoveryMode))) {
      return NextResponse.json({ error: "درخواست استعلام نامعتبر است" }, { status: 400 });
    }
    if (body.forceDeepDiscovery === true || body.discoveryMode === "extended") {
      const ids = body.productIds;
      if (!Array.isArray(ids) || ids.length !== 1 || !Number.isInteger(ids[0]) || ids[0] <= 0 ||
          "category" in body || "cardRangeFrom" in body || "cardRangeTo" in body) {
        return NextResponse.json({ error: "برای کشف عمیق فقط یک شناسهٔ معتبر محصول بفرستید" }, { status: 400 });
      }
    }
    if (body.profileId !== undefined) {
      if (!isSingleShadowProfileRun(body)) {
        return NextResponse.json({ error: "انتخاب پروفایل فقط برای اجرای سایه روی یک محصول مجاز است" }, { status: 400 });
      }
      await requireProfile(body.profileId);
    }
    const manualOffers: RawOffer[] | undefined = body.manualOffers?.map((o) => ({
      shopName: o.shopName,
      price: Number(o.price),
      lastChangedAt: o.lastChangedDaysAgo != null ? new Date(Date.now() - Number(o.lastChangedDaysAgo) * 86400000) : null,
      isAd: !!o.isAd,
      inStock: o.inStock !== false,
    }));
    const runOpts: RunOptions = {
      trigger: "manual",
      productIds: body.productIds,
      profileId: body.profileId,
      forceDeepDiscovery: body.forceDeepDiscovery,
      discoveryMode: body.discoveryMode,
      category: body.category,
      cardRangeFrom: body.cardRangeFrom ? Number(body.cardRangeFrom) : undefined,
      cardRangeTo: body.cardRangeTo ? Number(body.cardRangeTo) : undefined,
      manualOffers,
      ...(body.runMode ? { runMode: body.runMode } : {}),
      ...(typeof body.isSimulated === "boolean" ? { isSimulated: body.isSimulated } : {}),
    };
    const summary = await runPricing(runOpts);
    if (summary.errorCode === "PROFILE_NOT_FOUND") {
      return NextResponse.json({ ...summary, error: summary.lastError }, { status: 404 });
    }
    return NextResponse.json(summary);
  } catch (e) {
    if (e instanceof ProfileNotFoundError) {
      return NextResponse.json({ error: e.message, errorCode: "PROFILE_NOT_FOUND" }, { status: 404 });
    }
    console.error("[API /api/runs] POST error:", e);
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "خطا در اجرای استعلام قیمت‌گذاری" },
      { status: 500 },
    );
  }
}
