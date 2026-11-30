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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.BackupValidationError = void 0;
exports.getBackupSummary = getBackupSummary;
exports.createSystemBackup = createSystemBackup;
exports.inspectBackupArchive = inspectBackupArchive;
exports.restoreSystemBackup = restoreSystemBackup;
const node_crypto_1 = __importDefault(require("node:crypto"));
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const index_ts_1 = require("../../db/index.ts");
const config_1 = require("../ai/config");
const types_1 = require("../pricing/types");
const bootstrap_1 = require("../services/bootstrap");
const torob_cache_1 = require("../sources/torob-cache");
const config_2 = require("../torob-relay/config");
const crypto_1 = require("./crypto");
const env_1 = require("./env");
const types_2 = require("./types");
const IDENT_RE = /^[a-z_][a-z0-9_]*$/;
const SEQ_RE = /^[a-zA-Z0-9_."]+$/;
const MAX_PARAMS_PER_INSERT = 4000;
const ALLOWED_UDT_CASTS = {
    int2: "::int2",
    int4: "::int4",
    int8: "::int8",
    float4: "::float4",
    float8: "::float8",
    bool: "::bool",
    numeric: "::numeric",
    jsonb: "::jsonb",
    json: "::json",
    timestamp: "::timestamp",
    timestamptz: "::timestamptz",
    date: "::date",
    text: "::text",
    varchar: "::text",
    bpchar: "::text",
};
class BackupValidationError extends Error {
    constructor(message) {
        super(message);
        this.name = "BackupValidationError";
    }
}
exports.BackupValidationError = BackupValidationError;
function quoteIdent(ident) {
    if (!IDENT_RE.test(ident)) {
        throw new BackupValidationError(`شناسه SQL نامعتبر: ${ident}`);
    }
    return `"${ident}"`;
}
function readAppVersion(cwd = process.cwd()) {
    try {
        const pkgPath = node_path_1.default.join(cwd, "package.json");
        if (node_fs_1.default.existsSync(pkgPath)) {
            const parsed = JSON.parse(node_fs_1.default.readFileSync(pkgPath, "utf8"));
            if (typeof parsed.version === "string" && parsed.version.trim()) {
                return parsed.version.trim();
            }
        }
    }
    catch {
        // fallback below
    }
    return types_1.DEFAULT_PROFILE_CONFIG.engine.version;
}
function normalizeCreateOptions(opts) {
    return {
        includeHistory: opts?.includeHistory !== false,
        includeCatalogCache: opts?.includeCatalogCache !== false,
        includeEnvSecrets: opts?.includeEnvSecrets !== false,
        includeAuthSecrets: opts?.includeAuthSecrets !== false,
    };
}
function isTemporalColumn(col) {
    return (col.dataType === "timestamp without time zone" ||
        col.dataType === "timestamp with time zone" ||
        col.dataType === "date" ||
        col.udtName === "timestamp" ||
        col.udtName === "timestamptz" ||
        col.udtName === "date");
}
function serializeParamForInsert(val, col) {
    if (val === null || val === undefined)
        return null;
    if (col.udtName === "jsonb" || col.udtName === "json") {
        return JSON.stringify(val);
    }
    return val;
}
async function queryTableSchemas(client, tables) {
    const res = await client.query(`SELECT table_name, column_name, data_type, udt_name, is_nullable
     FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = ANY($1::text[])
     ORDER BY table_name, ordinal_position`, [tables]);
    const map = {};
    for (const row of res.rows) {
        const tName = row.table_name;
        if (!map[tName])
            map[tName] = [];
        map[tName].push({
            columnName: row.column_name,
            dataType: row.data_type,
            udtName: row.udt_name,
            isNullable: row.is_nullable === "YES",
        });
    }
    return map;
}
async function querySequenceState(client, table, columns) {
    if (!columns.some((c) => c.columnName === "id"))
        return null;
    const seqRes = await client.query(`SELECT pg_get_serial_sequence($1, 'id') AS seq`, [`public."${table}"`]);
    const seq = seqRes.rows[0]?.seq;
    if (!seq || !SEQ_RE.test(seq))
        return null;
    const valRes = await client.query(`SELECT last_value::text AS last_value, is_called FROM ${seq}`);
    const row = valRes.rows[0];
    if (!row)
        return null;
    return {
        sequenceName: seq,
        lastValue: String(row.last_value),
        isCalled: Boolean(row.is_called),
    };
}
async function querySchemaMigrations(client) {
    const regRes = await client.query(`SELECT to_regclass('public.schema_migrations')::text AS reg`);
    if (!regRes.rows[0]?.reg)
        return [];
    const res = await client.query(`SELECT filename, checksum, applied_at::text AS applied_at FROM "schema_migrations" ORDER BY filename`);
    return res.rows.map((r) => ({
        filename: r.filename,
        checksum: r.checksum,
        appliedAt: r.applied_at,
    }));
}
async function queryTableCountsAndRunningStatus(client) {
    const schemas = await queryTableSchemas(client, types_2.TABLE_INSERT_ORDER);
    const counts = {};
    for (const t of types_2.TABLE_INSERT_ORDER) {
        if (!schemas[t]?.length) {
            counts[t] = 0;
            continue;
        }
        const r = await client.query(`SELECT count(*)::text AS c FROM ${quoteIdent(t)}`);
        counts[t] = Number(r.rows[0]?.c ?? 0) || 0;
    }
    let activeRunInProgress = false;
    if (schemas.price_runs?.length) {
        const runRes = await client.query(`SELECT count(*)::text AS c FROM "price_runs" WHERE "status" = 'running' AND "started_at" > now() - interval '30 minutes'`);
        activeRunInProgress = (Number(runRes.rows[0]?.c ?? 0) || 0) > 0;
    }
    return { counts, activeRunInProgress };
}
function summarizeKeysFromSources(params) {
    const settingsMap = new Map();
    for (const row of params.settingsRows) {
        const k = String(row.key ?? "");
        if (k && row.value && typeof row.value === "object" && !Array.isArray(row.value)) {
            settingsMap.set(k, row.value);
        }
    }
    const envApi = params.envSnapshot?.apiAndRuntime ?? {};
    const envAuth = params.envSnapshot?.authAndSecurity ?? {};
    const items = [];
    // 1. AI provider
    const aiDb = settingsMap.get(config_1.AI_SETTINGS_KEY);
    const aiDbKey = (aiDb?.apiKey ?? "").trim();
    const aiEnvKey = (envApi.AI_API_KEY ?? "").trim();
    items.push({
        id: "ai_api_key",
        label: "هوش مصنوعی مکمل (AI_API_KEY)",
        category: "ai",
        configured: Boolean(aiDbKey || aiEnvKey),
        source: aiDbKey && aiEnvKey ? "both" : aiDbKey ? "db" : aiEnvKey ? "env" : "none",
        hint: (0, config_1.maskApiKey)(aiDbKey || aiEnvKey),
        detail: (aiDb?.model ?? envApi.AI_MODEL ?? "").trim() || undefined,
    });
    // 2. SubQ supervisor
    const subqDb = settingsMap.get(config_1.SUBQ_SETTINGS_KEY);
    const subqDbKey = (subqDb?.apiKey ?? "").trim();
    const subqEnvKey = (envApi.SUBQ_API_KEY ?? "").trim();
    items.push({
        id: "subq_api_key",
        label: "ناظر SubQ SystemOne (SUBQ_API_KEY)",
        category: "ai",
        configured: Boolean(subqDbKey || subqEnvKey),
        source: subqDbKey && subqEnvKey ? "both" : subqDbKey ? "db" : subqEnvKey ? "env" : "none",
        hint: (0, config_1.maskApiKey)(subqDbKey || subqEnvKey),
        detail: (subqDb?.model ?? envApi.SUBQ_MODEL ?? "").trim() || undefined,
    });
    // Profile-embedded SubQ key if present
    const profileSubqKeys = params.profileRows
        .map((p) => {
        const cfg = p.config;
        return (cfg?.supervisor?.apiKey ?? "").trim();
    })
        .filter(Boolean);
    if (profileSubqKeys.length > 0) {
        items.push({
            id: "profile_subq_key",
            label: "کلید SubQ داخل پروفایل قیمت‌گذاری",
            category: "ai",
            configured: true,
            source: "db",
            hint: (0, config_1.maskApiKey)(profileSubqKeys[0]),
        });
    }
    // 3. Torob Iran Relay
    const relayDb = settingsMap.get(config_2.TOROB_RELAY_SETTINGS_KEY);
    const relayDbKey = (relayDb?.relayKey ?? "").trim();
    const relayDbUrl = (relayDb?.url ?? "").trim();
    const relayEnvKey = (envApi.TOROB_RELAY_KEY ?? "").trim();
    const relayEnvUrl = (envApi.TOROB_API_BASE ?? "").trim();
    items.push({
        id: "torob_relay",
        label: "رله ایران ترب (URL + TOROB_RELAY_KEY)",
        category: "torob",
        configured: Boolean(relayDbKey || relayEnvKey || relayDbUrl || relayEnvUrl),
        source: (relayDbKey || relayDbUrl) && (relayEnvKey || relayEnvUrl)
            ? "both"
            : relayDbKey || relayDbUrl
                ? "db"
                : relayEnvKey || relayEnvUrl
                    ? "env"
                    : "none",
        hint: (0, config_1.maskApiKey)(relayDbKey || relayEnvKey) || (relayDbUrl || relayEnvUrl ? "بدون کلید رمزنگاری" : ""),
        detail: relayDbUrl || relayEnvUrl || undefined,
    });
    // 4. Store Connectors (sgeooole, woocommerce, webhook)
    for (const conn of params.connectorRows) {
        const type = String(conn.type ?? "");
        const name = String(conn.name ?? type);
        const cfg = (conn.config && typeof conn.config === "object" ? conn.config : {});
        const secretValues = Object.entries(cfg)
            .filter(([k, v]) => /secret|key|token|pass/i.test(k) && String(v ?? "").trim())
            .map(([k, v]) => `${k}: ${(0, env_1.maskSecretValue)(String(v))}`);
        const baseUrl = String(cfg.baseUrl ?? cfg.url ?? "").trim();
        items.push({
            id: `connector_${type}_${String(conn.id ?? name)}`,
            label: `کانکتور ${name}`,
            category: "store",
            configured: secretValues.length > 0 || Boolean(baseUrl),
            source: "db",
            hint: secretValues.join(" · ") || (baseUrl ? "بدون کلید در DB" : ""),
            detail: `${conn.active ? "فعال" : "غیرفعال"}${baseUrl ? ` · ${baseUrl}` : ""}`,
        });
    }
    // Env fallback store secrets
    const sgeoooleEnvSecret = (envApi.SGEOOOLE_PRICING_SECRET || envApi.STORE_SYNC_SECRET || "").trim();
    const sgeoooleEnvToken = (envApi.SGEOOOLE_ADMIN_TOKEN || "").trim();
    const sgeoooleEnvUrl = (envApi.SGEOOOLE_API_URL || "").trim();
    if (sgeoooleEnvSecret || sgeoooleEnvToken || sgeoooleEnvUrl) {
        items.push({
            id: "env_sgeooole",
            label: "متغیرهای .env فروشگاه sgeooole",
            category: "store",
            configured: Boolean(sgeoooleEnvSecret || sgeoooleEnvToken),
            source: "env",
            hint: [
                sgeoooleEnvSecret ? `PRICING_SECRET: ${(0, env_1.maskSecretValue)(sgeoooleEnvSecret)}` : "",
                sgeoooleEnvToken ? `ADMIN_TOKEN: ${(0, env_1.maskSecretValue)(sgeoooleEnvToken)}` : "",
            ]
                .filter(Boolean)
                .join(" · "),
            detail: sgeoooleEnvUrl || undefined,
        });
    }
    const wcEnvSecret = (envApi.WC_CONSUMER_SECRET || envApi.WC_CONSUMER_KEY || "").trim();
    if (wcEnvSecret || (envApi.WC_BASE_URL ?? "").trim()) {
        items.push({
            id: "env_woocommerce",
            label: "متغیرهای .env ووکامرس",
            category: "store",
            configured: Boolean(wcEnvSecret),
            source: "env",
            hint: (0, env_1.maskSecretValue)(envApi.WC_CONSUMER_KEY || envApi.WC_CONSUMER_SECRET),
            detail: (envApi.WC_BASE_URL ?? "").trim() || undefined,
        });
    }
    const webhookEnvSecret = (envApi.STORE_WEBHOOK_SECRET || "").trim();
    if (webhookEnvSecret || (envApi.STORE_WEBHOOK_URL ?? "").trim()) {
        items.push({
            id: "env_webhook",
            label: "متغیرهای .env وب‌هوک فروشگاه",
            category: "store",
            configured: Boolean(webhookEnvSecret),
            source: "env",
            hint: (0, env_1.maskSecretValue)(webhookEnvSecret),
            detail: (envApi.STORE_WEBHOOK_URL ?? "").trim() || undefined,
        });
    }
    // 5. Auth & Cron security keys
    const adminPass = (envAuth.ADMIN_PASSWORD ?? "").trim();
    const sessionSec = (envAuth.SESSION_SECRET || envAuth.AUTH_SECRET || "").trim();
    const cronSec = (envAuth.CRON_SECRET ?? "").trim();
    const mcpSyncSec = (envAuth.TOROB_MCP_SYNC_SECRET ?? "").trim();
    items.push({
        id: "auth_admin_password",
        label: "رمز مدیر پنل (ADMIN_PASSWORD)",
        category: "auth",
        configured: Boolean(adminPass),
        source: adminPass ? "env" : "none",
        hint: (0, env_1.maskSecretValue)(adminPass),
    });
    items.push({
        id: "auth_session_secret",
        label: "کلید امضای نشست (SESSION_SECRET / AUTH_SECRET)",
        category: "auth",
        configured: Boolean(sessionSec),
        source: sessionSec ? "env" : "none",
        hint: (0, env_1.maskSecretValue)(sessionSec),
    });
    items.push({
        id: "auth_cron_secret",
        label: "کلید زمان‌بند خارجی (CRON_SECRET)",
        category: "auth",
        configured: Boolean(cronSec),
        source: cronSec ? "env" : "none",
        hint: (0, env_1.maskSecretValue)(cronSec),
    });
    if (mcpSyncSec) {
        items.push({
            id: "auth_mcp_sync_secret",
            label: "کلید همگام‌سازی داخلی MCP",
            category: "auth",
            configured: true,
            source: "env",
            hint: (0, env_1.maskSecretValue)(mcpSyncSec),
        });
    }
    // Extra custom keys in settings table
    const knownSettingsKeys = new Set([config_1.AI_SETTINGS_KEY, config_1.SUBQ_SETTINGS_KEY, config_2.TOROB_RELAY_SETTINGS_KEY]);
    for (const row of params.settingsRows) {
        const k = String(row.key ?? "");
        if (k && !knownSettingsKeys.has(k)) {
            items.push({
                id: `setting_${k}`,
                label: `تنظیم سفارشی دیتابیس (${k})`,
                category: "env",
                configured: true,
                source: "db",
                hint: "موجود در جدول settings",
            });
        }
    }
    return items;
}
function captureStoreEnvFallback(envSnapshot) {
    const keys = [
        "SGEOOOLE_API_URL",
        "SGEOOOLE_PRICING_SECRET",
        "SGEOOOLE_ADMIN_TOKEN",
        "STORE_SYNC_SECRET",
        "WC_BASE_URL",
        "WC_CONSUMER_KEY",
        "WC_CONSUMER_SECRET",
        "STORE_WEBHOOK_URL",
        "STORE_WEBHOOK_SECRET",
    ];
    const out = {};
    for (const k of keys) {
        const v = envSnapshot?.apiAndRuntime[k] ?? process.env[k];
        if (typeof v === "string" && v.trim()) {
            out[k] = v.trim();
        }
    }
    return out;
}
async function getBackupSummary(cwd = process.cwd()) {
    const client = await index_ts_1.pool.connect();
    try {
        const [statusInfo, settingsRes, connectorsRes, profilesRes] = await Promise.all([
            queryTableCountsAndRunningStatus(client),
            client.query(`SELECT "key", "value" FROM "settings" ORDER BY "key"`).catch(() => ({ rows: [] })),
            client.query(`SELECT "id", "name", "type", "active", "config" FROM "store_connectors" ORDER BY "id"`).catch(() => ({ rows: [] })),
            client.query(`SELECT "id", "config" FROM "pricing_profiles" ORDER BY "id"`).catch(() => ({ rows: [] })),
        ]);
        const envSnapshot = (0, env_1.readCurrentEnvSnapshot)({ includeEnvSecrets: true, includeAuthSecrets: true, cwd });
        const keys = summarizeKeysFromSources({
            settingsRows: settingsRes.rows,
            connectorRows: connectorsRes.rows,
            profileRows: profilesRes.rows,
            envSnapshot,
        });
        const totalRows = Object.values(statusInfo.counts).reduce((sum, n) => sum + n, 0);
        return {
            appVersion: readAppVersion(cwd),
            envFileFound: Boolean(envSnapshot?.envFileFound),
            activeRunInProgress: statusInfo.activeRunInProgress,
            counts: statusInfo.counts,
            keys,
            totalRows,
        };
    }
    finally {
        client.release();
    }
}
async function createSystemBackup(passphrase, opts, cwd = process.cwd()) {
    (0, crypto_1.validateBackupPassphrase)(passphrase);
    const options = normalizeCreateOptions(opts);
    const client = await index_ts_1.pool.connect();
    const tables = {};
    let tableSchemas = {};
    const sequences = {};
    let schemaMigrations = [];
    try {
        await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
        try {
            tableSchemas = await queryTableSchemas(client, types_2.TABLE_INSERT_ORDER);
            schemaMigrations = await querySchemaMigrations(client);
            for (const table of types_2.TABLE_INSERT_ORDER) {
                const cols = tableSchemas[table];
                if (!cols || cols.length === 0) {
                    throw new BackupValidationError(`جدول ${table} در دیتابیس پیدا نشد — ابتدا مهاجرت دیتابیس (db:migrate) را اجرا کنید.`);
                }
                const seqState = await querySequenceState(client, table, cols);
                if (seqState)
                    sequences[table] = seqState;
                const shouldSkipRows = (!options.includeHistory && types_2.HISTORY_TABLES.has(table)) ||
                    (!options.includeCatalogCache && types_2.CATALOG_CACHE_TABLES.has(table));
                if (shouldSkipRows) {
                    tables[table] = [];
                    continue;
                }
                const selectCols = cols
                    .map((c) => isTemporalColumn(c)
                    ? `${quoteIdent(c.columnName)}::text AS ${quoteIdent(c.columnName)}`
                    : quoteIdent(c.columnName))
                    .join(", ");
                const orderCol = types_2.TABLE_PRIMARY_ORDER_COLUMN[table];
                const rowsRes = await client.query(`SELECT ${selectCols} FROM ${quoteIdent(table)} ORDER BY ${quoteIdent(orderCol)} ASC`);
                tables[table] = rowsRes.rows;
            }
            await client.query("COMMIT");
        }
        catch (err) {
            await client.query("ROLLBACK").catch(() => undefined);
            throw err;
        }
    }
    finally {
        client.release();
    }
    const [aiCfg, subqCfg, relayCfg, aiStatus, relayStatus] = await Promise.all([
        (0, config_1.getAIConfig)(),
        (0, config_1.getSubqConfig)(),
        (0, config_2.getTorobRelayConfig)(),
        Promise.resolve().then(() => __importStar(require("../ai/config"))).then((m) => m.getAIStatus()),
        Promise.resolve().then(() => __importStar(require("../torob-relay/config"))).then((m) => m.getTorobRelayStatus()),
    ]);
    const envSnapshot = (0, env_1.readCurrentEnvSnapshot)({
        includeEnvSecrets: options.includeEnvSecrets,
        includeAuthSecrets: options.includeAuthSecrets,
        cwd,
    });
    const envApi = envSnapshot?.apiAndRuntime ?? {};
    const effectiveAiKey = aiCfg.apiKey || (envApi.AI_API_KEY ?? "").trim();
    const effectiveSubqKey = subqCfg.apiKey || (envApi.SUBQ_API_KEY ?? "").trim();
    const effectiveRelayUrl = relayCfg.url || (envApi.TOROB_API_BASE ?? "").trim();
    const effectiveRelayKey = relayCfg.relayKey || (envApi.TOROB_RELAY_KEY ?? "").trim();
    const effectiveRuntime = {
        ai: {
            enabled: aiCfg.enabled || (aiStatus.ai.source === "none" && Boolean(effectiveAiKey)),
            apiKey: options.includeEnvSecrets || aiStatus.ai.source === "db" ? effectiveAiKey : "",
            baseUrl: aiCfg.baseUrl || (envApi.AI_BASE_URL ?? "").trim(),
            model: aiCfg.model || (envApi.AI_MODEL ?? "").trim(),
            source: aiStatus.ai.source !== "none" ? aiStatus.ai.source : effectiveAiKey ? "env" : "none",
        },
        subq: {
            enabled: subqCfg.enabled || (aiStatus.subq.source === "none" && Boolean(effectiveSubqKey)),
            apiKey: options.includeEnvSecrets || aiStatus.subq.source === "db" ? effectiveSubqKey : "",
            baseUrl: subqCfg.baseUrl || (envApi.SUBQ_BASE_URL ?? "").trim(),
            model: subqCfg.model || (envApi.SUBQ_MODEL ?? "").trim(),
            source: aiStatus.subq.source !== "none" ? aiStatus.subq.source : effectiveSubqKey ? "env" : "none",
        },
        torobRelay: {
            enabled: relayCfg.enabled || (relayStatus.source === "none" && Boolean(effectiveRelayUrl)),
            configured: relayCfg.configured || Boolean(effectiveRelayUrl),
            mode: relayCfg.configured
                ? relayCfg.mode
                : effectiveRelayKey
                    ? "encrypted_relay"
                    : effectiveRelayUrl
                        ? "plain_https_base"
                        : "direct",
            url: effectiveRelayUrl,
            relayKey: options.includeEnvSecrets || relayStatus.source === "db" ? effectiveRelayKey : "",
            source: relayStatus.source !== "none" ? relayStatus.source : effectiveRelayUrl || effectiveRelayKey ? "env" : "none",
        },
        storeEnvFallback: options.includeEnvSecrets ? captureStoreEnvFallback(envSnapshot) : {},
    };
    const createdAt = new Date().toISOString();
    const backupId = node_crypto_1.default.randomUUID();
    const appVersion = readAppVersion(cwd);
    const unsignedPayload = {
        format: types_2.BACKUP_FORMAT,
        formatVersion: types_2.BACKUP_FORMAT_VERSION,
        backupId,
        createdAt,
        appVersion,
        options,
        schemaMigrations,
        tableSchemas,
        tables,
        sequences,
        effectiveRuntime,
        envSnapshot,
        torobMcpStatus: {
            configured: Boolean((process.env.TOROB_MCP_URL ?? "").trim()),
            url: (process.env.TOROB_MCP_URL ?? "").trim(),
        },
    };
    const envelope = (0, crypto_1.encryptBackupPayload)(unsignedPayload, passphrase);
    const envelopeJson = JSON.stringify(envelope, null, 2);
    const buffer = Buffer.from(envelopeJson, "utf8");
    const stamp = createdAt.replace(/[:.]/g, "-").slice(0, 19);
    const filename = `competitive-pricing-backup-${stamp}.cpbak`;
    return { filename, envelope, envelopeJson, buffer };
}
function validateBackupPayloadIntegrity(payload) {
    const warnings = [];
    const profileIds = new Set(payload.tables.pricing_profiles.map((r) => Number(r.id)));
    const productIds = new Set(payload.tables.products.map((r) => Number(r.id)));
    const runIds = new Set(payload.tables.price_runs.map((r) => Number(r.id)));
    const decisionIds = new Set(payload.tables.price_decisions.map((r) => Number(r.id)));
    for (const p of payload.tables.products) {
        if (p.profile_id != null && !profileIds.has(Number(p.profile_id))) {
            throw new BackupValidationError(`یکپارچگی بکاپ نامعتبر: محصول ${String(p.id)} به پروفایل ناموجود ${String(p.profile_id)} ارجاع داده است.`);
        }
    }
    for (const link of payload.tables.product_torob_links) {
        if (!productIds.has(Number(link.product_id))) {
            throw new BackupValidationError(`یکپارچگی بکاپ نامعتبر: لینک ترب ${String(link.id)} به محصول ناموجود ${String(link.product_id)} ارجاع داده است.`);
        }
    }
    for (const dec of payload.tables.price_decisions) {
        if (!productIds.has(Number(dec.product_id))) {
            throw new BackupValidationError(`یکپارچگی بکاپ نامعتبر: تصمیم ${String(dec.id)} به محصول ناموجود ${String(dec.product_id)} ارجاع داده است.`);
        }
        if (dec.run_id != null && payload.options.includeHistory && !runIds.has(Number(dec.run_id))) {
            throw new BackupValidationError(`یکپارچگی بکاپ نامعتبر: تصمیم ${String(dec.id)} به اجرای ناموجود ${String(dec.run_id)} ارجاع داده است.`);
        }
    }
    for (const offer of payload.tables.competitor_offers) {
        if (!decisionIds.has(Number(offer.decision_id))) {
            throw new BackupValidationError(`یکپارچگی بکاپ نامعتبر: پیشنهاد رقیب ${String(offer.id)} به تصمیم ناموجود ${String(offer.decision_id)} ارجاع داده است.`);
        }
    }
    if (!payload.options.includeHistory) {
        warnings.push("این بکاپ بدون تاریخچه اجراها، تصمیم‌ها، پیشنهادهای رقبا و لاگ فعالیت تهیه شده است.");
    }
    if (!payload.options.includeCatalogCache) {
        warnings.push("این بکاپ بدون کش محلی کاتالوگ ترب و گراف لینک‌ها تهیه شده است.");
    }
    if (!payload.options.includeEnvSecrets) {
        warnings.push("این بکاپ بدون متغیرهای فایل .env تهیه شده است؛ فقط مقادیر ذخیره‌شده در دیتابیس بازیابی می‌شوند.");
    }
    const runningInBackup = payload.tables.price_runs.filter((r) => r.status === "running").length;
    if (runningInBackup > 0) {
        warnings.push(`در لحظه تهیه این بکاپ ${runningInBackup} اجرای قیمت‌گذاری در وضعیت running بوده است (پس از بازیابی با همان وضعیت دقیق ثبت می‌شود).`);
    }
    return warnings;
}
function checkTargetSchemaCompatibility(payload, targetSchemas) {
    const errors = [];
    const warnings = [];
    for (const table of types_2.TABLE_INSERT_ORDER) {
        const targetCols = targetSchemas[table];
        if (!targetCols || targetCols.length === 0) {
            errors.push(`جدول «${table}» در دیتابیس فعلی وجود ندارد (ابتدا npm run db:migrate را اجرا کنید).`);
            continue;
        }
        const targetColMap = new Map(targetCols.map((c) => [c.columnName, c]));
        const backupSchemaCols = payload.tableSchemas?.[table];
        const rows = payload.tables[table] ?? [];
        const backupColNames = new Set(backupSchemaCols?.map((c) => c.columnName) ?? (rows[0] ? Object.keys(rows[0]) : []));
        for (const colName of backupColNames) {
            if (!targetColMap.has(colName)) {
                errors.push(`ستون «${table}.${colName}» در دیتابیس فعلی وجود ندارد (عدم تطابق نسخه اسکیما).`);
            }
        }
        for (const tCol of targetCols) {
            if (!backupColNames.has(tCol.columnName) && !tCol.isNullable && rows.length > 0) {
                warnings.push(`ستون جدید «${table}.${tCol.columnName}» در بکاپ نیست و از مقدار پیش‌فرض دیتابیس استفاده می‌کند.`);
            }
        }
    }
    return { compatible: errors.length === 0, errors, warnings };
}
async function inspectBackupArchive(rawArchive, passphrase, cwd = process.cwd()) {
    const { payload } = (0, crypto_1.decryptBackupEnvelope)(rawArchive, passphrase);
    const integrityWarnings = validateBackupPayloadIntegrity(payload);
    const client = await index_ts_1.pool.connect();
    let targetSchemas = {};
    let currentCounts = {};
    let activeRunInProgress = false;
    try {
        targetSchemas = await queryTableSchemas(client, types_2.TABLE_INSERT_ORDER);
        const liveInfo = await queryTableCountsAndRunningStatus(client);
        currentCounts = liveInfo.counts;
        activeRunInProgress = liveInfo.activeRunInProgress;
    }
    finally {
        client.release();
    }
    const schemaCheck = checkTargetSchemaCompatibility(payload, targetSchemas);
    const warnings = [...integrityWarnings, ...schemaCheck.warnings];
    if (activeRunInProgress) {
        warnings.push("هم‌اکنون یک اجرای قیمت‌گذاری در سیستم فعال (running) است. توصیه می‌شود تا پایان اجرا صبر کنید.");
    }
    const tableComparison = types_2.TABLE_INSERT_ORDER.map((table) => ({
        table,
        label: types_2.TABLE_LABELS_FA[table],
        backupCount: (payload.tables[table] ?? []).length,
        currentCount: currentCounts[table] ?? 0,
        sequenceLastValue: payload.sequences?.[table]?.lastValue ?? null,
    }));
    const keysInBackup = summarizeKeysFromSources({
        settingsRows: payload.tables.settings ?? [],
        connectorRows: payload.tables.store_connectors ?? [],
        profileRows: payload.tables.pricing_profiles ?? [],
        envSnapshot: payload.envSnapshot,
        effectiveRuntime: payload.effectiveRuntime,
    });
    return {
        valid: true,
        backupId: payload.backupId,
        createdAt: payload.createdAt,
        appVersion: payload.appVersion,
        currentAppVersion: readAppVersion(cwd),
        options: payload.options,
        checksumVerified: true,
        schemaCompatible: schemaCheck.compatible,
        schemaErrors: schemaCheck.errors,
        warnings,
        activeRunInProgress,
        tableComparison,
        keysInBackup,
        envInfo: {
            included: Boolean(payload.envSnapshot),
            envFileFoundInBackup: Boolean(payload.envSnapshot?.envFileFound),
            apiAndRuntimeKeys: Object.keys(payload.envSnapshot?.apiAndRuntime ?? {}).filter((k) => env_1.API_AND_RUNTIME_ENV_KEYS.includes(k)),
            authAndSecurityKeys: Object.keys(payload.envSnapshot?.authAndSecurity ?? {}).filter((k) => env_1.AUTH_AND_SECURITY_ENV_KEYS.includes(k)),
            customKeys: Object.keys(payload.envSnapshot?.customDotEnv ?? {}),
            hasInfraReference: Object.keys(payload.envSnapshot?.infraEnv ?? {}).length > 0,
        },
    };
}
function buildInsertColumnsForTable(table, rows, backupSchemas, targetSchemas) {
    const targetCols = targetSchemas[table] ?? [];
    const targetColMap = new Map(targetCols.map((c) => [c.columnName, c]));
    const backupCols = backupSchemas?.[table]?.map((c) => c.columnName) ?? Object.keys(rows[0] ?? {});
    const out = [];
    for (const name of backupCols) {
        const colSchema = targetColMap.get(name);
        if (colSchema)
            out.push(colSchema);
    }
    return out;
}
async function insertRowsInChunks(client, table, rows, cols) {
    if (rows.length === 0 || cols.length === 0)
        return;
    const chunkSize = Math.max(1, Math.floor(MAX_PARAMS_PER_INSERT / cols.length));
    const colListSql = cols.map((c) => quoteIdent(c.columnName)).join(", ");
    const tableSql = quoteIdent(table);
    for (let start = 0; start < rows.length; start += chunkSize) {
        const chunk = rows.slice(start, start + chunkSize);
        const params = [];
        const valuesClauses = [];
        for (const row of chunk) {
            const rowPlaceholders = [];
            for (const col of cols) {
                const val = serializeParamForInsert(row[col.columnName], col);
                params.push(val);
                const cast = ALLOWED_UDT_CASTS[col.udtName] ?? "";
                rowPlaceholders.push(`$${params.length}${cast}`);
            }
            valuesClauses.push(`(${rowPlaceholders.join(", ")})`);
        }
        await client.query(`INSERT INTO ${tableSql} (${colListSql}) VALUES ${valuesClauses.join(", ")}`, params);
    }
}
async function materializeEnvFallbackKeysToDb(payload) {
    const materialized = [];
    const eff = payload.effectiveRuntime;
    if (!eff)
        return materialized;
    const client = await index_ts_1.pool.connect();
    try {
        await client.query("BEGIN");
        const upsertSettingIfMissingKey = async (key, candidate, secretField) => {
            const existing = await client.query(`SELECT "value" FROM "settings" WHERE "key" = $1 LIMIT 1`, [key]);
            const cur = existing.rows[0]?.value;
            const curSecret = cur && typeof cur[secretField] === "string" ? String(cur[secretField]).trim() : "";
            if (!curSecret && String(candidate[secretField] ?? "").trim()) {
                await client.query(`INSERT INTO "settings" ("key", "value", "updated_at")
           VALUES ($1, $2::jsonb, now())
           ON CONFLICT ("key") DO UPDATE SET "value" = excluded."value", "updated_at" = now()`, [key, JSON.stringify(candidate)]);
                materialized.push(key);
            }
        };
        if (eff.ai.source === "env" && eff.ai.apiKey) {
            await upsertSettingIfMissingKey(config_1.AI_SETTINGS_KEY, {
                enabled: eff.ai.enabled,
                apiKey: eff.ai.apiKey,
                baseUrl: eff.ai.baseUrl,
                model: eff.ai.model,
            }, "apiKey");
        }
        if (eff.subq.source === "env" && eff.subq.apiKey) {
            await upsertSettingIfMissingKey(config_1.SUBQ_SETTINGS_KEY, {
                enabled: eff.subq.enabled,
                apiKey: eff.subq.apiKey,
                baseUrl: eff.subq.baseUrl,
                model: eff.subq.model,
            }, "apiKey");
        }
        if (eff.torobRelay.source === "env" && (eff.torobRelay.relayKey || eff.torobRelay.url)) {
            await upsertSettingIfMissingKey(config_2.TOROB_RELAY_SETTINGS_KEY, {
                enabled: eff.torobRelay.enabled,
                url: eff.torobRelay.url,
                relayKey: eff.torobRelay.relayKey,
                updatedAt: new Date().toISOString(),
            }, "relayKey");
        }
        const storeEnv = eff.storeEnvFallback ?? {};
        const connectorMappings = [
            {
                type: "sgeooole",
                fields: [
                    ["baseUrl", ["SGEOOOLE_API_URL"]],
                    ["apiKey", ["SGEOOOLE_PRICING_SECRET", "STORE_SYNC_SECRET"]],
                    ["adminToken", ["SGEOOOLE_ADMIN_TOKEN"]],
                ],
            },
            {
                type: "woocommerce",
                fields: [
                    ["baseUrl", ["WC_BASE_URL"]],
                    ["consumerKey", ["WC_CONSUMER_KEY"]],
                    ["consumerSecret", ["WC_CONSUMER_SECRET"]],
                ],
            },
            {
                type: "webhook",
                fields: [
                    ["url", ["STORE_WEBHOOK_URL"]],
                    ["secret", ["STORE_WEBHOOK_SECRET"]],
                ],
            },
        ];
        for (const mapping of connectorMappings) {
            const hasAnyEnv = mapping.fields.some(([, envKeys]) => envKeys.some((ek) => Boolean(storeEnv[ek])));
            if (!hasAnyEnv)
                continue;
            const res = await client.query(`SELECT "id", "config" FROM "store_connectors" WHERE "type" = $1 ORDER BY "id" LIMIT 1`, [mapping.type]);
            if (!res.rows[0])
                continue;
            const nextCfg = { ...(res.rows[0].config ?? {}) };
            let changed = false;
            for (const [cfgKey, envKeys] of mapping.fields) {
                const envVal = envKeys.map((ek) => storeEnv[ek]).find((v) => typeof v === "string" && v.trim()) ?? "";
                if (!String(nextCfg[cfgKey] ?? "").trim() && envVal) {
                    nextCfg[cfgKey] = envVal;
                    changed = true;
                }
            }
            if (changed) {
                await client.query(`UPDATE "store_connectors" SET "config" = $1::jsonb WHERE "id" = $2`, [JSON.stringify(nextCfg), res.rows[0].id]);
                materialized.push(`store_connectors:${mapping.type}`);
            }
        }
        await client.query("COMMIT");
        return materialized;
    }
    catch (err) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw err;
    }
    finally {
        client.release();
    }
}
async function restoreSystemBackup(rawArchive, passphrase, options, cwd = process.cwd()) {
    if (!options?.confirmRestore) {
        throw new BackupValidationError("تایید صریح بازیابی (confirmRestore=true) الزامی است.");
    }
    const { payload } = (0, crypto_1.decryptBackupEnvelope)(rawArchive, passphrase);
    const warnings = validateBackupPayloadIntegrity(payload);
    const client = await index_ts_1.pool.connect();
    const restoredCounts = {};
    const restoredSequences = [];
    try {
        const targetSchemas = await queryTableSchemas(client, types_2.TABLE_INSERT_ORDER);
        const schemaCheck = checkTargetSchemaCompatibility(payload, targetSchemas);
        if (!schemaCheck.compatible) {
            throw new BackupValidationError(schemaCheck.errors.join(" | "));
        }
        warnings.push(...schemaCheck.warnings);
        const liveStatus = await queryTableCountsAndRunningStatus(client);
        if (liveStatus.activeRunInProgress && !options.forceDuringActiveRun) {
            throw new BackupValidationError("هم‌اکنون یک اجرای قیمت‌گذاری در جریان است؛ برای جلوگیری از تداخل، پس از اتمام اجرا یا با گزینه اجبار بازیابی کنید.");
        }
        await client.query("BEGIN");
        try {
            await client.query(`SET LOCAL lock_timeout = '15s'`);
            await client.query(`SELECT pg_advisory_xact_lock(hashtext('competitive_pricing_backup_restore'))`);
            const lockList = types_2.TABLE_INSERT_ORDER.map((t) => quoteIdent(t)).join(", ");
            await client.query(`LOCK TABLE ${lockList} IN ACCESS EXCLUSIVE MODE`);
            // Delete children before parents
            for (const table of types_2.TABLE_DELETE_ORDER) {
                await client.query(`DELETE FROM ${quoteIdent(table)}`);
            }
            // Insert parents before children with exact IDs and timestamps
            for (const table of types_2.TABLE_INSERT_ORDER) {
                let rows = payload.tables[table] ?? [];
                if (table === "products" && !payload.options.includeHistory && rows.length > 0) {
                    rows = rows.map((r) => ({ ...r, last_decision_id: null }));
                }
                const insertCols = buildInsertColumnsForTable(table, rows, payload.tableSchemas, targetSchemas);
                await insertRowsInChunks(client, table, rows, insertCols);
                restoredCounts[table] = rows.length;
            }
            // Restore exact serial sequences so subsequent inserts never hit duplicate key errors
            for (const table of types_2.TABLE_INSERT_ORDER) {
                const cols = targetSchemas[table] ?? [];
                if (!cols.some((c) => c.columnName === "id"))
                    continue;
                const seqRes = await client.query(`SELECT pg_get_serial_sequence($1, 'id') AS seq`, [`public."${table}"`]);
                const seqName = seqRes.rows[0]?.seq;
                if (!seqName || !SEQ_RE.test(seqName))
                    continue;
                const maxRes = await client.query(`SELECT max("id")::text AS max_id FROM ${quoteIdent(table)}`);
                const maxId = Number(maxRes.rows[0]?.max_id ?? 0) || 0;
                const backedUpSeq = payload.sequences?.[table];
                const backedUpLast = backedUpSeq ? Number(backedUpSeq.lastValue) || 0 : 0;
                if (maxId === 0 && (!backedUpSeq || backedUpLast <= 1 && !backedUpSeq.isCalled)) {
                    await client.query(`SELECT setval($1, 1, false)`, [seqName]);
                }
                else {
                    const targetVal = Math.max(1, maxId, backedUpLast);
                    const isCalled = maxId >= targetVal ? true : (backedUpSeq?.isCalled ?? true);
                    await client.query(`SELECT setval($1, $2::bigint, $3)`, [seqName, String(targetVal), isCalled]);
                }
                restoredSequences.push(seqName);
            }
            await client.query("COMMIT");
        }
        catch (err) {
            await client.query("ROLLBACK").catch(() => undefined);
            throw err;
        }
    }
    finally {
        client.release();
    }
    // Restore .env / process.env after DB transaction commits safely
    const envResult = (0, env_1.applyRestoredEnv)(payload.envSnapshot, {
        restoreApiAndRuntimeEnv: options.restoreApiAndRuntimeEnv,
        restoreAuthAndSecurityEnv: options.restoreAuthAndSecurityEnv,
    }, cwd);
    warnings.push(...envResult.skippedReasons);
    // If .env could not be persisted to disk (or runtime env restore disabled) and fallback is allowed,
    // materialize env-sourced API keys into DB so they survive across restarts.
    let materializedKeysToDb = [];
    const shouldFallbackMaterialize = options.materializeEnvKeysFallback !== false &&
        (!envResult.envFileWritten || options.restoreApiAndRuntimeEnv === false);
    if (shouldFallbackMaterialize) {
        try {
            materializedKeysToDb = await materializeEnvFallbackKeysToDb(payload);
        }
        catch (err) {
            warnings.push(`انتقال جایگزین کلیدهای .env به دیتابیس ناموفق بود: ${err instanceof Error ? err.message : String(err)}`);
        }
    }
    // Invalidate all in-memory service caches and resync torob-mcp sidecar immediately
    (0, config_1.invalidateAIConfigCache)();
    (0, config_2.invalidateTorobRelayCache)();
    (0, torob_cache_1.clearTorobDiscoveryCache)();
    (0, bootstrap_1.resetBootstrapCache)({ bootstrapped: (restoredCounts.pricing_profiles ?? 0) > 0 });
    let mcpSynced = false;
    let mcpSyncError;
    try {
        const relayCfg = await (0, config_2.getTorobRelayConfig)();
        const syncRes = await (0, config_2.syncTorobRelayToMcp)(relayCfg, { force: true });
        mcpSynced = syncRes.synced;
        mcpSyncError = syncRes.error;
    }
    catch (err) {
        mcpSynced = false;
        mcpSyncError = err instanceof Error ? err.message : String(err);
    }
    console.info(`[BACKUP] Restored snapshot ${payload.backupId} (created ${payload.createdAt}) — products=${restoredCounts.products}, decisions=${restoredCounts.price_decisions}`);
    return {
        ok: true,
        backupId: payload.backupId,
        restoredAt: new Date().toISOString(),
        backupCreatedAt: payload.createdAt,
        restoredCounts,
        restoredSequences,
        envResult: {
            ...envResult,
            materializedKeysToDb,
        },
        mcpSynced,
        ...(mcpSyncError ? { mcpSyncError } : {}),
        warnings,
    };
}
