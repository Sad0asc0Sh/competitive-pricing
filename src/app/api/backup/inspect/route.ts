import { requireAdminAuth } from "@/lib/auth";
import { backupErrorResponse, parseArchiveRequest } from "@/lib/backup/http";
import { inspectBackupArchive } from "@/lib/backup/service";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST(req: Request) {
  const denied = await requireAdminAuth(req);
  if (denied) return denied;

  try {
    const { archive, passphrase } = await parseArchiveRequest(req);
    const report = await inspectBackupArchive(archive, passphrase);
    return NextResponse.json(
      { ok: true, report },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    return backupErrorResponse(err, "خطا در بررسی فایل بکاپ");
  }
}
