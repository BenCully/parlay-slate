import styles from './skeleton.module.css';

export function Skeleton({
  label,
  variant = 'list',
}: {
  label: string;
  variant?: 'slate' | 'list' | 'form' | 'compare';
}) {
  if (variant === 'compare') {
    return (
      <div className={styles.compare} aria-busy="true">
        <p className={styles.label}>{label}</p>
        {[0, 1].map((card) => (
          <div key={card} className={styles.compareCard}>
            <div className={`${styles.bar} ${styles.pill}`} />
            <div className={`${styles.bar} ${styles.noteBar}`} />
            <div className={styles.comparePair}>
              <div className={`${styles.bar} ${styles.sideBar}`} />
              <div className={`${styles.bar} ${styles.sideBar}`} />
            </div>
          </div>
        ))}
      </div>
    );
  }
  if (variant === 'slate') {
    // Mirrors the real board order (SLATE-18): title, context line, tabs,
    // group head, rows — so the layout does not jump when data lands.
    return (
      <div className={styles.slate} aria-busy="true">
        <p className={styles.label}>{label}</p>
        <div className={`${styles.title} ${styles.bar}`} />
        <div className={`${styles.bar} ${styles.mid}`} />
        <div className={`${styles.bar} ${styles.wide} ${styles.tabs}`} />
        <div className={`${styles.bar} ${styles.wide} ${styles.groupHead}`} />
        <div className={styles.row} />
        <div className={styles.row} />
        <div className={styles.row} />
        <div className={styles.row} />
        <div className={styles.row} />
      </div>
    );
  }
  return (
    <div className={styles[variant]} aria-busy="true">
      <p className={styles.label}>{label}</p>
      <div className={`${styles.title} ${styles.bar}`} />
      <div className={`${styles.bar} ${styles.mid}`} />
      <div className={`${styles.bar} ${styles.wide}`} />
      {variant !== 'form' ? (
        <>
          <div className={styles.row} />
          <div className={styles.row} />
          <div className={styles.row} />
          <div className={styles.row} />
          <div className={styles.row} />
        </>
      ) : (
        <>
          <div className={styles.row} />
          <div className={styles.row} />
        </>
      )}
    </div>
  );
}
