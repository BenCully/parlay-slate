import styles from './ui-lab-bars.module.css';

/** Grey pulse bars retired in favor of FieldMark. Kept here so the lab can still show them. */
export function RetiredBars({ variant }: { variant: 'slate' | 'list' | 'form' | 'compare' | 'scene' }) {
  if (variant === 'scene') {
    return (
      <div className={styles.list} aria-busy="true" data-retired-bars="scene">
        <p className="sr">Scene bar. This shape was styled and never mounted.</p>
        <div className={styles.scene} />
      </div>
    );
  }
  if (variant === 'compare') {
    return (
      <div className={styles.compare} aria-busy="true" data-retired-bars="compare">
        <p className="sr">Compare cards.</p>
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
    return (
      <div className={styles.slate} aria-busy="true" data-retired-bars="slate">
        <p className="sr">Slate bars.</p>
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
    <div className={styles[variant]} aria-busy="true" data-retired-bars={variant}>
      <p className="sr">{variant === 'form' ? 'Form bars.' : 'List bars.'}</p>
      <div className={`${styles.title} ${styles.bar}`} />
      <div className={`${styles.bar} ${styles.mid}`} />
      <div className={`${styles.bar} ${styles.wide}`} />
      {variant === 'form' ? (
        <>
          <div className={styles.row} />
          <div className={styles.row} />
        </>
      ) : (
        <>
          <div className={styles.row} />
          <div className={styles.row} />
          <div className={styles.row} />
          <div className={styles.row} />
          <div className={styles.row} />
        </>
      )}
    </div>
  );
}
