import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const root = new URL('..', import.meta.url).pathname;

test('sport accents mirror the --sport-* tokens (DS-12)', () => {
  const tokens = readFileSync(`${root}web/src/styles/tokens.css`, 'utf8');
  const source = readFileSync(`${root}web/src/features/sport-accent.ts`, 'utf8');
  const entries = [...source.matchAll(/(\w+): '(#[0-9a-f]{6})'/g)];
  assert.equal(entries.length, 6, 'sport-accent.ts must hold exactly six sport hexes');
  for (const [, sport, hex] of entries) {
    assert.ok(tokens.includes(`--sport-${sport}: ${hex};`), `--sport-${sport} must equal ${hex}`);
  }
  // One hex literal per decision family (DS-02): aliases, not duplicates.
  for (const alias of [
    '--take: var(--accent);',
    '--pass: var(--muted);',
    '--danger: var(--call);',
    '--focus: var(--accent);',
  ]) {
    assert.ok(tokens.includes(alias), `tokens.css must alias ${alias}`);
  }
  for (const dead of ['--shadow:', '--sunken:', '--line:', '--space-7:', '--accent-2:', '--display:', '--raise:']) {
    assert.ok(!tokens.includes(dead), `tokens.css must not define dead token ${dead}`);
  }
});
