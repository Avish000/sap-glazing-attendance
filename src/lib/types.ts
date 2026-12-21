import type { AttendanceLocation, AttendanceStatus, UserRole } from './constants';

export interface SafeUser {
  userId: string;
  name: string;
  role: UserRole;
  department: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AttendanceChangeItem {
  field: 'checkIn' | 'checkOut' | 'status' | 'notes';
  from: string | null;
  to: string | null;
}

export interface AttendanceHistoryEntry {
  at: string;
  by: string;
  byName: string;
  byRole: UserRole;
  action: 'created' | 'check_in' | 'check_out' | 'modified';
  reason: string;
  latitude?: number | null;
  longitude?: number | null;
  changes: AttendanceChangeItem[];
}

export interface AttendanceRecordDTO {
  id: string;
  userId: string;
  name: string;
  roleDepartment: string;
  date: string;
  checkIn: string | null;
  checkOut: string | null;
  totalHours: number | null;
  status: AttendanceStatus;
  location: AttendanceLocation;
  areaNote: string;
  latitude: number | null;
  longitude: number | null;
  checkOutLatitude: number | null;
  checkOutLongitude: number | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
  modifiedCount: number;
  history: AttendanceHistoryEntry[];
}

export interface DailySummary {
  date: string;
  timezone: string;
  totalActiveUsers: number;
  markedCount: number;
  notMarkedCount: number;
  counts: Record<AttendanceStatus, number>;
  notMarkedUsers: Array<{
    userId: string;
    name: string;
    department: string;
  }>;
}
