import { db } from "@/db";
import { activityLogs, products, storeConnectors } from "@/db/schema";
import { eq } from "drizzle-orm";

export interface ExportedVariantDto {
  id?: string | null;
  sku?: string | null;
  price?: number;
  effectivePrice?: number;
  discountPercent?: number;
  stock?: number;
  inStock?: boolean;
}

export interface ExportedProductDto {
  id: string;
  productCode?: string | null;
  sku?: string | null;
  name: string;
  productType?: "simple" | "variable" | string;
  isActive?: boolean;
  category?: { id?: string; name?: string | null } | null;
  brand?: { id?: string; name?: string | null } | null;
  pricing?: {
    basePrice?: number;
    effectivePrice?: number;
    discountPercent?: number;
  } | null;
  variants?: ExportedVariantDto[];
}

export interface SgeoooleConnectionConfig {
  connectorId: number | null;
  baseUrl: string;
  apiKey: string;
  active: boolean;
}

export interface MappedStoreProduct {
  sku: string;
  name: string;
  category: string | null;
  storeExternalId: string;
  basePrice: number;
  finalPrice: number;
  discountPct: number;
  isVariable: boolean;
  autoApply: boolean;
}

const DEFAULT_SYNC_TIMEOUT_MS = 15_000;
const OBJECT_ID_RE = /^[a-f0-9]{24}$/i;

export function isMaskedSecretValue(value: unknown): boolean {
  const s = String(value ?? "").trim();
  return !s || s === "••••••" || s === "••••••••" || /^[•*]+$/.test(s);
}

export function normalizeStoreBaseUrl(rawUrl: unknown): string {
  let url = String(rawUrl ?? "").trim().replace(/\/+$/, "");
  if (!url) return "";
  url = url.replace(/\/api\/v1\/integration$/i, "");
  url = url.replace(/\/api$/i, "");
  return url.replace(/\/+$/, "");
}

export function deriveExportedImportPricing(item: ExportedProductDto): {
  basePrice: number;
  finalPrice: number;
  discountPct: number;
  isVariable: boolean;
} {
  const isVariable = item?.productType === "variable";
  if (isVariable && Array.isArray(item.variants) && item.variants.length > 0) {
    const priced = item.variants
      .map((v) => ({
        price: Math.max(0, Math.round(Number(v?.price) || 0)),
        effectivePrice: Math.max(0, Math.round(Number(v?.effectivePrice ?? v?.price) || 0)),
        discountPercent: Math.max(0, Number(v?.discountPercent) || 0),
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

  const basePrice = Math.max(0, Math.round(Number(item?.pricing?.basePrice) || 0));
  const finalPrice = Math.max(0, Math.round(Number(item?.pricing?.effectivePrice ?? basePrice) || 0));
  const discountPct = Math.max(0, Number(item?.pricing?.discountPercent) || 0);
  return { basePrice, finalPrice, discountPct, isVariable };
}

export function mapExportedProductToRecord(item: ExportedProductDto): MappedStoreProduct {
  const cleanSku = item.sku ? String(item.sku).trim() : "";
  const cleanCode = item.productCode ? String(item.productCode).trim().toUpperCase() : "";
  let baseSku = cleanSku || cleanCode || `KY-${String(item.id || "").slice(-6).toUpperCase()}`;
  if (OBJECT_ID_RE.test(baseSku)) {
    baseSku = `KY-${baseSku.slice(-6).toUpperCase()}`;
  }

  const rawName = item.name ? String(item.name).trim() : `محصول ${baseSku}`;
  const brandName = item.brand?.name ? String(item.brand.name).trim() : "";
  const name =
    brandName && !rawName.toLowerCase().includes(brandName.toLowerCase())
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

export async function resolveSgeoooleConfig(override?: {
  connectorId?: number;
  baseUrl?: string;
  apiKey?: string;
}): Promise<SgeoooleConnectionConfig> {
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

  let dbConnector: typeof storeConnectors.$inferSelect | undefined;

  if (override?.connectorId) {
    const rows = await db
      .select()
      .from(storeConnectors)
      .where(eq(storeConnectors.id, override.connectorId))
      .limit(1);
    dbConnector = rows[0];
  } else {
    const rows = await db
      .select()
      .from(storeConnectors)
      .where(eq(storeConnectors.type, "sgeooole"))
      .limit(1);
    dbConnector = rows[0];
  }

  const savedCfg = (dbConnector?.config ?? {}) as Record<string, string>;
  const rawBaseUrl =
    overrideBase ||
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

async function fetchJsonWithTimeout(url: string, headers: Record<string, string>, timeoutMs = DEFAULT_SYNC_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error(`Timeout after ${timeoutMs}ms`)), timeoutMs);
  try {
    const res = await fetch(url, { method: "GET", headers, cache: "no-store", signal: controller.signal });
    const text = await res.text().catch(() => "");
    let json: Record<string, unknown> | null = null;
    try {
      json = text ? (JSON.parse(text) as Record<string, unknown>) : null;
    } catch {
      json = null;
    }
    return { res, json, text };
  } finally {
    clearTimeout(timer);
  }
}

export interface TestConnectionResult {
  ok: boolean;
  code: string;
  message: string;
  baseUrl?: string;
  keyName?: string;
  keyPrefix?: string;
  scopes?: string[];
  totalStoreProducts?: number;
}

export async function testSgeoooleConnection(override?: {
  connectorId?: number;
  baseUrl?: string;
  apiKey?: string;
}): Promise<TestConnectionResult> {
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

    const keyInfo = (json.key ?? {}) as { name?: string; keyPrefix?: string; scopes?: string[] };
    const scopes = Array.isArray(keyInfo.scopes) ? keyInfo.scopes : [];
    let totalStoreProducts: number | undefined;

    if (scopes.includes("products:read")) {
      const probe = await fetchJsonWithTimeout(
        `${cfg.baseUrl}/api/v1/integration/products?page=1&limit=1&isActive=true`,
        headers,
      );
      if (probe.res.ok && probe.json?.meta && typeof probe.json.meta === "object") {
        const meta = probe.json.meta as { total?: number };
        if (typeof meta.total === "number") totalStoreProducts = meta.total;
      }
    }

    return {
      ok: true,
      code: "CONNECTED",
      baseUrl: cfg.baseUrl,
      keyName: keyInfo.name,
      keyPrefix: keyInfo.keyPrefix,
      scopes,
      totalStoreProducts,
      message: scopes.includes("products:read")
        ? `اتصال به فروشگاه برقرار شد${totalStoreProducts != null ? ` (${totalStoreProducts.toLocaleString("fa-IR")} محصول فعال آماده فراخوانی)` : ""}.`
        : "اتصال برقرار شد، اما این کلید دسترسی products:read برای فراخوانی محصولات را ندارد.",
    };
  } catch (err) {
    return {
      ok: false,
      code: "NETWORK_ERROR",
      baseUrl: cfg.baseUrl,
      message: `خطا در ارتباط با ${cfg.baseUrl}: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export interface SyncProductsResult {
  ok: boolean;
  code: string;
  message: string;
  fetched: number;
  created: number;
  updated: number;
  variableCount: number;
  skipped: number;
}

export async function syncProductsFromSgeooole(opts?: {
  connectorId?: number;
  baseUrl?: string;
  apiKey?: string;
  onlyActive?: boolean;
}): Promise<SyncProductsResult> {
  const cfg = await resolveSgeoooleConfig(opts);
  const onlyActive = opts?.onlyActive !== false;

  const fail = async (code: string, message: string): Promise<SyncProductsResult> => {
    if (cfg.connectorId) {
      await db
        .update(storeConnectors)
        .set({ lastError: message })
        .where(eq(storeConnectors.id, cfg.connectorId))
        .catch(() => {});
    }
    return { ok: false, code, message, fetched: 0, created: 0, updated: 0, variableCount: 0, skipped: 0 };
  };

  if (!cfg.baseUrl) return fail("MISSING_BASE_URL", "آدرس سرور فروشگاه (baseUrl) تنظیم نشده است.");
  if (!cfg.apiKey) return fail("MISSING_API_KEY", "کلید API فروشگاه وارد نشده است.");

  const headers = {
    "X-API-Key": cfg.apiKey,
    Authorization: `Bearer ${cfg.apiKey}`,
  };

  const allItems: ExportedProductDto[] = [];
  let page = 1;
  let hasNext = true;
  const maxPages = 500;

  try {
    while (hasNext && page <= maxPages) {
      const url = `${cfg.baseUrl}/api/v1/integration/products?page=${page}&limit=200&isActive=${onlyActive ? "true" : "all"}`;
      const { res, json } = await fetchJsonWithTimeout(url, headers);
      if (!res.ok || !json?.success) {
        const errMsg = String(json?.message ?? json?.error ?? `HTTP ${res.status}`);
        return fail(String(json?.code ?? `HTTP_${res.status}`), `خطا در دریافت محصولات از فروشگاه: ${errMsg}`);
      }
      const batch = Array.isArray(json.data) ? (json.data as ExportedProductDto[]) : [];
      allItems.push(...batch);
      const meta = (json.meta ?? {}) as { hasNext?: boolean };
      hasNext = Boolean(meta.hasNext) && batch.length > 0;
      page += 1;
    }
  } catch (err) {
    return fail(
      "NETWORK_ERROR",
      `خطا در ارتباط با سرور فروشگاه هنگام دریافت محصولات: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  const existingRows = await db
    .select({
      id: products.id,
      sku: products.sku,
      storeExternalId: products.storeExternalId,
      lastDecisionId: products.lastDecisionId,
      autoApply: products.autoApply,
    })
    .from(products);

  const byExternalId = new Map<string, (typeof existingRows)[number]>();
  const bySkuLower = new Map<string, (typeof existingRows)[number]>();
  const usedSkusLower = new Set<string>();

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

  for (const item of allItems) {
    if (!item || !item.id) {
      skipped += 1;
      continue;
    }

    const mapped = mapExportedProductToRecord(item);
    if (mapped.isVariable) variableCount += 1;

    const extKey = mapped.storeExternalId.trim().toUpperCase();
    const existing =
      byExternalId.get(extKey) ??
      (item.id ? byExternalId.get(String(item.id).trim().toUpperCase()) : undefined) ??
      bySkuLower.get(mapped.sku.toLowerCase());

    if (existing) {
      const patch: Partial<typeof products.$inferInsert> = {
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

      await db.update(products).set(patch).where(eq(products.id, existing.id));
      updated += 1;
    } else {
      let uniqueSku = mapped.sku;
      let counter = 1;
      while (usedSkusLower.has(uniqueSku.toLowerCase())) {
        uniqueSku = `${mapped.sku}-${counter++}`;
      }
      usedSkusLower.add(uniqueSku.toLowerCase());

      const [inserted] = await db
        .insert(products)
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
        .returning({ id: products.id, sku: products.sku, storeExternalId: products.storeExternalId });

      if (inserted) {
        byExternalId.set(extKey, {
          id: inserted.id,
          sku: inserted.sku,
          storeExternalId: inserted.storeExternalId,
          lastDecisionId: null,
          autoApply: false,
        });
        bySkuLower.set(inserted.sku.toLowerCase(), {
          id: inserted.id,
          sku: inserted.sku,
          storeExternalId: inserted.storeExternalId,
          lastDecisionId: null,
          autoApply: false,
        });
      }
      created += 1;
    }
  }

  if (cfg.connectorId) {
    await db
      .update(storeConnectors)
      .set({ lastError: null })
      .where(eq(storeConnectors.id, cfg.connectorId))
      .catch(() => {});
  }

  const message = `همگام‌سازی کامل شد: ${allItems.length.toLocaleString("fa-IR")} محصول از فروشگاه دریافت شد (${created.toLocaleString("fa-IR")} جدید، ${updated.toLocaleString("fa-IR")} بروزرسانی${variableCount > 0 ? `، ${variableCount.toLocaleString("fa-IR")} محصول متغیر` : ""}).`;

  await db
    .insert(activityLogs)
    .values({
      level: "info",
      scope: "store_sync",
      message,
      meta: { fetched: allItems.length, created, updated, variableCount, skipped },
    })
    .catch(() => {});

  return {
    ok: true,
    code: "SYNC_OK",
    message,
    fetched: allItems.length,
    created,
    updated,
    variableCount,
    skipped,
  };
}
