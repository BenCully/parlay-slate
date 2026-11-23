import { TabBar, type TabOption } from './TabBar';

export function SegmentedControl({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly TabOption[];
  onChange: (value: string) => void;
}) {
  return <TabBar label={label} value={value} options={options} onChange={onChange} variant="segment" />;
}
