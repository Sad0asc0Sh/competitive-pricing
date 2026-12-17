import { requireAdminAuth } from "@/lib/auth";
import { parsePositiveInt } from "@/lib/format";
import { testSgeoooleConnection } from "@/lib/store/sgeooole-sync";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const denied = await requireAdminAuth(req);
  if (denied) return denied;

  const body = (await req.json().catch(() => null)) as {
    connectorId?: number;
    baseUrl?: string;
    apiKey?: string;
  } | null;

  const result = await testSgeoooleConnection({
    connectorId: parsePositiveInt(body?.connectorId) ?? undefined,
    baseUrl: body?.baseUrl,
    apiKey: body?.apiKey,
  });

  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
