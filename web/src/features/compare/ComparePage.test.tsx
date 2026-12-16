import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CompareDto, RunSummaryDto } from '../../../../shared/contracts.js';
import { MotionProvider } from '../../motion/preferences';
import { ComparePage, diffSideTokens } from './ComparePage';

const api = vi.hoisted(() => ({
  runs: vi.fn(),
  compare: vi.fn(),
}));

vi.mock('../../app/api', () => api);

function summary(id: string, overrides: Partial<RunSummaryDto> = {}): RunSummaryDto {
  return {
    id,
    alias: null,
    immutable: true,
    status: 'stored',
    mode: 'current',
    model: 'jev',
    modelLabel: 'Jev',
    source: 'books',
    sourceLabel: 'All books',
    scopeLabel: 'All sports',
    savedAt: '2026-12-01T12:00:00Z',
    startedAt: null,
    finishedAt: null,
    oddsDay: '2026-12-01',
    quoteAt: null,
    quoteAge: null,
    warnings: 0,
    usageKnown: false,
    inputTokens: null,
    outputTokens: null,
    invalid: false,
    ...overrides,
  };
}

type Side = NonNullable<CompareDto['rows'][number]['left']>;

function side(overrides: Partial<Side> = {}): Side {
  return {
    label: 'Team United',
    action: 'take',
    priceText: '-110',
    lineText: 'Over 2.5',
    confidence: 0.9,
    sport: 'Football',
    league: 'NFL',
    ...overrides,
  };
}

function emptyCompare(left: string, right: string): CompareDto {
  return {
    left: {
      id: left,
      label: 'Left',
      model: 'jev',
      oddsDay: '2026-12-01',
      provenance: 'structured',
      sport: null,
      league: null,
    },
    right: {
      id: right,
      label: 'Right',
      model: 'jev',
      oddsDay: '2026-12-06',
      provenance: 'structured',
      sport: null,
      league: null,
    },
    inputMismatch: ['The saved sports differ.'],
    agreement: { comparable: 0, agreed: 0, rate: null, reason: 'Nothing overlaps.' },
    rows: [],
  };
}

// Rows are listed in reverse priority order so the default sort has to move
// them. `agreed` is cast in because the DTO field may land concurrently.
function rowsCompare(left: string, right: string): CompareDto {
  const rows = [
    {
      key: 'agreed-row',
      state: 'comparable',
      agreed: true,
      note: 'Row note agreed.',
      left: side({
        label: 'AgreedTeam United',
        action: 'take',
        priceText: '-110',
        lineText: 'Over 2.5',
        confidence: 0.91,
      }),
      right: side({
        label: 'AgreedTeam United',
        action: 'take',
        priceText: '-110',
        lineText: 'Over 2.5',
        confidence: 0.91,
      }),
    },
    {
      key: 'incomparable-row',
      state: 'incomparable',
      agreed: false,
      note: 'Row note incomparable.',
      left: side({
        label: 'IncomparableTeam United',
        action: null,
        priceText: null,
        lineText: 'Stored text left',
        confidence: null,
      }),
      right: side({
        label: 'IncomparableTeam United',
        action: null,
        priceText: null,
        lineText: 'Stored text right',
        confidence: null,
      }),
    },
    {
      key: 'ambiguous-row',
      state: 'ambiguous',
      agreed: false,
      note: 'Row note ambiguous.',
      left: side({ label: 'AmbiguousTeam United', lineText: 'Under 44.5', confidence: 0.7 }),
      right: side({ label: 'AmbiguousTeam United', lineText: 'Under 44.5', confidence: 0.7 }),
    },
    {
      key: 'one-missing-row',
      state: 'one-missing',
      agreed: false,
      note: 'Row note one missing.',
      left: side({
        label: 'MissingTeam United',
        action: 'lean',
        priceText: '-105',
        lineText: 'Over 3.5',
        confidence: 0.66,
      }),
      right: null,
    },
    {
      key: 'disagreed-row',
      state: 'comparable',
      agreed: false,
      note: 'Row note disagreed.',
      left: side({
        label: 'DisagreeTeam United',
        action: 'take',
        lineText: 'Spread 3.5',
        confidence: 0.82,
      }),
      right: side({
        label: 'DisagreeTeam United',
        action: 'lean',
        lineText: 'Spread 3.5',
        confidence: 0.77,
      }),
    },
    {
      key: 'different-line-row',
      state: 'different-line',
      agreed: false,
      note: 'Row note different line.',
      left: side({
        label: 'LineTeam United',
        priceText: '-111',
        lineText: 'Total 44.5',
        confidence: 0.84,
      }),
      right: side({
        label: 'LineTeam United',
        priceText: '-122',
        lineText: 'Total 45.5',
        confidence: 0.84,
      }),
    },
    {
      key: 'different-evidence-row',
      state: 'different-evidence',
      agreed: false,
      note: 'Row note different evidence.',
      left: side({
        label: 'EvidenceTeam United',
        priceText: '-115',
        lineText: 'Moneyline',
        confidence: null,
      }),
      right: side({
        label: 'EvidenceTeam United',
        priceText: '-115',
        lineText: 'Moneyline',
        confidence: 0.88,
      }),
    },
  ];
  return {
    left: {
      id: left,
      label: 'Left',
      model: 'jev',
      oddsDay: '2026-12-01',
      provenance: 'structured',
      sport: null,
      league: null,
    },
    right: {
      id: right,
      label: 'Right',
      model: 'jev',
      oddsDay: '2026-12-01',
      provenance: 'structured',
      sport: null,
      league: null,
    },
    inputMismatch: [],
    agreement: { comparable: 2, agreed: 1, rate: 0.5, reason: null },
    rows: rows as unknown as CompareDto['rows'],
  };
}

function renderCompare(entry = '/compare') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[entry]}>
        <MotionProvider>{children}</MotionProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
  return render(<ComparePage />, { wrapper });
}

afterEach(() => {
  cleanup();
  api.runs.mockReset();
  api.compare.mockReset();
});

describe('ComparePage', () => {
  it('prints a scope mismatch once', async () => {
    const user = userEvent.setup();
    const left = 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const right = 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
    api.runs.mockResolvedValue({ runs: [summary(left), summary(right)], nextCursor: null });
    api.compare.mockResolvedValue(emptyCompare(left, right));
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <MotionProvider>{children}</MotionProvider>
        </MemoryRouter>
      </QueryClientProvider>
    );
    render(<ComparePage />, { wrapper });
    await screen.findAllByRole('option', { name: /aaaa/ });
    await user.selectOptions(screen.getByLabelText('Left run'), left);
    await user.selectOptions(screen.getByLabelText('Right run'), right);
    expect(await screen.findAllByText('The saved sports differ.')).toHaveLength(1);
  });

  it('preselects the left run from the URL', async () => {
    const user = userEvent.setup();
    const left = 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const right = 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
    api.runs.mockResolvedValue({ runs: [summary(left), summary(right)], nextCursor: null });
    api.compare.mockResolvedValue(emptyCompare(left, right));
    renderCompare(`/compare?left=${left}`);
    await screen.findAllByRole('option', { name: /aaaa/ });
    expect((screen.getByLabelText('Left run') as HTMLSelectElement).value).toBe(left);
    expect(api.compare).not.toHaveBeenCalled();
    await user.selectOptions(screen.getByLabelText('Right run'), right);
    expect(await screen.findAllByText('The saved sports differ.')).toHaveLength(1);
  });

  it('preselects the right run from the URL', async () => {
    const user = userEvent.setup();
    const left = 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const right = 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
    api.runs.mockResolvedValue({ runs: [summary(left), summary(right)], nextCursor: null });
    api.compare.mockResolvedValue(emptyCompare(left, right));
    renderCompare(`/compare?right=${right}`);
    await screen.findAllByRole('option', { name: /bbbb/ });
    expect((screen.getByLabelText('Right run') as HTMLSelectElement).value).toBe(right);
    expect(api.compare).not.toHaveBeenCalled();
    await user.selectOptions(screen.getByLabelText('Left run'), left);
    expect(await screen.findAllByText('The saved sports differ.')).toHaveLength(1);
  });

  it('renders chips, legend, diffs, line, and confidence in priority order', async () => {
    const left = 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const right = 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
    api.runs.mockResolvedValue({ runs: [summary(left), summary(right)], nextCursor: null });
    api.compare.mockResolvedValue(rowsCompare(left, right));
    renderCompare(`/compare?left=${left}&right=${right}`);
    expect(await screen.findByText('Row note different evidence.')).toBeTruthy();

    // Default order within the group: different-evidence first, agreed last.
    const text = document.body.textContent ?? '';
    const at = (needle: string) => text.indexOf(needle);
    expect(at('EvidenceTeam United')).toBeLessThan(at('LineTeam United'));
    expect(at('LineTeam United')).toBeLessThan(at('DisagreeTeam United'));
    expect(at('DisagreeTeam United')).toBeLessThan(at('MissingTeam United'));
    expect(at('MissingTeam United')).toBeLessThan(at('AmbiguousTeam United'));
    expect(at('AmbiguousTeam United')).toBeLessThan(at('IncomparableTeam United'));
    expect(at('IncomparableTeam United')).toBeLessThan(at('AgreedTeam United'));

    // Chips carry the counts; All starts pressed.
    const allChip = screen.getByRole('button', { name: /^All/ });
    expect(allChip.getAttribute('aria-pressed')).toBe('true');
    expect(allChip.textContent).toContain('7');
    expect(screen.getByRole('button', { name: /^Agree/ }).textContent).toContain('1');
    expect(screen.getByRole('button', { name: /Different line/ }).textContent).toContain('1');
    expect(screen.getByRole('button', { name: /Different evidence/ }).textContent).toContain('1');
    expect(screen.getByRole('button', { name: /One missing/ }).textContent).toContain('1');
    expect(screen.getByRole('button', { name: /Ambiguous/ }).textContent).toContain('1');
    expect(screen.getByRole('button', { name: /Incomparable/ }).textContent).toContain('1');

    // Segmented bar segments and legend counts (text, not color only).
    expect(document.querySelector('[title="Agreed: 1"]')).not.toBeNull();
    expect(document.querySelector('[title="Comparable, disagreed: 1"]')).not.toBeNull();
    const legend = screen.getByRole('list', { name: 'Agreement breakdown' });
    expect(within(legend).getByText('Agreed')).toBeTruthy();
    expect(within(legend).getByText('Comparable, disagreed')).toBeTruthy();
    expect(within(legend).getAllByText('1')).toHaveLength(7);

    // Comparable-but-disagreed wears Disagree, not Agree.
    expect(screen.getByText('Disagree')).toBeTruthy();
    expect(screen.getByText('Agreement 50.0% of 2 comparable rows.')).toBeTruthy();

    // Dropped fields: line text and confidence, with the shared caption.
    expect(screen.getAllByText('Over 2.5')).toHaveLength(2);
    expect(screen.getAllByText('0.91')).toHaveLength(2);
    expect(screen.getByText('Confidence is confidence in the verdict, not a win probability.')).toBeTruthy();
    expect(screen.getAllByText('Not recorded').length).toBeGreaterThanOrEqual(1);

    // Diff marks: the price differs on the different-line row, and only the
    // numeric part of its line moved.
    expect((screen.getByText('-111') as HTMLElement).tagName).toBe('MARK');
    expect((screen.getByText('-122') as HTMLElement).tagName).toBe('MARK');
    expect((screen.getByText('44.5') as HTMLElement).tagName).toBe('MARK');
    expect((screen.getByText('45.5') as HTMLElement).tagName).toBe('MARK');
    expect(screen.getAllByText('Total').every((element) => element.tagName !== 'MARK')).toBe(true);

    expect(screen.getByText('Showing 7 of 7.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('filters by chip and restores All on a second press', async () => {
    const user = userEvent.setup();
    const left = 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const right = 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
    api.runs.mockResolvedValue({ runs: [summary(left), summary(right)], nextCursor: null });
    api.compare.mockResolvedValue(rowsCompare(left, right));
    renderCompare(`/compare?left=${left}&right=${right}`);
    await screen.findByText('Row note different evidence.');

    await user.click(screen.getByRole('button', { name: /^Agree/ }));
    expect(screen.getAllByText('AgreedTeam United')).toHaveLength(2);
    expect(screen.queryByText('DisagreeTeam United')).toBeNull();
    expect(screen.queryByText('EvidenceTeam United')).toBeNull();
    expect(screen.getByText('Showing 1 of 1 (filtered from 7 total).')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Agree/ }).getAttribute('aria-pressed')).toBe('true');

    await user.click(screen.getByRole('button', { name: /^Agree/ }));
    expect(await screen.findAllByText('DisagreeTeam United')).toHaveLength(2);
    expect(screen.getByText('Showing 7 of 7.')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^All/ }).getAttribute('aria-pressed')).toBe('true');
  });

  it('disables the left run in the right select', async () => {
    const user = userEvent.setup();
    const left = 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const right = 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
    api.runs.mockResolvedValue({ runs: [summary(left), summary(right)], nextCursor: null });
    api.compare.mockResolvedValue(emptyCompare(left, right));
    renderCompare('/compare');
    await screen.findAllByRole('option', { name: /aaaa/ });
    const leftSelect = screen.getByLabelText('Left run');
    const rightSelect = screen.getByLabelText('Right run');
    await user.selectOptions(leftSelect, left);
    const [rightOption] = within(rightSelect).getAllByRole('option', { name: /aaaa/ });
    expect((rightOption as HTMLOptionElement).disabled).toBe(true);
    const [leftOption] = within(leftSelect).getAllByRole('option', { name: /bbbb/ });
    expect((leftOption as HTMLOptionElement).disabled).toBe(false);
  });

  it('does not call compare when left and right are equal in the URL', async () => {
    const left = 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    api.runs.mockResolvedValue({ runs: [summary(left)], nextCursor: null });
    api.compare.mockResolvedValue(emptyCompare(left, left));
    renderCompare(`/compare?left=${left}&right=${left}`);
    await screen.findAllByRole('option', { name: /aaaa/ });
    expect(api.compare).not.toHaveBeenCalled();
  });

  it('narrows run options with the filter input and groups by model', async () => {
    const user = userEvent.setup();
    const left = 'run_alphaunique1111111111111111aaaa';
    const right = 'run_betaunique2222222222222222bbbb';
    const saved = 'run_gammaunique3333333333333333cccc';
    api.runs.mockResolvedValue({
      runs: [
        summary(left),
        summary(right, {
          modelLabel: 'Tail-Jev',
          savedAt: '2026-12-02T12:00:00Z',
          oddsDay: '2026-12-02',
        }),
        summary(saved, {
          modelLabel: null,
          savedAt: '2026-12-03T12:00:00Z',
          oddsDay: '2026-12-03',
        }),
      ],
      nextCursor: null,
    });
    api.compare.mockResolvedValue(emptyCompare(left, right));
    renderCompare('/compare');
    await screen.findAllByRole('option', { name: /aaaa/ });

    const leftSelect = screen.getByLabelText('Left run');
    const groupLabels = [...leftSelect.querySelectorAll('optgroup')].map((group) => group.getAttribute('label'));
    expect(groupLabels).toEqual(['Jev', 'Tail-Jev', 'Saved']);

    const filter = screen.getByLabelText('Filter runs');
    await user.type(filter, 'Tail-Jev');
    expect(screen.queryAllByRole('option', { name: /aaaa/ })).toHaveLength(0);
    expect(screen.getAllByRole('option', { name: /bbbb/ }).length).toBeGreaterThanOrEqual(1);

    await user.clear(filter);
    expect(screen.getAllByRole('option', { name: /aaaa/ }).length).toBeGreaterThanOrEqual(1);

    // The full run id matches too, beyond the last four in the option text.
    await user.type(filter, 'alphaunique');
    expect(screen.getAllByRole('option', { name: /aaaa/ }).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryAllByRole('option', { name: /bbbb/ })).toHaveLength(0);
  });
});

describe('diffSideTokens', () => {
  it('flags only the numeric part when the number moves', () => {
    const diff = diffSideTokens(side({ lineText: 'Over 2.5' }), side({ lineText: 'Over 3.5' }));
    expect(diff.lineNumber).toBe(true);
    expect(diff.linePrefix).toBe(false);
    expect(diff.lineText).toBe(false);
  });

  it('flags only the prefix when the side word moves', () => {
    const diff = diffSideTokens(side({ lineText: 'Over 2.5' }), side({ lineText: 'Under 2.5' }));
    expect(diff.linePrefix).toBe(true);
    expect(diff.lineNumber).toBe(false);
    expect(diff.lineText).toBe(false);
  });

  it('flags the whole line when there is no numeric split', () => {
    const diff = diffSideTokens(side({ lineText: 'Moneyline' }), side({ lineText: 'Spread' }));
    expect(diff.lineText).toBe(true);
  });

  it('compares confidence after rounding to two decimals', () => {
    expect(diffSideTokens(side({ confidence: 0.911 }), side({ confidence: 0.914 })).confidence).toBe(false);
    expect(diffSideTokens(side({ confidence: 0.911 }), side({ confidence: 0.92 })).confidence).toBe(true);
    expect(diffSideTokens(side({ confidence: null }), side({ confidence: 0.92 })).confidence).toBe(true);
  });

  it('flags action and price as whole tokens', () => {
    const diff = diffSideTokens(
      side({ action: 'take', priceText: '-110' }),
      side({ action: 'lean', priceText: '-125' }),
    );
    expect(diff.action).toBe(true);
    expect(diff.priceText).toBe(true);
  });

  it('skips the diff when a side is missing', () => {
    const diff = diffSideTokens(side({ action: 'take' }), null);
    expect(diff).toEqual({
      action: false,
      priceText: false,
      confidence: false,
      lineText: false,
      linePrefix: false,
      lineNumber: false,
    });
  });
});
