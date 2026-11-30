"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CATALOG_CACHE_TABLES = exports.HISTORY_TABLES = exports.TABLE_LABELS_FA = exports.TABLE_PRIMARY_ORDER_COLUMN = exports.TABLE_DELETE_ORDER = exports.TABLE_INSERT_ORDER = exports.BACKUP_FORMAT_VERSION = exports.BACKUP_FORMAT = void 0;
exports.BACKUP_FORMAT = "competitive-pricing-backup";
exports.BACKUP_FORMAT_VERSION = 1;
exports.TABLE_INSERT_ORDER = [
    "settings",
    "pricing_profiles",
    "store_connectors",
    "discount_campaigns",
    "schedules",
    "torob_catalog_cards",
    "activity_logs",
    "products",
    "price_runs",
    "product_torob_links",
    "price_decisions",
    "competitor_offers",
];
exports.TABLE_DELETE_ORDER = [...exports.TABLE_INSERT_ORDER].reverse();
exports.TABLE_PRIMARY_ORDER_COLUMN = {
    settings: "key",
    pricing_profiles: "id",
    store_connectors: "id",
    discount_campaigns: "id",
    schedules: "id",
    torob_catalog_cards: "prk",
    activity_logs: "id",
    products: "id",
    price_runs: "id",
    product_torob_links: "id",
    price_decisions: "id",
    competitor_offers: "id",
};
exports.TABLE_LABELS_FA = {
    settings: "تنظیمات کلیدی (AI / SubQ / رله ترب)",
    pricing_profiles: "پروفایل‌های موتور قیمت‌گذاری",
    store_connectors: "کانکتورهای اتصال فروشگاه",
    discount_campaigns: "کمپین‌های تخفیف",
    schedules: "زمان‌بندی‌های خودکار",
    torob_catalog_cards: "کش کارت‌های کاتالوگ ترب",
    activity_logs: "لاگ فعالیت‌های سیستم",
    products: "محصولات و لیست قیمت همکاران",
    price_runs: "تاریخچه اجراهای قیمت‌گذاری",
    product_torob_links: "گراف لینک محصول به ترب",
    price_decisions: "تصمیم‌های قیمت‌گذاری",
    competitor_offers: "پیشنهادهای رقبا (اسنپ‌شات)",
};
exports.HISTORY_TABLES = new Set([
    "price_runs",
    "price_decisions",
    "competitor_offers",
    "activity_logs",
]);
exports.CATALOG_CACHE_TABLES = new Set([
    "torob_catalog_cards",
    "product_torob_links",
]);
