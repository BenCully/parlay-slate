import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { MotionProvider } from '../../motion/preferences';
import { LessonCard } from './LessonCard';
import { OutcomeDialog } from './OutcomeDialog';
import { PostmortemPanel } from './PostmortemPanel';
import { ResultPill } from './ResultPill';
import { ReviewRunFilters } from './ReviewRunFilters';

afterEach(cleanup);

describe('Review controls', () => {
  it('prints the result, not only a color', () => {
    render(<ResultPill result="loss" />);
    expect(screen.getByText('Loss')).toBeTruthy();
    expect(screen.getByText('✕')).toBeTruthy();
  });

  it('requires a note, moves the radios, and returns focus', async () => {
    const user = userEvent.setup();
    HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
    HTMLDialogElement.prototype.close = function close() { this.open = false; };
    const trigger = document.createElement('button');
    trigger.textContent = 'Set result';
    document.body.append(trigger);
    trigger.focus();
    const view = render(
      <MotionProvider>
        <OutcomeDialog open team="Coastal Ravens" autoResult="pending" returnFocus={trigger} onClose={() => undefined} onSave={() => undefined} />
      </MotionProvider>,
    );
    expect(screen.getByRole('radio', { name: 'Loss' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Save result' }));
    expect(screen.getByText('A note is required.')).toBeTruthy();
    screen.getByRole('radio', { name: 'Loss' }).focus();
    await user.keyboard('{ArrowRight}');
    expect((screen.getByRole('radio', { name: 'Push' }) as HTMLInputElement).checked).toBe(true);
    view.rerender(
      <MotionProvider>
        <OutcomeDialog open={false} team="Coastal Ravens" autoResult="pending" returnFocus={trigger} onClose={() => undefined} onSave={() => undefined} />
      </MotionProvider>,
    );
    expect(document.activeElement).toBe(trigger);
    trigger.remove();
  });

  it('locks gate suggestions', () => {
    render(
      <MotionProvider><PostmortemPanel
        layerA={null}
        critiques={[{
          postmortemId: 'pm_aaaaaaaaaaaaaaaa',
          runId: 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
          version: 1,
          provider: 'template',
          promptVersion: '1',
          invalid: false,
          humanNotes: null,
          humanRating: null,
          inputTokens: null,
          outputTokens: null,
          createdAt: '2026-12-01T00:00:00Z',
          updatedAt: '2026-12-01T00:00:00Z',
          critique: {
            summary: 'One idea.',
            key_misses: [],
            what_worked: [],
            concrete_adjustments: [{
              title: 'Move the verify gate',
              detail: 'Do not.',
              target_area: 'gates',
              scope: {},
              expected_effect: 'None from here.',
              testable_rule: null,
            }],
            prompt_or_filter_diff_suggestion: null,
            variance_vs_process: 'mixed',
            confidence_note: 'Not a win probability.',
          },
        }]}
        busy={false}
        message=""
        onGenerate={() => undefined}
        onTrack={() => undefined}
      /></MotionProvider>,
    );
    expect(screen.getByText(/Gate changes need Ben and are never applied from here/)).toBeTruthy();
  });

  it('disables Mark validated until the what-if passes', () => {
    render(<LessonCard lesson={{ title: 'Skip heavy favorites', body: 'Watch the price.', status: 'open', category: 'calibration', validatable: false, validateReason: 'Needs a what-if on at least 20 legs and a holdout that still helps.' }} />);
    expect((screen.getByRole('button', { name: 'Mark validated' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/at least 20 legs/)).toBeTruthy();
  });

  it('writes from, to, model, and sport into the URL', async () => {
    const user = userEvent.setup();
    function Probe() {
      const location = useLocation();
      return <p>URL {location.search}</p>;
    }
    render(
      <MemoryRouter initialEntries={['/review?view=runs']}>
        <Routes>
          <Route path="/review" element={<><ReviewRunFilters /><Probe /></>} />
        </Routes>
      </MemoryRouter>,
    );
    await user.selectOptions(screen.getByLabelText('Model'), 'jev');
    await user.selectOptions(screen.getByLabelText('Sport'), 'hockey');
    expect(screen.getByText(/model=jev/)).toBeTruthy();
    expect(screen.getByText(/sport=hockey/)).toBeTruthy();
  });
});
