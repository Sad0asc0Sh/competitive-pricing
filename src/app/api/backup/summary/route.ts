import { requireAdminAuth } from "@/lib/auth";
import { backupErrorResponse } from "@/lib/backup/http";
import { getBackupSummary } from "@/lib/backup/service";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = await requireAdminAuth(req);
  if (denied) return denied;

  try {
    const summary = await getBackupSummary();
    return NextResponse.json(
      { ok: true, summary },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    return backupErrorResponse(err, "خطا در خواندن خلاصه وضعیت بکاپ");
  }
}
