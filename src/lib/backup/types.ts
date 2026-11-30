export const BACKUP_FORMAT = "competitive-pricing-backup" as const;
export const BACKUP_FORMAT_VERSION = 1 as const;

export const TABLE_INSERT_ORDER = [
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
] as const;

export type BackupTableName = (typeof TABLE_INSERT_ORDER)[number];

export const TABLE_DELETE_ORDER: readonly BackupTableName[] = [...TABLE_INSERT_ORDER].reverse();

export const TABLE_PRIMARY_ORDER_COLUMN: Record<BackupTableName, string> = {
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

export const TABLE_LABELS_FA: Record<BackupTableName, string> = {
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

export const HISTORY_TABLES = new Set<BackupTableName>([
  "price_runs",
  "price_decisions",
  "competitor_offers",
  "activity_logs",
]);

export const CATALOG_CACHE_TABLES = new Set<BackupTableName>([
  "torob_catalog_cards",
  "product_torob_links",
]);

export interface BackupColumnSchema {
  columnName: string;
  dataType: string;
  udtName: string;
  isNullable: boolean;
}

export interface BackupSequenceState {
  sequenceName: string;
  lastValue: string;
  isCalled: boolean;
}

export interface BackupSchemaMigrationRow {
  filename: string;
  checksum: string;
  appliedAt: string;
}

export interface BackupEnvSnapshot {
  capturedAt: string;
  envFileFound: boolean;
  apiAndRuntime: Record<string, string>;
  authAndSecurity: Record<string, string>;
  customDotEnv: Record<string, string>;
  infraEnv: Record<string, string>;
}

export interface EffectiveApiSnapshot {
  ai: {
    enabled: boolean;
    apiKey: string;
    baseUrl: string;
    model: string;
    source: "db" | "env" | "none";
  };
  subq: {
    enabled: boolean;
    apiKey: string;
    baseUrl: string;
    model: string;
    source: "db" | "env" | "none";
  };
  torobRelay: {
    enabled: boolean;
    configured: boolean;
    mode: "encrypted_relay" | "plain_https_base" | "direct";
    url: string;
    relayKey: string;
    source: "db" | "env" | "none";
  };
  storeEnvFallback: Record<string, string>;
}

export interface BackupCreateOptions {
  includeHistory?: boolean;
  includeCatalogCache?: boolean;
  includeEnvSecrets?: boolean;
  includeAuthSecrets?: boolean;
}

export interface NormalizedBackupOptions {
  includeHistory: boolean;
  includeCatalogCache: boolean;
  includeEnvSecrets: boolean;
  includeAuthSecrets: boolean;
}

export interface BackupPayload {
  format: typeof BACKUP_FORMAT;
  formatVersion: typeof BACKUP_FORMAT_VERSION;
  backupId: string;
  createdAt: string;
  appVersion: string;
  options: NormalizedBackupOptions;
  schemaMigrations: BackupSchemaMigrationRow[];
  tableSchemas: Partial<Record<BackupTableName, BackupColumnSchema[]>>;
  tables: Record<BackupTableName, Record<string, unknown>[]>;
  sequences: Partial<Record<BackupTableName, BackupSequenceState>>;
  effectiveRuntime: EffectiveApiSnapshot;
  envSnapshot: BackupEnvSnapshot | null;
  torobMcpStatus: {
    configured: boolean;
    url: string;
  };
  checksums: {
    tablesSha256: Record<string, string>;
    payloadSha256: string;
  };
}

export interface EncryptedBackupEnvelope {
  format: typeof BACKUP_FORMAT;
  formatVersion: typeof BACKUP_FORMAT_VERSION;
  encrypted: true;
  createdAt: string;
  appVersion: string;
  backupId: string;
  kdf: {
    algorithm: "scrypt";
    salt: string;
    N: number;
    r: number;
    p: number;
    keyLen: number;
  };
  cipher: {
    algorithm: "aes-256-gcm";
    iv: string;
    tag: string;
    aad: string;
  };
  compression: "gzip";
  manifest: {
    counts: Record<BackupTableName, number>;
    includesHistory: boolean;
    includesCatalogCache: boolean;
    includesEnvSecrets: boolean;
    includesAuthSecrets: boolean;
    envKeysCount: number;
    payloadSha256: string;
  };
  ciphertext: string;
}

export interface BackupKeySummaryItem {
  id: string;
  label: string;
  category: "ai" | "torob" | "store" | "auth" | "env";
  configured: boolean;
  source: "db" | "env" | "both" | "none";
  hint: string;
  detail?: string;
}

export interface BackupSummaryReport {
  appVersion: string;
  envFileFound: boolean;
  activeRunInProgress: boolean;
  counts: Record<BackupTableName, number>;
  keys: BackupKeySummaryItem[];
  totalRows: number;
}

export interface BackupInspectReport {
  valid: true;
  backupId: string;
  createdAt: string;
  appVersion: string;
  currentAppVersion: string;
  options: NormalizedBackupOptions;
  checksumVerified: boolean;
  schemaCompatible: boolean;
  schemaErrors: string[];
  warnings: string[];
  activeRunInProgress: boolean;
  tableComparison: Array<{
    table: BackupTableName;
    label: string;
    backupCount: number;
    currentCount: number;
    sequenceLastValue: string | null;
  }>;
  keysInBackup: BackupKeySummaryItem[];
  envInfo: {
    included: boolean;
    envFileFoundInBackup: boolean;
    apiAndRuntimeKeys: string[];
    authAndSecurityKeys: string[];
    customKeys: string[];
    hasInfraReference: boolean;
  };
}

export interface BackupRestoreOptions {
  confirmRestore: boolean;
  restoreApiAndRuntimeEnv?: boolean;
  restoreAuthAndSecurityEnv?: boolean;
  materializeEnvKeysFallback?: boolean;
  forceDuringActiveRun?: boolean;
}

export interface BackupRestoreResult {
  ok: true;
  backupId: string;
  restoredAt: string;
  backupCreatedAt: string;
  restoredCounts: Record<BackupTableName, number>;
  restoredSequences: string[];
  envResult: {
    envFileWritten: boolean;
    envFilePath: string;
    envFileError?: string;
    appliedRuntimeKeys: string[];
    appliedAuthKeys: string[];
    authSecretsChanged: boolean;
    materializedKeysToDb: string[];
    skippedReasons: string[];
  };
  mcpSynced: boolean;
  mcpSyncError?: string;
  warnings: string[];
}
