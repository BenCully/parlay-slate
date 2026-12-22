import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { UserUsageAccountDto, UserUsageDto } from '../../../../shared/user-usage.js';
import { ApiError, userUsage } from '../../app/api';
import { Badge } from '../../components/Badge';
import { FieldSwap } from '../../components/FieldMark';
import { StateView } from '../../components/StateView';
import table from '../../components/table.module.css';
import shell from '../../styles/ui.module.css';
import { displayTimeZone, savedClock } from '../format';
import styles from './usage.module.css';

const RANGES = [
  ['all', 'All time'],
  ['90', '90 days'],
  ['30', '30 days'],
  ['7', '7 days'],
] as const;

const UUID_USER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function rangeOf(params: URLSearchParams): UserUsageDto['range'] {
  const value = params.get('range');
  if (value === '7' || value === '30' || value === '90' || value === 'all') return value;
  return 'all';
}

function number(value: number) {
  return value.toLocaleString('en-US');
}

function when(value: string | null, zone: string) {
  if (!value) return 'Not recorded';
  return savedClock(value, zone);
}

function personLabel(account: UserUsageAccountDto) {
  const name = account.displayName?.trim();
  if (name) return name;
  if (account.accountStatus === 'unrecorded') return 'Not recorded';
  const userId = account.userId?.trim() ?? '';
  if (userId && UUID_USER_ID.test(userId)) return 'Member';
  return userId || 'Unknown account';
}

function statusLabel(status: string) {
  if (status === 'succeeded') return 'Succeeded';
  if (status === 'partial') return 'Partial';
  if (status === 'failed') return 'Failed';
  if (status === 'cancelled') return 'Cancelled';
  if (status === 'running') return 'Running';
  if (status === 'stored') return 'Stored';
  return status;
}

function accountStatus(status: UserUsageAccountDto['accountStatus']) {
  if (status === 'active') return 'Active';
  if (status === 'pending') return 'Pending';
  if (status === 'disabled') return 'Disabled';
  if (status === 'unrecorded') return 'No account';
  return 'Account missing';
}

function recordLine(account: UserUsageAccountDto) {
  const parts = [
    `${number(account.succeeded)} succeeded`,
    `${number(account.partial)} partial`,
    `${number(account.failed)} failed`,
  ];
  if (account.other) parts.push(`${number(account.other)} other`);
  return parts.join(' · ');
}

function tokenLine(account: UserUsageAccountDto) {
  if (!account.inputTokens && !account.outputTokens) return 'No token usage recorded';
  return `${number(account.inputTokens)} in · ${number(account.outputTokens)} out`;
}

function AccountMark({ account, label }: { account: UserUsageAccountDto; label: string }) {
  // Track the revision that failed, not a bare boolean: switching to another
  // account brings a different revision, so the photo is retried instead of
  // staying hidden behind the previous account's error (matches ActorChip).
  const [failedRevision, setFailedRevision] = useState<string | null>(null);
  const letter = (label.trim()[0] || '?').toUpperCase();
  const userId = account.userId?.trim() ?? '';
  const revision = account.avatarRevision ?? '';
  const showPhoto = Boolean(account.hasAvatar && userId && revision && failedRevision !== revision);
  if (showPhoto) {
    return (
      <img
        className={styles.photo}
        alt=""
        width={28}
        height={28}
        src={`/api/v1/actors/${encodeURIComponent(userId)}/avatar?v=${encodeURIComponent(revision)}`}
        onError={() => setFailedRevision(revision)}
      />
    );
  }
  return (
    <span className={styles.letter} aria-hidden="true">
      {letter}
    </span>
  );
}

function Detail({ account, zone }: { account: UserUsageAccountDto; zone: string }) {
  const label = personLabel(account);
  const busiest = account.days.reduce((max, day) => Math.max(max, day.runs), 0);
  return (
    <section className={styles.detail} data-pane="" aria-labelledby="usage-detail-title">
      <div>
        <div className={styles.meta}>
          <AccountMark
            key={`${account.userId ?? 'unrecorded'}:${account.avatarRevision ?? ''}`}
            account={account}
            label={label}
          />
          <h2 id="usage-detail-title">{label}</h2>
          <Badge tone="neutral" size="sm">
            {accountStatus(account.accountStatus)}
          </Badge>
        </div>
        {account.email ? <p className={styles.quiet}>{account.email}</p> : null}
        <p className={styles.quiet}>{recordLine(account)}</p>
        <p className={styles.quiet}>{tokenLine(account)}</p>
        <p className={styles.quiet}>
          Last run {when(account.lastRunAt, zone)}
          {account.memberSince ? ` · Member since ${when(account.memberSince, zone)}` : ''}
          {account.lastLoginAt ? ` · Last sign-in ${when(account.lastLoginAt, zone)}` : ''}
        </p>
      </div>
      <div className={styles.groups}>
        {account.sports.length ? (
          <div>
            <p className={styles.groupTitle}>Sports</p>
            <div className={styles.chips}>
              {account.sports.map((sport) => (
                <span key={sport.label} className={styles.chip}>
                  {sport.label} · {number(sport.runs)}
                </span>
              ))}
            </div>
          </div>
        ) : null}
        {account.models.length ? (
          <div>
            <p className={styles.groupTitle}>Models</p>
            <div className={styles.chips}>
              {account.models.map((model) => (
                <span key={model.label} className={styles.chip}>
                  {model.label} · {number(model.runs)}
                </span>
              ))}
            </div>
          </div>
        ) : null}
      </div>
      {account.days.length ? (
        <div>
          <p className={styles.groupTitle}>Runs by day</p>
          <div className={styles.days}>
            {account.days.map((day) => (
              <div key={day.day} className={styles.day}>
                <span>{day.day}</span>
                <span className={styles.track}>
                  <span
                    className={styles.bar}
                    aria-hidden="true"
                    style={{ width: `${busiest ? (day.runs / busiest) * 100 : 0}%` }}
                  />
                </span>
                <span>
                  {number(day.runs)} {day.runs === 1 ? 'run' : 'runs'}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}
      {account.recent.length ? (
        <div>
          <p className={styles.groupTitle}>Recent runs</p>
          <ul className={styles.runs}>
            {account.recent.map((run) => (
              <li key={run.id} className={styles.run}>
                <Link to={`/runs/${run.id}`}>{when(run.at, zone)}</Link>
                <span className={styles.quiet}>
                  {statusLabel(run.status)}
                  {run.modelLabel ? ` · ${run.modelLabel}` : ''}
                  {run.sourceLabel ? ` · ${run.sourceLabel}` : ''}
                  {run.scopeLabel ? ` · ${run.scopeLabel}` : ''}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className={styles.quiet}>No runs in this range.</p>
      )}
    </section>
  );
}

export function UsagePage() {
  const [params, setParams] = useSearchParams();
  const range = rangeOf(params);
  const zone = displayTimeZone();
  const report = useQuery({
    queryKey: ['user-usage', range, zone],
    queryFn: () => userUsage(range, zone),
  });

  function setRange(value: string) {
    const next = new URLSearchParams(params);
    if (value === 'all') next.delete('range');
    else next.set('range', value);
    setParams(next, { replace: true });
  }

  const body = report.data;
  const requested = params.get('account');
  const selected = body
    ? requested === 'unrecorded'
      ? (body.unattributed ?? body.users[0])
      : (body.users.find((user) => user.userId === requested) ?? body.users[0] ?? body.unattributed)
    : null;
  const rows = body ? (body.unattributed ? [...body.users, body.unattributed] : body.users) : [];

  return (
    <section className={styles.page}>
      <div className={styles.head}>
        <div>
          <h1 className={shell.pageTitle}>User analytics</h1>
          <p className={styles.intro}>
            Who started runs, how many finished, and the tokens those runs used. The range changes the runs. Accounts
            and sign-ins stay the full record.
          </p>
        </div>
        <label className={styles.field}>
          Range
          <select aria-label="Range" value={range} onChange={(event) => setRange(event.target.value)}>
            {RANGES.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <FieldSwap pending={report.isPending} label="Loading user analytics.">
        {report.isError || !body ? (
          <StateView
            kind="error"
            title="User analytics could not be loaded."
            body={report.error instanceof ApiError ? report.error.message : 'User analytics could not be loaded.'}
            onRetry={() => void report.refetch()}
          />
        ) : body.totals.runs === 0 && body.totals.accounts === 0 ? (
          <StateView
            kind="empty"
            title="No usage recorded yet."
            body="A run started while someone is signed in shows up here with their name, picture, and token use."
          />
        ) : (
          <>
            <div className={styles.stats}>
              <article className={styles.stat} data-pane="">
                <p className={styles.statLabel}>Accounts</p>
                <p className={styles.statValue}>{number(body.totals.accounts)}</p>
              </article>
              <article className={styles.stat} data-pane="">
                <p className={styles.statLabel}>Runs</p>
                <p className={styles.statValue}>{number(body.totals.runs)}</p>
              </article>
              <article className={styles.stat} data-pane="">
                <p className={styles.statLabel}>Attributed</p>
                <p className={styles.statValue}>{number(body.totals.attributedRuns)}</p>
              </article>
              <article className={styles.stat} data-pane="">
                <p className={styles.statLabel}>Not recorded</p>
                <p className={styles.statValue}>{number(body.totals.unattributedRuns)}</p>
              </article>
              <article className={styles.stat} data-pane="">
                <p className={styles.statLabel}>Tokens in</p>
                <p className={styles.statValue}>{number(body.totals.inputTokens)}</p>
              </article>
              <article className={styles.stat} data-pane="">
                <p className={styles.statLabel}>Sign-ins</p>
                <p className={styles.statValue}>{number(body.totals.signIns)}</p>
              </article>
            </div>
            <div className={styles.notes}>
              {body.totals.unattributedRuns ? (
                <p>
                  {number(body.totals.unattributedRuns)} {body.totals.unattributedRuns === 1 ? 'run was' : 'runs were'}{' '}
                  saved before an account was recorded, or without one. They stay under Not recorded.
                </p>
              ) : null}
              {body.accountsConfigured ? null : (
                <p>
                  This server has no account store. Names are whatever the save recorded, and sign-ins are not counted.
                </p>
              )}
              {body.failedSignIns ? (
                <p>
                  {number(body.failedSignIns)} rejected {body.failedSignIns === 1 ? 'sign-in' : 'sign-ins'}{' '}
                  {body.failedSignIns === 1 ? 'is' : 'are'} not tied to an account.
                </p>
              ) : null}
              {body.omittedAccounts ? <p>{number(body.omittedAccounts)} more accounts are not shown.</p> : null}
            </div>
            <div className={styles.layout}>
              {/* biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable regions must stay keyboard-focusable */}
              <div className={styles.scroll} tabIndex={0}>
                <table className={`${table.table} ${table.compact} ${table.ruled}`}>
                  <caption className="sr">Accounts</caption>
                  <thead>
                    <tr>
                      <th scope="col">Account</th>
                      <th scope="col">Runs</th>
                      <th scope="col">Last run</th>
                      <th scope="col">Sign-ins</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((account) => {
                      const label = personLabel(account);
                      const key = account.userId ?? 'unrecorded';
                      const on = selected === account;
                      return (
                        <tr key={key} className={on ? styles.selected : undefined}>
                          <td>
                            <button
                              type="button"
                              className={`${styles.person} ${on ? styles.personOn : ''}`}
                              aria-pressed={on}
                              onClick={() => {
                                const next = new URLSearchParams(params);
                                next.set('account', key);
                                setParams(next, { replace: true });
                              }}
                            >
                              <AccountMark account={account} label={label} />
                              <span className={styles.identity}>
                                <span className={styles.name}>{label}</span>
                                {account.email ? <span className={styles.email}>{account.email}</span> : null}
                              </span>
                            </button>
                          </td>
                          <td>{number(account.runs)}</td>
                          <td>{when(account.lastRunAt, zone)}</td>
                          <td>{account.accountStatus === 'unrecorded' ? '—' : number(account.signIns)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {selected ? <Detail account={selected} zone={zone} /> : null}
            </div>
          </>
        )}
      </FieldSwap>
    </section>
  );
}
