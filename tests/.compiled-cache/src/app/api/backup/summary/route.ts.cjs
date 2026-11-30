"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.dynamic = void 0;
exports.GET = GET;
const auth_1 = require("../../../../lib/auth");
const http_1 = require("../../../../lib/backup/http");
const service_1 = require("../../../../lib/backup/service");
const server_1 = require("next/server");
exports.dynamic = "force-dynamic";
async function GET(req) {
    const denied = await (0, auth_1.requireAdminAuth)(req);
    if (denied)
        return denied;
    try {
        const summary = await (0, service_1.getBackupSummary)();
        return server_1.NextResponse.json({ ok: true, summary }, { headers: { "Cache-Control": "no-store" } });
    }
    catch (err) {
        return (0, http_1.backupErrorResponse)(err, "خطا در خواندن خلاصه وضعیت بکاپ");
    }
}
