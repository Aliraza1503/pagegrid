import { describe, expect, it, vi } from 'vitest';
import {
  classifyStorageError,
  hasPdfMagicHeader,
  isQuotaExceededError,
  validatePdfBytes,
  validatePdfFileMeta,
} from '../fileGuards';
import { LruCache } from '../lruCache';

describe('fileGuards', () => {
  it('validates PDF file metadata cleanly', () => {
    expect(validatePdfFileMeta({ name: 'doc.pdf', type: 'application/pdf', size: 1024 }).ok).toBe(
      true,
    );
    expect(validatePdfFileMeta({ name: 'notes.txt', type: 'text/plain', size: 100 }).ok).toBe(
      false,
    );
    expect(validatePdfFileMeta({ name: 'empty.pdf', type: 'application/pdf', size: 0 }).ok).toBe(
      false,
    );
    expect(
      validatePdfFileMeta({
        name: 'huge.pdf',
        type: 'application/pdf',
        size: 300 * 1024 * 1024,
      }).ok,
    ).toBe(false);
  });

  it('detects %PDF- magic headers including permitted leading bytes', () => {
    const valid = new TextEncoder().encode('%PDF-1.7\n...');
    expect(hasPdfMagicHeader(valid)).toBe(true);
    expect(validatePdfBytes(valid, 'valid.pdf').ok).toBe(true);

    const prefixed = new Uint8Array(64);
    prefixed.set(new TextEncoder().encode('%PDF-1.5'), 24);
    expect(hasPdfMagicHeader(prefixed)).toBe(true);

    const corrupt = new TextEncoder().encode('NOT_A_PDF_FILE');
    expect(hasPdfMagicHeader(corrupt)).toBe(false);
    expect(validatePdfBytes(corrupt, 'bad.pdf').ok).toBe(false);
    expect(validatePdfBytes(new Uint8Array(0), 'zero.pdf').ok).toBe(false);
  });

  it('classifies IndexedDB quota and security errors with actionable messages', () => {
    const quotaErr = Object.assign(new Error('Quota exceeded'), { name: 'QuotaExceededError' });
    expect(isQuotaExceededError(quotaErr)).toBe(true);
    expect(classifyStorageError(quotaErr)).toContain('storage is full');

    const secErr = Object.assign(new Error('Blocked'), { name: 'SecurityError' });
    expect(isQuotaExceededError(secErr)).toBe(false);
    expect(classifyStorageError(secErr)).toContain('in-memory');
  });
});

describe('LruCache', () => {
  it('evicts the least-recently-used entry and invokes onEvict', () => {
    const evicted: Array<[string, number]> = [];
    const cache = new LruCache<string, number>(2, (k, v) => evicted.push([k, v]));

    cache.set('a', 1);
    cache.set('b', 2);
    // Touch 'a' so 'b' becomes least-recently-used.
    expect(cache.get('a')).toBe(1);
    cache.set('c', 3);

    expect(cache.has('b')).toBe(false);
    expect(cache.has('a')).toBe(true);
    expect(cache.has('c')).toBe(true);
    expect(evicted).toEqual([['b', 2]]);
  });

  it('calls onEvict for all entries on clear', () => {
    const onEvict = vi.fn();
    const cache = new LruCache<number, string>(4, onEvict);
    cache.set(1, 'one');
    cache.set(2, 'two');
    cache.clear();
    expect(cache.size).toBe(0);
    expect(onEvict).toHaveBeenCalledTimes(2);
  });
});
