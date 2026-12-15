"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.maxDuration = exports.dynamic = void 0;
exports.GET = GET;
exports.POST = POST;
const auth_1 = require("../../../lib/auth");
const bootstrap_1 = require("../../../lib/services/bootstrap");
const run_history_1 = require("../../../lib/services/run-history");
const runner_1 = require("../../../lib/services/runner");
const server_1 = require("next/server");
exports.dynamic = "force-dynamic";
exports.maxDuration = 300;
async function GET(req) {
    const denied = await (0, auth_1.requireAdminAuth)(req);
    if (denied)
        return denied;
    try {
        const rows = await (0, run_history_1.listRunsWithDecisionCounts)();
        return server_1.NextResponse.json(rows);
    }
    catch (e) {
        return server_1.NextResponse.json({ error: e instanceof Error ? e.message : "خطا در خواندن تاریخچه اجراها" }, { status: 500 });
    }
}
/**
 * POST /api/runs
 * Manual forced or extended discovery is limited to one explicit product.
 * اجرای دستی موتور قیمت (همه محصولات فعال، رنج مشخصی از کارت‌ها یا زیرمجموعه انتخابی)
 */
async function POST(req) {
    const denied = await (0, auth_1.requireAdminAuth)(req);
    if (denied)
        return denied;
    try {
        const body = (await req.json().catch(() => null));
        if (!body || typeof body !== "object" || Array.isArray(body) ||
            (body.runMode !== undefined && !["live", "shadow", "simulate"].includes(body.runMode)) ||
            (body.isSimulated !== undefined && typeof body.isSimulated !== "boolean") ||
            (body.manualOffers !== undefined && !Array.isArray(body.manualOffers)) ||
            (body.forceDeepDiscovery !== undefined && typeof body.forceDeepDiscovery !== "boolean") ||
            (body.discoveryMode !== undefined && !["interactive", "extended"].includes(body.discoveryMode))) {
            return server_1.NextResponse.json({ error: "درخواست استعلام نامعتبر است" }, { status: 400 });
        }
        if (body.forceDeepDiscovery === true || body.discoveryMode === "extended") {
            const ids = body.productIds;
            if (!Array.isArray(ids) || ids.length !== 1 || !Number.isInteger(ids[0]) || ids[0] <= 0 ||
                "category" in body || "cardRangeFrom" in body || "cardRangeTo" in body) {
                return server_1.NextResponse.json({ error: "برای کشف عمیق فقط یک شناسهٔ معتبر محصول بفرستید" }, { status: 400 });
            }
        }
        if (body.profileId !== undefined) {
            if (!(0, runner_1.isSingleShadowProfileRun)(body)) {
                return server_1.NextResponse.json({ error: "انتخاب پروفایل فقط برای اجرای سایه روی یک محصول مجاز است" }, { status: 400 });
            }
            await (0, bootstrap_1.requireProfile)(body.profileId);
        }
        const manualOffers = body.manualOffers?.map((o) => ({
            shopName: o.shopName,
            price: Number(o.price),
            lastChangedAt: o.lastChangedDaysAgo != null ? new Date(Date.now() - Number(o.lastChangedDaysAgo) * 86400000) : null,
            isAd: !!o.isAd,
            inStock: o.inStock !== false,
        }));
        const runOpts = {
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
        const summary = await (0, runner_1.runPricing)(runOpts);
        if (summary.errorCode === "PROFILE_NOT_FOUND") {
            return server_1.NextResponse.json({ ...summary, error: summary.lastError }, { status: 404 });
        }
        return server_1.NextResponse.json(summary);
    }
    catch (e) {
        if (e instanceof bootstrap_1.ProfileNotFoundError) {
            return server_1.NextResponse.json({ error: e.message, errorCode: "PROFILE_NOT_FOUND" }, { status: 404 });
        }
        console.error("[API /api/runs] POST error:", e);
        return server_1.NextResponse.json({ error: e instanceof Error ? e.message : "خطا در اجرای استعلام قیمت‌گذاری" }, { status: 500 });
    }
}
