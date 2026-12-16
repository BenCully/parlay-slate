import styles from './data-notice.module.css';

/** Critical lines stay outside. The disclosure still holds every warning. */
export function DataNotice({ warnings, critical }: { warnings: readonly string[]; critical: readonly string[] }) {
  if (!warnings.length && !critical.length) return null;
  return (
    <div>
      {critical.map((warning) => (
        <p key={warning} className={styles.critical} data-pane="" role="status">
          {warning}
        </p>
      ))}
      {warnings.length ? (
        <details className={styles.details} data-pane="">
          <summary className={styles.summary}>
            <span className={styles.chevron} aria-hidden="true" />
            Data notes
          </summary>
          <div className={styles.body}>
            {warnings.map((warning) => (
              <p key={warning}>{warning}</p>
            ))}
          </div>
        </details>
      ) : null}
    </div>
  );
}
