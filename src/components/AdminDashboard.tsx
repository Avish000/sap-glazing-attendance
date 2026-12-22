'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowRight,
  CalendarRange,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Download,
  Edit2,
  History,
  MapPin,
  Plus,
  Search,
  Table2,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
  Users,
} from 'lucide-react';
import { ATTENDANCE_STATUSES, type AttendanceStatus } from '@/lib/constants';
import {
  calculateWeeklyAndMonthlyHours,
  formatCoords,
  formatDisplayDate,
  formatHours,
  formatTime12h,
  getGoogleMapsUrl,
} from '@/lib/datetime';
import type {
  AttendanceChangeItem,
  AttendanceRecordDTO,
  DailySummary,
  SafeUser,
} from '@/lib/types';
import { AttendanceModal } from './AttendanceModal';
import { ConfirmModal } from './ConfirmModal';
import { HistoryModal } from './HistoryModal';
import { MonthPill } from './MonthPill';
import { StatusBadge } from './StatusBadge';
import { UserModal } from './UserModal';

interface AdminDashboardProps {
  currentAdmin: SafeUser;
  initialMonth: string;
  initialToday: string;
  initialTimezone: string;
}

type ConfirmAction =
  | { type: 'delete_attendance'; record: AttendanceRecordDTO }
  | { type: 'toggle_user'; user: SafeUser }
  | { type: 'delete_user'; user: SafeUser };

const FIELD_LABELS: Record<AttendanceChangeItem['field'], string> = {
  checkIn: 'Check In',
  checkOut: 'Check Out',
  status: 'Status',
  notes: 'Note',
};

function fmtVal(field: AttendanceChangeItem['field'], v: string | null): string {
  if (v === null || v === '') return 'Empty';
  if (field === 'checkIn' || field === 'checkOut') return formatTime12h(v);
  return v;
}

function formatEditDate(isoStr: string, tz = 'Asia/Kolkata'): string {
  try {
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return isoStr;
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: tz,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(d);
  } catch {
    return isoStr;
  }
}

export function AdminDashboard({
  currentAdmin,
  initialMonth,
  initialToday,
  initialTimezone,
}: AdminDashboardProps) {
  const [activeTab, setActiveTab] = useState<
    'attendance' | 'matrix' | 'weekly' | 'history' | 'users'
  >('attendance');
  const [today, setToday] = useState(initialToday);
  const [timezone, setTimezone] = useState(initialTimezone);

  // Filters
  const [month, setMonth] = useState(initialMonth);
  const [startMonth, setStartMonth] = useState('');
  const [endMonth, setEndMonth] = useState('');
  const [statusFilter, setStatusFilter] = useState<AttendanceStatus | ''>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [userSearch, setUserSearch] = useState('');
  const [exportScope, setExportScope] = useState<'weekly' | 'monthly' | 'all'>('monthly');

  // Data
  const [summary, setSummary] = useState<DailySummary | null>(null);
  const [records, setRecords] = useState<AttendanceRecordDTO[]>([]);
  const [users, setUsers] = useState<SafeUser[]>([]);
  const [health, setHealth] = useState<{
    state: 'checking' | 'connected' | 'disconnected';
    mode: 'mongodb' | 'local' | null;
  }>({ state: 'checking', mode: null });

  // UI state
  const [loadingLogs, setLoadingLogs] = useState(true);
  const [loadingUsers, setLoadingUsers] = useState(true);
  const [showNotMarked, setShowNotMarked] = useState(false);
  const [expandedWeeklyUsers, setExpandedWeeklyUsers] = useState<Record<string, boolean>>({});
  const [expandedHistoryDates, setExpandedHistoryDates] = useState<Record<string, boolean>>({});
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  // Modals
  const [attModal, setAttModal] = useState<{
    open: boolean;
    mode: 'create' | 'edit';
    record: AttendanceRecordDTO | null;
  }>({ open: false, mode: 'create', record: null });

  const [historyRecord, setHistoryRecord] = useState<AttendanceRecordDTO | null>(null);

  const [userModal, setUserModal] = useState<{
    open: boolean;
    mode: 'create' | 'edit';
    user: SafeUser | null;
  }>({ open: false, mode: 'create', user: null });

  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);

  const isRangeActive = Boolean(startMonth || endMonth);

  const loadHealth = useCallback(async () => {
    try {
      const res = await fetch('/api/health', { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.database === 'connected') {
        setHealth({
          state: 'connected',
          mode: data.mode === 'local' ? 'local' : 'mongodb',
        });
      } else {
        setHealth({ state: 'disconnected', mode: null });
      }
    } catch {
      setHealth({ state: 'disconnected', mode: null });
    }
  }, []);

  const loadSummary = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/summary', { cache: 'no-store' });
      if (res.status === 401) {
        window.location.href = '/login';
        return;
      }
      if (!res.ok) return;
      const data = await res.json();
      if (data.summary) {
        setSummary(data.summary);
        setToday(data.summary.date);
        setTimezone(data.summary.timezone);
      }
    } catch {
      // Non-fatal
    }
  }, []);

  const loadUsers = useCallback(async () => {
    setLoadingUsers(true);
    try {
      const res = await fetch('/api/admin/users', { cache: 'no-store' });
      if (res.status === 401) {
        window.location.href = '/login';
        return;
      }
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setFeedback({ type: 'error', message: err.error || 'Failed to load users.' });
        return;
      }
      const data = await res.json();
      setUsers(data.users || []);
    } catch {
      setFeedback({ type: 'error', message: 'Network error while loading users.' });
    } finally {
      setLoadingUsers(false);
    }
  }, []);

  const buildFilterQuery = useCallback(() => {
    const params = new URLSearchParams();
    if (startMonth || endMonth) {
      params.set('startMonth', startMonth || endMonth);
      params.set('endMonth', endMonth || startMonth);
    } else {
      params.set('month', month);
    }
    if (statusFilter) params.set('status', statusFilter);
    if (searchQuery.trim()) params.set('q', searchQuery.trim());
    return params.toString();
  }, [month, startMonth, endMonth, statusFilter, searchQuery]);

  const loadRecords = useCallback(async () => {
    if (startMonth && endMonth && startMonth > endMonth) {
      setFeedback({ type: 'error', message: 'Start month cannot be after end month.' });
      setLoadingLogs(false);
      return;
    }
    setLoadingLogs(true);
    try {
      const query = buildFilterQuery();
      const res = await fetch(`/api/attendance?${query}`, { cache: 'no-store' });
      if (res.status === 401) {
        window.location.href = '/login';
        return;
      }
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setFeedback({ type: 'error', message: err.error || 'Failed to load attendance report.' });
        return;
      }
      const data = await res.json();
      setRecords(data.records || []);
      if (data.today) setToday(data.today);
      if (data.timezone) setTimezone(data.timezone);
    } catch {
      setFeedback({ type: 'error', message: 'Network error while loading attendance report.' });
    } finally {
      setLoadingLogs(false);
    }
  }, [buildFilterQuery, startMonth, endMonth]);

  useEffect(() => {
    void loadHealth();
    void loadSummary();
    void loadUsers();
  }, [loadHealth, loadSummary, loadUsers]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadRecords();
    }, 150);
    return () => clearTimeout(timer);
  }, [loadRecords]);

  // Automatic month rollover
  useEffect(() => {
    function checkRollover() {
      const nowParts = new Intl.DateTimeFormat('en-CA', {
        timeZone: timezone || 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date());
      const newMonth = nowParts.slice(0, 7);
      const oldMonth = today.slice(0, 7);
      if (nowParts !== today) {
        setToday(nowParts);
        if (month === oldMonth && !startMonth && !endMonth && newMonth !== oldMonth) {
          setMonth(newMonth);
        }
      }
    }
    const interval = setInterval(checkRollover, 60_000);
    document.addEventListener('visibilitychange', checkRollover);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', checkRollover);
    };
  }, [today, month, startMonth, endMonth, timezone]);

  const weeklyByUser = useMemo(() => {
    const map = new Map<
      string,
      { userId: string; name: string; roleDepartment: string; items: AttendanceRecordDTO[] }
    >();
    for (const r of records) {
      const existing = map.get(r.userId);
      if (existing) {
        existing.items.push(r);
      } else {
        map.set(r.userId, {
          userId: r.userId,
          name: r.name,
          roleDepartment: r.roleDepartment,
          items: [r],
        });
      }
    }
    return Array.from(map.values())
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((u) => ({
        ...u,
        ...calculateWeeklyAndMonthlyHours(u.items),
      }));
  }, [records]);

  // Monthly summary matrix: Name (left) | Dates (middle) | Working Hours (right) + bottom summation
  const monthlyMatrix = useMemo(() => {
    const isSingleMonth = !startMonth && !endMonth && /^\d{4}-\d{2}$/.test(month);
    let dates: string[] = [];
    if (isSingleMonth) {
      const [yStr, mStr] = month.split('-');
      const year = Number(yStr);
      const m = Number(mStr);
      const lastDay = new Date(Date.UTC(year, m, 0)).getUTCDate();
      for (let d = 1; d <= lastDay; d += 1) {
        dates.push(`${month}-${String(d).padStart(2, '0')}`);
      }
    } else {
      dates = Array.from(new Set(records.map((r) => r.date))).sort();
    }

    const userMap = new Map<
      string,
      {
        userId: string;
        name: string;
        roleDepartment: string;
        byDate: Map<string, AttendanceRecordDTO>;
        totalHours: number;
      }
    >();
    for (const r of records) {
      let entry = userMap.get(r.userId);
      if (!entry) {
        entry = {
          userId: r.userId,
          name: r.name,
          roleDepartment: r.roleDepartment,
          byDate: new Map(),
          totalHours: 0,
        };
        userMap.set(r.userId, entry);
      }
      entry.byDate.set(r.date, r);
      if (typeof r.totalHours === 'number' && Number.isFinite(r.totalHours)) {
        entry.totalHours += r.totalHours;
      }
    }

    const rows = Array.from(userMap.values()).sort((a, b) =>
      a.name.localeCompare(b.name)
    );

    const dayTotals = new Map<string, number>();
    let grandTotal = 0;
    for (const d of dates) dayTotals.set(d, 0);
    for (const u of rows) {
      grandTotal += u.totalHours;
      for (const d of dates) {
        const rec = u.byDate.get(d);
        if (rec && typeof rec.totalHours === 'number' && Number.isFinite(rec.totalHours)) {
          dayTotals.set(d, (dayTotals.get(d) ?? 0) + rec.totalHours);
        }
      }
    }

    const dayLetters = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
    const dateMeta = dates.map((dateStr) => {
      const [yy, mm, dd] = dateStr.split('-').map(Number);
      const dow = new Date(Date.UTC(yy ?? 2026, (mm ?? 1) - 1, dd ?? 1)).getUTCDay();
      return {
        dateStr,
        label: isSingleMonth
          ? String(dd).padStart(2, '0')
          : `${String(dd).padStart(2, '0')}/${String(mm).padStart(2, '0')}`,
        letter: dayLetters[dow] ?? '',
        isSunday: dow === 0,
      };
    });

    return { dateMeta, rows, dayTotals, grandTotal };
  }, [records, month, startMonth, endMonth]);

  // Group modifications cleanly by edit date (newest date first)
  const modificationGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        dateKey: string;
        label: string;
        items: Array<{
          recordId: string;
          name: string;
          change: AttendanceChangeItem;
          editedAt: string;
          latitude: number | null;
          longitude: number | null;
        }>;
      }
    >();

    for (const r of records) {
      for (const h of r.history || []) {
        if (h.action !== 'modified') continue;
        const dateKey = new Intl.DateTimeFormat('en-CA', {
          timeZone: timezone || 'Asia/Kolkata',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(new Date(h.at));
        const label = formatEditDate(h.at, timezone);

        for (const c of h.changes || []) {
          if (c.field === 'notes') continue;
          const entry = {
            recordId: r.id,
            name: r.name,
            change: c,
            editedAt: h.at,
            latitude: h.latitude ?? null,
            longitude: h.longitude ?? null,
          };
          const existing = map.get(dateKey);
          if (existing) {
            existing.items.push(entry);
          } else {
            map.set(dateKey, { dateKey, label, items: [entry] });
          }
        }
      }
    }

    return Array.from(map.values())
      .sort((a, b) => (a.dateKey < b.dateKey ? 1 : -1))
      .map((g) => ({
        ...g,
        items: g.items.sort((a, b) => (a.editedAt < b.editedAt ? 1 : -1)),
      }));
  }, [records, timezone]);

  const totalModificationsCount = useMemo(
    () => modificationGroups.reduce((sum, g) => sum + g.items.length, 0),
    [modificationGroups]
  );

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.name.toLowerCase().includes(q) ||
        u.department.toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q)
    );
  }, [users, userSearch]);

  async function executeConfirmAction() {
    if (!confirmAction) return;
    setConfirmLoading(true);
    setFeedback(null);

    try {
      if (confirmAction.type === 'delete_attendance') {
        const res = await fetch(
          `/api/attendance/${encodeURIComponent(confirmAction.record.id)}`,
          { method: 'DELETE' }
        );
        if (res.status === 401) {
          window.location.href = '/login';
          return;
        }
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          setFeedback({ type: 'error', message: data.error || 'Failed to delete entry.' });
          return;
        }
        setRecords((prev) => prev.filter((r) => r.id !== confirmAction.record.id));
        setFeedback({
          type: 'success',
          message: `Deleted attendance entry for ${confirmAction.record.name} (${formatDisplayDate(confirmAction.record.date)}).`,
        });
        void loadSummary();
      } else if (confirmAction.type === 'toggle_user') {
        const nextActive = !confirmAction.user.isActive;
        const res = await fetch(
          `/api/admin/users/${encodeURIComponent(confirmAction.user.userId)}`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ isActive: nextActive }),
          }
        );
        if (res.status === 401) {
          window.location.href = '/login';
          return;
        }
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setFeedback({ type: 'error', message: data.error || 'Failed to update user status.' });
          return;
        }
        const updated = data.user as SafeUser;
        setUsers((prev) => prev.map((u) => (u.userId === updated.userId ? updated : u)));
        setFeedback({
          type: 'success',
          message: `${updated.name} is now ${updated.isActive ? 'active' : 'inactive'}.`,
        });
        void loadSummary();
      } else if (confirmAction.type === 'delete_user') {
        const res = await fetch(
          `/api/admin/users/${encodeURIComponent(confirmAction.user.userId)}`,
          { method: 'DELETE' }
        );
        if (res.status === 401) {
          window.location.href = '/login';
          return;
        }
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setFeedback({ type: 'error', message: data.error || 'Failed to delete user.' });
          return;
        }
        setUsers((prev) => prev.filter((u) => u.userId !== confirmAction.user.userId));
        setFeedback({
          type: 'success',
          message: `Deleted ${confirmAction.user.name}. Historical attendance entries were preserved.`,
        });
        void loadSummary();
      }
    } catch {
      setFeedback({ type: 'error', message: 'Network error. Please try again.' });
    } finally {
      setConfirmLoading(false);
      setConfirmAction(null);
    }
  }

  const exportUrl = (format: 'csv' | 'html') => {
    const params = new URLSearchParams();
    params.set('format', format);
    params.set('view', exportScope);
    if (exportScope !== 'all') {
      if (startMonth || endMonth) {
        params.set('startMonth', startMonth || endMonth);
        params.set('endMonth', endMonth || startMonth);
      } else {
        params.set('month', month);
      }
    }
    if (statusFilter) params.set('status', statusFilter);
    if (searchQuery.trim()) params.set('q', searchQuery.trim());
    return `/api/attendance/export?${params.toString()}`;
  };

  const confirmModalCopy = (() => {
    if (!confirmAction) return null;
    if (confirmAction.type === 'delete_attendance') {
      return {
        title: 'Delete Attendance Record?',
        description: `Permanently delete ${confirmAction.record.name} for ${formatDisplayDate(confirmAction.record.date)}? This cannot be undone.`,
        confirmLabel: 'Delete Entry',
        variant: 'danger' as const,
      };
    }
    if (confirmAction.type === 'toggle_user') {
      const deactivating = confirmAction.user.isActive;
      return {
        title: deactivating ? 'Deactivate User?' : 'Reactivate User?',
        description: deactivating
          ? `${confirmAction.user.name} will be signed out immediately and blocked from logging in until reactivated.`
          : `Allow ${confirmAction.user.name} to sign in and mark attendance again?`,
        confirmLabel: deactivating ? 'Deactivate' : 'Reactivate',
        variant: deactivating ? ('danger' as const) : ('primary' as const),
      };
    }
    return {
      title: 'Delete User?',
      description: `Delete ${confirmAction.user.name}? Their active sessions will be revoked. Historical attendance logs will be preserved.`,
      confirmLabel: 'Delete User',
      variant: 'danger' as const,
    };
  })();

  return (
    <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 space-y-6">
      {/* Header Row */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-app-text">
            Admin Console
          </h1>
          <p className="text-sm text-app-muted">
            Today: {formatDisplayDate(today)}
          </p>
        </div>

        <div className="inline-flex items-center gap-1.5 rounded-md border border-app-border bg-white px-3 py-1.5 text-xs text-app-muted self-start sm:self-auto">
          <Activity
            className={`h-3.5 w-3.5 ${
              health.state === 'connected'
                ? 'text-emerald-600'
                : health.state === 'disconnected'
                  ? 'text-red-600'
                  : 'text-gray-400'
            }`}
          />
          <span>
            Database:{' '}
            <strong className="font-medium text-app-text">
              {health.state === 'connected'
                ? health.mode === 'local'
                  ? 'Connected (Local)'
                  : 'Connected (Atlas)'
                : health.state === 'disconnected'
                  ? 'Disconnected'
                  : 'Checking...'}
            </strong>
          </span>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          role="status"
          className={`flex items-start justify-between gap-3 rounded-md border px-4 py-3 text-sm ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
              : 'border-red-200 bg-red-50 text-red-700'
          }`}
        >
          <div className="flex items-start gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs underline opacity-80 hover:opacity-100"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Today's Summary Cards */}
      <section className="space-y-3">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <div className="card p-3.5">
            <p className="text-[11px] font-medium text-app-muted">Active Users</p>
            <p className="mt-1 text-xl font-semibold text-app-text">
              {summary?.totalActiveUsers ?? '—'}
            </p>
          </div>
          <div className="card p-3.5">
            <p className="text-[11px] font-medium text-emerald-700">Present</p>
            <p className="mt-1 text-xl font-semibold text-app-text">
              {summary?.counts.Present ?? '—'}
            </p>
          </div>
          <div className="card p-3.5">
            <p className="text-[11px] font-medium text-indigo-700">Half-Day</p>
            <p className="mt-1 text-xl font-semibold text-app-text">
              {summary?.counts['Half-Day'] ?? '—'}
            </p>
          </div>
          <div className="card p-3.5">
            <p className="text-[11px] font-medium text-blue-700">WFH</p>
            <p className="mt-1 text-xl font-semibold text-app-text">
              {summary?.counts.WFH ?? '—'}
            </p>
          </div>
          <div className="card p-3.5">
            <p className="text-[11px] font-medium text-red-700">On Leave</p>
            <p className="mt-1 text-xl font-semibold text-app-text">
              {summary?.counts['On Leave'] ?? '—'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowNotMarked((v) => !v)}
            className="card p-3.5 text-left hover:border-app-accent transition-colors"
          >
            <p className="text-[11px] font-medium text-app-muted">Not Marked</p>
            <p className="mt-1 text-xl font-semibold text-app-text">
              {summary?.notMarkedCount ?? '—'}
            </p>
          </button>
        </div>

        {showNotMarked && summary && summary.notMarkedUsers.length > 0 && (
          <div className="card p-4">
            <p className="mb-2 text-xs font-medium text-app-text">
              Not marked today ({summary.notMarkedCount}):
            </p>
            <div className="flex flex-wrap gap-2">
              {summary.notMarkedUsers.map((u) => (
                <span
                  key={u.userId}
                  className="inline-flex items-center gap-1.5 rounded-md border border-app-border bg-app-bg px-2.5 py-1 text-xs text-app-text"
                >
                  <span className="font-medium">{u.name}</span>
                  <span className="text-app-muted">({u.department})</span>
                </span>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Tabs */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-app-border">
        <button
          type="button"
          onClick={() => setActiveTab('attendance')}
          className={`inline-flex shrink-0 items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${
            activeTab === 'attendance'
              ? 'border-app-accent text-app-accent'
              : 'border-transparent text-app-muted hover:text-app-text'
          }`}
        >
          <ClipboardList className="h-4 w-4" />
          Attendance Report ({records.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('matrix')}
          className={`inline-flex shrink-0 items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${
            activeTab === 'matrix'
              ? 'border-app-accent text-app-accent'
              : 'border-transparent text-app-muted hover:text-app-text'
          }`}
        >
          <Table2 className="h-4 w-4" />
          Monthly Summary
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('weekly')}
          className={`inline-flex shrink-0 items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${
            activeTab === 'weekly'
              ? 'border-app-accent text-app-accent'
              : 'border-transparent text-app-muted hover:text-app-text'
          }`}
        >
          <CalendarRange className="h-4 w-4" />
          Weekly &amp; Monthly Hours
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('history')}
          className={`inline-flex shrink-0 items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${
            activeTab === 'history'
              ? 'border-app-accent text-app-accent'
              : 'border-transparent text-app-muted hover:text-app-text'
          }`}
        >
          <History className="h-4 w-4" />
          Modified History ({totalModificationsCount})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('users')}
          className={`inline-flex shrink-0 items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${
            activeTab === 'users'
              ? 'border-app-accent text-app-accent'
              : 'border-transparent text-app-muted hover:text-app-text'
          }`}
        >
          <Users className="h-4 w-4" />
          Users ({users.length})
        </button>
      </div>

      {/* Filters (shared by Attendance Report, Monthly Summary, Weekly & History tabs) */}
      {(activeTab === 'attendance' ||
        activeTab === 'matrix' ||
        activeTab === 'weekly' ||
        activeTab === 'history') && (
        <div className="card p-4 space-y-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-app-muted" />
              <input
                type="text"
                placeholder="Search by name or department..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="input-field pl-9"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1.5 rounded-md border border-app-border bg-app-bg/60 p-1">
                <select
                  value={exportScope}
                  onChange={(e) =>
                    setExportScope(e.target.value as 'weekly' | 'monthly' | 'all')
                  }
                  className="rounded border border-app-border bg-white px-2.5 py-1 text-xs font-medium text-app-text focus:border-app-accent focus:outline-none"
                  aria-label="Select report range to download"
                >
                  <option value="weekly">Weekly Report</option>
                  <option value="monthly">Monthly Report</option>
                  <option value="all">All Report</option>
                </select>
                <a href={exportUrl('csv')} className="btn-secondary px-2.5 py-1 text-xs">
                  <Download className="h-3.5 w-3.5" />
                  CSV
                </a>
                <a href={exportUrl('html')} className="btn-secondary px-2.5 py-1 text-xs">
                  <Download className="h-3.5 w-3.5" />
                  Table
                </a>
              </div>
              <button
                type="button"
                onClick={() => setAttModal({ open: true, mode: 'create', record: null })}
                disabled={users.length === 0}
                className="btn-primary px-3 py-1.5 text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Entry
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <MonthPill
              id="admin-month"
              label="Month"
              value={month}
              onChange={(val) => {
                if (val) {
                  setMonth(val);
                  setStartMonth('');
                  setEndMonth('');
                  setFeedback(null);
                }
              }}
            />

            <MonthPill
              id="admin-start-month"
              label="Start"
              value={startMonth}
              onChange={(val) => {
                setStartMonth(val);
                setFeedback(null);
              }}
            />

            <MonthPill
              id="admin-end-month"
              label="End"
              value={endMonth}
              onChange={(val) => {
                setEndMonth(val);
                setFeedback(null);
              }}
            />

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as AttendanceStatus | '')}
              className="h-[34px] rounded-md border border-app-border bg-white px-3 text-xs font-medium text-app-text focus:border-app-accent focus:outline-none focus:ring-2 focus:ring-app-accent/20"
              aria-label="Filter by status"
            >
              <option value="">All Statuses</option>
              {ATTENDANCE_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>

            {(isRangeActive || statusFilter || searchQuery) && (
              <button
                type="button"
                onClick={() => {
                  setStartMonth('');
                  setEndMonth('');
                  setMonth(today.slice(0, 7));
                  setStatusFilter('');
                  setSearchQuery('');
                  setFeedback(null);
                }}
                className="text-xs font-medium text-app-accent hover:underline px-1.5"
              >
                Reset
              </button>
            )}
          </div>
        </div>
      )}

      {/* Attendance Report Tab */}
      {activeTab === 'attendance' && (
        <section className="card overflow-hidden">
          {loadingLogs ? (
            <div className="px-5 py-10 text-center text-sm text-app-muted">
              Loading attendance report...
            </div>
          ) : records.length === 0 ? (
            <div className="px-5 py-10 text-center text-sm text-app-muted">
              No attendance records match the current filters.
            </div>
          ) : (
            <>
              {/* Mobile Cards */}
              <div className="divide-y divide-app-border lg:hidden">
                {records.map((r) => (
                  <div key={r.id} className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-medium text-app-text">{r.name}</p>
                        <p className="text-xs text-app-muted">
                          {r.roleDepartment} · {formatDisplayDate(r.date)}
                        </p>
                      </div>
                      <StatusBadge status={r.status} />
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-app-muted">
                      <span>
                        In: <strong className="text-app-text">{formatTime12h(r.checkIn)}</strong>
                      </span>
                      <span>
                        Out: <strong className="text-app-text">{formatTime12h(r.checkOut)}</strong>
                      </span>
                    </div>
                    {(getGoogleMapsUrl(r.latitude, r.longitude) ||
                      getGoogleMapsUrl(r.checkOutLatitude, r.checkOutLongitude)) && (
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                        {getGoogleMapsUrl(r.latitude, r.longitude) && (
                          <a
                            href={getGoogleMapsUrl(r.latitude, r.longitude)!}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-app-accent hover:underline"
                          >
                            <MapPin className="h-3.5 w-3.5 shrink-0" />
                            <span className="text-app-muted font-normal">In:</span>
                            {formatCoords(r.latitude, r.longitude)}
                          </a>
                        )}
                        {getGoogleMapsUrl(r.checkOutLatitude, r.checkOutLongitude) && (
                          <a
                            href={getGoogleMapsUrl(r.checkOutLatitude, r.checkOutLongitude)!}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-app-accent hover:underline"
                          >
                            <MapPin className="h-3.5 w-3.5 shrink-0" />
                            <span className="text-app-muted font-normal">Out:</span>
                            {formatCoords(r.checkOutLatitude, r.checkOutLongitude)}
                          </a>
                        )}
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setHistoryRecord(r)}
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium ${
                          r.modifiedCount > 0
                            ? 'border-amber-200 bg-amber-50 text-amber-800'
                            : 'border-app-border bg-white text-app-muted'
                        }`}
                      >
                        <History className="h-3.5 w-3.5" />
                        {r.modifiedCount > 0 ? `Modified (${r.modifiedCount})` : 'History'}
                      </button>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setAttModal({ open: true, mode: 'edit', record: r })}
                          className="btn-secondary px-2.5 py-1 text-xs"
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmAction({ type: 'delete_attendance', record: r })
                          }
                          className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Table: Name | Date | Check In | Check Out | Status | Modified / Actions */}
              <div className="hidden overflow-x-auto lg:block">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-app-border bg-app-bg text-xs font-medium text-app-muted">
                    <tr>
                      <th className="px-4 py-3">User</th>
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3">Check In</th>
                      <th className="px-4 py-3">Check Out</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Location</th>
                      <th className="px-4 py-3 text-right">Modified / Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-app-border">
                    {records.map((r) => (
                      <tr key={r.id} className="hover:bg-app-bg/50">
                        <td className="whitespace-nowrap px-4 py-3">
                          <div className="font-medium text-app-text">{r.name}</div>
                          <div className="text-xs text-app-muted">{r.roleDepartment}</div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs font-medium text-app-text">
                          {formatDisplayDate(r.date)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-app-text">
                          {formatTime12h(r.checkIn)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-app-text">
                          {formatTime12h(r.checkOut)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <StatusBadge status={r.status} />
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs">
                          {getGoogleMapsUrl(r.latitude, r.longitude) ||
                          getGoogleMapsUrl(r.checkOutLatitude, r.checkOutLongitude) ? (
                            <div className="space-y-1">
                              {getGoogleMapsUrl(r.latitude, r.longitude) && (
                                <a
                                  href={getGoogleMapsUrl(r.latitude, r.longitude)!}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="flex items-center gap-1 font-medium text-app-accent hover:underline"
                                  title="Check-In location (open in Google Maps)"
                                >
                                  <MapPin className="h-3.5 w-3.5 shrink-0" />
                                  <span className="text-app-muted font-normal">In:</span>
                                  {formatCoords(r.latitude, r.longitude)}
                                </a>
                              )}
                              {getGoogleMapsUrl(r.checkOutLatitude, r.checkOutLongitude) && (
                                <a
                                  href={getGoogleMapsUrl(r.checkOutLatitude, r.checkOutLongitude)!}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="flex items-center gap-1 font-medium text-app-accent hover:underline"
                                  title="Check-Out location (open in Google Maps)"
                                >
                                  <MapPin className="h-3.5 w-3.5 shrink-0" />
                                  <span className="text-app-muted font-normal">Out:</span>
                                  {formatCoords(r.checkOutLatitude, r.checkOutLongitude)}
                                </a>
                              )}
                            </div>
                          ) : (
                            <span className="text-app-muted">—</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setHistoryRecord(r)}
                              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium transition-colors ${
                                r.modifiedCount > 0
                                  ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                                  : 'border-app-border bg-white text-app-muted hover:text-app-text'
                              }`}
                            >
                              <History className="h-3.5 w-3.5" />
                              {r.modifiedCount > 0
                                ? `Modified (${r.modifiedCount})`
                                : 'History'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setAttModal({ open: true, mode: 'edit', record: r })}
                              className="rounded-md p-1.5 text-app-muted hover:bg-gray-100 hover:text-app-text"
                              aria-label={`Edit attendance for ${r.name}`}
                            >
                              <Edit2 className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmAction({ type: 'delete_attendance', record: r })
                              }
                              className="rounded-md p-1.5 text-app-muted hover:bg-red-50 hover:text-red-600"
                              aria-label={`Delete attendance for ${r.name}`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      )}

      {/* Weekly & Monthly Hours Tab */}
      {activeTab === 'weekly' && (
        <section className="card overflow-hidden">
          {loadingLogs ? (
            <div className="px-5 py-10 text-center text-sm text-app-muted">
              Calculating weekly &amp; monthly hours...
            </div>
          ) : weeklyByUser.length === 0 ? (
            <div className="px-5 py-10 text-center text-sm text-app-muted">
              No attendance records found for this period.
            </div>
          ) : (
            <div className="divide-y divide-app-border">
              {weeklyByUser.map((u) => {
                const isOpen = Boolean(expandedWeeklyUsers[u.userId]);
                return (
                  <div key={u.userId}>
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedWeeklyUsers((prev) => ({
                          ...prev,
                          [u.userId]: !prev[u.userId],
                        }))
                      }
                      aria-expanded={isOpen}
                      className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-app-bg/60 transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {isOpen ? (
                          <ChevronDown className="h-4 w-4 shrink-0 text-app-accent" />
                        ) : (
                          <ChevronRight className="h-4 w-4 shrink-0 text-app-muted" />
                        )}
                        <span className="text-sm font-medium text-app-text truncate">
                          {u.name}
                        </span>
                        <span className="text-xs text-app-muted truncate">
                          · {u.roleDepartment}
                        </span>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <span className="hidden sm:inline text-xs text-app-muted">
                          {u.items.length} {u.items.length === 1 ? 'day' : 'days'}
                        </span>
                        <span className="rounded-md border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-800">
                          {formatHours(u.monthlyHours)}
                        </span>
                      </div>
                    </button>

                    {isOpen && (
                      <div className="border-t border-app-border bg-app-bg/40 px-4 py-3 sm:pl-11">
                        <div className="overflow-hidden rounded-md border border-app-border bg-white">
                          <table className="w-full text-left text-xs">
                            <thead className="border-b border-app-border bg-app-bg text-app-muted font-medium">
                              <tr>
                                <th className="px-3 py-2">Week (Mon – Sun)</th>
                                <th className="px-3 py-2 text-right">Days</th>
                                <th className="px-3 py-2 text-right">Weekly Hours</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-app-border">
                              {u.weeks.map((w, idx) => (
                                <tr key={w.weekStart}>
                                  <td className="px-3 py-2 font-medium text-app-text">
                                    Week {idx + 1} · {w.label}
                                  </td>
                                  <td className="px-3 py-2 text-right text-app-muted">
                                    {w.days} {w.days === 1 ? 'day' : 'days'}
                                  </td>
                                  <td className="px-3 py-2 text-right font-semibold text-app-text">
                                    {w.hours.toFixed(2)}h
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Monthly Summary Matrix Tab: Name (left) | Dates (middle) | Working Hours (right) + bottom summation */}
      {activeTab === 'matrix' && (
        <section className="card overflow-hidden">
          {loadingLogs ? (
            <div className="px-5 py-10 text-center text-sm text-app-muted">
              Loading monthly summary...
            </div>
          ) : monthlyMatrix.rows.length === 0 ? (
            <div className="px-5 py-10 text-center text-sm text-app-muted">
              No attendance records found for this period.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead className="border-b border-app-border bg-app-bg text-app-muted font-medium">
                  <tr>
                    <th className="sticky left-0 z-10 min-w-[145px] border-r border-app-border bg-app-bg px-3.5 py-2.5 text-left">
                      Name
                    </th>
                    {monthlyMatrix.dateMeta.map((d) => (
                      <th
                        key={d.dateStr}
                        title={formatDisplayDate(d.dateStr)}
                        className={`min-w-[34px] border-r border-gray-100 px-1.5 py-2 text-center ${
                          d.isSunday ? 'bg-blue-50 text-app-accent' : ''
                        }`}
                      >
                        <div>{d.label}</div>
                        <div className="text-[10px] font-normal opacity-80">{d.letter}</div>
                      </th>
                    ))}
                    <th className="min-w-[96px] border-l border-app-border bg-app-bg px-3.5 py-2.5 text-right whitespace-nowrap">
                      Working Hours
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-app-border">
                  {monthlyMatrix.rows.map((u) => (
                    <tr key={u.userId} className="hover:bg-app-bg/40">
                      <td className="sticky left-0 z-10 border-r border-app-border bg-white px-3.5 py-2.5 whitespace-nowrap">
                        <div className="font-medium text-app-text">{u.name}</div>
                        <div className="text-[11px] text-app-muted">{u.roleDepartment}</div>
                      </td>
                      {monthlyMatrix.dateMeta.map((d) => {
                        const rec = u.byDate.get(d.dateStr);
                        const sunBg = d.isSunday ? 'bg-slate-50/80' : '';
                        if (!rec) {
                          return (
                            <td
                              key={d.dateStr}
                              className={`border-r border-gray-100 px-1.5 py-2 text-center text-gray-300 ${sunBg}`}
                            >
                              —
                            </td>
                          );
                        }
                        if (typeof rec.totalHours === 'number' && Number.isFinite(rec.totalHours)) {
                          return (
                            <td
                              key={d.dateStr}
                              className={`border-r border-gray-100 px-1.5 py-2 text-center font-medium text-app-text whitespace-nowrap ${sunBg}`}
                            >
                              {rec.totalHours.toFixed(1)}
                            </td>
                          );
                        }
                        if (rec.status === 'On Leave') {
                          return (
                            <td
                              key={d.dateStr}
                              className="border-r border-gray-100 bg-red-50 px-1.5 py-2 text-center font-semibold text-red-700"
                              title="On Leave"
                            >
                              L
                            </td>
                          );
                        }
                        const tag =
                          rec.status === 'WFH'
                            ? 'W'
                            : rec.status === 'Half-Day'
                              ? 'H'
                              : 'P';
                        const colorClass =
                          rec.status === 'WFH'
                            ? 'text-blue-700'
                            : rec.status === 'Half-Day'
                              ? 'text-indigo-700'
                              : 'text-emerald-700';
                        return (
                          <td
                            key={d.dateStr}
                            className={`border-r border-gray-100 px-1.5 py-2 text-center font-semibold ${colorClass} ${sunBg}`}
                            title={rec.status}
                          >
                            {tag}
                          </td>
                        );
                      })}
                      <td className="border-l border-app-border px-3.5 py-2.5 text-right font-semibold text-app-accent whitespace-nowrap">
                        {u.totalHours.toFixed(2)}h
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t-2 border-blue-200 bg-blue-50/70">
                  <tr>
                    <td className="sticky left-0 z-10 border-r border-blue-200 bg-blue-50 px-3.5 py-2.5 font-semibold text-blue-900 whitespace-nowrap">
                      Total Working Hours
                    </td>
                    {monthlyMatrix.dateMeta.map((d) => {
                      const val = monthlyMatrix.dayTotals.get(d.dateStr) ?? 0;
                      return (
                        <td
                          key={d.dateStr}
                          className={`border-r border-blue-100 px-1.5 py-2 text-center font-semibold whitespace-nowrap ${
                            val > 0 ? 'text-app-text' : 'text-blue-200'
                          }`}
                        >
                          {val > 0 ? val.toFixed(1) : '—'}
                        </td>
                      );
                    })}
                    <td className="border-l border-blue-200 bg-blue-100/80 px-3.5 py-2.5 text-right font-bold text-blue-800 whitespace-nowrap">
                      {monthlyMatrix.grandTotal.toFixed(2)}h
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Modified History Tab — Date-wise compact dropdown accordion */}
      {activeTab === 'history' && (
        <section className="card overflow-hidden">
          {loadingLogs ? (
            <div className="px-5 py-10 text-center text-sm text-app-muted">
              Loading modified history...
            </div>
          ) : modificationGroups.length === 0 ? (
            <div className="px-5 py-10 text-center text-sm text-app-muted">
              No modifications found for this period.
            </div>
          ) : (
            <div className="divide-y divide-app-border">
              {modificationGroups.map((group) => {
                const isOpen = Boolean(expandedHistoryDates[group.dateKey]);
                return (
                  <div key={group.dateKey}>
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedHistoryDates((prev) => ({
                          ...prev,
                          [group.dateKey]: !prev[group.dateKey],
                        }))
                      }
                      aria-expanded={isOpen}
                      className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-app-bg/60 transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {isOpen ? (
                          <ChevronDown className="h-4 w-4 shrink-0 text-app-accent" />
                        ) : (
                          <ChevronRight className="h-4 w-4 shrink-0 text-app-muted" />
                        )}
                        <span className="text-sm font-medium text-app-text">
                          {group.label}
                        </span>
                      </div>

                      <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800 shrink-0">
                        {group.items.length}{' '}
                        {group.items.length === 1 ? 'change' : 'changes'}
                      </span>
                    </button>

                    {isOpen && (
                      <div className="border-t border-app-border bg-app-bg/40 px-4 py-3 sm:pl-11">
                        <div className="overflow-x-auto rounded-md border border-app-border bg-white">
                          <table className="w-full text-left text-xs">
                            <thead className="border-b border-app-border bg-app-bg text-app-muted font-medium">
                              <tr>
                                <th className="w-12 px-3 py-2">No</th>
                                <th className="px-3 py-2">Name</th>
                                <th className="px-3 py-2">Modified</th>
                                <th className="whitespace-nowrap px-3 py-2">Location</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-app-border">
                              {group.items.map((row, idx) => {
                                const mapsUrl = getGoogleMapsUrl(row.latitude, row.longitude);
                                return (
                                  <tr key={`${row.recordId}-${row.editedAt}-${idx}`}>
                                    <td className="px-3 py-2 text-app-muted">{idx + 1}</td>
                                    <td className="whitespace-nowrap px-3 py-2 font-medium text-app-text">
                                      {row.name}
                                    </td>
                                    <td className="px-3 py-2">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="font-medium text-app-text">
                                          {FIELD_LABELS[row.change.field]}:
                                        </span>
                                        <span className="text-app-muted line-through">
                                          {fmtVal(row.change.field, row.change.from)}
                                        </span>
                                        <ArrowRight className="h-3 w-3 text-app-muted shrink-0" />
                                        <span className="font-semibold text-app-text">
                                          {fmtVal(row.change.field, row.change.to)}
                                        </span>
                                      </div>
                                    </td>
                                    <td className="whitespace-nowrap px-3 py-2">
                                      {mapsUrl ? (
                                        <a
                                          href={mapsUrl}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="inline-flex items-center gap-1 font-medium text-app-accent hover:underline"
                                          title="Open in Google Maps"
                                        >
                                          <MapPin className="h-3.5 w-3.5 shrink-0" />
                                          {formatCoords(row.latitude, row.longitude)}
                                        </a>
                                      ) : (
                                        <span className="text-app-muted">—</span>
                                      )}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Users Tab */}
      {activeTab === 'users' && (
        <section className="card overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-app-border p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div className="relative flex-1 max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-app-muted" />
              <input
                type="text"
                placeholder="Search by name or department..."
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                className="input-field pl-9"
              />
            </div>

            <button
              type="button"
              onClick={() => setUserModal({ open: true, mode: 'create', user: null })}
              className="btn-primary px-3.5 py-2 text-xs sm:text-sm"
            >
              <UserPlus className="h-4 w-4" />
              Create User
            </button>
          </div>

          {loadingUsers ? (
            <div className="px-5 py-10 text-center text-sm text-app-muted">Loading users...</div>
          ) : filteredUsers.length === 0 ? (
            <div className="px-5 py-10 text-center text-sm text-app-muted">
              No matching users found.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-app-border bg-app-bg text-xs font-medium text-app-muted">
                  <tr>
                    <th className="px-5 py-3">Name</th>
                    <th className="px-4 py-3">Role / Dept</th>
                    <th className="px-4 py-3">Access</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-app-border">
                  {filteredUsers.map((u) => {
                    const isSelf = u.userId === currentAdmin.userId;
                    return (
                      <tr key={u.userId} className="hover:bg-app-bg/50">
                        <td className="whitespace-nowrap px-5 py-3 font-medium text-app-text">
                          {u.name}
                          {isSelf && (
                            <span className="ml-2 text-xs font-normal text-app-muted">(You)</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-app-muted">
                          {u.department}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <span
                            className={`inline-flex rounded border px-2 py-0.5 text-xs font-medium capitalize ${
                              u.role === 'admin'
                                ? 'border-blue-200 bg-blue-50 text-blue-700'
                                : 'border-gray-200 bg-gray-100 text-gray-700'
                            }`}
                          >
                            {u.role}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <span
                            className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                              u.isActive
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                : 'border-red-200 bg-red-50 text-red-700'
                            }`}
                          >
                            {u.isActive ? 'Active' : 'Inactive'}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-5 py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setUserModal({ open: true, mode: 'edit', user: u })}
                              className="rounded-md p-1.5 text-app-muted hover:bg-gray-100 hover:text-app-text"
                              aria-label={`Edit ${u.name}`}
                              title="Edit / Reset Password"
                            >
                              <Edit2 className="h-4 w-4" />
                            </button>
                            {!isSelf && (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setConfirmAction({ type: 'toggle_user', user: u })
                                  }
                                  className="rounded-md p-1.5 text-app-muted hover:bg-gray-100 hover:text-app-text"
                                  aria-label={
                                    u.isActive ? `Deactivate ${u.name}` : `Activate ${u.name}`
                                  }
                                  title={u.isActive ? 'Deactivate' : 'Reactivate'}
                                >
                                  {u.isActive ? (
                                    <UserX className="h-4 w-4" />
                                  ) : (
                                    <UserCheck className="h-4 w-4" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setConfirmAction({ type: 'delete_user', user: u })
                                  }
                                  className="rounded-md p-1.5 text-app-muted hover:bg-red-50 hover:text-red-600"
                                  aria-label={`Delete ${u.name}`}
                                  title="Delete User"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Modals */}
      <AttendanceModal
        open={attModal.open}
        mode={attModal.mode}
        record={attModal.record}
        users={users}
        defaultDate={today}
        onClose={() => setAttModal((prev) => ({ ...prev, open: false }))}
        onSaved={(saved) => {
          setAttModal((prev) => ({ ...prev, open: false }));
          setFeedback({
            type: 'success',
            message: `Saved attendance entry for ${saved.name} (${formatDisplayDate(saved.date)}).`,
          });
          void loadRecords();
          void loadSummary();
        }}
      />

      <HistoryModal
        open={historyRecord !== null}
        record={historyRecord}
        timezone={timezone}
        onClose={() => setHistoryRecord(null)}
      />

      <UserModal
        open={userModal.open}
        mode={userModal.mode}
        user={userModal.user}
        currentAdminId={currentAdmin.userId}
        onClose={() => setUserModal((prev) => ({ ...prev, open: false }))}
        onSaved={(saved, mode) => {
          setUserModal((prev) => ({ ...prev, open: false }));
          if (mode === 'create') {
            setUsers((prev) =>
              [...prev, saved].sort((a, b) => a.name.localeCompare(b.name))
            );
            setFeedback({
              type: 'success',
              message: `Created user ${saved.name}. They can sign in with their name and password.`,
            });
          } else {
            setUsers((prev) => prev.map((u) => (u.userId === saved.userId ? saved : u)));
            setFeedback({
              type: 'success',
              message: `Updated ${saved.name}.`,
            });
          }
          void loadSummary();
        }}
      />

      <ConfirmModal
        open={confirmAction !== null && confirmModalCopy !== null}
        title={confirmModalCopy?.title ?? ''}
        description={confirmModalCopy?.description ?? ''}
        confirmLabel={confirmModalCopy?.confirmLabel}
        variant={confirmModalCopy?.variant}
        loading={confirmLoading}
        onConfirm={() => void executeConfirmAction()}
        onCancel={() => {
          if (!confirmLoading) setConfirmAction(null);
        }}
      />
    </main>
  );
}
