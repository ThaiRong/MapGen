/**
 * Минимальный LRU-кэш на Map (фикс F17): вставка/чтение обновляют
 * порядок, при переполнении вытесняется самая старая запись.
 * Чистый класс — тестируется вне браузера.
 */
export class LruMap<K, V> {
  private readonly cap: number;
  private readonly map = new Map<K, V>();

  constructor(cap: number) {
    this.cap = Math.max(1, Math.floor(cap));
  }

  get size(): number {
    return this.map.size;
  }

  has(key: K): boolean {
    return this.map.has(key);
  }

  /** Чтение с обновлением «свежести» записи. */
  get(key: K): V | undefined {
    const v = this.map.get(key);
    if (v === undefined) return undefined;
    this.map.delete(key);
    this.map.set(key, v);
    return v;
  }

  /** Запись; при переполнении вытесняется самая старая. */
  set(key: K, value: V): void {
    this.map.delete(key);
    this.map.set(key, value);
    while (this.map.size > this.cap) {
      const oldest = this.map.keys().next();
      if (oldest.done) break;
      this.map.delete(oldest.value);
    }
  }

  delete(key: K): void {
    this.map.delete(key);
  }

  clear(): void {
    this.map.clear();
  }
}
