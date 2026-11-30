"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.maxDuration = exports.dynamic = void 0;
exports.POST = POST;
const auth_1 = require("../../../../lib/auth");
const http_1 = require("../../../../lib/backup/http");
const service_1 = require("../../../../lib/backup/service");
const bootstrap_1 = require("../../../../lib/services/bootstrap");
const server_1 = require("next/server");
exports.dynamic = "force-dynamic";
exports.maxDuration = 120;
async function POST(req) {
    const denied = await (0, auth_1.requireAdminAuth)(req);
    if (denied)
        return denied;
    const body = (await req.json().catch(() => null));
    if (!body) {
        return server_1.NextResponse.json({ ok: false, error: "بدنه درخواست نامعتبر است." }, { status: 400, headers: { "Cache-Control": "no-store" } });
    }
    try {
        const res = await (0, service_1.createSystemBackup)(body.passphrase ?? "", {
            includeHistory: body.includeHistory,
            includeCatalogCache: body.includeCatalogCache,
            includeEnvSecrets: body.includeEnvSecrets,
            includeAuthSecrets: body.includeAuthSecrets,
        });
        await (0, bootstrap_1.logActivity)("backup", "تهیه نسخه پشتیبان کامل و رمزنگاری‌شده از کل سیستم", {
            backupId: res.envelope.backupId,
            counts: res.envelope.manifest.counts,
            includesHistory: res.envelope.manifest.includesHistory,
            includesCatalogCache: res.envelope.manifest.includesCatalogCache,
            includesEnvSecrets: res.envelope.manifest.includesEnvSecrets,
            includesAuthSecrets: res.envelope.manifest.includesAuthSecrets,
        });
        return new server_1.NextResponse(new Uint8Array(res.buffer), {
            status: 200,
            headers: {
                "Content-Type": "application/octet-stream",
                "Content-Disposition": `attachment; filename="${res.filename}"`,
                "Cache-Control": "no-store",
                "X-Backup-Id": res.envelope.backupId,
            },
        });
    }
    catch (err) {
        return (0, http_1.backupErrorResponse)(err, "خطا در تهیه فایل بکاپ");
    }
}
