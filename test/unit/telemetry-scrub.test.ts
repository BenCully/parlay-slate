import assert from 'node:assert/strict';
import test from 'node:test';
import { deleteEnv, setEnv } from '../../core/env.js';
import { scrubServerBreadcrumb, scrubServerEvent } from '../../server/telemetry-scrub.js';
import type { TelemetryEventShape } from '../../shared/telemetry-scrub.js';

const SECRET = 'synthetic-typesafe-key-do-not-leak';

test('beforeSend drops cookies, auth headers, query strings, bodies, and user', () => {
  const previous = process.env.TYPESAFE_API_KEY;
  setEnv('TYPESAFE_API_KEY', SECRET);
  try {
    const event: TelemetryEventShape = {
      message: `failed for ${SECRET} and person@example.com`,
      user: { email: 'person@example.com' },
      request: {
        url: 'https://parlay.example.com/auth/callback?code=secret-code#frag',
        cookies: { session: 'abc' },
        data: { password: 'hunter2' },
        headers: {
          Authorization: 'Bearer super-token',
          Cookie: 'session=abc',
          'X-CSRF-Token': 'csrf-value',
          Accept: 'application/json',
        },
      },
      exception: {
        values: [{ value: `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxIn0.signaturevalue ${SECRET}` }],
      },
      breadcrumbs: [
        { category: 'console', message: 'POST /auth/api/login failed' },
        { category: 'http', message: 'GET https://errors.example.com/api/1?token=1', data: { url: '/runs?x=1#y' } },
      ],
    };
    const scrubbed = scrubServerEvent(event);
    assert.equal(scrubbed.user, undefined);
    assert.equal(scrubbed.request?.cookies, undefined);
    assert.equal(scrubbed.request?.data, undefined);
    assert.equal(scrubbed.request?.url, 'https://parlay.example.com/auth/callback');
    assert.equal(scrubbed.request?.headers?.Authorization, undefined);
    assert.equal(scrubbed.request?.headers?.Cookie, undefined);
    assert.equal(scrubbed.request?.headers?.['X-CSRF-Token'], undefined);
    assert.equal(scrubbed.request?.headers?.Accept, 'application/json');
    assert.equal(scrubbed.message?.includes(SECRET), false);
    assert.equal(scrubbed.message?.includes('person@example.com'), false);
    assert.match(scrubbed.message ?? '', /TYPESAFE_API_KEY/);
    assert.match(scrubbed.message ?? '', /\[email\]/);
    assert.equal(scrubbed.exception?.values?.[0]?.value?.includes('eyJ'), false);
    assert.equal(scrubbed.exception?.values?.[0]?.value?.includes(SECRET), false);
    assert.equal(scrubbed.breadcrumbs?.length, 1);
    assert.equal(scrubbed.breadcrumbs?.[0]?.data?.url, '/runs');
    assert.equal(scrubbed.breadcrumbs?.[0]?.message?.includes('token=1'), false);
  } finally {
    if (previous == null) deleteEnv('TYPESAFE_API_KEY');
    else setEnv('TYPESAFE_API_KEY', previous);
  }
});

test('console breadcrumbs on auth paths are dropped and other crumbs keep their message', () => {
  assert.equal(scrubServerBreadcrumb({ category: 'console', message: 'opened /auth/callback?code=1' }), null);
  const kept = scrubServerBreadcrumb({ category: 'console', message: 'Saved the slate' });
  assert.equal(kept?.message, 'Saved the slate');
});
