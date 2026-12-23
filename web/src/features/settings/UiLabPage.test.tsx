import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setDeveloperMode } from './developer-mode';
import { UI_LAB_LOADERS, UiLabPage } from './UiLabPage';

beforeEach(() => {
  setDeveloperMode(true);
});

afterEach(() => {
  cleanup();
  setDeveloperMode(false);
});

describe('UiLabPage', () => {
  it('stays closed while developer mode is off', () => {
    setDeveloperMode(false);
    render(
      <MemoryRouter>
        <UiLabPage />
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: 'Loader' })).toBeNull();
  });

  it('lists every loader and swaps the stage', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <UiLabPage />
      </MemoryRouter>,
    );
    const select = screen.getByRole('combobox', { name: 'Loader' });
    expect(select.querySelectorAll('option')).toHaveLength(UI_LAB_LOADERS.length);
    expect(screen.getByText(/Page wells and the Skeleton stand-in/)).toBeTruthy();
    expect(document.querySelector('[data-field-mark="default"]')).toBeTruthy();

    await user.selectOptions(select, 'field-compact');
    expect(document.querySelector('[data-field-mark="compact"]')).toBeTruthy();
    expect(screen.getByText(/Analytics breakdown and sport calibration/)).toBeTruthy();

    await user.selectOptions(select, 'bars-scene');
    expect(document.querySelector('[data-retired-bars="scene"]')).toBeTruthy();
    expect(screen.getByText(/Never mounted/)).toBeTruthy();

    await user.selectOptions(select, 'button-labels');
    expect(screen.getByRole('button', { name: 'Starting analysis' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Analyzing' })).toBeTruthy();
  });
});
