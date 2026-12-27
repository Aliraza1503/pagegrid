/**
 * Lightweight deterministic Least-Recently-Used (LRU) cache with optional eviction callback
 * so thumbnail data URLs / PDF page proxies stay strictly bounded on 200–500+ page PDFs.
 */
export class LruCache<K, V> {
  private readonly maxSize: number;
  private readonly onEvict?: (key: K, value: V) => void;
  private readonly store = new Map<K, V>();

  constructor(maxSize: number, onEvict?: (key: K, value: V) => void) {
    this.maxSize = Math.max(1, Math.floor(maxSize));
    this.onEvict = onEvict;
  }

  public get size(): number {
    return this.store.size;
  }

  public get(key: K): V | undefined {
    const value = this.store.get(key);
    if (value === undefined) return undefined;
    // Refresh recency by re-inserting at the end of Map iteration order.
    this.store.delete(key);
    this.store.set(key, value);
    return value;
  }

  public has(key: K): boolean {
    return this.store.has(key);
  }

  public set(key: K, value: V): void {
    if (this.store.has(key)) {
      this.store.delete(key);
    }
    this.store.set(key, value);

    while (this.store.size > this.maxSize) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey === undefined) break;
      const oldestVal = this.store.get(oldestKey);
      this.store.delete(oldestKey);
      if (oldestVal !== undefined) {
        this.onEvict?.(oldestKey, oldestVal);
      }
    }
  }

  public delete(key: K): boolean {
    const existing = this.store.get(key);
    if (existing === undefined) return false;
    this.store.delete(key);
    this.onEvict?.(key, existing);
    return true;
  }

  public clear(): void {
    if (this.onEvict) {
      for (const [k, v] of this.store.entries()) {
        this.onEvict(k, v);
      }
    }
    this.store.clear();
  }
}
