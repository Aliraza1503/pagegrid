export const MAX_PDF_FILE_SIZE_BYTES = 250 * 1024 * 1024; // 250 MB

export interface FileValidationResult {
  ok: boolean;
  error?: string;
}

/**
 * Validates file metadata before reading bytes into memory.
 */
export function validatePdfFileMeta(
  file: Pick<File, 'name' | 'type' | 'size'>,
): FileValidationResult {
  const lowerName = file.name.toLowerCase();
  const hasPdfMime = file.type === 'application/pdf';
  const hasPdfExtension = lowerName.endsWith('.pdf');

  if (!hasPdfMime && !hasPdfExtension) {
    return {
      ok: false,
      error: `"${file.name}" is not a PDF file. Please choose a valid .pdf document.`,
    };
  }
  if (file.size === 0) {
    return {
      ok: false,
      error: `"${file.name}" is empty (0 bytes) and cannot be opened.`,
    };
  }
  if (file.size > MAX_PDF_FILE_SIZE_BYTES) {
    const mb = (file.size / (1024 * 1024)).toFixed(1);
    return {
      ok: false,
      error: `"${file.name}" (${mb} MB) exceeds the 250 MB browser storage limit.`,
    };
  }
  return { ok: true };
}

/**
 * Verifies the PDF magic header (`%PDF-`) inside the first 1024 bytes
 * (ISO 32000-1 permits up to 1024 leading bytes before `%PDF-`).
 */
export function hasPdfMagicHeader(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 5) return false;
  const limit = Math.min(bytes.byteLength - 4, 1024);
  for (let i = 0; i <= limit; i += 1) {
    if (
      bytes[i] === 0x25 && // %
      bytes[i + 1] === 0x50 && // P
      bytes[i + 2] === 0x44 && // D
      bytes[i + 3] === 0x46 && // F
      bytes[i + 4] === 0x2d // -
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Validates raw file bytes for zero-byte payloads and PDF header magic bytes.
 */
export function validatePdfBytes(bytes: Uint8Array, fileName: string): FileValidationResult {
  if (bytes.byteLength === 0) {
    return {
      ok: false,
      error: `"${fileName}" is empty (0 bytes) and cannot be opened.`,
    };
  }
  if (!hasPdfMagicHeader(bytes)) {
    return {
      ok: false,
      error: `"${fileName}" does not contain a valid PDF header (%PDF-). The file may be corrupted or renamed.`,
    };
  }
  return { ok: true };
}

/**
 * Detects browser IndexedDB quota / storage failures and produces an actionable recovery message.
 */
export function classifyStorageError(error: unknown): string {
  if (typeof error === 'object' && error !== null) {
    const err = error as { name?: unknown; message?: unknown };
    const name = typeof err.name === 'string' ? err.name : '';
    const message = typeof err.message === 'string' ? err.message : '';

    if (
      name === 'QuotaExceededError' ||
      message.toLowerCase().includes('quota') ||
      message.toLowerCase().includes('storage')
    ) {
      return 'Local browser storage is full. Remove older documents from Recent Documents in PageGrid or clear site storage, then try again.';
    }
    if (name === 'InvalidStateError' || name === 'SecurityError') {
      return 'IndexedDB storage is blocked in this browsing context (e.g. strict private mode). The document can still be read in-memory for this session.';
    }
  }
  return 'Could not save this document to local IndexedDB storage. You can still read it during this session.';
}

export function isQuotaExceededError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const err = error as { name?: unknown; message?: unknown };
  const name = typeof err.name === 'string' ? err.name : '';
  const message = typeof err.message === 'string' ? err.message : '';
  return name === 'QuotaExceededError' || message.toLowerCase().includes('quota');
}
