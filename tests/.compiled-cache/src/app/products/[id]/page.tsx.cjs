"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.dynamic = void 0;
exports.default = ProductDetailPage;
const jsx_runtime_1 = require("react/jsx-runtime");
const index_ts_1 = require("../../../db/index.ts");
const schema_1 = require("../../../db/schema");
const product_detail_client_1 = require("@/components/product-detail-client");
const format_1 = require("../../../lib/format");
const own_shop_1 = require("../../../lib/pricing/own-shop");
const offer_radar_1 = require("../../../lib/pricing/offer-radar");
const runner_1 = require("../../../lib/services/runner");
const drizzle_orm_1 = require("drizzle-orm");
const navigation_1 = require("next/navigation");
exports.dynamic = "force-dynamic";
/** فاصله روز از آخرین تغییر قیمت — محاسبه‌شده در سرور برای پایداری رندر کلاینت */
function daysAgo(date) {
    const ms = new Date(date).getTime();
    return Number.isFinite(ms) ? Math.round((Date.now() - ms) / 86400000) : null;
}
async function ProductDetailPage({ params }) {
    const { id } = await params;
    const productId = (0, format_1.parsePositiveInt)(id);
    if (productId == null)
        (0, navigation_1.notFound)();
    const [p] = await index_ts_1.db.select().from(schema_1.products).where((0, drizzle_orm_1.eq)(schema_1.products.id, productId)).limit(1);
    if (!p)
        (0, navigation_1.notFound)();
    const decisions = await index_ts_1.db
        .select()
        .from(schema_1.priceDecisions)
        .where((0, drizzle_orm_1.and)(runner_1.operationalDecisionFilter, (0, drizzle_orm_1.eq)(schema_1.priceDecisions.productId, p.id)))
        .orderBy((0, drizzle_orm_1.desc)(schema_1.priceDecisions.createdAt))
        .limit(20);
    const latest = decisions[0];
    const offers = latest
        ? await index_ts_1.db
            .select()
            .from(schema_1.competitorOffers)
            .where((0, drizzle_orm_1.eq)(schema_1.competitorOffers.decisionId, latest.id))
            .orderBy(schema_1.competitorOffers.price)
        : [];
    const serializedProduct = {
        id: p.id,
        sku: p.sku,
        name: p.name,
        category: p.category,
        storeExternalId: p.storeExternalId,
        sourceType: p.sourceType,
        torobUrl: p.torobUrl,
        torobLinkConfirmation: p.torobLinkConfirmation,
        costPrice: p.costPrice,
        minMarginPct: p.minMarginPct,
        minProfitAmount: p.minProfitAmount,
        preferredCampaignType: p.preferredCampaignType,
        showInFeatured: p.showInFeatured,
        status: p.status,
        selectedSupplierName: p.selectedSupplierName,
        currentHardFloorPrice: p.currentHardFloorPrice,
        currentBasePrice: p.currentBasePrice,
        currentFinalPrice: p.currentFinalPrice,
        currentDiscountPct: p.currentDiscountPct,
        currentCampaign: p.currentCampaign,
        currentCampaignName: p.currentCampaignName,
        currentBadgeTheme: p.currentBadgeTheme,
        currentShowInFeatured: p.currentShowInFeatured,
        supplierQuotes: p.supplierQuotes,
    };
    const serializedDecisions = decisions.map((d) => ({
        id: d.id,
        status: d.status,
        createdAt: (0, format_1.toIsoString)(d.createdAt),
        offersUsed: d.offersUsed,
        offersTotal: d.offersTotal,
        effectiveCostPrice: d.effectiveCostPrice,
        hardFloorPrice: d.hardFloorPrice,
        localLowestValid: d.localLowestValid,
        lowestValid: d.lowestValid,
        marketMedian: d.marketMedian,
        monitoredMarketCeiling: d.monitoredMarketCeiling,
        basePrice: d.basePrice,
        finalPrice: d.finalPrice,
        discountPct: d.discountPct,
        campaignType: d.campaignType,
        campaignName: d.campaignName,
        projectedLocalRank: d.projectedLocalRank,
        projectedNationalRank: d.projectedNationalRank,
        netProfitToman: d.netProfitToman,
        strategy: d.strategy,
        confidence: d.confidence,
        steps: d.steps,
        pushStatus: d.pushStatus,
        pushError: d.pushError,
    }));
    // Only older snapshots need the product's current shop aliases to recover masked own rows.
    const [legacyProfile] = offers.some((o) => !o.included && !o.torobEvidence?.radarStatus)
        ? await index_ts_1.db.select({ config: schema_1.pricingProfiles.config }).from(schema_1.pricingProfiles)
            .where(p.profileId ? (0, drizzle_orm_1.eq)(schema_1.pricingProfiles.id, p.profileId) : (0, drizzle_orm_1.eq)(schema_1.pricingProfiles.isDefault, true)).limit(1)
        : [];
    const filters = legacyProfile?.config.filters;
    const isOwn = (0, own_shop_1.makeOwnShopMatcher)(filters?.ownShopNames, filters?.ownShopIds);
    const serializedOffers = offers.map((o) => ({
        id: o.id,
        shopName: o.shopName,
        shopCity: o.shopCity,
        sellerType: o.sellerType,
        isAd: o.isAd,
        inStock: o.inStock,
        priceUnreliable: o.priceUnreliable,
        isLocalCity: o.isLocalCity,
        shopScore: o.shopScore,
        price: o.price,
        torobEvidence: o.torobEvidence,
        url: o.url && /^https?:\/\//i.test(o.url) ? o.url : null,
        lastChangedDaysAgo: o.lastChangedAt ? daysAgo(o.lastChangedAt) : null,
        weight: o.weight,
        included: o.included,
        radarStatus: o.torobEvidence?.radarStatus ?? (0, offer_radar_1.offerRadarStatus)({
            own: !o.included && (o.excludeReason === "فروشگاه خودمان" || isOwn(o)),
            included: o.included,
            identity: o.torobEvidence?.identity?.status,
            panel: o.torobEvidence?.panelIdentity?.status,
        }),
        excludeReason: o.excludeReason,
    }));
    return (0, jsx_runtime_1.jsx)(product_detail_client_1.ProductDetailClient, { product: serializedProduct, decisions: serializedDecisions, offers: serializedOffers });
}
