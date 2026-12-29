import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReviewRunDto } from '../../../../shared/review-contracts.js';
import { ResultBadge } from '../../components/Badge';
import { MotionProvider } from '../../motion/preferences';
import { LessonCard } from './LessonCard';
import { OutcomeDialog } from './OutcomeDialog';
import { PostmortemPanel } from './PostmortemPanel';
import { ReviewRunFilters } from './ReviewRunFilters';
import { WhatIfExplorer } from './WhatIfExplorer';

const reviewWhatIf = vi.hoisted(() => vi.fn());

vi.mock('../../app/api', async () => {
  const actual = await vi.importActual<typeof import('../../app/api')>('../../app/api');
  return { ...actual, reviewWhatIf };
});

afterEach(() => {
  cleanup();
  reviewWhatIf.mockReset();
});

function critiqueFixture(): ReviewRunDto['critiques'][number] {
  return {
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
      concrete_adjustments: [
        {
          title: 'Move the verify gate',
          detail: 'Do not.',
          target_area: 'gates',
          scope: {},
          expected_effect: 'None from here.',
          testable_rule: null,
        },
      ],
      prompt_or_filter_diff_suggestion: null,
      variance_vs_process: 'mixed',
      confidence_note: 'Not a win probability.',
    },
  };
}

describe('Review controls', () => {
  it('prints the result, not only a color', () => {
    render(<ResultBadge result="loss" />);
    expect(screen.getByText('Loss')).toBeTruthy();
    expect(screen.getByText('✕')).toBeTruthy();
  });

  it('requires a note, moves the radios, and returns focus', async () => {
    const user = userEvent.setup();
    HTMLDialogElement.prototype.showModal = function showModal() {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function close() {
      this.open = false;
    };
    const trigger = document.createElement('button');
    trigger.textContent = 'Set result';
    document.body.append(trigger);
    trigger.focus();
    const view = render(
      <MotionProvider>
        <OutcomeDialog
          open
          team="Coastal Ravens"
          autoResult="loss"
          returnFocus={trigger}
          onClose={() => undefined}
          onSave={() => undefined}
        />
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
        <OutcomeDialog
          open={false}
          team="Coastal Ravens"
          autoResult="loss"
          returnFocus={trigger}
          onClose={() => undefined}
          onSave={() => undefined}
        />
      </MotionProvider>,
    );
    expect(document.activeElement).toBe(trigger);
    trigger.remove();
  });

  it('points the dialog aria-labelledby at the rendered title', () => {
    HTMLDialogElement.prototype.showModal = function showModal() {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function close() {
      this.open = false;
    };
    render(
      <MotionProvider>
        <OutcomeDialog
          open
          team="Coastal Ravens"
          autoResult="loss"
          onClose={() => undefined}
          onSave={() => undefined}
        />
      </MotionProvider>,
    );
    const dialog = screen.getByRole('dialog');
    const labelledBy = dialog.getAttribute('aria-labelledby');
    expect(labelledBy).toBeTruthy();
    expect(document.getElementById(labelledBy!)?.textContent).toBe('Set result for Coastal Ravens');
  });

  it('preselects nothing and disables Save when there is no automatic result', async () => {
    const user = userEvent.setup();
    HTMLDialogElement.prototype.showModal = function showModal() {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function close() {
      this.open = false;
    };
    render(
      <MotionProvider>
        <OutcomeDialog
          open
          team="Coastal Ravens"
          autoResult={null}
          onClose={() => undefined}
          onSave={() => undefined}
          onReset={() => undefined}
        />
      </MotionProvider>,
    );
    expect(screen.getAllByRole('radio').every((radio) => !(radio as HTMLInputElement).checked)).toBe(true);
    expect((screen.getByRole('button', { name: 'Save result' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Reset to automatic' })).toBeNull();
    await user.click(screen.getByRole('radio', { name: 'Win' }));
    expect((screen.getByRole('button', { name: 'Save result' }) as HTMLButtonElement).disabled).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Save result' }));
    expect(screen.getByText('A note is required.')).toBeTruthy();
  });

  it('moves from the focused radio with arrow keys when nothing is preselected', async () => {
    const user = userEvent.setup();
    HTMLDialogElement.prototype.showModal = function showModal() {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function close() {
      this.open = false;
    };
    render(
      <MotionProvider>
        <OutcomeDialog
          open
          team="Coastal Ravens"
          autoResult={null}
          onClose={() => undefined}
          onSave={() => undefined}
        />
      </MotionProvider>,
    );
    const win = screen.getByRole('radio', { name: 'Win' }) as HTMLInputElement;
    win.focus();
    await user.keyboard('{ArrowRight}');
    expect((screen.getByRole('radio', { name: 'Loss' }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole('button', { name: 'Save result' }) as HTMLButtonElement).disabled).toBe(false);
    await user.keyboard('{ArrowRight}');
    expect((screen.getByRole('radio', { name: 'Push' }) as HTMLInputElement).checked).toBe(true);
    // Wrap past the last choice back to Win, and before the first to Void.
    screen.getByRole('radio', { name: 'Void' }).focus();
    await user.keyboard('{ArrowRight}');
    expect(win.checked).toBe(true);
    win.focus();
    await user.keyboard('{ArrowLeft}');
    expect((screen.getByRole('radio', { name: 'Void' }) as HTMLInputElement).checked).toBe(true);
  });

  it('shows the leg summary subline and a save error alert', async () => {
    HTMLDialogElement.prototype.showModal = function showModal() {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function close() {
      this.open = false;
    };
    render(
      <MotionProvider>
        <OutcomeDialog
          open
          team="Coastal Ravens"
          summary="Jayden Star — 10.5 · prop · Coastal Ravens vs Harbor Kings · -115"
          autoResult="loss"
          error="Result not saved — Boom. Try again."
          onClose={() => undefined}
          onSave={() => undefined}
        />
      </MotionProvider>,
    );
    expect(screen.getByText('Jayden Star — 10.5 · prop · Coastal Ravens vs Harbor Kings · -115')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe('Result not saved — Boom. Try again.');
    expect((screen.getByRole('radio', { name: 'Loss' }) as HTMLInputElement).checked).toBe(true);
  });

  it('locks gate suggestions', () => {
    render(
      <MotionProvider>
        <PostmortemPanel
          layerA={null}
          critiques={[critiqueFixture()]}
          busy={false}
          message=""
          onGenerate={() => undefined}
          onTrack={() => undefined}
        />
      </MotionProvider>,
    );
    expect(screen.getByText('Locked: gate changes are never applied from a critique.')).toBeTruthy();
  });

  it('singularizes an older stored template summary', () => {
    const critique = critiqueFixture();
    if (!critique.critique) throw new Error('fixture critique missing');
    critique.critique.summary = 'Layer A flagged 1 pattern(s).';
    render(
      <MotionProvider>
        <PostmortemPanel
          layerA={null}
          critiques={[critique]}
          busy={false}
          message=""
          onGenerate={() => undefined}
          onTrack={() => undefined}
        />
      </MotionProvider>,
    );
    expect(screen.getByText('1 pattern flagged in this run.')).toBeTruthy();
    expect(screen.queryByText(/pattern\(s\)/)).toBeNull();
  });

  it('disables Jev and Tail-Jev as not configured', () => {
    render(
      <MotionProvider>
        <PostmortemPanel
          layerA={null}
          critiques={[]}
          busy
          message=""
          onGenerate={() => undefined}
          onTrack={() => undefined}
        />
      </MotionProvider>,
    );
    const jev = screen.getByRole('button', { name: 'Jev · Not configured' });
    const tail = screen.getByRole('button', { name: 'Tail-Jev · Not configured' });
    expect((jev as HTMLButtonElement).disabled).toBe(true);
    expect((tail as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Template critique is free.')).toBeTruthy();
  });

  it('saves a postmortem rating and notes through the callback', async () => {
    const user = userEvent.setup();
    const onSaveReview = vi.fn();
    render(
      <MotionProvider>
        <PostmortemPanel
          layerA={null}
          critiques={[critiqueFixture()]}
          busy={false}
          message=""
          onGenerate={() => undefined}
          onTrack={() => undefined}
          onSaveReview={onSaveReview}
        />
      </MotionProvider>,
    );
    await user.selectOptions(screen.getByLabelText('Rating'), '4');
    await user.type(screen.getByLabelText('Review notes'), 'Checked the numbers.');
    await user.click(screen.getByRole('button', { name: 'Save review' }));
    expect(onSaveReview).toHaveBeenCalledWith('pm_aaaaaaaaaaaaaaaa', {
      humanNotes: 'Checked the numbers.',
      humanRating: 4,
    });
  });

  it('disables Validate with holdout until the what-if passes', () => {
    render(
      <LessonCard
        lesson={{
          title: 'Skip heavy favorites',
          body: 'Watch the price.',
          status: 'open',
          category: 'calibration',
          validatable: false,
          validateReason: 'Needs a what-if on at least 20 legs and a holdout that still helps.',
        }}
      />,
    );
    expect((screen.getByRole('button', { name: 'Validate with holdout' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/at least 20 legs/)).toBeTruthy();
  });

  it('disables Validate with holdout without a holdout date and shows the hint', () => {
    render(
      <LessonCard
        lesson={{
          title: 'Skip heavy favorites',
          body: 'Watch the price.',
          status: 'open',
          category: 'calibration',
          validatable: true,
          validateReason: null,
          lessonId: 'les_aaaaaaaaaaaaaaaa',
        }}
      />,
    );
    const button = screen.getByRole('button', { name: 'Validate with holdout' });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Pick a holdout date, then press Validate with holdout.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Holdout date for Skip heavy favorites'), {
      target: { value: '2026-01-15' },
    });
    expect((button as HTMLButtonElement).disabled).toBe(false);
  });

  it('renders lesson scope, evidence, validation, and run links', () => {
    const score = (hitRate: number) => ({
      hitRate,
      netUnits: 1,
      roi: 0.1,
      brierModel: 0.25,
      wins: 5,
      losses: 5,
    });
    render(
      <MemoryRouter>
        <LessonCard
          lesson={{
            title: 'Skip heavy favorites',
            body: 'Watch the price.',
            status: 'validated',
            category: 'calibration',
            validatable: true,
            validateReason: null,
            lessonId: 'les_aaaaaaaaaaaaaaaa',
            scope: { sport: 'Football', market: 'moneyline' },
            evidenceCount: 42,
            validation: {
              before: score(0.5),
              after: score(0.6),
              nAffected: 20,
              parlaysBefore: { wins: 0, losses: 0 },
              parlaysAfter: { wins: 0, losses: 0 },
              holdout: {
                before: score(0.4),
                after: score(0.55),
                helped: true,
                affected: 25,
                decided: 12,
              },
            },
            appliedRef: 'commit abc',
            origin: 'human',
            runIds: ['run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'],
          }}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText(/Scope: sport: Football · market: moneyline/)).toBeTruthy();
    expect(screen.getByText('Evidence: 42')).toBeTruthy();
    expect(screen.getByText(/Validation: Before 50% → after 60%/)).toBeTruthy();
    expect(screen.getByText(/held up on later games · 25 changed, 12 with a result/)).toBeTruthy();
    expect(screen.getByText('Applied in: commit abc')).toBeTruthy();
    expect(screen.getByText('Added by you')).toBeTruthy();
    const runLink = screen.getByRole('link', { name: 'Review run …aaaaaa' });
    expect(runLink.getAttribute('href')).toBe('/review/runs/run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    expect(runLink.getAttribute('title')).toBe('run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
  });

  it('patches a lesson status and carries the applied reference', async () => {
    const user = userEvent.setup();
    const onPatch = vi.fn();
    render(
      <MemoryRouter>
        <LessonCard
          lesson={{
            title: 'Skip heavy favorites',
            body: 'Watch the price.',
            status: 'open',
            category: 'calibration',
            validatable: false,
            validateReason: null,
            lessonId: 'les_aaaaaaaaaaaaaaaa',
          }}
          onPatch={onPatch}
        />
      </MemoryRouter>,
    );
    await user.selectOptions(screen.getByLabelText('Status'), 'applied');
    await user.type(screen.getByLabelText('Where it was applied (PR, commit, or note)'), 'PR 12');
    await user.click(screen.getByRole('button', { name: 'Save status' }));
    expect(onPatch).toHaveBeenCalledWith('les_aaaaaaaaaaaaaaaa', {
      status: 'applied',
      appliedRef: 'PR 12',
    });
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
          <Route
            path="/review"
            element={
              <>
                <ReviewRunFilters />
                <Probe />
              </>
            }
          />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText('All grades')).toBeTruthy();
    expect(screen.queryByText('Needs attention')).toBeNull();
    await user.selectOptions(screen.getByLabelText('Model'), 'jev');
    await user.selectOptions(screen.getByLabelText('Sport'), 'hockey');
    expect(screen.getByText(/model=jev/)).toBeTruthy();
    expect(screen.getByText(/sport=hockey/)).toBeTruthy();
  });

  it('rejects an inverted date range with a field alert while keeping the filters', () => {
    render(
      <MemoryRouter initialEntries={['/review?from=2026-11-24&to=2026-11-22']}>
        <Routes>
          <Route path="/review" element={<ReviewRunFilters />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByRole('alert').textContent).toContain('From ≤ To.');
    expect((screen.getByLabelText('From') as HTMLInputElement).value).toBe('2026-11-24');
    expect((screen.getByLabelText('To') as HTMLInputElement).value).toBe('2026-11-22');
  });

  it('writes the tag filter into the URL', async () => {
    const user = userEvent.setup();
    function Probe() {
      const location = useLocation();
      return <p>URL {location.search}</p>;
    }
    render(
      <MemoryRouter initialEntries={['/review?view=runs']}>
        <Routes>
          <Route
            path="/review"
            element={
              <>
                <ReviewRunFilters />
                <Probe />
              </>
            }
          />
        </Routes>
      </MemoryRouter>,
    );
    await user.selectOptions(screen.getByLabelText('Tag'), 'high_vig_market');
    expect(screen.getByText(/tag=high_vig_market/)).toBeTruthy();
  });
});

function renderWhatIf() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return render(<WhatIfExplorer />, { wrapper });
}

describe('WhatIfExplorer', () => {
  it('shows the fields for the chosen rule only', async () => {
    const user = userEvent.setup();
    renderWhatIf();
    expect(screen.getByLabelText('Sport')).toBeTruthy();
    expect(screen.getByLabelText('Implied chance min (0–1)')).toBeTruthy();
    await user.selectOptions(screen.getByLabelText('Rule'), 'min-confidence');
    expect(screen.queryByLabelText('Sport')).toBeNull();
    expect(screen.getByLabelText('Minimum confidence (0–1)')).toBeTruthy();
    await user.selectOptions(screen.getByLabelText('Rule'), 'max-legs');
    expect(screen.getByLabelText('Maximum legs')).toBeTruthy();
    await user.selectOptions(screen.getByLabelText('Rule'), 'exclude-high-vig');
    expect(screen.getByLabelText('Minimum book hold (vig), e.g. 0.05')).toBeTruthy();
    await user.selectOptions(screen.getByLabelText('Rule'), 'require-fresh-price');
    expect(screen.getByLabelText('Max quote age (hours)')).toBeTruthy();
  });

  it('rejects an out-of-range minimum confidence before calling the server', async () => {
    const user = userEvent.setup();
    reviewWhatIf.mockResolvedValue({
      before: { hitRate: 0.5, netUnits: 1, roi: 0.1, brierModel: 0.25, wins: 10, losses: 10 },
      after: { hitRate: 0.5, netUnits: 1, roi: 0.1, brierModel: 0.25, wins: 10, losses: 10 },
      nAffected: 0,
      parlaysBefore: { wins: 0, losses: 0 },
      parlaysAfter: { wins: 0, losses: 0 },
      holdout: null,
    });
    renderWhatIf();
    await user.selectOptions(screen.getByLabelText('Rule'), 'min-confidence');
    const field = screen.getByLabelText('Minimum confidence (0–1)') as HTMLInputElement;
    await user.clear(field);
    await user.type(field, '1.5');
    expect(screen.getByRole('alert').textContent).toBe('Minimum confidence must be 0–1.');
    expect((screen.getByRole('button', { name: 'Run what-if' }) as HTMLButtonElement).disabled).toBe(true);
    expect(reviewWhatIf).not.toHaveBeenCalled();
  });

  it('runs the rule and renders before and after', async () => {
    const user = userEvent.setup();
    const score = (hitRate: number, wins: number, losses: number) => ({
      hitRate,
      netUnits: 1,
      roi: 0.1,
      brierModel: 0.25,
      wins,
      losses,
    });
    reviewWhatIf.mockResolvedValue({
      before: score(0.5, 10, 10),
      after: score(0.55, 11, 9),
      nAffected: 3,
      parlaysBefore: { wins: 1, losses: 2 },
      parlaysAfter: { wins: 2, losses: 1 },
      holdout: {
        before: score(0.4, 4, 6),
        after: score(0.6, 6, 4),
        helped: true,
        affected: 25,
        decided: 12,
      },
    });
    renderWhatIf();
    await user.click(screen.getByRole('button', { name: 'Run what-if' }));
    expect(
      await screen.findByText('Simulation only — past legs are re-scored; recorded gates never change.'),
    ).toBeTruthy();
    expect(reviewWhatIf).toHaveBeenCalledWith({ rule: { type: 'exclude-slice' } });
    expect(screen.getByText('55%')).toBeTruthy();
    expect(screen.getByText('11-9')).toBeTruthy();
    expect(screen.getByText(/3 affected/)).toBeTruthy();
    expect(screen.getByText(/Parlays before 1-2 · after 2-1/)).toBeTruthy();
    expect(screen.getByText(/held up on later games/)).toBeTruthy();
  });
});
