import { STATUS_BADGE_STYLES, type AttendanceStatus } from '@/lib/constants';

export function StatusBadge({ status }: { status: AttendanceStatus }) {
  const style = STATUS_BADGE_STYLES[status] ?? 'bg-gray-100 text-gray-700 border-gray-200';
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium ${style}`}
    >
      {status}
    </span>
  );
}
