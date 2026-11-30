import {
  SESSION_COOKIE,
  SESSION_MAX_AGE_SECONDS,
  createSessionToken,
  getAuthConfigStatus,
  getSessionCookieOptions,
  requireAdminAuth,
} from "@/lib/auth";
import { backupErrorResponse, parseArchiveRequest } from "@/lib/backup/http";
import { restoreSystemBackup } from "@/lib/backup/service";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(req: Request) {
  const denied = await requireAdminAuth(req);
  if (denied) return denied;

  try {
    const { archive, passphrase, options } = await parseArchiveRequest(req);
    const result = await restoreSystemBackup(archive, passphrase, {
      confirmRestore: options.confirmRestore === true,
      restoreApiAndRuntimeEnv: options.restoreApiAndRuntimeEnv !== false,
      restoreAuthAndSecurityEnv: options.restoreAuthAndSecurityEnv === true,
      materializeEnvKeysFallback: options.materializeEnvKeysFallback !== false,
      forceDuringActiveRun: options.forceDuringActiveRun === true,
    });

    const response = NextResponse.json(
      { ok: true, result },
      { headers: { "Cache-Control": "no-store" } },
    );

    if (result.envResult.authSecretsChanged) {
      const authStatus = getAuthConfigStatus();
      if (authStatus.configured && !authStatus.bypass) {
        const refreshedToken = await createSessionToken();
        response.cookies.set(
          SESSION_COOKIE,
          refreshedToken,
          getSessionCookieOptions(req, SESSION_MAX_AGE_SECONDS),
        );
      }
    }

    return response;
  } catch (err) {
    return backupErrorResponse(err, "خطا در بازیابی بکاپ");
  }
}
