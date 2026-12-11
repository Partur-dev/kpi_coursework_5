// Unit-тести чистої логіки без БД і мережі
import assert from 'node:assert/strict';
import { test } from 'node:test';
import OpenAI from 'openai';
import { thinkingConfig } from '../src/adapters/llm/anthropic.adapter.ts';
import { classifyLlmError } from '../src/adapters/llm/index.ts';
import type { Message } from '../src/db/schema.ts';
import { LoginThrottle } from '../src/services/auth/login-throttle.ts';
import { GenerationRegistry } from '../src/services/chat/generation-registry.ts';
import { buildHistory, toolKey } from '../src/services/chat/history.ts';

test('LoginThrottle: блокування після N невдач, розблокування з часом, успіх скидає лічильник', () => {
  const throttle = new LoginThrottle({ maxFailures: 3, windowMs: 60_000, lockMs: 10_000 });
  const fail = (t: number) => (assert.equal(throttle.reserve('k', t), 0), throttle.finish('k', false, t));
  fail(0);
  fail(1);
  assert.equal(throttle.reserve('k', 2), 0);
  throttle.finish('k', true, 2); // успішний вхід скидає лічильник
  fail(3);
  fail(4);
  fail(5); // третя невдача поспіль — блокування на 10 с
  assert.equal(throttle.reserve('k', 6), 10);
  assert.equal(throttle.reserve('other', 6), 0, 'інший ключ не заблоковано');
  assert.equal(throttle.reserve('k', 10_006), 0, 'після lockMs знову можна');
});

test('LoginThrottle: спроби «в польоті» рахуються в ліміт', () => {
  const throttle = new LoginThrottle({ maxFailures: 2, windowMs: 60_000, lockMs: 5_000 });
  assert.equal(throttle.reserve('k', 0), 0);
  assert.equal(throttle.reserve('k', 0), 0);
  assert.equal(throttle.reserve('k', 0), 5, 'третя паралельна спроба відхиляється до перевірки пароля');
});

test('GenerationRegistry: одна генерація на діалог; release чужим контролером нічого не робить', () => {
  const registry = new GenerationRegistry();
  const first = registry.tryReserve(1)!;
  assert.equal(registry.tryReserve(1), null);
  registry.release(1, new AbortController());
  assert.equal(registry.tryReserve(1), null, 'чужий контролер не звільняє діалог');
  assert.equal(registry.stop(1), true);
  assert.equal(first.signal.aborted, true);
  registry.release(1, first);
  assert.ok(registry.tryReserve(1));
  assert.equal(registry.stop(2), false);
});

test('buildHistory: порожні відповіді пропускаються, інструменти отримують унікальні ключі', () => {
  const base = { conversationId: 1, reasoning: null, reasoningSignature: null, toolCalls: null, toolCallId: null, status: 'complete' as const, model: null, createdAt: new Date() };
  const rows: Message[] = [
    { ...base, id: 1, role: 'user', content: 'Скільки буде 2+2?' },
    { ...base, id: 2, role: 'assistant', content: '', status: 'stopped' }, // зупинена до першого токена
    { ...base, id: 3, role: 'assistant', content: '', toolCalls: [{ id: 'c1', serverId: 7, name: 'add.numbers', arguments: { a: 2, b: 2 }, status: 'approved' }] },
    { ...base, id: 4, role: 'tool', content: '4', toolCallId: 'c1' },
  ];
  assert.deepEqual(buildHistory(rows), [
    { role: 'user', content: 'Скільки буде 2+2?' },
    { role: 'assistant', content: '', reasoning: undefined, reasoningSignature: undefined, toolCalls: [{ id: 'c1', name: 'm7__add_numbers', arguments: { a: 2, b: 2 } }] },
    { role: 'tool', toolCallId: 'c1', content: '4' },
  ]);
  assert.equal(toolKey(0, 'invented'), 'invented');
  assert.ok(toolKey(1, 'x'.repeat(100)).length <= 64);
});

test('classifyLlmError: зрозумілі повідомлення, сирий текст провайдера лише в detail', () => {
  const apiError = (status: number) => OpenAI.APIError.generate(status, { error: { message: 'secret upstream body' } }, undefined, new Headers());
  assert.equal(classifyLlmError(apiError(401)).type, 'auth');
  assert.equal(classifyLlmError(apiError(429)).type, 'rate_limit');
  const server = classifyLlmError(apiError(500));
  assert.equal(server.type, 'provider_error');
  assert.ok(!server.message.includes('secret'), 'текст провайдера не потрапляє в повідомлення користувачу');
  assert.ok(server.detail?.includes('secret'));
  assert.equal(classifyLlmError(new Error('x')).type, 'provider_error');
});

test('Anthropic thinking: бюджет менший за max_tokens, при малому ліміті міркування вимикаються', () => {
  const on = { settings: { thinking: true }, thinkingMode: 'enabled' as const };
  assert.deepEqual(thinkingConfig(on, 8192), { type: 'enabled', budget_tokens: 4096, display: 'summarized' });
  assert.equal(thinkingConfig(on, 1500)?.budget_tokens, 1024);
  assert.equal(thinkingConfig(on, 1024), undefined, 'інакше API поверне 400: budget_tokens >= max_tokens');
  assert.equal(thinkingConfig({ settings: { thinking: true }, thinkingMode: 'adaptive' }, 500)?.type, 'adaptive');
  assert.equal(thinkingConfig({ settings: {} }, 8192), undefined);
});
