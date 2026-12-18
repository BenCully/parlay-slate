import { Button } from '../../components/Button';
import { Chip } from '../../components/Chip';
import { Field, fieldControlClass } from '../../components/Field';
import styles from './analytics.module.css';
import { modelLabel } from './analytics-format';

const RISK_OPTIONS = [
  { value: 'conservative', label: 'Conservative (0\u201334)' },
  { value: 'balanced', label: 'Balanced (35\u201364)' },
  { value: 'aggressive', label: 'Aggressive (65\u2013100)' },
  { value: 'pre-risk', label: 'Pre-risk (no risk block)' },
] as const;

const SCOPE_LABEL: Record<string, string> = {
  picks: 'Picks only',
  picks_leans: 'Picks + leans',
  all: 'All actions, including passes',
};

export type AnalyticsFilterUpdate = (values: Record<string, string>) => void;

/**
 * One filter bar for the analytics overview and sport pages (ANLY-07):
 * identical fields (incl. Risk + merge pre-risk), active-filter chips with
 * Clear all, and Export in the same place. Callers own the URL params; this
 * only emits whole-param updates, so param names and semantics do not change.
 */
export function AnalyticsFilterBar({
  from,
  to,
  minDay,
  maxDay,
  modelOptions,
  currentModel,
  promptOptions,
  currentPrompt,
  scope,
  risk,
  mergePreRisk,
  exportHref,
  exportDownload,
  onUpdate,
}: {
  from: string;
  to: string;
  minDay: string | null;
  maxDay: string | null;
  modelOptions: string[];
  currentModel: string;
  promptOptions: string[];
  currentPrompt: string;
  scope: string;
  risk: string;
  mergePreRisk: boolean;
  exportHref: string;
  exportDownload?: string;
  onUpdate: AnalyticsFilterUpdate;
}) {
  const chips: { key: string; label: string; value: string }[] = [];
  if (from) chips.push({ key: 'from', label: 'From', value: from });
  if (to) chips.push({ key: 'to', label: 'To', value: to });
  if (currentModel) chips.push({ key: 'model', label: 'Model', value: modelLabel(currentModel) });
  if (currentPrompt) chips.push({ key: 'promptVersion', label: 'Prompt version', value: currentPrompt });
  if (scope && scope !== 'picks') chips.push({ key: 'scope', label: 'Scope', value: SCOPE_LABEL[scope] ?? scope });
  if (risk) {
    chips.push({
      key: 'risk',
      label: 'Risk',
      value: RISK_OPTIONS.find((option) => option.value === risk)?.label ?? risk,
    });
  }
  if (mergePreRisk) chips.push({ key: 'mergePreRisk', label: 'Merge pre-risk', value: 'on' });

  function clearChip(key: string) {
    // Clearing Risk also drops the Balanced-only merge toggle.
    if (key === 'risk') onUpdate({ risk: '', mergePreRisk: '' });
    else onUpdate({ [key]: '' });
  }

  return (
    <div className={styles.bar} data-pane="" data-sticky="">
      <Field label="From">
        <input
          className={fieldControlClass}
          aria-label="From"
          type="date"
          min={minDay ?? undefined}
          max={maxDay ?? undefined}
          value={from}
          onChange={(event) => onUpdate({ from: event.target.value })}
        />
      </Field>
      <Field label="To">
        <input
          className={fieldControlClass}
          aria-label="To"
          type="date"
          min={minDay ?? undefined}
          max={maxDay ?? undefined}
          value={to}
          onChange={(event) => onUpdate({ to: event.target.value })}
        />
      </Field>
      <Field label="Model">
        <select
          className={fieldControlClass}
          aria-label="Model"
          value={currentModel}
          onChange={(event) => onUpdate({ model: event.target.value })}
        >
          <option value="">All</option>
          {modelOptions.map((model) => (
            <option key={model} value={model}>
              {modelLabel(model)}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Prompt version">
        <select
          className={fieldControlClass}
          aria-label="Prompt version"
          value={currentPrompt}
          onChange={(event) => onUpdate({ promptVersion: event.target.value })}
        >
          <option value="">All</option>
          {promptOptions.map((version) => (
            <option key={version} value={version}>
              {version}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Scope">
        <select
          className={fieldControlClass}
          aria-label="Scope"
          value={scope}
          onChange={(event) => onUpdate({ scope: event.target.value })}
        >
          <option value="picks">Picks only</option>
          <option value="picks_leans">Picks + leans</option>
          <option value="all">All actions, including passes</option>
        </select>
      </Field>
      <Field label="Risk tier">
        <select
          className={fieldControlClass}
          aria-label="Risk tier"
          value={risk}
          onChange={(event) => {
            const nextRisk = event.target.value;
            onUpdate(nextRisk === 'balanced' ? { risk: nextRisk } : { risk: nextRisk, mergePreRisk: '' });
          }}
        >
          <option value="">All levels</option>
          {RISK_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </Field>
      {risk === 'balanced' ? (
        <label className={styles.field}>
          Merge pre-risk
          <input
            aria-label="Merge pre-risk into Balanced"
            type="checkbox"
            checked={mergePreRisk}
            onChange={(event) => onUpdate({ mergePreRisk: event.target.checked ? '1' : '' })}
          />
        </label>
      ) : null}
      <a className={styles.exportLink} href={exportHref} download={exportDownload}>
        Export graded picks (CSV)
      </a>
      {chips.length ? (
        <div>
          {chips.map((chip) => (
            <Chip
              key={chip.key}
              pressed
              onPressedChange={(pressed) => {
                if (!pressed) clearChip(chip.key);
              }}
            >
              {/* Same name shape as the action filter chips: the visible text
                  is the name, and the sr span carries the plain-language
                  meaning, so the name can never drift from it (WCAG 2.5.3,
                  axe label-content-name-mismatch). */}
              {chip.label}: {chip.value} {'\u00d7'}
              <span className="sr">{` — Clear ${chip.label} filter`}</span>
            </Chip>
          ))}
          <Button
            variant="ghost"
            onClick={() =>
              onUpdate({ from: '', to: '', model: '', promptVersion: '', scope: '', risk: '', mergePreRisk: '' })
            }
          >
            Clear all
          </Button>
        </div>
      ) : null}
    </div>
  );
}
