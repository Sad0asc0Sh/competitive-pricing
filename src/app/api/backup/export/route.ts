import { requireAdminAuth } from "@/lib/auth";
import { backupErrorResponse } from "@/lib/backup/http";
import { createSystemBackup } from "@/lib/backup/service";
import { logActivity } from "@/lib/services/bootstrap";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST(req: Request) {
  const denied = await requireAdminAuth(req);
  if (denied) return denied;

  const body = (await req.json().catch(() => null)) as {
    passphrase?: string;
    includeHistory?: boolean;
    includeCatalogCache?: boolean;
    includeEnvSecrets?: boolean;
    includeAuthSecrets?: boolean;
  } | null;

  if (!body) {
    return NextResponse.json(
      { ok: false, error: "بدنه درخواست نامعتبر است." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const res = await createSystemBackup(body.passphrase ?? "", {
      includeHistory: body.includeHistory,
      includeCatalogCache: body.includeCatalogCache,
      includeEnvSecrets: body.includeEnvSecrets,
      includeAuthSecrets: body.includeAuthSecrets,
    });

    await logActivity("backup", "تهیه نسخه پشتیبان کامل و رمزنگاری‌شده از کل سیستم", {
      backupId: res.envelope.backupId,
      counts: res.envelope.manifest.counts,
      includesHistory: res.envelope.manifest.includesHistory,
      includesCatalogCache: res.envelope.manifest.includesCatalogCache,
      includesEnvSecrets: res.envelope.manifest.includesEnvSecrets,
      includesAuthSecrets: res.envelope.manifest.includesAuthSecrets,
    });

    return new NextResponse(new Uint8Array(res.buffer), {
      status: 200,
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": `attachment; filename="${res.filename}"`,
        "Cache-Control": "no-store",
        "X-Backup-Id": res.envelope.backupId,
      },
    });
  } catch (err) {
    return backupErrorResponse(err, "خطا در تهیه فایل بکاپ");
  }
}
