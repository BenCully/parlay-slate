import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { ResultsSwitch } from './ResultsSwitch';

afterEach(cleanup);

describe('Results switch', () => {
  it('carries from, to, model, and sport', () => {
    render(
      <MemoryRouter initialEntries={['/analytics?from=2026-01-01&to=2026-02-01&model=jev&sport=hockey&scope=all']}>
        <ResultsSwitch />
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: 'Review' }).getAttribute('href')).toBe(
      '/review?from=2026-01-01&to=2026-02-01&model=jev&sport=hockey',
    );
  });

  it('keeps view=playbook through the Analytics round trip', () => {
    render(
      <MemoryRouter initialEntries={['/review?view=playbook&model=jev']}>
        <ResultsSwitch />
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: 'Analytics' }).getAttribute('href')).toBe(
      '/analytics?model=jev&view=playbook',
    );
    cleanup();
    render(
      <MemoryRouter initialEntries={['/analytics?view=playbook&model=jev']}>
        <ResultsSwitch />
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: 'Review' }).getAttribute('href')).toBe('/review?model=jev&view=playbook');
  });
});
