import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { ResultsSwitch } from './ResultsSwitch';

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
});
