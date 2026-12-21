import { FieldMark } from './FieldMark';

export function Skeleton({
  label,
  size = 'default',
}: {
  label: string;
  variant?: 'slate' | 'list' | 'form' | 'compare';
  size?: 'default' | 'compact';
}) {
  return <FieldMark label={label} size={size} />;
}
