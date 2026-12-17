"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.dynamic = void 0;
exports.POST = POST;
const auth_1 = require("../../../../lib/auth");
const format_1 = require("../../../../lib/format");
const sgeooole_sync_1 = require("../../../../lib/store/sgeooole-sync");
const server_1 = require("next/server");
exports.dynamic = "force-dynamic";
async function POST(req) {
    const denied = await (0, auth_1.requireAdminAuth)(req);
    if (denied)
        return denied;
    const body = (await req.json().catch(() => null));
    const result = await (0, sgeooole_sync_1.syncProductsFromSgeooole)({
        connectorId: (0, format_1.parsePositiveInt)(body?.connectorId) ?? undefined,
        baseUrl: body?.baseUrl,
        apiKey: body?.apiKey,
        onlyActive: body?.onlyActive !== false,
    });
    return server_1.NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
