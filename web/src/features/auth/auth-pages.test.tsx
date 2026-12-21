import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AccountPage } from './AccountPage';
import { LoginPage } from './LoginPage';

const originalLocation = window.location;
const originalFetch = globalThis.fetch;

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
    json: async () => body,
  } as Response;
}

function stubAssign() {
  const assign = vi.fn();
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { ...originalLocation, assign, href: 'http://localhost/' },
  });
  return assign;
}

function bodyOf(call: unknown[]): Record<string, unknown> {
  const init = call[1] as { body?: string } | undefined;
  return init?.body ? (JSON.parse(init.body) as Record<string, unknown>) : {};
}

function renderPage(ui: ReactNode, entry = '/login') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[entry]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  globalThis.fetch = originalFetch;
  Object.defineProperty(window, 'location', { configurable: true, value: originalLocation });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('LoginPage', () => {
  it('posts credentials without a CSRF token and assigns the server location', async () => {
    const assign = stubAssign();
    const fetchMock = vi.fn(async () => jsonResponse({ ok: true, location: '/runs' }));
    globalThis.fetch = fetchMock as typeof fetch;
    const user = userEvent.setup();
    renderPage(<LoginPage />, '/login?next=/runs');

    await user.type(screen.getByLabelText('Email'), 'ben@example.com');
    await user.type(screen.getByLabelText('Password'), 'correct horse battery');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => expect(assign).toHaveBeenCalledWith('/runs'));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown[];
    expect(url).toBe('/auth/api/login');
    const headers = (init as { headers: Record<string, string> }).headers;
    expect(headers['X-CSRF-Token']).toBeUndefined();
    expect((init as { credentials?: string }).credentials).toBe('same-origin');
    expect(bodyOf(fetchMock.mock.calls[0] as unknown[])).toEqual({
      email: 'ben@example.com',
      password: 'correct horse battery',
      next: '/runs',
    });
    expect(screen.getByRole('link', { name: 'Confirm your email' }).getAttribute('href')).toBe('/confirm-email');
  });

  it('answers a software-token challenge with the code and challenge session', async () => {
    const assign = stubAssign();
    const fetchMock = vi.fn(async (_url: unknown, init?: { body?: string }) => {
      const body = init?.body ? (JSON.parse(init.body) as Record<string, unknown>) : {};
      if (body.totpCode) return jsonResponse({ ok: true, location: '/' });
      return jsonResponse({
        challenge: 'software_token_mfa',
        challengeSession: 'session-1',
        email: 'ben@example.com',
      });
    });
    globalThis.fetch = fetchMock as typeof fetch;
    const user = userEvent.setup();
    renderPage(<LoginPage />);

    await user.type(screen.getByLabelText('Email'), 'ben@example.com');
    await user.type(screen.getByLabelText('Password'), 'correct horse battery');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    const codeField = await screen.findByLabelText('Authenticator code');
    await user.type(codeField, '123456');
    await user.click(screen.getByRole('button', { name: 'Verify code' }));

    await waitFor(() => expect(assign).toHaveBeenCalledWith('/'));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(bodyOf(fetchMock.mock.calls[1] as unknown[])).toEqual({
      email: 'ben@example.com',
      challengeSession: 'session-1',
      totpCode: '123456',
      next: '/',
    });
  });

  it('shows the API error message when sign-in is rejected', async () => {
    stubAssign();
    const fetchMock = vi.fn(async () =>
      jsonResponse({ code: 'UNAUTHORIZED', message: 'Email or password is incorrect.' }, 401),
    );
    globalThis.fetch = fetchMock as typeof fetch;
    const user = userEvent.setup();
    renderPage(<LoginPage />);

    await user.type(screen.getByLabelText('Email'), 'ben@example.com');
    await user.type(screen.getByLabelText('Password'), 'wrong password');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect((await screen.findByRole('alert')).textContent).toBe('Email or password is incorrect.');
  });
});

describe('AccountPage MFA', () => {
  it('sets up an authenticator app and verifies the code', async () => {
    const me = {
      userId: 'user-1',
      email: 'ben@example.com',
      displayName: 'Ben',
      role: 'user' as const,
      status: 'active' as const,
      mfaEnabled: false,
      avatarRevision: null,
    };
    const fetchMock = vi.fn(async (url: unknown, init?: { method?: string; body?: string }) => {
      const path = String(url);
      const method = init?.method ?? 'GET';
      if (path === '/auth/api/me') return jsonResponse(me);
      if (path === '/auth/api/mfa/setup' && method === 'POST') {
        return jsonResponse({
          secretCode: 'SECRETCODE123',
          otpauthUri: 'otpauth://totp/Parlay%20Slate:ben%40example.com?secret=SECRETCODE123&issuer=Parlay%20Slate',
          qrCodeDataUrl: 'data:image/png;base64,aaaa',
        });
      }
      if (path === '/auth/api/mfa/verify-setup' && method === 'POST') {
        me.mfaEnabled = true;
        return jsonResponse({ ok: true });
      }
      throw new Error(`Unexpected fetch ${method} ${path}`);
    });
    globalThis.fetch = fetchMock as typeof fetch;
    const user = userEvent.setup();
    renderPage(<AccountPage />, '/account');

    expect(await screen.findByRole('heading', { name: 'Account' })).toBeTruthy();
    await user.click(await screen.findByRole('button', { name: 'Enable authenticator app' }));

    expect(await screen.findByText('SECRETCODE123')).toBeTruthy();
    const qr = screen.getByRole('img', { name: 'QR code for adding Parlay Slate to an authenticator app' });
    expect(qr.getAttribute('src')).toBe('data:image/png;base64,aaaa');
    expect(screen.queryByText(/otpauth:\/\//)).toBeNull();
    await user.type(screen.getByLabelText('Authenticator code'), '123456');
    await user.click(screen.getByRole('button', { name: 'Verify and enable' }));

    expect(await screen.findByRole('button', { name: 'Disable authenticator app' })).toBeTruthy();
    expect(screen.getByText('On')).toBeTruthy();
    const verifyCall = fetchMock.mock.calls.find((call) => String(call[0]).includes('verify-setup'));
    expect(verifyCall).toBeTruthy();
    expect(bodyOf(verifyCall as unknown[])).toEqual({ code: '123456' });
  });

  it('does not render a setup image that is not a PNG data URL', async () => {
    const fetchMock = vi.fn(async (url: unknown, init?: { method?: string }) => {
      const path = String(url);
      const method = init?.method ?? 'GET';
      if (path === '/auth/api/me') {
        return jsonResponse({
          userId: 'user-1',
          email: 'ben@example.com',
          displayName: 'Ben',
          role: 'user',
          status: 'active',
          mfaEnabled: false,
          avatarRevision: null,
        });
      }
      if (path === '/auth/api/mfa/setup' && method === 'POST') {
        return jsonResponse({
          secretCode: 'SECRETCODE123',
          otpauthUri: 'otpauth://totp/Parlay%20Slate:ben%40example.com?secret=SECRETCODE123',
          qrCodeDataUrl: 'javascript:alert(1)',
        });
      }
      throw new Error(`Unexpected fetch ${method} ${path}`);
    });
    globalThis.fetch = fetchMock as typeof fetch;
    const user = userEvent.setup();
    renderPage(<AccountPage />, '/account');

    await user.click(await screen.findByRole('button', { name: 'Enable authenticator app' }));

    expect(await screen.findByText('The QR code could not be shown. Enter the setup key instead.')).toBeTruthy();
    expect(screen.queryByRole('img', { name: /QR code/ })).toBeNull();
    expect(screen.getByText('SECRETCODE123')).toBeTruthy();
  });

  it('saves a profile picture and then offers to remove it', async () => {
    const me = {
      userId: 'user-1',
      email: 'ben@example.com',
      displayName: 'Ben',
      role: 'user' as const,
      status: 'active' as const,
      mfaEnabled: false,
      avatarRevision: null as string | null,
    };
    const fetchMock = vi.fn(async (url: unknown, init?: { method?: string }) => {
      const path = String(url);
      const method = init?.method ?? 'GET';
      if (path === '/auth/api/me') return jsonResponse(me);
      if (path === '/auth/api/me/avatar' && method === 'POST') {
        me.avatarRevision = '2026-12-20T00:00:00.000Z';
        return jsonResponse(me);
      }
      throw new Error(`Unexpected fetch ${method} ${path}`);
    });
    globalThis.fetch = fetchMock as typeof fetch;
    class FastFailImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_value: string) {
        this.onerror?.();
      }
    }
    vi.stubGlobal('Image', FastFailImage);
    const user = userEvent.setup();
    const view = renderPage(<AccountPage />, '/account');

    expect(await screen.findByText('B')).toBeTruthy();
    const input = view.container.querySelector('input[type="file"]');
    if (!(input instanceof HTMLInputElement)) throw new Error('missing file input');
    const png = new File([Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], 'me.png', {
      type: 'image/png',
    });
    await user.upload(input, png);

    const picture = await screen.findByRole('img', { name: 'Profile picture' });
    expect(picture.getAttribute('src')).toBe('/auth/api/me/avatar?v=2026-12-20T00%3A00%3A00.000Z');
    expect(screen.getByRole('button', { name: 'Remove picture' })).toBeTruthy();
    const upload = fetchMock.mock.calls.find((call) => String(call[0]) === '/auth/api/me/avatar');
    expect(upload?.[1]).toMatchObject({ method: 'POST' });
  });

  it('says Removing picture on the remove button only', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const me = {
      userId: 'user-1',
      email: 'ben@example.com',
      displayName: 'Ben',
      role: 'user' as const,
      status: 'active' as const,
      mfaEnabled: false,
      avatarRevision: '2026-12-20T00:00:00.000Z' as string | null,
    };
    const fetchMock = vi.fn(async (url: unknown, init?: { method?: string }) => {
      const path = String(url);
      const method = init?.method ?? 'GET';
      if (path === '/auth/api/me') return jsonResponse(me);
      if (path === '/auth/api/me/avatar' && method === 'DELETE') {
        await gate;
        me.avatarRevision = null;
        return jsonResponse(me);
      }
      throw new Error(`Unexpected fetch ${method} ${path}`);
    });
    globalThis.fetch = fetchMock as typeof fetch;
    const user = userEvent.setup();
    renderPage(<AccountPage />, '/account');

    await user.click(await screen.findByRole('button', { name: 'Remove picture' }));
    expect(await screen.findByRole('button', { name: 'Removing picture' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Choose picture' })).toBeTruthy();
    release();
    expect(await screen.findByRole('button', { name: 'Choose picture' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Remove picture' })).toBeNull();
    expect(screen.getByText('Profile picture removed.')).toBeTruthy();
  });
});
