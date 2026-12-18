import { describe, expect, it } from 'vitest';
import { agreementText } from './ComparePage';

describe('agreement text', () => {
  it('stays unknown when a reason is set', () => {
    expect(agreementText({ comparable: 4, agreed: 0, rate: 0, reason: 'Evidence does not match.' })).toBe(
      'Evidence does not match.',
    );
  });

  it('does not invent zero when the rate was not recorded', () => {
    expect(agreementText({ comparable: 0, agreed: 0, rate: null, reason: null })).toBe('Agreement is unknown.');
  });

  it('prints a short percent', () => {
    expect(agreementText({ comparable: 12, agreed: 10, rate: 0.894366, reason: null })).toBe(
      'Agreement 89.4% of 12 comparable rows.',
    );
  });
});
