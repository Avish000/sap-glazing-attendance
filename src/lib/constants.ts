export const ATTENDANCE_STATUSES = [
  'Present',
  'Half-Day',
  'WFH',
  'On Leave',
] as const;

export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

export const USER_ALLOWED_STATUSES = ATTENDANCE_STATUSES;

export const ATTENDANCE_LOCATIONS = [
  'Office',
  'Field/Site',
  'Remote',
] as const;

export type AttendanceLocation = (typeof ATTENDANCE_LOCATIONS)[number];

export const USER_ROLES = ['user', 'admin'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const STATUS_BADGE_STYLES: Record<string, string> = {
  Present: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  'Half-Day': 'bg-indigo-50 text-indigo-700 border-indigo-200',
  WFH: 'bg-blue-50 text-blue-700 border-blue-200',
  'On Leave': 'bg-red-50 text-red-700 border-red-200',
  // Legacy styles kept only for displaying older saved records
  Late: 'bg-amber-50 text-amber-700 border-amber-200',
  Absent: 'bg-red-50 text-red-700 border-red-200',
};

export const DEPARTMENT_SUGGESTIONS = [
  'Engineering',
  'Operations',
  'Finance',
  'HR',
  'Sales',
  'Field Ops',
  'Administration',
  'Support',
] as const;

export const SESSION_COOKIE_NAME = 'sap_att_session';
export const USER_ID_PATTERN = /^USR-\d{2,6}$/;
export const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
export const MONTH_PATTERN = /^\d{4}-\d{2}$/;
export const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

// PWA / App release version (bump to v2, v3, ... on future releases)
export const APP_VERSION = 'v1';

// Office geofence for automatic check-in when opening the app
export const OFFICE_LATITUDE = 19.197033;
export const OFFICE_LONGITUDE = 72.949823;
export const OFFICE_GEOFENCE_RADIUS_METERS = 20;
