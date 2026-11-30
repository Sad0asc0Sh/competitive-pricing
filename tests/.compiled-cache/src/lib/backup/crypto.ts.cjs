"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.BackupCryptoError = void 0;
exports.validateBackupPassphrase = validateBackupPassphrase;
exports.computeTableSha256 = computeTableSha256;
exports.computePayloadContentSha256 = computePayloadContentSha256;
exports.finalizeBackupPayloadChecksums = finalizeBackupPayloadChecksums;
exports.encryptBackupPayload = encryptBackupPayload;
exports.parseBackupEnvelope = parseBackupEnvelope;
exports.decryptBackupEnvelope = decryptBackupEnvelope;
const node_crypto_1 = __importDefault(require("node:crypto"));
const node_zlib_1 = __importDefault(require("node:zlib"));
const types_1 = require("./types");
const SCRYPT_N = 32768;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEY_LEN = 32;
const SCRYPT_MAXMEM = 128 * 1024 * 1024;
const MAX_GUNZIP_BYTES = 256 * 1024 * 1024;
class BackupCryptoError extends Error {
    constructor(message) {
        super(message);
        this.name = "BackupCryptoError";
    }
}
exports.BackupCryptoError = BackupCryptoError;
function validateBackupPassphrase(passphrase) {
    if (typeof passphrase !== "string" || passphrase.trim().length === 0) {
        throw new BackupCryptoError("رمز عبور بکاپ الزامی است.");
    }
    if (passphrase.length < 8) {
        throw new BackupCryptoError("رمز عبور بکاپ باید دست‌کم ۸ کاراکتر باشد.");
    }
    if (Buffer.byteLength(passphrase, "utf8") > 1024) {
        throw new BackupCryptoError("طول رمز عبور بکاپ بیش از حد مجاز است.");
    }
}
function buildEnvelopeAad(params) {
    return Buffer.from(`${types_1.BACKUP_FORMAT}:v${types_1.BACKUP_FORMAT_VERSION}|${params.backupId}|${params.createdAt}|${params.payloadSha256}`, "utf8");
}
function computeTableSha256(rows) {
    return node_crypto_1.default.createHash("sha256").update(JSON.stringify(rows), "utf8").digest("hex");
}
function computePayloadContentSha256(payload) {
    const canonical = JSON.stringify({
        format: payload.format,
        formatVersion: payload.formatVersion,
        backupId: payload.backupId,
        createdAt: payload.createdAt,
        appVersion: payload.appVersion,
        options: payload.options,
        schemaMigrations: payload.schemaMigrations,
        tableSchemas: payload.tableSchemas,
        tables: payload.tables,
        sequences: payload.sequences,
        effectiveRuntime: payload.effectiveRuntime,
        envSnapshot: payload.envSnapshot,
        torobMcpStatus: payload.torobMcpStatus,
    });
    return node_crypto_1.default.createHash("sha256").update(canonical, "utf8").digest("hex");
}
function finalizeBackupPayloadChecksums(unsigned) {
    const tablesSha256 = {};
    for (const table of types_1.TABLE_INSERT_ORDER) {
        tablesSha256[table] = computeTableSha256(unsigned.tables[table] ?? []);
    }
    const payloadSha256 = computePayloadContentSha256(unsigned);
    return {
        ...unsigned,
        checksums: {
            tablesSha256,
            payloadSha256,
        },
    };
}
function encryptBackupPayload(unsignedOrSigned, passphrase) {
    validateBackupPassphrase(passphrase);
    const payload = "checksums" in unsignedOrSigned
        ? finalizeBackupPayloadChecksums(unsignedOrSigned)
        : finalizeBackupPayloadChecksums(unsignedOrSigned);
    const jsonBytes = Buffer.from(JSON.stringify(payload), "utf8");
    const compressed = node_zlib_1.default.gzipSync(jsonBytes, { level: 6 });
    const salt = node_crypto_1.default.randomBytes(32);
    const key = node_crypto_1.default.scryptSync(passphrase, salt, SCRYPT_KEY_LEN, {
        N: SCRYPT_N,
        r: SCRYPT_R,
        p: SCRYPT_P,
        maxmem: SCRYPT_MAXMEM,
    });
    const iv = node_crypto_1.default.randomBytes(12);
    const aadBuf = buildEnvelopeAad({
        backupId: payload.backupId,
        createdAt: payload.createdAt,
        payloadSha256: payload.checksums.payloadSha256,
    });
    const cipher = node_crypto_1.default.createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(aadBuf);
    const encrypted = Buffer.concat([cipher.update(compressed), cipher.final()]);
    const tag = cipher.getAuthTag();
    const counts = Object.fromEntries(types_1.TABLE_INSERT_ORDER.map((t) => [t, (payload.tables[t] ?? []).length]));
    const envKeysCount = payload.envSnapshot
        ? Object.keys(payload.envSnapshot.apiAndRuntime).length +
            Object.keys(payload.envSnapshot.authAndSecurity).length +
            Object.keys(payload.envSnapshot.customDotEnv).length
        : 0;
    return {
        format: types_1.BACKUP_FORMAT,
        formatVersion: types_1.BACKUP_FORMAT_VERSION,
        encrypted: true,
        createdAt: payload.createdAt,
        appVersion: payload.appVersion,
        backupId: payload.backupId,
        kdf: {
            algorithm: "scrypt",
            salt: salt.toString("base64"),
            N: SCRYPT_N,
            r: SCRYPT_R,
            p: SCRYPT_P,
            keyLen: SCRYPT_KEY_LEN,
        },
        cipher: {
            algorithm: "aes-256-gcm",
            iv: iv.toString("base64"),
            tag: tag.toString("base64"),
            aad: aadBuf.toString("utf8"),
        },
        compression: "gzip",
        manifest: {
            counts,
            includesHistory: payload.options.includeHistory,
            includesCatalogCache: payload.options.includeCatalogCache,
            includesEnvSecrets: payload.options.includeEnvSecrets,
            includesAuthSecrets: payload.options.includeAuthSecrets,
            envKeysCount,
            payloadSha256: payload.checksums.payloadSha256,
        },
        ciphertext: encrypted.toString("base64"),
    };
}
function isPowerOfTwo(n) {
    return Number.isInteger(n) && n > 0 && (n & (n - 1)) === 0;
}
function decodeBase64Exact(value, expectedBytes) {
    if (typeof value !== "string" || !value)
        return null;
    const buf = Buffer.from(value, "base64");
    if (buf.length === 0)
        return null;
    if (expectedBytes !== undefined && buf.length !== expectedBytes)
        return null;
    return buf;
}
function parseBackupEnvelope(rawInput) {
    const rawStr = Buffer.isBuffer(rawInput) ? rawInput.toString("utf8") : rawInput;
    const cleanStr = rawStr.replace(/^\uFEFF/, "").trim();
    if (!cleanStr) {
        throw new BackupCryptoError("فایل بکاپ خالی است.");
    }
    let parsed;
    try {
        parsed = JSON.parse(cleanStr);
    }
    catch {
        throw new BackupCryptoError("ساختار فایل بکاپ معتبر نیست (JSON نامعتبر).");
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new BackupCryptoError("ساختار فایل بکاپ معتبر نیست.");
    }
    const env = parsed;
    if (env.format !== types_1.BACKUP_FORMAT) {
        throw new BackupCryptoError("این فایل متعلق به سیستم بکاپ قیمت‌گذاری رقابتی نیست.");
    }
    if (env.formatVersion !== types_1.BACKUP_FORMAT_VERSION) {
        throw new BackupCryptoError(`نسخه فایل بکاپ (${String(env.formatVersion)}) پشتیبانی نمی‌شود.`);
    }
    if (env.encrypted !== true) {
        throw new BackupCryptoError("فایل بکاپ رمزنگاری‌شده نیست و به دلایل امنیتی پذیرفته نمی‌شود.");
    }
    if (env.compression !== "gzip") {
        throw new BackupCryptoError("روش فشرده‌سازی فایل بکاپ پشتیبانی نمی‌شود.");
    }
    if (typeof env.backupId !== "string" || !env.backupId || typeof env.createdAt !== "string" || !env.createdAt) {
        throw new BackupCryptoError("شناسه یا تاریخ بکاپ در فایل نامعتبر است.");
    }
    const kdf = env.kdf;
    if (!kdf ||
        kdf.algorithm !== "scrypt" ||
        !isPowerOfTwo(kdf.N) ||
        kdf.N < 16384 ||
        kdf.N > 131072 ||
        !Number.isInteger(kdf.r) ||
        kdf.r < 1 ||
        kdf.r > 16 ||
        !Number.isInteger(kdf.p) ||
        kdf.p < 1 ||
        kdf.p > 8 ||
        kdf.keyLen !== 32) {
        throw new BackupCryptoError("پارامترهای مشتق‌سازی کلید (KDF) فایل بکاپ نامعتبر یا خارج از محدوده ایمن هستند.");
    }
    const cipher = env.cipher;
    if (!cipher || cipher.algorithm !== "aes-256-gcm") {
        throw new BackupCryptoError("الگوریتم رمزنگاری فایل بکاپ معتبر نیست.");
    }
    if (!env.manifest || typeof env.manifest.payloadSha256 !== "string" || !/^[0-9a-f]{64}$/i.test(env.manifest.payloadSha256)) {
        throw new BackupCryptoError("امضای SHA-256 در مانیفست بکاپ نامعتبر است.");
    }
    return env;
}
function decryptBackupEnvelope(rawInput, passphrase) {
    if (typeof passphrase !== "string" || passphrase.length === 0) {
        throw new BackupCryptoError("رمز عبور بکاپ الزامی است.");
    }
    const envelope = parseBackupEnvelope(rawInput);
    const salt = decodeBase64Exact(envelope.kdf.salt, 32);
    const iv = decodeBase64Exact(envelope.cipher.iv, 12);
    const tag = decodeBase64Exact(envelope.cipher.tag, 16);
    const ciphertext = decodeBase64Exact(envelope.ciphertext);
    if (!salt || !iv || !tag || !ciphertext) {
        throw new BackupCryptoError("بخش‌های رمزنگاری فایل بکاپ ناقص یا خراب هستند.");
    }
    const expectedAad = buildEnvelopeAad({
        backupId: envelope.backupId,
        createdAt: envelope.createdAt,
        payloadSha256: envelope.manifest.payloadSha256,
    });
    if (envelope.cipher.aad !== expectedAad.toString("utf8")) {
        throw new BackupCryptoError("فراداده فایل بکاپ دستکاری شده است (AAD mismatch).");
    }
    const key = node_crypto_1.default.scryptSync(passphrase, salt, envelope.kdf.keyLen, {
        N: envelope.kdf.N,
        r: envelope.kdf.r,
        p: envelope.kdf.p,
        maxmem: 256 * 1024 * 1024,
    });
    let compressed;
    try {
        const decipher = node_crypto_1.default.createDecipheriv("aes-256-gcm", key, iv);
        decipher.setAAD(expectedAad);
        decipher.setAuthTag(tag);
        compressed = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    }
    catch {
        throw new BackupCryptoError("رمز عبور بکاپ اشتباه است یا فایل دستکاری/خراب شده است.");
    }
    let jsonText;
    try {
        jsonText = node_zlib_1.default.gunzipSync(compressed, { maxOutputLength: MAX_GUNZIP_BYTES }).toString("utf8");
    }
    catch {
        throw new BackupCryptoError("استخراج داده فشرده بکاپ ناموفق بود (فایل خراب یا بیش‌ازحد بزرگ است).");
    }
    let payload;
    try {
        payload = JSON.parse(jsonText);
    }
    catch {
        throw new BackupCryptoError("محتوای رمزگشایی‌شده بکاپ JSON معتبر نیست.");
    }
    if (!payload ||
        typeof payload !== "object" ||
        payload.format !== types_1.BACKUP_FORMAT ||
        payload.formatVersion !== types_1.BACKUP_FORMAT_VERSION ||
        payload.backupId !== envelope.backupId ||
        payload.createdAt !== envelope.createdAt ||
        !payload.tables ||
        typeof payload.tables !== "object") {
        throw new BackupCryptoError("ساختار داخلی بکاپ نامعتبر یا ناسازگار با مانیفست است.");
    }
    const recomputedPayloadHash = computePayloadContentSha256(payload);
    if (recomputedPayloadHash !== payload.checksums?.payloadSha256 ||
        recomputedPayloadHash !== envelope.manifest.payloadSha256) {
        throw new BackupCryptoError("کنترل یکپارچگی SHA-256 بکاپ رد شد — محتوای بکاپ دستکاری شده است.");
    }
    for (const table of types_1.TABLE_INSERT_ORDER) {
        const rows = payload.tables[table];
        if (!Array.isArray(rows)) {
            throw new BackupCryptoError(`جدول ${table} در فایل بکاپ وجود ندارد.`);
        }
        const tableHash = computeTableSha256(rows);
        if (tableHash !== payload.checksums.tablesSha256?.[table]) {
            throw new BackupCryptoError(`کنترل یکپارچگی جدول ${table} رد شد.`);
        }
    }
    return { envelope, payload };
}
