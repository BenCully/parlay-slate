import { describe, expect, it } from 'vitest';
import { developerModeAvailable, showUiLab } from './ui-lab-gate';

describe('showUiLab', () => {
  it('stays off until developer mode is on', () => {
    expect(developerModeAvailable('127.0.0.1', false)).toBe(true);
    expect(showUiLab('127.0.0.1', false, false)).toBe(false);
    expect(showUiLab('localhost', false, true)).toBe(true);
  });

  it('hides for an automated browser and for any other host', () => {
    expect(showUiLab('127.0.0.1', true, true)).toBe(false);
    expect(developerModeAvailable('slate.example', false)).toBe(false);
    expect(showUiLab('slate.example', false, true)).toBe(false);
  });
});
