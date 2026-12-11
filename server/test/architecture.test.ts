// Правила залежностей між шарами сервера. Залежності йдуть лише вниз:
//   http → services → repositories / adapters → db / lib
// Тест читає імпорти кожного файлу src/ і падає, якщо шар звертається туди, куди не можна.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { test } from 'node:test';

const SRC = new URL('../src/', import.meta.url).pathname;

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith('.ts') ? [join(dir, e.name)] : []));

// import … from '…' і export … from '…', зокрема багаторядкові
const importsOf = (file: string) => [...readFileSync(file, 'utf8').matchAll(/^(?:import|export)\b[^;]*?\bfrom '([^']+)'/gm)].map((m) => m[1]);
const layerOf = (file: string) => relative(SRC, file).split('/')[0];

// що шарові заборонено імпортувати: власні модулі інших шарів і зовнішні пакети
const FORBIDDEN: Record<string, { layers: string[]; packages: RegExp[] }> = {
  services: { layers: ['http'], packages: [/^hono/, /^@hono\//, /^drizzle-orm/] },
  repositories: { layers: ['http', 'services', 'adapters'], packages: [/^hono/] },
  adapters: { layers: ['http', 'services', 'repositories', 'db'], packages: [/^hono/, /^drizzle-orm/] },
  db: { layers: ['http', 'services', 'repositories', 'adapters'], packages: [/^hono/] },
  lib: { layers: ['http', 'services', 'repositories', 'adapters', 'db'], packages: [/^hono/, /^drizzle-orm/] },
};

test('шари сервера залежать лише від нижчих шарів', () => {
  const violations: string[] = [];
  for (const file of files(SRC)) {
    const rules = FORBIDDEN[layerOf(file)];
    if (!rules) continue;
    for (const spec of importsOf(file)) {
      const target = spec.startsWith('.') ? layerOf(join(file, '..', spec)) : null;
      if (target ? rules.layers.includes(target) : rules.packages.some((p) => p.test(spec)))
        violations.push(`${relative(SRC, file)} → ${spec}`);
    }
  }
  assert.deepEqual(violations, []);
});
