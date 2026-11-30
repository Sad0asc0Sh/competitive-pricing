"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.maxDuration = exports.dynamic = void 0;
exports.POST = POST;
const auth_1 = require("../../../../lib/auth");
const http_1 = require("../../../../lib/backup/http");
const service_1 = require("../../../../lib/backup/service");
const server_1 = require("next/server");
exports.dynamic = "force-dynamic";
exports.maxDuration = 120;
async function POST(req) {
    const denied = await (0, auth_1.requireAdminAuth)(req);
    if (denied)
        return denied;
    try {
        const { archive, passphrase } = await (0, http_1.parseArchiveRequest)(req);
        const report = await (0, service_1.inspectBackupArchive)(archive, passphrase);
        return server_1.NextResponse.json({ ok: true, report }, { headers: { "Cache-Control": "no-store" } });
    }
    catch (err) {
        return (0, http_1.backupErrorResponse)(err, "خطا در بررسی فایل بکاپ");
    }
}
