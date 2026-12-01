import { describe, expect, it } from 'vitest';
import { agreementText } from './CompareView';

describe('agreement text', () => {
  it('stays unknown when a reason is set', () => {
    expect(agreementText({ comparable: 4, agreed: 0, rate: 0, reason: 'Evidence does not match.' })).toBe('Evidence does not match.');
  });

  it('does not invent zero when the rate was not recorded', () => {
    expect(agreementText({ comparable: 0, agreed: 0, rate: null, reason: null })).toBe('Agreement is unknown.');
  });
});
