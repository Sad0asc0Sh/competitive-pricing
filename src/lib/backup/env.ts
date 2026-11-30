import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { getAuthConfigStatus, isPlaceholderSecret } from "@/lib/auth";
import type { BackupEnvSnapshot, BackupRestoreOptions } from "./types";

/**
 * کلیدهای API و تنظیمات زمان اجرا (غیر از زیرساخت دیتابیس و احراز هویت ادمین)
 */
export const API_AND_RUNTIME_ENV_KEYS = [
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
] as const;

/**
 * کلیدهای احراز هویت پنل و Cron (بازیابی اختیاری و آگاهانه)
 */
export const AUTH_AND_SECURITY_ENV_KEYS = [
  "ADMIN_PASSWORD",
  "AUTH_SECRET",
  "SESSION_SECRET",
  "CRON_SECRET",
  "SESSION_TTL_SECONDS",
  "ALLOW_INSECURE_DEV_AUTH",
  "TOROB_MCP_SYNC_SECRET",
] as const;

/**
 * متغیرهای توپولوژی میزبان که در صورت نبودن در بکاپ نباید در سرور مقصد پاک شوند
 */
export const HOST_TOPOLOGY_ENV_KEYS = new Set<string>([
  "TOROB_MCP_URL",
  "PRICING_APP_DIR",
  "EKGKALA_BACKEND_DIR",
  "DISABLE_INTERNAL_SCHEDULER",
  "PRICING_RUN_CONCURRENCY",
]);

/**
 * متغیرهای زیرساخت محلی که هرگز نباید به‌صورت خودکار روی فایل .env مقصد بازنویسی شوند
 */
export const INFRA_REFERENCE_ENV_KEYS = [
  "DATABASE_URL",
  "MONGODB_URI",
  "PORT",
  "HOST",
  "NODE_ENV",
] as const;

const KNOWN_API_SET = new Set<string>(API_AND_RUNTIME_ENV_KEYS);
const KNOWN_AUTH_SET = new Set<string>(AUTH_AND_SECURITY_ENV_KEYS);
const KNOWN_INFRA_SET = new Set<string>(INFRA_REFERENCE_ENV_KEYS);

export function maskSecretValue(val: string | undefined | null): string {
  const s = (val ?? "").trim();
  if (!s) return "";
  if (s.length <= 8) return "••••••••";
  return `${s.slice(0, 3)}••••••••${s.slice(-4)}`;
}

export function maskConnectionUrl(rawUrl: string | undefined | null): string {
  const val = (rawUrl ?? "").trim();
  if (!val) return "";
  return val.replace(/\/\/([^:]+):([^@]+)@/, "//$1:•••@");
}

function resolveDotEnvPath(cwd = process.cwd()): string {
  return path.join(cwd, ".env");
}

export function readDotEnvMap(cwd = process.cwd()): { found: boolean; path: string; parsed: Record<string, string>; raw: string } {
  const envPath = resolveDotEnvPath(cwd);
  try {
    if (!fs.existsSync(envPath)) {
      return { found: false, path: envPath, parsed: {}, raw: "" };
    }
    const raw = fs.readFileSync(envPath, "utf8");
    const parsed = dotenv.parse(raw);
    return { found: true, path: envPath, parsed, raw };
  } catch {
    return { found: false, path: envPath, parsed: {}, raw: "" };
  }
}

export function readCurrentEnvSnapshot(
  opts: { includeEnvSecrets?: boolean; includeAuthSecrets?: boolean; cwd?: string } = {},
): BackupEnvSnapshot | null {
  const includeEnvSecrets = opts.includeEnvSecrets !== false;
  const includeAuthSecrets = opts.includeAuthSecrets !== false;
  if (!includeEnvSecrets && !includeAuthSecrets) {
    return null;
  }

  const cwd = opts.cwd ?? process.cwd();
  const dotEnv = readDotEnvMap(cwd);
  const pickValue = (k: string): string | undefined => {
    if (Object.prototype.hasOwnProperty.call(dotEnv.parsed, k)) {
      return dotEnv.parsed[k];
    }
    const pv = process.env[k];
    return typeof pv === "string" ? pv : undefined;
  };

  const apiAndRuntime: Record<string, string> = {};
  const authAndSecurity: Record<string, string> = {};
  const customDotEnv: Record<string, string> = {};
  const infraEnv: Record<string, string> = {};

  if (includeEnvSecrets) {
    for (const key of API_AND_RUNTIME_ENV_KEYS) {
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
    for (const key of INFRA_REFERENCE_ENV_KEYS) {
      const val = pickValue(key);
      if (typeof val === "string" && val.length > 0) {
        infraEnv[key] = val;
      }
    }
  }

  if (includeAuthSecrets) {
    for (const key of AUTH_AND_SECURITY_ENV_KEYS) {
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

export function formatDotEnvValue(value: string): string {
  if (value === "") return "";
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
export function mergeDotEnvContent(
  existingRaw: string,
  updates: Record<string, string>,
  keysToClear: string[] = [],
): string {
  const eol = existingRaw.includes("\r\n") ? "\r\n" : "\n";
  const clearSet = new Set(keysToClear);
  const remaining = new Map<string, string>(Object.entries(updates));
  const lines = existingRaw ? existingRaw.split(/\r?\n/) : [];
  const outLines: string[] = [];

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
      const nextVal = remaining.get(key)!;
      outLines.push(`${key}=${formatDotEnvValue(nextVal)}`);
      remaining.delete(key);
    } else if (clearSet.has(key)) {
      outLines.push(`${key}=`);
    } else {
      outLines.push(line);
    }
  }

  if (remaining.size > 0) {
    if (outLines.length > 0 && outLines[outLines.length - 1].trim() !== "") {
      outLines.push("");
    }
    for (const [key, val] of remaining.entries()) {
      if (KNOWN_INFRA_SET.has(key)) continue;
      outLines.push(`${key}=${formatDotEnvValue(val)}`);
    }
  }

  const joined = outLines.join(eol);
  return joined.endsWith(eol) || joined === "" ? joined : `${joined}${eol}`;
}

function writeDotEnvAtomically(envPath: string, content: string): void {
  const dir = path.dirname(envPath);
  const tmpPath = path.join(dir, `.env.restore.${process.pid}.${crypto.randomBytes(6).toString("hex")}.tmp`);
  try {
    fs.writeFileSync(tmpPath, content, { encoding: "utf8", mode: 0o600 });
    fs.renameSync(tmpPath, envPath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup error
    }
    throw err;
  }
}

export interface ApplyRestoredEnvResult {
  envFileWritten: boolean;
  envFilePath: string;
  envFileError?: string;
  appliedRuntimeKeys: string[];
  appliedAuthKeys: string[];
  authSecretsChanged: boolean;
  skippedReasons: string[];
}

export function applyRestoredEnv(
  snapshot: BackupEnvSnapshot | null,
  options: Pick<BackupRestoreOptions, "restoreApiAndRuntimeEnv" | "restoreAuthAndSecurityEnv">,
  cwd = process.cwd(),
): ApplyRestoredEnvResult {
  const envPath = resolveDotEnvPath(cwd);
  const restoreRuntime = options.restoreApiAndRuntimeEnv !== false;
  const restoreAuth = options.restoreAuthAndSecurityEnv === true;
  const skippedReasons: string[] = [];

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

  const updates: Record<string, string> = {};
  const keysToClear: string[] = [];
  const appliedRuntimeKeys: string[] = [];
  const appliedAuthKeys: string[] = [];
  let authSecretsChanged = false;

  if (restoreRuntime) {
    for (const key of API_AND_RUNTIME_ENV_KEYS) {
      if (Object.prototype.hasOwnProperty.call(snapshot.apiAndRuntime, key)) {
        updates[key] = snapshot.apiAndRuntime[key];
        appliedRuntimeKeys.push(key);
      } else if (!HOST_TOPOLOGY_ENV_KEYS.has(key) && process.env[key]) {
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
    } else {
      // Production fail-closed guard: never overwrite with misconfigured auth that would lock out the panel
      const isProd = process.env.NODE_ENV === "production";
      const nextAdmin = (candidateAuth.ADMIN_PASSWORD ?? "").trim();
      const nextSession = (candidateAuth.SESSION_SECRET || candidateAuth.AUTH_SECRET || "").trim();
      const nextCron = (candidateAuth.CRON_SECRET ?? "").trim();
      const nextStoreSec = (
        updates.STORE_SYNC_SECRET ||
        updates.SGEOOOLE_PRICING_SECRET ||
        process.env.STORE_SYNC_SECRET ||
        process.env.SGEOOOLE_PRICING_SECRET ||
        ""
      ).trim();

      let safeToApplyAuth = true;
      if (isProd) {
        if (isPlaceholderSecret(nextAdmin) || isPlaceholderSecret(nextSession)) {
          safeToApplyAuth = false;
          skippedReasons.push(
            "در محیط production، متغیرهای ADMIN_PASSWORD / SESSION_SECRET بکاپ معتبر نیستند؛ برای جلوگیری از قفل‌شدن پنل، کلیدهای ورود فعلی حفظ شدند.",
          );
        } else if (
          nextAdmin === nextSession ||
          (nextCron && !isPlaceholderSecret(nextCron) && nextCron === nextSession) ||
          (nextStoreSec && !isPlaceholderSecret(nextStoreSec) && nextStoreSec === nextSession)
        ) {
          safeToApplyAuth = false;
          skippedReasons.push(
            "تفکیک رازهای احراز هویت بکاپ معتبر نبود؛ کلیدهای ورود فعلی حفظ شدند.",
          );
        }
      }

      if (safeToApplyAuth) {
        for (const key of AUTH_AND_SECURITY_ENV_KEYS) {
          if (Object.prototype.hasOwnProperty.call(candidateAuth, key)) {
            const prev = process.env[key] ?? "";
            const next = candidateAuth[key];
            if (prev !== next) authSecretsChanged = true;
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
    if (KNOWN_INFRA_SET.has(k)) continue;
    process.env[k] = v;
  }
  for (const k of keysToClear) {
    delete process.env[k];
  }

  // Persist to .env file on disk when possible (preserving existing .env comments and DATABASE_URL)
  let envFileWritten = false;
  let envFileError: string | undefined;
  try {
    const existing = readDotEnvMap(cwd);
    const nextContent = mergeDotEnvContent(existing.raw, updates, keysToClear);
    writeDotEnvAtomically(envPath, nextContent);
    envFileWritten = true;
  } catch (err) {
    envFileError = err instanceof Error ? err.message : String(err);
    skippedReasons.push(
      `نوشتن فایل .env در دیسک ممکن نشد (${envFileError})؛ مقادیر در حافظه فرآیند فعلی اعمال شدند.`,
    );
  }

  // Sanity check current auth config status after updates
  if (authSecretsChanged) {
    const status = getAuthConfigStatus();
    if (!status.configured && !status.bypass) {
      skippedReasons.push(
        `وضعیت احراز هویت پس از بازیابی: ${status.reason ?? "نیازمند بررسی"}`,
      );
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
