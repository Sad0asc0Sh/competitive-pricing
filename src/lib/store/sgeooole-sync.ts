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
const MAX_SKU_LENGTH = 100;
const PG_INT4_MAX = 2_147_483_647;

function safePgPrice(value: unknown): number {
  const n = Math.round(Number(value) || 0);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(PG_INT4_MAX, n);
}

function safeDiscountPct(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return n;
}

export function makeSuffixedSku(base: string, counter: number): string {
  const clean = String(base || "PRODUCT").trim();
  if (counter <= 0) return clean.slice(0, MAX_SKU_LENGTH);
  const suffix = `-${counter}`;
  return `${clean.slice(0, Math.max(1, MAX_SKU_LENGTH - suffix.length))}${suffix}`;
}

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

export function mapExportedProductToRecord(item: ExportedProductDto): MappedStoreProduct {
  const cleanSku = item.sku ? String(item.sku).trim() : "";
  const cleanCode = item.productCode ? String(item.productCode).trim().toUpperCase() : "";
  let baseSku = cleanSku || cleanCode || `KY-${String(item.id || "").slice(-6).toUpperCase()}`;
  if (OBJECT_ID_RE.test(baseSku)) {
    baseSku = `KY-${baseSku.slice(-6).toUpperCase()}`;
  }
  baseSku = baseSku.slice(0, MAX_SKU_LENGTH);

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

export interface CatalogCounts {
  total: number;
  active: number;
  inactive: number;
}

export interface ExistingSyncTarget {
  id: number;
  sku: string;
  storeExternalId: string | null;
  lastDecisionId: number | null;
  autoApply: boolean;
}

/**
 * Resolve an existing PostgreSQL product row safely without letting a duplicate
 * store SKU overwrite a different product that already owns another storeExternalId
 * or was already matched earlier in the same sync batch.
 */
export function matchExistingSyncTarget(
  mapped: Pick<MappedStoreProduct, "sku" | "storeExternalId">,
  itemId: string | null | undefined,
  byExternalId: Map<string, ExistingSyncTarget>,
  bySkuLower: Map<string, ExistingSyncTarget>,
  matchedIds?: Set<number>,
): ExistingSyncTarget | null {
  const extKey = mapped.storeExternalId.trim().toUpperCase();
  const idKey = itemId ? String(itemId).trim().toUpperCase() : "";

  const byExt = byExternalId.get(extKey) ?? (idKey ? byExternalId.get(idKey) : undefined);
  if (byExt) {
    if (matchedIds?.has(byExt.id)) return null;
    return byExt;
  }

  const bySku = bySkuLower.get(mapped.sku.toLowerCase());
  if (!bySku) return null;
  if (matchedIds?.has(bySku.id)) return null;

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
export function bindMatchedSyncTarget(
  target: ExistingSyncTarget,
  mapped: Pick<MappedStoreProduct, "storeExternalId">,
  itemId: string | null | undefined,
  byExternalId: Map<string, ExistingSyncTarget>,
  bySkuLower: Map<string, ExistingSyncTarget>,
  matchedIds: Set<number>,
): void {
  const extKey = mapped.storeExternalId.trim().toUpperCase();
  const idKey = itemId ? String(itemId).trim().toUpperCase() : "";
  target.storeExternalId = mapped.storeExternalId;
  matchedIds.add(target.id);
  byExternalId.set(extKey, target);
  if (idKey) byExternalId.set(idKey, target);
  bySkuLower.set(target.sku.toLowerCase(), target);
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
  catalogCounts?: CatalogCounts;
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
    let catalogCounts: CatalogCounts | undefined;

    if (scopes.includes("products:read")) {
      const probe = await fetchJsonWithTimeout(
        `${cfg.baseUrl}/api/v1/integration/products?page=1&limit=1&isActive=true`,
        headers,
      );
      if (probe.res.ok && probe.json?.meta && typeof probe.json.meta === "object") {
        const meta = probe.json.meta as { total?: number; catalogCounts?: CatalogCounts };
        if (typeof meta.total === "number") totalStoreProducts = meta.total;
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
  failed: number;
  errors?: string[];
  totalInEngine?: number;
  catalogCounts?: CatalogCounts;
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
    return { ok: false, code, message, fetched: 0, created: 0, updated: 0, variableCount: 0, skipped: 0, failed: 0 };
  };

  if (!cfg.baseUrl) return fail("MISSING_BASE_URL", "آدرس سرور فروشگاه (baseUrl) تنظیم نشده است.");
  if (!cfg.apiKey) return fail("MISSING_API_KEY", "کلید API فروشگاه وارد نشده است.");

  const headers = {
    "X-API-Key": cfg.apiKey,
    Authorization: `Bearer ${cfg.apiKey}`,
  };

  const allItems: ExportedProductDto[] = [];
  let catalogCounts: CatalogCounts | undefined;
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
      const batch = Array.isArray(json.data) ? (json.data as ExportedProductDto[]) : [];
      allItems.push(...batch);
      const meta = (json.meta ?? {}) as { hasNext?: boolean; catalogCounts?: CatalogCounts };
      if (!catalogCounts && meta.catalogCounts && typeof meta.catalogCounts.total === "number") {
        catalogCounts = meta.catalogCounts;
      }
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

  const byExternalId = new Map<string, ExistingSyncTarget>();
  const bySkuLower = new Map<string, ExistingSyncTarget>();
  const usedSkusLower = new Set<string>();
  const matchedIds = new Set<number>();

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
  const errors: string[] = [];

  for (const item of allItems) {
    if (!item || !item.id) {
      skipped += 1;
      continue;
    }

    const mapped = mapExportedProductToRecord(item);
    if (mapped.isVariable) variableCount += 1;

    try {
      const existing = matchExistingSyncTarget(mapped, item.id, byExternalId, bySkuLower, matchedIds);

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
        bindMatchedSyncTarget(existing, mapped, item.id, byExternalId, bySkuLower, matchedIds);
        updated += 1;
      } else {
        let counter = 0;
        let uniqueSku = makeSuffixedSku(mapped.sku, counter);
        while (usedSkusLower.has(uniqueSku.toLowerCase())) {
          counter += 1;
          uniqueSku = makeSuffixedSku(mapped.sku, counter);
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
          const entry: ExistingSyncTarget = {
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
    } catch (err) {
      failed += 1;
      const errMsg = err instanceof Error ? err.message : String(err);
      if (errors.length < 20) {
        errors.push(`${mapped.storeExternalId} (${mapped.sku}): ${errMsg}`);
      }
    }
  }

  if (cfg.connectorId) {
    await db
      .update(storeConnectors)
      .set({ lastError: failed > 0 ? errors[0] ?? `${failed} محصول ثبت نشد` : null })
      .where(eq(storeConnectors.id, cfg.connectorId))
      .catch(() => {});
  }

  const finalRows = await db.select({ id: products.id }).from(products).catch(() => null);
  const totalInEngine = finalRows ? finalRows.length : existingRows.length + created;

  const inactiveNote =
    onlyActive && catalogCounts && catalogCounts.inactive > 0
      ? ` (${catalogCounts.inactive.toLocaleString("fa-IR")} محصول غیرفعال فروشگاه مستثنی شد؛ کل فروشگاه: ${catalogCounts.total.toLocaleString("fa-IR")})`
      : "";
  const failNote = failed > 0 ? ` — ${failed.toLocaleString("fa-IR")} خطا` : "";
  const message = `همگام‌سازی کامل شد: ${allItems.length.toLocaleString("fa-IR")} محصول دریافت شد (${created.toLocaleString("fa-IR")} جدید، ${updated.toLocaleString("fa-IR")} بروزرسانی${variableCount > 0 ? `، ${variableCount.toLocaleString("fa-IR")} متغیر` : ""}${failNote}) — مجموع کارت‌های موتور: ${totalInEngine.toLocaleString("fa-IR")}${inactiveNote}.`;

  await db
    .insert(activityLogs)
    .values({
      level: failed > 0 ? "warn" : "info",
      scope: "store_sync",
      message,
      meta: { fetched: allItems.length, created, updated, variableCount, skipped, failed, errors, totalInEngine, catalogCounts },
    })
    .catch(() => {});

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
