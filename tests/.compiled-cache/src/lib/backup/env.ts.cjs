"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.INFRA_REFERENCE_ENV_KEYS = exports.HOST_TOPOLOGY_ENV_KEYS = exports.AUTH_AND_SECURITY_ENV_KEYS = exports.API_AND_RUNTIME_ENV_KEYS = void 0;
exports.maskSecretValue = maskSecretValue;
exports.maskConnectionUrl = maskConnectionUrl;
exports.readDotEnvMap = readDotEnvMap;
exports.readCurrentEnvSnapshot = readCurrentEnvSnapshot;
exports.formatDotEnvValue = formatDotEnvValue;
exports.mergeDotEnvContent = mergeDotEnvContent;
exports.applyRestoredEnv = applyRestoredEnv;
const node_crypto_1 = __importDefault(require("node:crypto"));
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const dotenv_1 = __importDefault(require("dotenv"));
const auth_1 = require("../auth");
/**
 * کلیدهای API و تنظیمات زمان اجرا (غیر از زیرساخت دیتابیس و احراز هویت ادمین)
 */
exports.API_AND_RUNTIME_ENV_KEYS = [
    "AI_API_KEY",
    "AI_BASE_URL",
    "AI_MODEL",
    "SUBQ_API_KEY",
    "SUBQ_BASE_URL",
    "SUBQ_MODEL",
    "TOROB_API_BASE",
    "TOROB_RELAY_KEY",
    "TOROB_MCP_URL",
    "TOROB_DISABLE_CACHE",
    "SGEOOOLE_API_URL",
    "SGEOOOLE_PRICING_SECRET",
    "SGEOOOLE_ADMIN_TOKEN",
    "STORE_SYNC_SECRET",
    "WC_BASE_URL",
    "WC_CONSUMER_KEY",
    "WC_CONSUMER_SECRET",
    "STORE_WEBHOOK_URL",
    "STORE_WEBHOOK_SECRET",
    "PRICING_RUN_CONCURRENCY",
    "DISABLE_INTERNAL_SCHEDULER",
    "PRICING_APP_DIR",
    "EKGKALA_BACKEND_DIR",
];
/**
 * کلیدهای احراز هویت پنل و Cron (بازیابی اختیاری و آگاهانه)
 */
exports.AUTH_AND_SECURITY_ENV_KEYS = [
    "ADMIN_PASSWORD",
    "AUTH_SECRET",
    "SESSION_SECRET",
    "CRON_SECRET",
    "SESSION_TTL_SECONDS",
    "ALLOW_INSECURE_DEV_AUTH",
    "TOROB_MCP_SYNC_SECRET",
];
/**
 * متغیرهای توپولوژی میزبان که در صورت نبودن در بکاپ نباید در سرور مقصد پاک شوند
 */
exports.HOST_TOPOLOGY_ENV_KEYS = new Set([
    "TOROB_MCP_URL",
    "PRICING_APP_DIR",
    "EKGKALA_BACKEND_DIR",
    "DISABLE_INTERNAL_SCHEDULER",
    "PRICING_RUN_CONCURRENCY",
]);
/**
 * متغیرهای زیرساخت محلی که هرگز نباید به‌صورت خودکار روی فایل .env مقصد بازنویسی شوند
 */
exports.INFRA_REFERENCE_ENV_KEYS = [
    "DATABASE_URL",
    "MONGODB_URI",
    "PORT",
    "HOST",
    "NODE_ENV",
];
const KNOWN_API_SET = new Set(exports.API_AND_RUNTIME_ENV_KEYS);
const KNOWN_AUTH_SET = new Set(exports.AUTH_AND_SECURITY_ENV_KEYS);
const KNOWN_INFRA_SET = new Set(exports.INFRA_REFERENCE_ENV_KEYS);
function maskSecretValue(val) {
    const s = (val ?? "").trim();
    if (!s)
        return "";
    if (s.length <= 8)
        return "••••••••";
    return `${s.slice(0, 3)}••••••••${s.slice(-4)}`;
}
function maskConnectionUrl(rawUrl) {
    const val = (rawUrl ?? "").trim();
    if (!val)
        return "";
    return val.replace(/\/\/([^:]+):([^@]+)@/, "//$1:•••@");
}
function resolveDotEnvPath(cwd = process.cwd()) {
    return node_path_1.default.join(cwd, ".env");
}
function readDotEnvMap(cwd = process.cwd()) {
    const envPath = resolveDotEnvPath(cwd);
    try {
        if (!node_fs_1.default.existsSync(envPath)) {
            return { found: false, path: envPath, parsed: {}, raw: "" };
        }
        const raw = node_fs_1.default.readFileSync(envPath, "utf8");
        const parsed = dotenv_1.default.parse(raw);
        return { found: true, path: envPath, parsed, raw };
    }
    catch {
        return { found: false, path: envPath, parsed: {}, raw: "" };
    }
}
function readCurrentEnvSnapshot(opts = {}) {
    const includeEnvSecrets = opts.includeEnvSecrets !== false;
    const includeAuthSecrets = opts.includeAuthSecrets !== false;
    if (!includeEnvSecrets && !includeAuthSecrets) {
        return null;
    }
    const cwd = opts.cwd ?? process.cwd();
    const dotEnv = readDotEnvMap(cwd);
    const pickValue = (k) => {
        if (Object.prototype.hasOwnProperty.call(dotEnv.parsed, k)) {
            return dotEnv.parsed[k];
        }
        const pv = process.env[k];
        return typeof pv === "string" ? pv : undefined;
    };
    const apiAndRuntime = {};
    const authAndSecurity = {};
    const customDotEnv = {};
    const infraEnv = {};
    if (includeEnvSecrets) {
        for (const key of exports.API_AND_RUNTIME_ENV_KEYS) {
            const val = pickValue(key);
            if (typeof val === "string") {
                apiAndRuntime[key] = val;
            }
        }
        for (const [key, val] of Object.entries(dotEnv.parsed)) {
            if (!KNOWN_API_SET.has(key) && !KNOWN_AUTH_SET.has(key) && !KNOWN_INFRA_SET.has(key)) {
                customDotEnv[key] = val;
            }
        }
        for (const key of exports.INFRA_REFERENCE_ENV_KEYS) {
            const val = pickValue(key);
            if (typeof val === "string" && val.length > 0) {
                infraEnv[key] = val;
            }
        }
    }
    if (includeAuthSecrets) {
        for (const key of exports.AUTH_AND_SECURITY_ENV_KEYS) {
            const val = pickValue(key);
            if (typeof val === "string") {
                authAndSecurity[key] = val;
            }
        }
    }
    return {
        capturedAt: new Date().toISOString(),
        envFileFound: dotEnv.found,
        apiAndRuntime,
        authAndSecurity,
        customDotEnv,
        infraEnv,
    };
}
function formatDotEnvValue(value) {
    if (value === "")
        return "";
    // Safe bare value when it contains only simple printable characters without spaces, #, $, quotes, or backslashes.
    if (/^[A-Za-z0-9_./:@,+-]+$/.test(value)) {
        return value;
    }
    const escaped = value
        .replace(/\\/g, "\\\\")
        .replace(/"/g, '\\"')
        .replace(/\r/g, "\\r")
        .replace(/\n/g, "\\n");
    return `"${escaped}"`;
}
/**
 * به‌روزرسانی ایمن متن .env با حفظ کامنت‌ها، ترتیب خطوط و متغیرهای زیرساخت میزبان (مثل DATABASE_URL)
 */
function mergeDotEnvContent(existingRaw, updates, keysToClear = []) {
    const eol = existingRaw.includes("\r\n") ? "\r\n" : "\n";
    const clearSet = new Set(keysToClear);
    const remaining = new Map(Object.entries(updates));
    const lines = existingRaw ? existingRaw.split(/\r?\n/) : [];
    const outLines = [];
    for (const line of lines) {
        const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/);
        if (!match) {
            outLines.push(line);
            continue;
        }
        const key = match[1];
        if (KNOWN_INFRA_SET.has(key)) {
            // Never overwrite host infrastructure settings like DATABASE_URL or PORT
            outLines.push(line);
            remaining.delete(key);
            continue;
        }
        if (remaining.has(key)) {
            const nextVal = remaining.get(key);
            outLines.push(`${key}=${formatDotEnvValue(nextVal)}`);
            remaining.delete(key);
        }
        else if (clearSet.has(key)) {
            outLines.push(`${key}=`);
        }
        else {
            outLines.push(line);
        }
    }
    if (remaining.size > 0) {
        if (outLines.length > 0 && outLines[outLines.length - 1].trim() !== "") {
            outLines.push("");
        }
        for (const [key, val] of remaining.entries()) {
            if (KNOWN_INFRA_SET.has(key))
                continue;
            outLines.push(`${key}=${formatDotEnvValue(val)}`);
        }
    }
    const joined = outLines.join(eol);
    return joined.endsWith(eol) || joined === "" ? joined : `${joined}${eol}`;
}
function writeDotEnvAtomically(envPath, content) {
    const dir = node_path_1.default.dirname(envPath);
    const tmpPath = node_path_1.default.join(dir, `.env.restore.${process.pid}.${node_crypto_1.default.randomBytes(6).toString("hex")}.tmp`);
    try {
        node_fs_1.default.writeFileSync(tmpPath, content, { encoding: "utf8", mode: 0o600 });
        node_fs_1.default.renameSync(tmpPath, envPath);
    }
    catch (err) {
        try {
            if (node_fs_1.default.existsSync(tmpPath))
                node_fs_1.default.unlinkSync(tmpPath);
        }
        catch {
            // ignore cleanup error
        }
        throw err;
    }
}
function applyRestoredEnv(snapshot, options, cwd = process.cwd()) {
    const envPath = resolveDotEnvPath(cwd);
    const restoreRuntime = options.restoreApiAndRuntimeEnv !== false;
    const restoreAuth = options.restoreAuthAndSecurityEnv === true;
    const skippedReasons = [];
    if (!snapshot) {
        return {
            envFileWritten: false,
            envFilePath: envPath,
            appliedRuntimeKeys: [],
            appliedAuthKeys: [],
            authSecretsChanged: false,
            skippedReasons: ["این بکاپ شامل بخش متغیرهای محیطی (.env) نیست."],
        };
    }
    const updates = {};
    const keysToClear = [];
    const appliedRuntimeKeys = [];
    const appliedAuthKeys = [];
    let authSecretsChanged = false;
    if (restoreRuntime) {
        for (const key of exports.API_AND_RUNTIME_ENV_KEYS) {
            if (Object.prototype.hasOwnProperty.call(snapshot.apiAndRuntime, key)) {
                updates[key] = snapshot.apiAndRuntime[key];
                appliedRuntimeKeys.push(key);
            }
            else if (!exports.HOST_TOPOLOGY_ENV_KEYS.has(key) && process.env[key]) {
                // Clear stale API/secret keys from target runtime if the backed-up state did not have them
                keysToClear.push(key);
            }
        }
        for (const [key, val] of Object.entries(snapshot.customDotEnv ?? {})) {
            if (!KNOWN_INFRA_SET.has(key) && !KNOWN_AUTH_SET.has(key)) {
                updates[key] = val;
                appliedRuntimeKeys.push(key);
            }
        }
    }
    if (restoreAuth) {
        const candidateAuth = snapshot.authAndSecurity ?? {};
        const hasAuthPayload = Object.keys(candidateAuth).length > 0;
        if (!hasAuthPayload) {
            skippedReasons.push("بخش کلیدهای امنیتی/احراز هویت در این فایل بکاپ ذخیره نشده بود.");
        }
        else {
            // Production fail-closed guard: never overwrite with misconfigured auth that would lock out the panel
            const isProd = process.env.NODE_ENV === "production";
            const nextAdmin = (candidateAuth.ADMIN_PASSWORD ?? "").trim();
            const nextSession = (candidateAuth.SESSION_SECRET || candidateAuth.AUTH_SECRET || "").trim();
            const nextCron = (candidateAuth.CRON_SECRET ?? "").trim();
            const nextStoreSec = (updates.STORE_SYNC_SECRET ||
                updates.SGEOOOLE_PRICING_SECRET ||
                process.env.STORE_SYNC_SECRET ||
                process.env.SGEOOOLE_PRICING_SECRET ||
                "").trim();
            let safeToApplyAuth = true;
            if (isProd) {
                if ((0, auth_1.isPlaceholderSecret)(nextAdmin) || (0, auth_1.isPlaceholderSecret)(nextSession)) {
                    safeToApplyAuth = false;
                    skippedReasons.push("در محیط production، متغیرهای ADMIN_PASSWORD / SESSION_SECRET بکاپ معتبر نیستند؛ برای جلوگیری از قفل‌شدن پنل، کلیدهای ورود فعلی حفظ شدند.");
                }
                else if (nextAdmin === nextSession ||
                    (nextCron && !(0, auth_1.isPlaceholderSecret)(nextCron) && nextCron === nextSession) ||
                    (nextStoreSec && !(0, auth_1.isPlaceholderSecret)(nextStoreSec) && nextStoreSec === nextSession)) {
                    safeToApplyAuth = false;
                    skippedReasons.push("تفکیک رازهای احراز هویت بکاپ معتبر نبود؛ کلیدهای ورود فعلی حفظ شدند.");
                }
            }
            if (safeToApplyAuth) {
                for (const key of exports.AUTH_AND_SECURITY_ENV_KEYS) {
                    if (Object.prototype.hasOwnProperty.call(candidateAuth, key)) {
                        const prev = process.env[key] ?? "";
                        const next = candidateAuth[key];
                        if (prev !== next)
                            authSecretsChanged = true;
                        updates[key] = next;
                        appliedAuthKeys.push(key);
                    }
                }
            }
        }
    }
    if (Object.keys(updates).length === 0 && keysToClear.length === 0) {
        return {
            envFileWritten: false,
            envFilePath: envPath,
            appliedRuntimeKeys,
            appliedAuthKeys,
            authSecretsChanged,
            skippedReasons,
        };
    }
    // Apply to live process.env immediately
    for (const [k, v] of Object.entries(updates)) {
        if (KNOWN_INFRA_SET.has(k))
            continue;
        process.env[k] = v;
    }
    for (const k of keysToClear) {
        delete process.env[k];
    }
    // Persist to .env file on disk when possible (preserving existing .env comments and DATABASE_URL)
    let envFileWritten = false;
    let envFileError;
    try {
        const existing = readDotEnvMap(cwd);
        const nextContent = mergeDotEnvContent(existing.raw, updates, keysToClear);
        writeDotEnvAtomically(envPath, nextContent);
        envFileWritten = true;
    }
    catch (err) {
        envFileError = err instanceof Error ? err.message : String(err);
        skippedReasons.push(`نوشتن فایل .env در دیسک ممکن نشد (${envFileError})؛ مقادیر در حافظه فرآیند فعلی اعمال شدند.`);
    }
    // Sanity check current auth config status after updates
    if (authSecretsChanged) {
        const status = (0, auth_1.getAuthConfigStatus)();
        if (!status.configured && !status.bypass) {
            skippedReasons.push(`وضعیت احراز هویت پس از بازیابی: ${status.reason ?? "نیازمند بررسی"}`);
        }
    }
    return {
        envFileWritten,
        envFilePath: envPath,
        ...(envFileError ? { envFileError } : {}),
        appliedRuntimeKeys,
        appliedAuthKeys,
        authSecretsChanged,
        skippedReasons,
    };
}
