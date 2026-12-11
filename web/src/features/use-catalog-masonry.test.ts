import { describe, expect, it } from 'vitest';
import { masonrySpan } from './use-catalog-masonry';

describe('masonrySpan', () => {
  it('rounds a card up to the next row, counting the gap', () => {
    expect(masonrySpan(164, 2, 10)).toBe(15);
    expect(masonrySpan(0, 2, 10)).toBe(1);
    expect(masonrySpan(20, 0, 0)).toBe(1);
  });
});
