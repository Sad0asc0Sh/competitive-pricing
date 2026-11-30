import { NextResponse } from "next/server";
import { BackupCryptoError } from "./crypto";
import { BackupValidationError } from "./service";

const MAX_ARCHIVE_BYTES = 200 * 1024 * 1024;

export interface ParsedArchiveRequest {
  archive: string | Buffer;
  passphrase: string;
  options: Record<string, unknown>;
}

export async function parseArchiveRequest(req: Request): Promise<ParsedArchiveRequest> {
  const contentType = (req.headers.get("content-type") ?? "").toLowerCase();

  if (contentType.includes("multipart/form-data")) {
    const form = await req.formData();
    const fileEntry = form.get("file");
    const archiveField = form.get("archive");
    const passphraseEntry = form.get("passphrase");
    const optionsEntry = form.get("options");

    let archive: string | Buffer = "";
    if (fileEntry && typeof fileEntry === "object" && "arrayBuffer" in fileEntry) {
      const size = typeof fileEntry.size === "number" ? fileEntry.size : 0;
      if (size > MAX_ARCHIVE_BYTES) {
        throw new BackupValidationError("حجم فایل بکاپ بیش از حد مجاز است (حداکثر ۲۰۰ مگابایت).");
      }
      archive = Buffer.from(await fileEntry.arrayBuffer());
    } else if (typeof archiveField === "string") {
      archive = archiveField;
    }

    const passphrase = typeof passphraseEntry === "string" ? passphraseEntry : "";
    let options: Record<string, unknown> = {};
    if (typeof optionsEntry === "string" && optionsEntry.trim()) {
      try {
        const parsed = JSON.parse(optionsEntry) as unknown;
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          options = parsed as Record<string, unknown>;
        }
      } catch {
        throw new BackupValidationError("تنظیمات بازیابی (options) نامعتبر است.");
      }
    }

    return { archive, passphrase, options };
  }

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") {
    throw new BackupValidationError("بدنه درخواست نامعتبر است.");
  }

  const archive = typeof body.archive === "string" ? body.archive : "";
  const passphrase = typeof body.passphrase === "string" ? body.passphrase : "";
  const { archive: _a, passphrase: _p, ...rest } = body;
  void _a;
  void _p;
  return { archive, passphrase, options: rest };
}

export function backupErrorResponse(err: unknown, fallbackMessage: string): NextResponse {
  const isClientError = err instanceof BackupCryptoError || err instanceof BackupValidationError;
  const message = err instanceof Error ? err.message : fallbackMessage;
  return NextResponse.json(
    { ok: false, error: message },
    { status: isClientError ? 400 : 500, headers: { "Cache-Control": "no-store" } },
  );
}
