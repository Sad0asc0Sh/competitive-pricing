"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.ProfileNotFoundError = void 0;
exports.resetBootstrapCache = resetBootstrapCache;
exports.ensureDefaults = ensureDefaults;
exports.requireProfile = requireProfile;
exports.getProfileConfig = getProfileConfig;
exports.findConfigConflicts = findConfigConflicts;
exports.mergeConfig = mergeConfig;
exports.logActivity = logActivity;
const index_ts_1 = require("../../db/index.ts");
const schema_1 = require("../../db/schema");
const types_1 = require("../pricing/types");
const drizzle_orm_1 = require("drizzle-orm");
let bootstrapped = false;
let bootstrapPromise = null;
/** بازنشانی کش داخلی bootstrap (مثلاً بلافاصله پس از ریستور بکاپ) */
function resetBootstrapCache(opts) {
    bootstrapped = opts?.bootstrapped ?? false;
    bootstrapPromise = null;
    auditedProfileIds.clear();
}
/** ایجاد داده‌های پیش‌فرض (پروفایل، ۳ سیستم کمپین، زمان‌بندی، کانکتور sgeooole) — idempotent */
async function ensureDefaults() {
    if (bootstrapped)
        return;
    if (bootstrapPromise)
        return bootstrapPromise;
    bootstrapPromise = runEnsureDefaults().finally(() => {
        bootstrapPromise = null;
    });
    return bootstrapPromise;
}
async function runEnsureDefaults() {
    if (bootstrapped)
        return;
    await index_ts_1.db.execute((0, drizzle_orm_1.sql) `ALTER TABLE products ADD COLUMN IF NOT EXISTS identity_memory jsonb`);
    const profiles = await index_ts_1.db.select().from(schema_1.pricingProfiles).limit(1);
    if (!profiles.length) {
        await index_ts_1.db.insert(schema_1.pricingProfiles).values({
            name: "پروفایل پیش‌فرض (سود کم، فروش زیاد — ترب و مشهد)",
            isDefault: true,
            config: types_1.DEFAULT_PROFILE_CONFIG,
        });
    }
    const camps = await index_ts_1.db.select().from(schema_1.discountCampaigns).limit(1);
    if (!camps.length) {
        await index_ts_1.db.insert(schema_1.discountCampaigns).values([
            {
                name: "پیشنهاد لحظه‌ای (صفحه اصلی)",
                type: "flash",
                active: true,
                priority: 15,
                minDiscountPct: 12,
                maxDiscountPct: 45,
                activeHours: [],
                activeDays: [],
                categories: [],
                durationHours: 12,
                badgeTheme: "gold-red",
                showInFeatured: false,
                cardRangeFrom: 1,
                cardRangeTo: 8,
                maxCards: 8,
                minPriceToman: 0,
                maxPriceToman: 0,
                onlyTopRanked: true,
                targetProductIds: [],
            },
            {
                name: "پیشنهاد شگفت‌انگیز (صفحه اصلی)",
                type: "featured",
                active: true,
                priority: 10,
                minDiscountPct: 6,
                maxDiscountPct: 45,
                activeHours: [],
                activeDays: [],
                categories: [],
                durationHours: 48,
                badgeTheme: "red-purple",
                showInFeatured: true,
                cardRangeFrom: 1,
                cardRangeTo: 20,
                maxCards: 16,
                minPriceToman: 0,
                maxPriceToman: 0,
                onlyTopRanked: false,
                targetProductIds: [],
            },
            {
                name: "فروش ویژه زمان‌دار (مالی و تخفیف + منتخب‌ها)",
                type: "timed_sale",
                // پیش‌فرض غیرفعال تا هیچ کارتی با تخفیف ۵٪ به صورت ناخواسته وارد بخش «مالی و تخفیف» نشود؛
                // مدیر می‌تواند در صفحه کمپین‌ها رنج کارت و نام دلخواه را تنظیم و فعال کند.
                active: false,
                priority: 8,
                minDiscountPct: 10,
                maxDiscountPct: 45,
                activeHours: [],
                activeDays: [],
                categories: [],
                durationHours: 72,
                badgeTheme: "green-orange",
                showInFeatured: true,
                cardRangeFrom: 21,
                cardRangeTo: 50,
                maxCards: 0,
                minPriceToman: 0,
                maxPriceToman: 0,
                onlyTopRanked: false,
                targetProductIds: [],
            },
        ]);
    }
    const sch = await index_ts_1.db.select().from(schema_1.schedules).limit(1);
    if (!sch.length) {
        await index_ts_1.db.insert(schema_1.schedules).values({
            name: "استعلام خودکار هر ۳ ساعت (ترب و مشهد)",
            intervalMinutes: 180,
            active: false,
            filter: {},
            nextRunAt: new Date(Date.now() + 180 * 60000),
        });
    }
    const conn = await index_ts_1.db.select().from(schema_1.storeConnectors).limit(1);
    if (!conn.length) {
        await index_ts_1.db.insert(schema_1.storeConnectors).values([
            {
                name: "فروشگاه sgeooole (ekgkala-backend)",
                type: "sgeooole",
                active: false,
                config: { baseUrl: "http://localhost:5000", apiKey: "", adminToken: "" },
            },
            { name: "ووکامرس", type: "woocommerce", active: false, config: { baseUrl: "", consumerKey: "", consumerSecret: "" } },
            { name: "وب‌هوک عمومی", type: "webhook", active: false, config: { url: "", secret: "" } },
        ]);
    }
    try {
        // Lazy import avoids a static cycle with the runner. Other Next.js bundles
        // may already be serving requests when this one first calls ensureDefaults.
        const { releaseStaleProductLocks } = await Promise.resolve().then(() => __importStar(require("./runner")));
        await releaseStaleProductLocks();
    }
    catch (error) {
        console.warn("[bootstrap] Could not clear stale product locks", error);
    }
    bootstrapped = true;
}
class ProfileNotFoundError extends Error {
    constructor(id) {
        super(`پروفایل انتخاب‌شده یافت نشد (#${id})`);
    }
}
exports.ProfileNotFoundError = ProfileNotFoundError;
// Validate an explicit override without bootstrapping defaults or reading provider secrets.
async function requireProfile(profileId) {
    const [profile] = await index_ts_1.db.select({ id: schema_1.pricingProfiles.id, name: schema_1.pricingProfiles.name })
        .from(schema_1.pricingProfiles).where((0, drizzle_orm_1.eq)(schema_1.pricingProfiles.id, profileId)).limit(1);
    if (!profile)
        throw new ProfileNotFoundError(profileId);
    return profile;
}
async function getProfileConfig(profileId, options) {
    if (!options?.strict)
        await ensureDefaults();
    if (profileId) {
        const r = await index_ts_1.db.select().from(schema_1.pricingProfiles).where((0, drizzle_orm_1.eq)(schema_1.pricingProfiles.id, profileId)).limit(1);
        if (r[0])
            return withProfileAudit(r[0]);
    }
    if (options?.strict)
        throw new ProfileNotFoundError(profileId);
    const d = await index_ts_1.db.select().from(schema_1.pricingProfiles).where((0, drizzle_orm_1.eq)(schema_1.pricingProfiles.isDefault, true)).limit(1);
    if (d[0])
        return withProfileAudit(d[0]);
    const any = await index_ts_1.db.select().from(schema_1.pricingProfiles).limit(1);
    return withProfileAudit(any[0]);
}
const auditedProfileIds = new Set();
function withProfileAudit({ id, name, config: partial }) {
    const config = mergeConfig(partial);
    const conflicts = findConfigConflicts(config);
    if (conflicts.length && !auditedProfileIds.has(id)) {
        auditedProfileIds.add(id);
        const message = `پروفایل ${id}: ${conflicts.map((c) => c.message).join(" | ")}`;
        console.warn(`[PRICING-PROFILE] ${message}`);
        void logActivity("profile", message, { profileId: id, conflicts }, "warn");
    }
    return { id, name, config };
}
/** تعارض‌های قابل‌تشخیص در پروفایل ذخیره‌شده (بدون تغییر خودکار). */
function findConfigConflicts(config) {
    const conflicts = [];
    const s = config.sourcing;
    if (s.costPolicy === "replacement_floor" && s.neverBelowManualCost === true) {
        conflicts.push({
            code: "COST_POLICY_CONFLICT",
            message: "costPolicy=replacement_floor با neverBelowManualCost=true متناقض است؛ اگر عمدی است neverBelowManualCost را false کنید، وگرنه با scripts/fix-cost-policy.cjs به max_inventory_replacement مهاجرت دهید",
        });
    }
    return conflicts;
}
/** ادغام با پیش‌فرض‌ها تا اگر فیلد جدیدی اضافه شد، پروفایل‌های قدیمی نشکنند */
function mergeConfig(partial) {
    const d = types_1.DEFAULT_PROFILE_CONFIG;
    const p = partial ?? {};
    const pSup = p.supervisor ?? {};
    const pGates = pSup.gates ?? {};
    // سازگاری پروفایل‌های قدیمی (۴.۱.۱):
    //  - اگر costPolicy ذخیره نشده ولی neverBelowManualCost هست، همان معنای قدیمی حفظ می‌شود
    //    (true → max_inventory_replacement، false → replacement_floor). وگرنه پیش‌فرض جدید.
    //  - اگر پله‌های undercut ذخیره نشده‌اند و پروفایل قدیمی undercutAmount/undercutPct غیرپیش‌فرض
    //    داشته، پله‌ها را خالی می‌گذاریم تا مقادیر صریح قدیمی نادیده گرفته نشوند.
    const pSourcing = { ...(p.sourcing ?? {}) };
    if (pSourcing.costPolicy == null &&
        p.sourcing &&
        typeof p.sourcing.neverBelowManualCost === "boolean") {
        pSourcing.costPolicy = p.sourcing.neverBelowManualCost
            ? "max_inventory_replacement"
            : "replacement_floor";
    }
    const pRank1 = { ...(p.rank1 ?? {}) };
    if (p.rank1 &&
        p.rank1.undercutTiers === undefined &&
        (p.rank1.undercutAmount !== undefined || p.rank1.undercutPct !== undefined)) {
        // پروفایل قدیمی (قبل از پله‌های ۴.۱): مقادیر صریح undercutAmount/undercutPct حفظ می‌شوند.
        pRank1.undercutTiers = [];
    }
    return {
        sourcing: { ...d.sourcing, ...pSourcing },
        filters: { ...d.filters, ...(p.filters ?? {}) },
        outliers: { ...d.outliers, ...(p.outliers ?? {}) },
        aggregation: { ...d.aggregation, ...(p.aggregation ?? {}) },
        rank1: { ...d.rank1, ...pRank1 },
        margin: { ...d.margin, ...(p.margin ?? {}) },
        guards: { ...d.guards, ...(p.guards ?? {}) },
        discount: {
            ...d.discount, ...p.discount,
            mode: p.discount?.mode === "markup" ? d.discount.mode : p.discount?.mode ?? d.discount.mode,
            basePriceMode: p.discount?.basePriceMode === "markup" ? d.discount.basePriceMode : p.discount?.basePriceMode ?? d.discount.basePriceMode,
        },
        rounding: { ...d.rounding, ...(p.rounding ?? {}) },
        supervisor: {
            ...d.supervisor,
            ...pSup,
            gates: {
                identity_match: { ...d.supervisor.gates.identity_match, ...(pGates.identity_match ?? {}) },
                market_data_integrity: { ...d.supervisor.gates.market_data_integrity, ...(pGates.market_data_integrity ?? {}) },
                profit_and_rank_safety: { ...d.supervisor.gates.profit_and_rank_safety, ...(pGates.profit_and_rank_safety ?? {}) },
                ceiling_discount_validity: { ...d.supervisor.gates.ceiling_discount_validity, ...(pGates.ceiling_discount_validity ?? {}) },
            },
        },
        ai: { ...d.ai, ...(p.ai ?? {}) },
        costless: { ...d.costless, ...(p.costless ?? {}) },
        // نسخه‌ی موتور از کد جاری می‌آید، نه از پروفایل قدیمی؛ وگرنه تصمیم‌های ۴.۱.۱
        // با برچسب پروفایل ذخیره‌شده (مثلاً 4.1.0) ثبت می‌شوند.
        engine: { ...d.engine, ...(p.engine ?? {}), version: d.engine.version },
        estimator: {
            ...d.estimator,
            ...(p.estimator ?? {}),
            validity: { ...d.estimator.validity, ...(p.estimator?.validity ?? {}) },
            scenario: { ...d.estimator.scenario, ...(p.estimator?.scenario ?? {}) },
            confidenceModel: { ...d.estimator.confidenceModel, ...(p.estimator?.confidenceModel ?? {}) },
        },
        discovery: { ...d.discovery, ...(p.discovery ?? {}) },
    };
}
async function logActivity(scope, message, meta = {}, level = "info") {
    try {
        await index_ts_1.db.insert(schema_1.activityLogs).values({ scope, message, meta, level });
    }
    catch {
        // لاگ نباید جریان اصلی را بشکند
    }
}
