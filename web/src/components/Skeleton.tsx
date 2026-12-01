import styles from './skeleton.module.css';

export function Skeleton({ label, variant = 'list' }: { label: string; variant?: 'slate' | 'list' | 'form' }) {
  return (
    <div className={styles[variant]} aria-busy="true" aria-live="polite">
      <p className={styles.label}>{label}</p>
      {variant === 'slate' ? <div className={styles.scene} /> : null}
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
