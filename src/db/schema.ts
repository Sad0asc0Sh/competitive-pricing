import {
  pgTable,
  serial,
  text,
  integer,
  boolean,
  timestamp,
  jsonb,
  real,
  varchar,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import type { PricingProfileConfig, ProductIdentityMemory, SupplierQuote, TorobLinkConfirmation, TorobOfferEvidence } from "@/lib/pricing/types";

/** تنظیمات عمومی سیستم (key/value) */
export const settings = pgTable("settings", {
  key: varchar("key", { length: 100 }).primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

/** پروفایل قیمت‌گذاری: تمام پارامترهای موتور قیمت در یک JSON قابل تنظیم */
export const pricingProfiles = pgTable("pricing_profiles", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  isDefault: boolean("is_default").default(false).notNull(),
  config: jsonb("config").$type<PricingProfileConfig>().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

/** محصولات فروشگاه */
export const products = pgTable(
  "products",
  {
    id: serial("id").primaryKey(),
    sku: varchar("sku", { length: 100 }).notNull().unique(),
    name: text("name").notNull(),
    category: text("category"),
    /** شناسه محصول در فروشگاه (مثلاً _id یا productCode در sgeooole یا ID ووکامرس) */
    storeExternalId: text("store_external_id"),
    /** منبع استعلام: torob (تنها منبع واقعی) | manual (ورود دستی هنگام اجرا) */
    sourceType: varchar("source_type", { length: 30 }).default("torob").notNull(),
    torobUrl: text("torob_url"),
    torobPrk: text("torob_prk"),
    torobDetailsUrl: text("torob_details_url"),
    identityMemory: jsonb("identity_memory").$type<ProductIdentityMemory>(),
    torobLinkConfirmation: jsonb("torob_link_confirmation").$type<TorobLinkConfirmation>(),
    /** قیمت تمام‌شده پایه/دستی (تومان) */
    costPrice: integer("cost_price").default(0).notNull(),
    /**
     * آخرین قیمت خرید جایگزینِ تاییدشده از لیست همکار (M2 — قیمت باز خرید در تاریخ …).
     * فقط گزارشی است و موتور هیچ‌جا آن را به‌عنوان مبنای قیمت نمی‌خواند (منبع زنده،
     * supplierQuotes است)؛ در UI به‌عنوان «قیمت جایگزینی قطعی» نمایش داده نشود.
     */
    replacementCost: integer("replacement_cost"),
    replacementCostAt: timestamp("replacement_cost_at"),
    /** پایان کمپین مجاز تخفیف site (برای پیوستگی تایمر) */
    currentCampaignEndsAt: timestamp("current_campaign_ends_at"),
    /** قفل نرم اجرای هم‌زمان (UTC) — اگر در آینده باشد، محصول در این اجرا skip می‌شود */
    lockedUntil: timestamp("locked_until"),
    /** سیگنال مغز خارجی: نیاز به استعلام/پوش مجدد از فروشگاه (کف منقضی یا فروش زیر هزینه انبار) */
    needsRefresh: boolean("needs_refresh").default(false).notNull(),
    /** لیست پیشنهادهای قیمت همکاران / تامین‌کنندگان برای این محصول */
    supplierQuotes: jsonb("supplier_quotes").$type<SupplierQuote[]>().default([]).notNull(),
    /** نام همکار منتخب فعلی */
    selectedSupplierName: text("selected_supplier_name"),
    /** خط قرمز فعلی فروش (تمام‌شده همکار + حداقل سود) */
    currentHardFloorPrice: integer("current_hard_floor_price"),
    /** حداقل حاشیه سود درصدی (override پروفایل) */
    minMarginPct: real("min_margin_pct"),
    /** حداقل سود خالص تومانی در هر فروش (override پروفایل) */
    minProfitAmount: integer("min_profit_amount"),
    /**
     * اولویت/نوع کمپین اختصاصی برای این کارت محصول (اختیاری):
     * auto (انتخاب خودکار بر اساس قوانین کمپین‌ها و رنج کارت‌ها) | flash | featured | timed_sale | none
     */
    preferredCampaignType: varchar("preferred_campaign_type", { length: 30 }).default("auto").notNull(),
    /** آیا در صورت قرارگیری در تخفیف زمان‌دار (timed_sale)، در بخش منتخب‌های صفحه اصلی نمایش داده شود؟ */
    showInFeatured: boolean("show_in_featured").default(true).notNull(),
    profileId: integer("profile_id").references(() => pricingProfiles.id, { onDelete: "set null" }),
    /** اگر false باشد، هر تصمیم نیاز به تأیید انسانی دارد */
    autoApply: boolean("auto_apply").default(false).notNull(),
    status: varchar("status", { length: 30 }).default("active").notNull(), // active | paused | needs_review
    currentBasePrice: integer("current_base_price"),
    currentFinalPrice: integer("current_final_price"),
    currentDiscountPct: real("current_discount_pct"),
    currentCampaign: varchar("current_campaign", { length: 30 }),
    currentCampaignName: text("current_campaign_name"),
    currentBadgeTheme: varchar("current_badge_theme", { length: 30 }).default("green-orange"),
    currentShowInFeatured: boolean("current_show_in_featured").default(false),
    lastDecisionId: integer("last_decision_id"),
    lastCheckedAt: timestamp("last_checked_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [index("products_status_idx").on(t.status)],
);

/** هر بار اجرای موتور قیمت (دستی/زمان‌بندی/API/سایه) */
export const priceRuns = pgTable("price_runs", {
  id: serial("id").primaryKey(),
  trigger: varchar("trigger", { length: 30 }).notNull(), // manual | schedule | api | shadow
  /** حالت اجرا: live (اعمال واقعی) | shadow (مشاهده واقعی ترب بدون پوش به فروشگاه) | simulate (شبیه‌سازی/دستی) */
  runMode: varchar("run_mode", { length: 30 }).default("live").notNull(),
  /** آیا این اجرا با داده‌های شبیه‌سازی یا دستی انجام شده است؟ */
  isSimulated: boolean("is_simulated").default(false).notNull(),
  status: varchar("status", { length: 30 }).default("running").notNull(), // running | done | failed
  scheduleId: integer("schedule_id"),
  totalProducts: integer("total_products").default(0).notNull(),
  applied: integer("applied").default(0).notNull(),
  pendingReview: integer("pending_review").default(0).notNull(),
  failed: integer("failed").default(0).notNull(),
  error: text("error"),
  startedAt: timestamp("started_at").defaultNow().notNull(),
  finishedAt: timestamp("finished_at"),
});

/** تصمیم قیمت برای یک محصول در یک اجرا (با توضیح کامل مراحل، کف و سقف بازار و کمپین سهگانه) */
export const priceDecisions = pgTable(
  "price_decisions",
  {
    id: serial("id").primaryKey(),
    runId: integer("run_id").references(() => priceRuns.id, { onDelete: "set null" }),
    productId: integer("product_id")
      .references(() => products.id, { onDelete: "cascade" })
      .notNull(),
    source: varchar("source", { length: 30 }).notNull(),
    offersTotal: integer("offers_total").default(0).notNull(),
    offersUsed: integer("offers_used").default(0).notNull(),
    effectiveCostPrice: integer("effective_cost_price"),
    hardFloorPrice: integer("hard_floor_price"),
    lowestRaw: integer("lowest_raw"),
    lowestValid: integer("lowest_valid"),
    /** سقف واقعی بازار تحت رصد (پس از حذف قیمت‌های پرت ترب) */
    monitoredMarketCeiling: integer("monitored_market_ceiling"),
    localLowestValid: integer("local_lowest_valid"),
    marketMedian: integer("market_median"),
    marketMean: integer("market_mean"),
    referencePrice: integer("reference_price"),
    /** قیمت سقف کالیبره‌شده (معیار تخفیف) */
    basePrice: integer("base_price"),
    /** قیمت کف نهایی (پس از اعمال درصد تخفیف روی سقف) */
    finalPrice: integer("final_price"),
    discountPct: real("discount_pct"),
    /** نوع کمپین در sgeooole: flash | featured | timed_sale | none */
    campaignType: varchar("campaign_type", { length: 30 }),
    /** نام کمپین (به‌ویژه برای تخفیف‌های زمان‌دار بخش مالی Sale) */
    campaignName: text("campaign_name"),
    /** تم رنگی برچسب در sgeooole: green-orange | gold-red | red-purple */
    badgeTheme: varchar("badge_theme", { length: 30 }),
    /** آیا در بخش منتخب‌های صفحه اصلی نمایش داده شود؟ */
    showInFeatured: boolean("show_in_featured").default(true).notNull(),
    strategy: varchar("strategy", { length: 40 }),
    competitionTier: varchar("competition_tier", { length: 40 }),
    projectedNationalRank: integer("projected_national_rank"),
    projectedLocalRank: integer("projected_local_rank"),
    /** رتبه با احتساب فروشنده‌های مشکوک/کهنه (برای نمایش کنار رتبه‌ی رسمی در صف بازبینی) */
    rankIncludingSuspect: integer("rank_including_suspect"),
    totalSellersIncludingSuspect: integer("total_sellers_including_suspect").default(0).notNull(),
    netProfitToman: integer("net_profit_toman"),
    netMarginPct: real("net_margin_pct"),
    confidence: real("confidence").default(0).notNull(),
    status: varchar("status", { length: 30 }).notNull(), // applied | pending_sync | sync_failed | pending_review | rejected | failed | skipped | superseded
    steps: jsonb("steps").$type<DecisionStep[]>().default([]).notNull(),
    /** نسخه‌ی موتور ۴.۲.۰ که این تصمیم را ساخته (قابل‌ردیابی) */
    engineVersion: varchar("engine_version", { length: 20 }).default("4.2.0").notNull(),
    /** فروشنده suspect_low زیر قیمت پیشنهادی ما (market_conflict → review) */
    marketConflict: boolean("market_conflict").default(false).notNull(),
    /** مرجع مقایسه تخفیف: none | own_price_7d | market_p75 */
    referenceKind: varchar("reference_kind", { length: 30 }),
    /** کف نهایی متناسب با مرجع/کف بازار و از روی کف دقیق اعمال شد (true) یا به‌قدر لازم کالیبره نشده (false) */
    floorConfirmed: boolean("floor_confirmed").default(false).notNull(),
    /** کلید یکتا برای جلوگیری از اعمال تکراری تصمیم در فروشگاه */
    idempotencyKey: varchar("idempotency_key", { length: 120 }),
    pushStatus: varchar("push_status", { length: 30 }), // pushed | pending | failed | skipped | superseded
    pushAttempts: integer("push_attempts").default(0).notNull(),
    lastPushAttemptAt: timestamp("last_push_attempt_at"),
    storeConfirmedPrice: integer("store_confirmed_price"),
    pushError: text("push_error"),
    pushedAt: timestamp("pushed_at"),
    /** آیا این تصمیم حاصل داده شبیه‌سازی/دستی است؟ (نباید وارد کالیبراسیون شود) */
    isSimulated: boolean("is_simulated").default(false).notNull(),
    /** منبع اعتبارسنجی: live_torob | shadow_torob | simulated */
    validationSource: varchar("validation_source", { length: 30 }).default("live_torob").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("decisions_product_idx").on(t.productId),
    index("decisions_run_idx").on(t.runId),
    // هم‌نام با ایندکس SQL مهاجرت؛ بدون این تعریف drizzle-kit push آن را drift می‌دید (N3).
    index("decisions_push_recovery_idx").on(t.status, t.pushStatus, t.createdAt),
    index("decisions_idempotency_idx").on(t.idempotencyKey),
  ],
);

/** پیشنهادهای رقبا (اسنپ‌شات ترب شامل شهر فروشنده و نوع آنلاین/حضوری) برای هر تصمیم */
export const competitorOffers = pgTable(
  "competitor_offers",
  {
    id: serial("id").primaryKey(),
    decisionId: integer("decision_id")
      .references(() => priceDecisions.id, { onDelete: "cascade" })
      .notNull(),
    productId: integer("product_id").notNull(),
    shopName: text("shop_name").notNull(),
    shopId: text("shop_id"),
    shopCity: text("shop_city"),
    sellerType: varchar("seller_type", { length: 20 }).default("online").notNull(),
    shopScore: real("shop_score"),
    isLocalCity: boolean("is_local_city").default(false).notNull(),
    priceUnreliable: boolean("price_unreliable").default(false).notNull(),
    price: integer("price").notNull(),
    lastChangedAt: timestamp("last_changed_at"),
    torobEvidence: jsonb("torob_evidence").$type<TorobOfferEvidence>(),
    isAd: boolean("is_ad").default(false).notNull(),
    inStock: boolean("in_stock").default(true).notNull(),
    url: text("url"),
    included: boolean("included").default(true).notNull(),
    excludeReason: text("exclude_reason"),
    weight: real("weight").default(1).notNull(),
  },
  (t) => [index("offers_decision_idx").on(t.decisionId)],
);

/**
 * کمپین‌های تخفیف سهگانه منطبق با معماری sgeooole + فیلتر رنج کارت‌ها:
 *  1) flash      -> پیشنهاد لحظه‌ای در صفحه اصلی (Product.isFlashDeal)
 *  2) featured   -> پیشنهاد شگفت‌انگیز در صفحه اصلی (Product.isSpecialOffer)
 *  3) timed_sale -> مدیریت فرصت‌های زمان‌دار در بخش مالی و تخفیف (مدل Sale در sgeooole با قابلیت نمایش در منتخب‌های صفحه اصلی)
 */
export const discountCampaigns = pgTable("discount_campaigns", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  /** نوع کمپین: flash | featured | timed_sale */
  type: varchar("type", { length: 30 }).notNull(),
  active: boolean("active").default(true).notNull(),
  priority: integer("priority").default(0).notNull(),
  minDiscountPct: real("min_discount_pct").default(0).notNull(),
  maxDiscountPct: real("max_discount_pct").default(100).notNull(),
  /** تم برچسب در sgeooole: green-orange | gold-red | red-purple */
  badgeTheme: varchar("badge_theme", { length: 30 }).default("green-orange").notNull(),
  /** آیا کارت‌های این کمپین در بخش «منتخب‌ها»ی صفحه اصلی نمایش داده شوند؟ (مخصوص timed_sale و featured) */
  showInFeatured: boolean("show_in_featured").default(true).notNull(),
  /** رنج شماره کارت‌ها: شروع از کارت شماره (۱-based؛ ۱ = از اولین کارت) */
  cardRangeFrom: integer("card_range_from").default(1).notNull(),
  /** رنج شماره کارت‌ها: تا کارت شماره (۰ = بدون محدودیت پایان) */
  cardRangeTo: integer("card_range_to").default(0).notNull(),
  /** حداکثر تعداد کارت مجاز برای قرارگیری در این کمپین در هر اجرا (۰ = نامحدود) */
  maxCards: integer("max_cards").default(0).notNull(),
  /** حداقل قیمت کف محصول (تومان) برای ورود به این رنج کارت‌ها (۰ = بدون کف) */
  minPriceToman: integer("min_price_toman").default(0).notNull(),
  /** حداکثر قیمت کف محصول (تومان) برای ورود به این رنج کارت‌ها (۰ = نامحدود) */
  maxPriceToman: integer("max_price_toman").default(0).notNull(),
  /** فقط کارت‌هایی که در مشهد یا کل ترب رتبه ۱ تا ۳ دارند وارد این کمپین شوند */
  onlyTopRanked: boolean("only_top_ranked").default(false).notNull(),
  /** شناسه‌های محصولات خاص انتخاب‌شده برای این کمپین (خالی = همه محصولات مطابق با فیلتر رنج) */
  targetProductIds: jsonb("target_product_ids").$type<number[]>().default([]).notNull(),
  /** ساعات فعال (0-23)؛ خالی = همه ساعات */
  activeHours: jsonb("active_hours").$type<number[]>().default([]).notNull(),
  /** روزهای هفته فعال (0=یکشنبه ... 6=شنبه)؛ خالی = همه روزها */
  activeDays: jsonb("active_days").$type<number[]>().default([]).notNull(),
  /** دسته‌بندی‌های مجاز؛ خالی = همه */
  categories: jsonb("categories").$type<string[]>().default([]).notNull(),
  /** مدت اعتبار تخفیف بعد از اعمال (ساعت) */
  durationHours: integer("duration_hours").default(24).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

/** زمان‌بندی اجرای خودکار */
export const schedules = pgTable("schedules", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  intervalMinutes: integer("interval_minutes").default(360).notNull(),
  active: boolean("active").default(true).notNull(),
  filter: jsonb("filter")
    .$type<{
      category?: string;
      productIds?: number[];
      cardRangeFrom?: number;
      cardRangeTo?: number;
      profileId?: number;
    }>()
    .default({})
    .notNull(),
  lastRunAt: timestamp("last_run_at"),
  nextRunAt: timestamp("next_run_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

/** کانکتور فروشگاه (sgeooole / ووکامرس / وب‌هوک عمومی) */
export const storeConnectors = pgTable("store_connectors", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  type: varchar("type", { length: 30 }).notNull(),
  active: boolean("active").default(false).notNull(),
  config: jsonb("config").$type<Record<string, string>>().default({}).notNull(),
  lastPushAt: timestamp("last_push_at"),
  lastError: text("last_error"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

/** لاگ فعالیت */
export const activityLogs = pgTable("activity_logs", {
  id: serial("id").primaryKey(),
  level: varchar("level", { length: 10 }).default("info").notNull(),
  scope: varchar("scope", { length: 50 }).notNull(),
  message: text("message").notNull(),
  meta: jsonb("meta").default({}).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

/** فهرست محلی کارت‌های دیده‌شده در ترب برای کشف ترکیبی چندحالته */
export const torobCatalogCards = pgTable(
  "torob_catalog_cards",
  {
    prk: text("prk").primaryKey(),
    titleFa: text("title_fa"),
    titleEn: text("title_en"),
    normalizedTitle: text("normalized_title").notNull(),
    searchDocument: text("search_document").notNull(),
    brands: jsonb("brands").$type<string[]>().default([]).notNull(),
    models: jsonb("models").$type<string[]>().default([]).notNull(),
    specs: jsonb("specs").$type<Array<{ key: string; value: string }>>().default([]).notNull(),
    canonicalAttrs: jsonb("canonical_attrs").$type<Record<string, (string | number)[]>>().default({}).notNull(),
    category: text("category"),
    sellerNames: jsonb("seller_names").$type<string[]>().default([]).notNull(),
    sellerTitles: jsonb("seller_titles").$type<string[]>().default([]).notNull(),
    lastPriceToman: integer("last_price_toman"),
    reportedSellerCount: integer("reported_seller_count"),
    lastSeenAt: timestamp("last_seen_at").defaultNow().notNull(),
    lastVerifiedAt: timestamp("last_verified_at"),
    sourceProvenance: varchar("source_provenance", { length: 40 }).default("torob_mcp").notNull(),
  },
  (t) => [
    index("torob_catalog_cards_norm_idx").on(t.normalizedTitle),
    index("torob_catalog_cards_seen_idx").on(t.lastSeenAt),
  ],
);

/** گراف چندکارتهٔ ارتباط محصول فروشگاه با کارت‌های ترب (PRK) */
export const productTorobLinks = pgTable(
  "product_torob_links",
  {
    id: serial("id").primaryKey(),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    prk: text("prk").notNull(),
    relationStatus: varchar("relation_status", { length: 30 }).default("review_required").notNull(),
    identityScore: real("identity_score"),
    confidence: real("confidence"),
    origin: varchar("origin", { length: 40 }).default("auto_discovery").notNull(),
    isPrimary: boolean("is_primary").default(false).notNull(),
    ownStorePresent: boolean("own_store_present").default(false).notNull(),
    externalCompetitorCount: integer("external_competitor_count").default(0).notNull(),
    reportedSellerCount: integer("reported_seller_count"),
    discoveringQueries: jsonb("discovering_queries").$type<string[]>().default([]).notNull(),
    lastReason: text("last_reason"),
    lastVerifiedAt: timestamp("last_verified_at").defaultNow().notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("product_torob_links_prod_prk_uq").on(t.productId, t.prk),
    index("product_torob_links_prod_idx").on(t.productId, t.isPrimary, t.externalCompetitorCount),
  ],
);

export type DecisionStep = {
  step: string;
  title: string;
  message: string;
  data?: Record<string, unknown>;
  level?: "info" | "warn" | "error";
};

export type Product = typeof products.$inferSelect;
export type NewProduct = typeof products.$inferInsert;
export type PriceDecision = typeof priceDecisions.$inferSelect;
export type CompetitorOffer = typeof competitorOffers.$inferSelect;
export type DiscountCampaign = typeof discountCampaigns.$inferSelect;
export type PricingProfile = typeof pricingProfiles.$inferSelect;
export type Schedule = typeof schedules.$inferSelect;
export type StoreConnector = typeof storeConnectors.$inferSelect;
export type PriceRun = typeof priceRuns.$inferSelect;
