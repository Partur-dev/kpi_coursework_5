// Активні генерації: не більше однієї на діалог. AbortController дозволяє зупинити її
// окремим запитом (FR-20).
// Стан у пам'яті процесу — для кількох інстансів сервера потрібен спільний (Redis pub/sub)
export class GenerationRegistry {
  readonly #active = new Map<number, AbortController>();

  /** Займає діалог синхронно (до будь-якого await), тож два паралельні запити не стартують обидва.
   *  null — у діалозі вже йде генерація. */
  tryReserve(conversationId: number): AbortController | null {
    if (this.#active.has(conversationId)) return null;
    const controller = new AbortController();
    this.#active.set(conversationId, controller);
    return controller;
  }

  /** Звільняє діалог, лише якщо його зайняв саме цей контролер */
  release(conversationId: number, controller: AbortController): void {
    if (this.#active.get(conversationId) === controller) this.#active.delete(conversationId);
  }

  /** Перериває генерацію; false — у діалозі нічого не генерується */
  stop(conversationId: number): boolean {
    const controller = this.#active.get(conversationId);
    controller?.abort();
    return !!controller;
  }
}

export const generations = new GenerationRegistry();
