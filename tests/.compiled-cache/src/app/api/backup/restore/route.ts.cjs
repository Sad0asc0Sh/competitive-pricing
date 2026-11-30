"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.maxDuration = exports.dynamic = void 0;
exports.POST = POST;
const auth_1 = require("../../../../lib/auth");
const http_1 = require("../../../../lib/backup/http");
const service_1 = require("../../../../lib/backup/service");
const server_1 = require("next/server");
exports.dynamic = "force-dynamic";
exports.maxDuration = 300;
async function POST(req) {
    const denied = await (0, auth_1.requireAdminAuth)(req);
    if (denied)
        return denied;
    try {
        const { archive, passphrase, options } = await (0, http_1.parseArchiveRequest)(req);
        const result = await (0, service_1.restoreSystemBackup)(archive, passphrase, {
            confirmRestore: options.confirmRestore === true,
            restoreApiAndRuntimeEnv: options.restoreApiAndRuntimeEnv !== false,
            restoreAuthAndSecurityEnv: options.restoreAuthAndSecurityEnv === true,
            materializeEnvKeysFallback: options.materializeEnvKeysFallback !== false,
            forceDuringActiveRun: options.forceDuringActiveRun === true,
        });
        const response = server_1.NextResponse.json({ ok: true, result }, { headers: { "Cache-Control": "no-store" } });
        if (result.envResult.authSecretsChanged) {
            const authStatus = (0, auth_1.getAuthConfigStatus)();
            if (authStatus.configured && !authStatus.bypass) {
                const refreshedToken = await (0, auth_1.createSessionToken)();
                response.cookies.set(auth_1.SESSION_COOKIE, refreshedToken, (0, auth_1.getSessionCookieOptions)(req, auth_1.SESSION_MAX_AGE_SECONDS));
            }
        }
        return response;
    }
    catch (err) {
        return (0, http_1.backupErrorResponse)(err, "خطا در بازیابی بکاپ");
    }
}
