"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.makeSuffixedSku = makeSuffixedSku;
exports.isMaskedSecretValue = isMaskedSecretValue;
exports.normalizeStoreBaseUrl = normalizeStoreBaseUrl;
exports.deriveExportedImportPricing = deriveExportedImportPricing;
exports.mapExportedProductToRecord = mapExportedProductToRecord;
exports.resolveSgeoooleConfig = resolveSgeoooleConfig;
exports.matchExistingSyncTarget = matchExistingSyncTarget;
exports.bindMatchedSyncTarget = bindMatchedSyncTarget;
exports.testSgeoooleConnection = testSgeoooleConnection;
exports.syncProductsFromSgeooole = syncProductsFromSgeooole;
const index_ts_1 = require("../../db/index.ts");
const schema_1 = require("../../db/schema");
const drizzle_orm_1 = require("drizzle-orm");
const DEFAULT_SYNC_TIMEOUT_MS = 15_000;
const OBJECT_ID_RE = /^[a-f0-9]{24}$/i;
const MAX_SKU_LENGTH = 100;
const PG_INT4_MAX = 2_147_483_647;
function safePgPrice(value) {
    const n = Math.round(Number(value) || 0);
    if (!Number.isFinite(n) || n <= 0)
        return 0;
    return Math.min(PG_INT4_MAX, n);
}
function safeDiscountPct(value) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0)
        return 0;
    return n;
}
function makeSuffixedSku(base, counter) {
    const clean = String(base || "PRODUCT").trim();
    if (counter <= 0)
        return clean.slice(0, MAX_SKU_LENGTH);
    const suffix = `-${counter}`;
    return `${clean.slice(0, Math.max(1, MAX_SKU_LENGTH - suffix.length))}${suffix}`;
}
function isMaskedSecretValue(value) {
    const s = String(value ?? "").trim();
    return !s || s === "••••••" || s === "••••••••" || /^[•*]+$/.test(s);
}
function normalizeStoreBaseUrl(rawUrl) {
    let url = String(rawUrl ?? "").trim().replace(/\/+$/, "");
    if (!url)
        return "";
    url = url.replace(/\/api\/v1\/integration$/i, "");
    url = url.replace(/\/api$/i, "");
    return url.replace(/\/+$/, "");
}
function deriveExportedImportPricing(item) {
    const isVariable = item?.productType === "variable";
    if (isVariable && Array.isArray(item.variants) && item.variants.length > 0) {
        const priced = item.variants
            .map((v) => ({
            price: safePgPrice(v?.price),
            effectivePrice: safePgPrice(v?.effectivePrice ?? v?.price),
            discountPercent: safeDiscountPct(v?.discountPercent),
            stock: Number(v?.stock) || 0,
        }))
            .filter((v) => v.price > 0 || v.effectivePrice > 0);
        const available = priced.filter((v) => v.stock > 0);
        const pool = available.length > 0 ? available : priced;
        if (pool.length > 0) {
            const cheapest = [...pool].sort((a, b) => (a.effectivePrice || a.price) - (b.effectivePrice || b.price))[0];
            return {
                basePrice: cheapest.price || cheapest.effectivePrice,
                finalPrice: cheapest.effectivePrice || cheapest.price,
                discountPct: cheapest.discountPercent,
                isVariable: true,
            };
        }
    }
    const basePrice = safePgPrice(item?.pricing?.basePrice);
    const finalPrice = safePgPrice(item?.pricing?.effectivePrice ?? basePrice);
    const discountPct = safeDiscountPct(item?.pricing?.discountPercent);
    return { basePrice, finalPrice, discountPct, isVariable };
}
function mapExportedProductToRecord(item) {
    const cleanSku = item.sku ? String(item.sku).trim() : "";
    const cleanCode = item.productCode ? String(item.productCode).trim().toUpperCase() : "";
    let baseSku = cleanSku || cleanCode || `KY-${String(item.id || "").slice(-6).toUpperCase()}`;
    if (OBJECT_ID_RE.test(baseSku)) {
        baseSku = `KY-${baseSku.slice(-6).toUpperCase()}`;
    }
    baseSku = baseSku.slice(0, MAX_SKU_LENGTH);
    const rawName = item.name ? String(item.name).trim() : `محصول ${baseSku}`;
    const brandName = item.brand?.name ? String(item.brand.name).trim() : "";
    const name = brandName && !rawName.toLowerCase().includes(brandName.toLowerCase())
        ? `${rawName} (${brandName})`
        : rawName;
    const pricing = deriveExportedImportPricing(item);
    return {
        sku: baseSku,
        name,
        category: item.category?.name ? String(item.category.name).trim() : null,
        storeExternalId: cleanCode || String(item.id),
        basePrice: pricing.basePrice,
        finalPrice: pricing.finalPrice,
        discountPct: pricing.discountPct,
        isVariable: pricing.isVariable,
        autoApply: false,
    };
}
async function resolveSgeoooleConfig(override) {
    const overrideBase = normalizeStoreBaseUrl(override?.baseUrl);
    const overrideKey = !isMaskedSecretValue(override?.apiKey) ? String(override?.apiKey ?? "").trim() : "";
    // If caller supplied both explicit baseUrl and a non-masked apiKey (e.g. live test before saving),
    // we don't need to hit storeConnectors unless a connectorId was explicitly requested.
    if (overrideBase && overrideKey && !override?.connectorId) {
        return {
            connectorId: null,
            baseUrl: overrideBase,
            apiKey: overrideKey,
            active: true,
        };
    }
    let dbConnector;
    if (override?.connectorId) {
        const rows = await index_ts_1.db
            .select()
            .from(schema_1.storeConnectors)
            .where((0, drizzle_orm_1.eq)(schema_1.storeConnectors.id, override.connectorId))
            .limit(1);
        dbConnector = rows[0];
    }
    else {
        const rows = await index_ts_1.db
            .select()
            .from(schema_1.storeConnectors)
            .where((0, drizzle_orm_1.eq)(schema_1.storeConnectors.type, "sgeooole"))
            .limit(1);
        dbConnector = rows[0];
    }
    const savedCfg = (dbConnector?.config ?? {});
    const rawBaseUrl = overrideBase ||
        savedCfg.baseUrl?.trim() ||
        process.env.SGEOOOLE_API_URL?.trim() ||
        "";
    const savedKey = !isMaskedSecretValue(savedCfg.apiKey) ? String(savedCfg.apiKey ?? "").trim() : "";
    const envKey = String(process.env.SGEOOOLE_PRICING_SECRET ?? process.env.STORE_WEBHOOK_SECRET ?? "").trim();
    return {
        connectorId: dbConnector?.id ?? null,
        baseUrl: normalizeStoreBaseUrl(rawBaseUrl),
        apiKey: overrideKey || savedKey || envKey,
        active: Boolean(dbConnector?.active),
    };
}
async function fetchJsonWithTimeout(url, headers, timeoutMs = DEFAULT_SYNC_TIMEOUT_MS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error(`Timeout after ${timeoutMs}ms`)), timeoutMs);
    try {
        const res = await fetch(url, { method: "GET", headers, cache: "no-store", signal: controller.signal });
        const text = await res.text().catch(() => "");
        let json = null;
        try {
            json = text ? JSON.parse(text) : null;
        }
        catch {
            json = null;
        }
        return { res, json, text };
    }
    finally {
        clearTimeout(timer);
    }
}
/**
 * Resolve an existing PostgreSQL product row safely without letting a duplicate
 * store SKU overwrite a different product that already owns another storeExternalId
 * or was already matched earlier in the same sync batch.
 */
function matchExistingSyncTarget(mapped, itemId, byExternalId, bySkuLower, matchedIds) {
    const extKey = mapped.storeExternalId.trim().toUpperCase();
    const idKey = itemId ? String(itemId).trim().toUpperCase() : "";
    const byExt = byExternalId.get(extKey) ?? (idKey ? byExternalId.get(idKey) : undefined);
    if (byExt) {
        if (matchedIds?.has(byExt.id))
            return null;
        return byExt;
    }
    const bySku = bySkuLower.get(mapped.sku.toLowerCase());
    if (!bySku)
        return null;
    if (matchedIds?.has(bySku.id))
        return null;
    const existingExt = bySku.storeExternalId ? String(bySku.storeExternalId).trim().toUpperCase() : "";
    if (!existingExt || existingExt === extKey || (idKey && existingExt === idKey)) {
        return bySku;
    }
    return null;
}
/**
 * Register a matched or inserted target back into all lookup maps in-place
 * so a second product with the same SKU in the same sync batch cannot steal it.
 */
function bindMatchedSyncTarget(target, mapped, itemId, byExternalId, bySkuLower, matchedIds) {
    const extKey = mapped.storeExternalId.trim().toUpperCase();
    const idKey = itemId ? String(itemId).trim().toUpperCase() : "";
    target.storeExternalId = mapped.storeExternalId;
    matchedIds.add(target.id);
    byExternalId.set(extKey, target);
    if (idKey)
        byExternalId.set(idKey, target);
    bySkuLower.set(target.sku.toLowerCase(), target);
}
async function testSgeoooleConnection(override) {
    const cfg = await resolveSgeoooleConfig(override);
    if (!cfg.baseUrl) {
        return {
            ok: false,
            code: "MISSING_BASE_URL",
            message: "آدرس سرور فروشگاه (baseUrl) وارد نشده است.",
        };
    }
    if (!cfg.apiKey) {
        return {
            ok: false,
            code: "MISSING_API_KEY",
            message: "کلید API فروشگاه (apiKey) وارد نشده است.",
        };
    }
    const headers = {
        "X-API-Key": cfg.apiKey,
        Authorization: `Bearer ${cfg.apiKey}`,
    };
    try {
        const { res, json } = await fetchJsonWithTimeout(`${cfg.baseUrl}/api/v1/integration/health`, headers);
        if (!res.ok || !json?.success) {
            const serverMsg = String(json?.message ?? json?.error ?? `HTTP ${res.status}`);
            return {
                ok: false,
                code: String(json?.code ?? `HTTP_${res.status}`),
                message: `اتصال برقرار نشد (HTTP ${res.status}): ${serverMsg}`,
                baseUrl: cfg.baseUrl,
            };
        }
        const keyInfo = (json.key ?? {});
        const scopes = Array.isArray(keyInfo.scopes) ? keyInfo.scopes : [];
        let totalStoreProducts;
        let catalogCounts;
        if (scopes.includes("products:read")) {
            const probe = await fetchJsonWithTimeout(`${cfg.baseUrl}/api/v1/integration/products?page=1&limit=1&isActive=true`, headers);
            if (probe.res.ok && probe.json?.meta && typeof probe.json.meta === "object") {
                const meta = probe.json.meta;
                if (typeof meta.total === "number")
                    totalStoreProducts = meta.total;
                if (meta.catalogCounts && typeof meta.catalogCounts.total === "number") {
                    catalogCounts = meta.catalogCounts;
                }
            }
        }
        const countNote = catalogCounts
            ? ` (${catalogCounts.active.toLocaleString("fa-IR")} فعال و ${catalogCounts.inactive.toLocaleString("fa-IR")} غیرفعال از کل ${catalogCounts.total.toLocaleString("fa-IR")} محصول فروشگاه)`
            : totalStoreProducts != null
                ? ` (${totalStoreProducts.toLocaleString("fa-IR")} محصول فعال آماده فراخوانی)`
                : "";
        return {
            ok: true,
            code: "CONNECTED",
            baseUrl: cfg.baseUrl,
            keyName: keyInfo.name,
            keyPrefix: keyInfo.keyPrefix,
            scopes,
            totalStoreProducts,
            catalogCounts,
            message: scopes.includes("products:read")
                ? `اتصال به فروشگاه برقرار شد${countNote}.`
                : "اتصال برقرار شد، اما این کلید دسترسی products:read برای فراخوانی محصولات را ندارد.",
        };
    }
    catch (err) {
        return {
            ok: false,
            code: "NETWORK_ERROR",
            baseUrl: cfg.baseUrl,
            message: `خطا در ارتباط با ${cfg.baseUrl}: ${err instanceof Error ? err.message : String(err)}`,
        };
    }
}
async function syncProductsFromSgeooole(opts) {
    const cfg = await resolveSgeoooleConfig(opts);
    const onlyActive = opts?.onlyActive !== false;
    const fail = async (code, message) => {
        if (cfg.connectorId) {
            await index_ts_1.db
                .update(schema_1.storeConnectors)
                .set({ lastError: message })
                .where((0, drizzle_orm_1.eq)(schema_1.storeConnectors.id, cfg.connectorId))
                .catch(() => { });
        }
        return { ok: false, code, message, fetched: 0, created: 0, updated: 0, variableCount: 0, skipped: 0, failed: 0 };
    };
    if (!cfg.baseUrl)
        return fail("MISSING_BASE_URL", "آدرس سرور فروشگاه (baseUrl) تنظیم نشده است.");
    if (!cfg.apiKey)
        return fail("MISSING_API_KEY", "کلید API فروشگاه وارد نشده است.");
    const headers = {
        "X-API-Key": cfg.apiKey,
        Authorization: `Bearer ${cfg.apiKey}`,
    };
    const allItems = [];
    let catalogCounts;
    let page = 1;
    let hasNext = true;
    const maxPages = 500;
    try {
        while (hasNext && page <= maxPages) {
            const url = `${cfg.baseUrl}/api/v1/integration/products?page=${page}&limit=200&sort=id_asc&isActive=${onlyActive ? "true" : "all"}`;
            const { res, json } = await fetchJsonWithTimeout(url, headers);
            if (!res.ok || !json?.success) {
                const errMsg = String(json?.message ?? json?.error ?? `HTTP ${res.status}`);
                return fail(String(json?.code ?? `HTTP_${res.status}`), `خطا در دریافت محصولات از فروشگاه: ${errMsg}`);
            }
            const batch = Array.isArray(json.data) ? json.data : [];
            allItems.push(...batch);
            const meta = (json.meta ?? {});
            if (!catalogCounts && meta.catalogCounts && typeof meta.catalogCounts.total === "number") {
                catalogCounts = meta.catalogCounts;
            }
            hasNext = Boolean(meta.hasNext) && batch.length > 0;
            page += 1;
        }
    }
    catch (err) {
        return fail("NETWORK_ERROR", `خطا در ارتباط با سرور فروشگاه هنگام دریافت محصولات: ${err instanceof Error ? err.message : String(err)}`);
    }
    const existingRows = await index_ts_1.db
        .select({
        id: schema_1.products.id,
        sku: schema_1.products.sku,
        storeExternalId: schema_1.products.storeExternalId,
        lastDecisionId: schema_1.products.lastDecisionId,
        autoApply: schema_1.products.autoApply,
    })
        .from(schema_1.products);
    const byExternalId = new Map();
    const bySkuLower = new Map();
    const usedSkusLower = new Set();
    const matchedIds = new Set();
    for (const row of existingRows) {
        usedSkusLower.add(row.sku.toLowerCase());
        if (row.storeExternalId) {
            byExternalId.set(String(row.storeExternalId).trim().toUpperCase(), row);
        }
        bySkuLower.set(row.sku.toLowerCase(), row);
    }
    let created = 0;
    let updated = 0;
    let variableCount = 0;
    let skipped = 0;
    let failed = 0;
    const errors = [];
    for (const item of allItems) {
        if (!item || !item.id) {
            skipped += 1;
            continue;
        }
        const mapped = mapExportedProductToRecord(item);
        if (mapped.isVariable)
            variableCount += 1;
        try {
            const existing = matchExistingSyncTarget(mapped, item.id, byExternalId, bySkuLower, matchedIds);
            if (existing) {
                const patch = {
                    name: mapped.name,
                    category: mapped.category,
                    storeExternalId: mapped.storeExternalId,
                    updatedAt: new Date(),
                };
                if (existing.lastDecisionId == null) {
                    patch.currentBasePrice = mapped.basePrice;
                    patch.currentFinalPrice = mapped.finalPrice;
                    patch.currentDiscountPct = mapped.discountPct;
                }
                if (mapped.isVariable && existing.autoApply) {
                    patch.autoApply = false;
                }
                await index_ts_1.db.update(schema_1.products).set(patch).where((0, drizzle_orm_1.eq)(schema_1.products.id, existing.id));
                bindMatchedSyncTarget(existing, mapped, item.id, byExternalId, bySkuLower, matchedIds);
                updated += 1;
            }
            else {
                let counter = 0;
                let uniqueSku = makeSuffixedSku(mapped.sku, counter);
                while (usedSkusLower.has(uniqueSku.toLowerCase())) {
                    counter += 1;
                    uniqueSku = makeSuffixedSku(mapped.sku, counter);
                }
                usedSkusLower.add(uniqueSku.toLowerCase());
                const [inserted] = await index_ts_1.db
                    .insert(schema_1.products)
                    .values({
                    sku: uniqueSku,
                    name: mapped.name,
                    category: mapped.category,
                    storeExternalId: mapped.storeExternalId,
                    sourceType: "torob",
                    costPrice: 0,
                    supplierQuotes: [],
                    preferredCampaignType: "auto",
                    showInFeatured: false,
                    autoApply: false,
                    status: "active",
                    currentBasePrice: mapped.basePrice,
                    currentFinalPrice: mapped.finalPrice,
                    currentDiscountPct: mapped.discountPct,
                })
                    .returning({ id: schema_1.products.id, sku: schema_1.products.sku, storeExternalId: schema_1.products.storeExternalId });
                if (inserted) {
                    const entry = {
                        id: inserted.id,
                        sku: inserted.sku,
                        storeExternalId: inserted.storeExternalId,
                        lastDecisionId: null,
                        autoApply: false,
                    };
                    bindMatchedSyncTarget(entry, mapped, item.id, byExternalId, bySkuLower, matchedIds);
                }
                created += 1;
            }
        }
        catch (err) {
            failed += 1;
            const errMsg = err instanceof Error ? err.message : String(err);
            if (errors.length < 20) {
                errors.push(`${mapped.storeExternalId} (${mapped.sku}): ${errMsg}`);
            }
        }
    }
    if (cfg.connectorId) {
        await index_ts_1.db
            .update(schema_1.storeConnectors)
            .set({ lastError: failed > 0 ? errors[0] ?? `${failed} محصول ثبت نشد` : null })
            .where((0, drizzle_orm_1.eq)(schema_1.storeConnectors.id, cfg.connectorId))
            .catch(() => { });
    }
    const finalRows = await index_ts_1.db.select({ id: schema_1.products.id }).from(schema_1.products).catch(() => null);
    const totalInEngine = finalRows ? finalRows.length : existingRows.length + created;
    const inactiveNote = onlyActive && catalogCounts && catalogCounts.inactive > 0
        ? ` (${catalogCounts.inactive.toLocaleString("fa-IR")} محصول غیرفعال فروشگاه مستثنی شد؛ کل فروشگاه: ${catalogCounts.total.toLocaleString("fa-IR")})`
        : "";
    const failNote = failed > 0 ? ` — ${failed.toLocaleString("fa-IR")} خطا` : "";
    const message = `همگام‌سازی کامل شد: ${allItems.length.toLocaleString("fa-IR")} محصول دریافت شد (${created.toLocaleString("fa-IR")} جدید، ${updated.toLocaleString("fa-IR")} بروزرسانی${variableCount > 0 ? `، ${variableCount.toLocaleString("fa-IR")} متغیر` : ""}${failNote}) — مجموع کارت‌های موتور: ${totalInEngine.toLocaleString("fa-IR")}${inactiveNote}.`;
    await index_ts_1.db
        .insert(schema_1.activityLogs)
        .values({
        level: failed > 0 ? "warn" : "info",
        scope: "store_sync",
        message,
        meta: { fetched: allItems.length, created, updated, variableCount, skipped, failed, errors, totalInEngine, catalogCounts },
    })
        .catch(() => { });
    return {
        ok: failed === 0 || created + updated > 0,
        code: failed > 0 ? "SYNC_PARTIAL" : "SYNC_OK",
        message,
        fetched: allItems.length,
        created,
        updated,
        variableCount,
        skipped,
        failed,
        ...(errors.length > 0 ? { errors } : {}),
        totalInEngine,
        catalogCounts,
    };
}
