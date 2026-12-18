import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it } from 'vitest';
import type { CapabilitiesDto } from '../../../../shared/contracts.js';
import { NoSlate } from './SlateRoute';

const caps: CapabilitiesDto = {
  schemaVersion: 1,
  serverTime: '2026-12-02T00:00:00Z',
  models: [
    { id: 'jev', label: 'Jev', configured: true, missing: [] },
    {
      id: 'tail-jev',
      label: 'Tail-Jev',
      configured: false,
      missing: ['AUTOJEV_URL', 'AUTOJEV_API_KEY'],
    },
  ],
  sources: [],
  sports: [],
  actions: [],
  activeRunId: null,
  latestRunId: null,
  csrfToken: 'csrf-token-value-ok',
  accountEmail: null,
  authRequired: false,
  user: null,
  submissionTtlMs: 1000,
  clockSkewMs: 0,
  riskDefault: 50,
  riskMax: 100,
  curl: 'present',
  playwright: 'present',
  storage: 'ready',
};

it('says Jev is configured when only Tail-Jev is unset', () => {
  render(
    <MemoryRouter>
      <NoSlate caps={caps} />
    </MemoryRouter>,
  );
  expect(screen.getByText('Jev is configured on the server.')).toBeTruthy();
  expect(screen.getByText('Tail-Jev is not set on this host.')).toBeTruthy();
  expect(screen.queryByText(/Missing server configuration/)).toBeNull();
});
