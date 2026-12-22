import { FieldMark } from './FieldMark';

export function Skeleton({ label, size = 'default' }: { label: string; size?: 'default' | 'compact' }) {
  return <FieldMark label={label} size={size} />;
}
