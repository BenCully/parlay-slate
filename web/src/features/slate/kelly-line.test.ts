import { describe, expect, it } from 'vitest';
import { rowKellySentence } from './kelly-line';

const posted = 110 / 210;

describe('rowKellySentence', () => {
  it('hides a pass row whose contradicted probability beats the posted price', () => {
    const line = rowKellySentence(
      {
        verdict: 'contradicted',
        chosenProbability: 0.85,
        implied: posted,
        americanPrice: -110,
      },
      100,
    );
    expect(line).toBeNull();
  });

  it('shows a supported row whose probability beats the posted price', () => {
    const line = rowKellySentence(
      {
        verdict: 'supported',
        chosenProbability: 0.6,
        implied: posted,
        americanPrice: -110,
      },
      100,
    );
    expect(line).toBe('Quarter-Kelly stake if the model check (0.60) were the true chance: 4.0% of bankroll ($4.00).');
  });

  it('hides a supported row whose probability does not beat the posted price', () => {
    const line = rowKellySentence(
      {
        verdict: 'supported',
        chosenProbability: 0.05,
        implied: posted,
        americanPrice: -110,
      },
      100,
    );
    expect(line).toBeNull();
  });
});
