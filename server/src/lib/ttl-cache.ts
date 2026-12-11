// Кеш у пам'яті з часом життя і версією запису. Версія — момент останньої зміни джерела
// (updatedAt провайдера чи MCP-сервера): після редагування старий запис автоматично не підходить.
// Кеш у пам'яті процесу; для кількох інстансів сервера — Redis або таблиця в БД.
export class TtlCache<K, V> {
  readonly #ttlMs: number;
  readonly #entries = new Map<K, { version: number; storedAt: number; value: V }>();

  constructor(ttlMs: number) {
    this.#ttlMs = ttlMs;
  }

  /** Повертає значення з кешу або завантажує його; refresh — оминути кеш */
  async getOrLoad(key: K, version: number, load: () => Promise<V>, refresh = false): Promise<V> {
    const hit = this.#entries.get(key);
    if (!refresh && hit && hit.version === version && Date.now() - hit.storedAt < this.#ttlMs) return hit.value;
    const value = await load();
    this.#entries.set(key, { version, storedAt: Date.now(), value });
    return value;
  }

  delete(key: K): void {
    this.#entries.delete(key);
  }
}
