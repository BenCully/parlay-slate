import assert from 'node:assert/strict';
import test from 'node:test';
import { deleteEnv, setEnv } from '../../core/env.js';
import {
  BASE_CONTENT_SECURITY_POLICY,
  browserTelemetryConfig,
  contentSecurityPolicy,
  currentTelemetryEnv,
  type TelemetryEnv,
  telemetryConfigured,
  telemetryOff,
  telemetryOrigins,
} from '../../server/telemetry-config.js';
import { resetTelemetryWarnings } from '../../shared/telemetry-contracts.js';

const WEB_DSN = 'https://publickey@errors.example.com/12';
const UMAMI = 'https://analytics.example.com';

function env(overrides: Partial<TelemetryEnv> = {}): TelemetryEnv {
  return {
    offline: false,
    e2e: false,
    fakeEngine: false,
    nodeTest: false,
    publicHost: undefined,
    bugsinkDsn: undefined,
    bugsinkWebDsn: undefined,
    umamiUrl: undefined,
    umamiWebsiteId: undefined,
    umamiReplay: false,
    release: undefined,
    ...overrides,
  };
}

test('unset telemetry stays off', () => {
  const config = browserTelemetryConfig(env());
  assert.equal(config.enabled, false);
  assert.equal(config.bugsinkWebDsn, null);
  assert.equal(config.umamiUrl, null);
  assert.equal(config.umamiWebsiteId, null);
  assert.equal(config.umamiReplay, false);
  assert.deepEqual(telemetryOrigins(env()), []);
  assert.equal(telemetryConfigured(env()), false);
  assert.equal(contentSecurityPolicy([]), BASE_CONTENT_SECURITY_POLICY);
});

test('each off switch wins over configured DSNs', () => {
  const configured = env({ bugsinkDsn: WEB_DSN, bugsinkWebDsn: WEB_DSN, umamiUrl: UMAMI, umamiWebsiteId: 'site-1' });
  assert.equal(telemetryOff({ ...configured, offline: true }), true);
  assert.equal(telemetryOff({ ...configured, fakeEngine: true }), true);
  assert.equal(telemetryOff({ ...configured, e2e: true }), true);
  assert.equal(telemetryOff({ ...configured, nodeTest: true }), true);
  assert.equal(browserTelemetryConfig({ ...configured, offline: true }).enabled, false);
  assert.equal(telemetryConfigured({ ...configured, e2e: true }), false);
  assert.deepEqual(telemetryOrigins({ ...configured, fakeEngine: true }), []);
});

test('the test runner forces telemetry off even when a DSN is set', () => {
  const previous = process.env.BUGSINK_DSN;
  const previousWeb = process.env.BUGSINK_WEB_DSN;
  setEnv('BUGSINK_DSN', WEB_DSN);
  setEnv('BUGSINK_WEB_DSN', WEB_DSN);
  try {
    assert.equal(currentTelemetryEnv().nodeTest, true);
    assert.equal(telemetryConfigured(), false);
    assert.equal(browserTelemetryConfig().enabled, false);
  } finally {
    if (previous == null) deleteEnv('BUGSINK_DSN');
    else setEnv('BUGSINK_DSN', previous);
    if (previousWeb == null) deleteEnv('BUGSINK_WEB_DSN');
    else setEnv('BUGSINK_WEB_DSN', previousWeb);
  }
});

test('an invalid URL is treated as unset and the value is not logged', () => {
  resetTelemetryWarnings();
  const warnings: string[] = [];
  const original = console.warn;
  console.warn = (message?: unknown) => {
    warnings.push(String(message));
  };
  try {
    const config = browserTelemetryConfig(
      env({
        umamiUrl: 'http://analytics.example.com/extra',
        umamiWebsiteId: 'site-1',
        bugsinkWebDsn: 'https://user:secret@errors.example.com/12',
      }),
    );
    assert.equal(config.enabled, false);
    assert.equal(config.umamiUrl, null);
    assert.equal(config.bugsinkWebDsn, null);
    assert.ok(warnings.length >= 1);
    for (const warning of warnings) {
      assert.equal(warning.includes('analytics.example.com'), false);
      assert.equal(warning.includes('secret'), false);
      assert.equal(warning.includes('publickey'), false);
    }
  } finally {
    console.warn = original;
    resetTelemetryWarnings();
  }
});

test('http loopback is allowed only when the server is not public', () => {
  resetTelemetryWarnings();
  const local = browserTelemetryConfig(
    env({
      umamiUrl: 'http://127.0.0.1:3000',
      umamiWebsiteId: 'site-1',
      bugsinkWebDsn: 'http://publickey@localhost:8000/3',
    }),
  );
  assert.equal(local.enabled, true);
  assert.equal(local.umamiUrl, 'http://127.0.0.1:3000');
  assert.equal(local.bugsinkWebDsn, 'http://publickey@localhost:8000/3');
  const hosted = browserTelemetryConfig(
    env({
      publicHost: 'parlay.example.com',
      umamiUrl: 'http://127.0.0.1:3000',
      umamiWebsiteId: 'site-1',
    }),
  );
  assert.equal(hosted.umamiUrl, null);
  resetTelemetryWarnings();
});

test('CSP origins are the browser hosts only', () => {
  const origins = telemetryOrigins(
    env({
      bugsinkDsn: 'https://serverkey@api-errors.example.com/9',
      bugsinkWebDsn: WEB_DSN,
      umamiUrl: `${UMAMI}/`,
      umamiWebsiteId: 'site-1',
      umamiReplay: true,
      release: 'abc123',
    }),
  );
  assert.deepEqual(origins, ['https://analytics.example.com', 'https://errors.example.com']);
  const policy = contentSecurityPolicy(origins);
  assert.match(policy, /script-src 'self' https:\/\/analytics\.example\.com https:\/\/errors\.example\.com/);
  assert.match(policy, /connect-src 'self' https:\/\/analytics\.example\.com https:\/\/errors\.example\.com/);
  assert.equal(policy.startsWith("default-src 'self'"), true);
  const config = browserTelemetryConfig(
    env({ bugsinkWebDsn: WEB_DSN, umamiUrl: UMAMI, umamiWebsiteId: 'site-1', umamiReplay: true, release: 'abc123' }),
  );
  assert.equal(config.enabled, true);
  assert.equal(config.umamiReplay, true);
  assert.equal(config.release, 'abc123');
  assert.equal(config.environment, 'development');
});
