import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetTelemetryWarnings } from '../../../shared/telemetry-contracts.js';
import { browserConfigFromFields, loadTelemetryConfig, TELEMETRY_OFF, telemetryMetaOn } from './config';
import { scrubBrowserEvent } from './scrub';
import { TelemetryBoundary } from './TelemetryBoundary';
import { markUsageOff, trackUsage, usagePlan } from './usage';

afterEach(() => {
  document.head.innerHTML = '';
  resetTelemetryWarnings();
  markUsageOff();
});

describe('telemetry config', () => {
  it('does not fetch or add scripts when the meta tag is absent', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const config = await loadTelemetryConfig();
    expect(config).toEqual(TELEMETRY_OFF);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(document.querySelector('script')).toBeNull();
    fetchSpy.mockRestore();
  });

  it('treats a missing meta tag as off outside the test runner', () => {
    expect(telemetryMetaOn(document, false)).toBe(false);
    document.head.innerHTML = '<meta name="parlay-telemetry" content="on">';
    expect(telemetryMetaOn(document, false)).toBe(true);
    expect(telemetryMetaOn(document, true)).toBe(false);
  });

  it('builds a browser config from fields and rejects a bad origin', () => {
    const warnings: string[] = [];
    const original = console.warn;
    console.warn = (message?: unknown) => {
      warnings.push(String(message));
    };
    const config = browserConfigFromFields(
      {
        dsn: 'https://publickey@errors.example.com/12',
        url: 'https://analytics.example.com',
        websiteId: 'site-1',
        replay: '1',
        release: 'abc',
      },
      false,
    );
    expect(config.enabled).toBe(true);
    expect(config.umamiReplay).toBe(true);
    const rejected = browserConfigFromFields(
      { url: 'http://analytics.example.com/script.js', websiteId: 'site-1' },
      false,
    );
    expect(rejected.enabled).toBe(false);
    expect(warnings.join(' ')).not.toContain('analytics.example.com');
    console.warn = original;
  });
});

describe('usage tracking', () => {
  it('does nothing when tracking is off', () => {
    markUsageOff();
    expect(() => trackUsage('compare_opened', {})).not.toThrow();
    expect(() => trackUsage('weather_toggled', { on: true })).not.toThrow();
    expect(usagePlan(TELEMETRY_OFF)).toEqual([]);
    expect(
      usagePlan({
        ...TELEMETRY_OFF,
        enabled: true,
        umamiUrl: 'https://analytics.example.com',
        umamiWebsiteId: 'site-1',
        umamiReplay: true,
      }),
    ).toEqual([
      { src: 'https://analytics.example.com/script.js', websiteId: 'site-1' },
      { src: 'https://analytics.example.com/recorder.js', websiteId: 'site-1' },
    ]);
  });
});

describe('error boundary', () => {
  it('renders children unchanged until a crash', () => {
    render(
      <TelemetryBoundary>
        <p>Still here</p>
      </TelemetryBoundary>,
    );
    expect(screen.getByText('Still here')).toBeTruthy();
  });

  it('shows a reload fallback after a crash', () => {
    const original = console.error;
    console.error = () => {};
    function Boom(): ReactNode {
      throw new Error('telemetry boundary');
    }
    render(
      <TelemetryBoundary>
        <Boom />
      </TelemetryBoundary>,
    );
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy();
    expect(screen.getByText('Something went wrong.')).toBeTruthy();
    console.error = original;
  });
});

describe('browser scrub', () => {
  it('drops auth headers, query strings, and emails', () => {
    const event = scrubBrowserEvent({
      message: 'person@example.com Bearer token-value',
      user: { id: 'user-1' },
      request: {
        url: '/login?code=1#frag',
        cookies: { a: 'b' },
        data: { password: 'nope' },
        headers: { Authorization: 'Bearer token-value', Accept: 'application/json' },
      },
    });
    expect(event.user).toBeUndefined();
    expect(event.request?.cookies).toBeUndefined();
    expect(event.request?.data).toBeUndefined();
    expect(event.request?.url).toBe('/login');
    expect(event.request?.headers?.Authorization).toBeUndefined();
    expect(event.message).toContain('[email]');
    expect(event.message).toContain('Bearer ***');
    expect(event.message).not.toContain('person@example.com');
  });
});
