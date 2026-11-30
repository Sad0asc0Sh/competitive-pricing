"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseArchiveRequest = parseArchiveRequest;
exports.backupErrorResponse = backupErrorResponse;
const server_1 = require("next/server");
const crypto_1 = require("./crypto");
const service_1 = require("./service");
const MAX_ARCHIVE_BYTES = 200 * 1024 * 1024;
async function parseArchiveRequest(req) {
    const contentType = (req.headers.get("content-type") ?? "").toLowerCase();
    if (contentType.includes("multipart/form-data")) {
        const form = await req.formData();
        const fileEntry = form.get("file");
        const archiveField = form.get("archive");
        const passphraseEntry = form.get("passphrase");
        const optionsEntry = form.get("options");
        let archive = "";
        if (fileEntry && typeof fileEntry === "object" && "arrayBuffer" in fileEntry) {
            const size = typeof fileEntry.size === "number" ? fileEntry.size : 0;
            if (size > MAX_ARCHIVE_BYTES) {
                throw new service_1.BackupValidationError("حجم فایل بکاپ بیش از حد مجاز است (حداکثر ۲۰۰ مگابایت).");
            }
            archive = Buffer.from(await fileEntry.arrayBuffer());
        }
        else if (typeof archiveField === "string") {
            archive = archiveField;
        }
        const passphrase = typeof passphraseEntry === "string" ? passphraseEntry : "";
        let options = {};
        if (typeof optionsEntry === "string" && optionsEntry.trim()) {
            try {
                const parsed = JSON.parse(optionsEntry);
                if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
                    options = parsed;
                }
            }
            catch {
                throw new service_1.BackupValidationError("تنظیمات بازیابی (options) نامعتبر است.");
            }
        }
        return { archive, passphrase, options };
    }
    const body = (await req.json().catch(() => null));
    if (!body || typeof body !== "object") {
        throw new service_1.BackupValidationError("بدنه درخواست نامعتبر است.");
    }
    const archive = typeof body.archive === "string" ? body.archive : "";
    const passphrase = typeof body.passphrase === "string" ? body.passphrase : "";
    const { archive: _a, passphrase: _p, ...rest } = body;
    void _a;
    void _p;
    return { archive, passphrase, options: rest };
}
function backupErrorResponse(err, fallbackMessage) {
    const isClientError = err instanceof crypto_1.BackupCryptoError || err instanceof service_1.BackupValidationError;
    const message = err instanceof Error ? err.message : fallbackMessage;
    return server_1.NextResponse.json({ ok: false, error: message }, { status: isClientError ? 400 : 500, headers: { "Cache-Control": "no-store" } });
}
