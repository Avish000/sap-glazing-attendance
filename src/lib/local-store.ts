import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { AttendanceLocation, AttendanceStatus, UserRole } from './constants';
import type { AttendanceHistoryEntry } from './types';

export interface StoredUser {
  userId: string;
  name: string;
  role: UserRole;
  department: string;
  passwordHash: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface StoredSession {
  tokenHash: string;
  userId: string;
  expiresAt: Date;
  createdAt: Date;
}

export interface StoredPushSubscription {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  userId: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface StoredAttendance {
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
  latitude?: number | null;
  longitude?: number | null;
  checkOutLatitude?: number | null;
  checkOutLongitude?: number | null;
  notes: string;
  createdAt: Date;
  updatedAt: Date;
  updatedBy: string;
  history: AttendanceHistoryEntry[];
}

export interface AttendanceQuery {
  startDate?: string;
  endDate?: string;
  date?: string;
  userId?: string;
  status?: AttendanceStatus;
  location?: AttendanceLocation;
  q?: string;
  limit?: number;
}

interface RawLocalDb {
  counter: number;
  users: Array<Omit<StoredUser, 'createdAt' | 'updatedAt'> & { createdAt: string; updatedAt: string }>;
  sessions: Array<{ tokenHash: string; userId: string; expiresAt: string; createdAt: string }>;
  attendance: Array<
    Omit<StoredAttendance, 'createdAt' | 'updatedAt'> & { createdAt: string; updatedAt: string }
  >;
  pushSubscriptions?: Array<
    Omit<StoredPushSubscription, 'createdAt' | 'updatedAt'> & {
      createdAt: string;
      updatedAt: string;
    }
  >;
}

const DB_FILE = resolve(process.cwd(), 'data', 'local-db.json');

function createEmptyDb(): RawLocalDb {
  return {
    counter: 0,
    users: [],
    sessions: [],
    attendance: [],
    pushSubscriptions: [],
  };
}

function readDb(): RawLocalDb {
  if (!existsSync(DB_FILE)) {
    return createEmptyDb();
  }
  try {
    const raw = readFileSync(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<RawLocalDb>;
    return {
      counter: typeof parsed.counter === 'number' ? parsed.counter : 0,
      users: Array.isArray(parsed.users) ? parsed.users : [],
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      attendance: Array.isArray(parsed.attendance) ? parsed.attendance : [],
      pushSubscriptions: Array.isArray(parsed.pushSubscriptions)
        ? parsed.pushSubscriptions
        : [],
    };
  } catch {
    return createEmptyDb();
  }
}

function writeDb(db: RawLocalDb): void {
  const dir = dirname(DB_FILE);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  // Prune expired sessions opportunistically on write
  const nowMs = Date.now();
  db.sessions = db.sessions.filter((s) => new Date(s.expiresAt).getTime() > nowMs);

  const tmpPath = `${DB_FILE}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf8');
  renameSync(tmpPath, DB_FILE);
}

function deserializeUser(raw: RawLocalDb['users'][number]): StoredUser {
  return {
    ...raw,
    createdAt: new Date(raw.createdAt),
    updatedAt: new Date(raw.updatedAt),
  };
}

function deserializeAttendance(raw: RawLocalDb['attendance'][number]): StoredAttendance {
  return {
    ...raw,
    latitude: typeof raw.latitude === 'number' && Number.isFinite(raw.latitude) ? raw.latitude : null,
    longitude: typeof raw.longitude === 'number' && Number.isFinite(raw.longitude) ? raw.longitude : null,
    checkOutLatitude:
      typeof raw.checkOutLatitude === 'number' && Number.isFinite(raw.checkOutLatitude)
        ? raw.checkOutLatitude
        : null,
    checkOutLongitude:
      typeof raw.checkOutLongitude === 'number' && Number.isFinite(raw.checkOutLongitude)
        ? raw.checkOutLongitude
        : null,
    history: Array.isArray(raw.history) ? raw.history : [],
    createdAt: new Date(raw.createdAt),
    updatedAt: new Date(raw.updatedAt),
  };
}

function makeDuplicateError(): Error & { code: number } {
  const err = new Error('Duplicate key error') as Error & { code: number };
  err.code = 11000;
  return err;
}

export const localStore = {
  ping(): boolean {
    const db = readDb();
    if (!existsSync(DB_FILE)) {
      writeDb(db);
    }
    return true;
  },

  findUserById(userId: string): StoredUser | null {
    const db = readDb();
    const found = db.users.find((u) => u.userId === userId);
    return found ? deserializeUser(found) : null;
  },

  findUsersByName(name: string): StoredUser[] {
    const target = name.trim().toLowerCase();
    const db = readDb();
    return db.users
      .filter((u) => u.name.trim().toLowerCase() === target)
      .map(deserializeUser);
  },

  findActiveUserById(userId: string): StoredUser | null {
    const user = this.findUserById(userId);
    return user && user.isActive ? user : null;
  },

  listUsers(): StoredUser[] {
    const db = readDb();
    return db.users
      .map(deserializeUser)
      .sort((a, b) => a.userId.localeCompare(b.userId));
  },

  listActiveUsersSummary(): Array<{ userId: string; name: string; department: string }> {
    return this.listUsers()
      .filter((u) => u.isActive)
      .map((u) => ({ userId: u.userId, name: u.name, department: u.department }));
  },

  createUser(input: {
    name: string;
    role: UserRole;
    department: string;
    passwordHash: string;
  }): StoredUser {
    const db = readDb();
    db.counter += 1;
    const userId = `USR-${String(db.counter).padStart(2, '0')}`;
    const now = new Date();
    const raw = {
      userId,
      name: input.name,
      role: input.role,
      department: input.department,
      passwordHash: input.passwordHash,
      isActive: true,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };
    db.users.push(raw);
    writeDb(db);
    return deserializeUser(raw);
  },

  updateUser(
    userId: string,
    updates: Partial<Pick<StoredUser, 'name' | 'department' | 'role' | 'isActive' | 'passwordHash' | 'updatedAt'>>
  ): StoredUser | null {
    const db = readDb();
    const idx = db.users.findIndex((u) => u.userId === userId);
    if (idx === -1) return null;
    const current = db.users[idx]!;
    const next = {
      ...current,
      ...(updates.name !== undefined ? { name: updates.name } : {}),
      ...(updates.department !== undefined ? { department: updates.department } : {}),
      ...(updates.role !== undefined ? { role: updates.role } : {}),
      ...(updates.isActive !== undefined ? { isActive: updates.isActive } : {}),
      ...(updates.passwordHash !== undefined ? { passwordHash: updates.passwordHash } : {}),
      updatedAt: (updates.updatedAt ?? new Date()).toISOString(),
    };
    db.users[idx] = next;
    writeDb(db);
    return deserializeUser(next);
  },

  deleteUser(userId: string): boolean {
    const db = readDb();
    const before = db.users.length;
    db.users = db.users.filter((u) => u.userId !== userId);
    if (db.users.length === before) return false;
    writeDb(db);
    return true;
  },

  insertSession(session: StoredSession): void {
    const db = readDb();
    db.sessions.push({
      tokenHash: session.tokenHash,
      userId: session.userId,
      createdAt: session.createdAt.toISOString(),
      expiresAt: session.expiresAt.toISOString(),
    });
    writeDb(db);
  },

  findSessionByTokenHash(tokenHash: string): StoredSession | null {
    const db = readDb();
    const found = db.sessions.find((s) => s.tokenHash === tokenHash);
    if (!found) return null;
    return {
      tokenHash: found.tokenHash,
      userId: found.userId,
      createdAt: new Date(found.createdAt),
      expiresAt: new Date(found.expiresAt),
    };
  },

  deleteSessionByTokenHash(tokenHash: string): void {
    const db = readDb();
    const before = db.sessions.length;
    db.sessions = db.sessions.filter((s) => s.tokenHash !== tokenHash);
    if (db.sessions.length !== before) {
      writeDb(db);
    }
  },

  deleteSessionsByUserId(userId: string): void {
    const db = readDb();
    const before = db.sessions.length;
    db.sessions = db.sessions.filter((s) => s.userId !== userId);
    if (db.sessions.length !== before) {
      writeDb(db);
    }
  },

  listAttendance(query: AttendanceQuery): StoredAttendance[] {
    const db = readDb();
    const needle = query.q?.toLowerCase();

    const filtered = db.attendance.filter((rec) => {
      if (query.date && rec.date !== query.date) return false;
      if (query.startDate && rec.date < query.startDate) return false;
      if (query.endDate && rec.date > query.endDate) return false;
      if (query.userId && rec.userId !== query.userId) return false;
      if (query.status && rec.status !== query.status) return false;
      if (query.location && rec.location !== query.location) return false;
      if (needle) {
        const hay = `${rec.userId} ${rec.name} ${rec.roleDepartment} ${rec.areaNote}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });

    filtered.sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return a.userId.localeCompare(b.userId);
    });

    const limit = query.limit ?? 1000;
    return filtered.slice(0, limit).map(deserializeAttendance);
  },

  listAttendanceByDate(date: string): Array<{ userId: string; status: AttendanceStatus }> {
    const db = readDb();
    return db.attendance
      .filter((r) => r.date === date)
      .map((r) => ({ userId: r.userId, status: r.status }));
  },

  findAttendanceById(id: string): StoredAttendance | null {
    const db = readDb();
    const found = db.attendance.find((r) => r.id === id);
    return found ? deserializeAttendance(found) : null;
  },

  findAttendanceByUserAndDate(userId: string, date: string): StoredAttendance | null {
    const db = readDb();
    const found = db.attendance.find((r) => r.userId === userId && r.date === date);
    return found ? deserializeAttendance(found) : null;
  },

  createAttendance(input: Omit<StoredAttendance, 'id'>): StoredAttendance {
    const db = readDb();
    const exists = db.attendance.some(
      (r) => r.userId === input.userId && r.date === input.date
    );
    if (exists) {
      throw makeDuplicateError();
    }
    const id = randomBytes(12).toString('hex');
    const raw = {
      ...input,
      id,
      createdAt: input.createdAt.toISOString(),
      updatedAt: input.updatedAt.toISOString(),
    };
    db.attendance.push(raw);
    writeDb(db);
    return deserializeAttendance(raw);
  },

  updateAttendanceById(
    id: string,
    updates: Partial<Omit<StoredAttendance, 'id' | 'userId' | 'date' | 'createdAt'>>
  ): StoredAttendance | null {
    const db = readDb();
    const idx = db.attendance.findIndex((r) => r.id === id);
    if (idx === -1) return null;
    const current = db.attendance[idx]!;
    const next = {
      ...current,
      ...(updates.name !== undefined ? { name: updates.name } : {}),
      ...(updates.roleDepartment !== undefined ? { roleDepartment: updates.roleDepartment } : {}),
      ...(updates.checkIn !== undefined ? { checkIn: updates.checkIn } : {}),
      ...(updates.checkOut !== undefined ? { checkOut: updates.checkOut } : {}),
      ...(updates.totalHours !== undefined ? { totalHours: updates.totalHours } : {}),
      ...(updates.status !== undefined ? { status: updates.status } : {}),
      ...(updates.location !== undefined ? { location: updates.location } : {}),
      ...(updates.areaNote !== undefined ? { areaNote: updates.areaNote } : {}),
      ...(updates.latitude !== undefined ? { latitude: updates.latitude } : {}),
      ...(updates.longitude !== undefined ? { longitude: updates.longitude } : {}),
      ...(updates.checkOutLatitude !== undefined ? { checkOutLatitude: updates.checkOutLatitude } : {}),
      ...(updates.checkOutLongitude !== undefined ? { checkOutLongitude: updates.checkOutLongitude } : {}),
      ...(updates.notes !== undefined ? { notes: updates.notes } : {}),
      ...(updates.updatedBy !== undefined ? { updatedBy: updates.updatedBy } : {}),
      ...(updates.history !== undefined ? { history: updates.history } : {}),
      updatedAt: (updates.updatedAt ?? new Date()).toISOString(),
    };
    db.attendance[idx] = next;
    writeDb(db);
    return deserializeAttendance(next);
  },

  deleteAttendanceById(id: string): boolean {
    const db = readDb();
    const before = db.attendance.length;
    db.attendance = db.attendance.filter((r) => r.id !== id);
    if (db.attendance.length === before) return false;
    writeDb(db);
    return true;
  },

  upsertPushSubscription(input: {
    endpoint: string;
    keys: { p256dh: string; auth: string };
    userId: string;
  }): StoredPushSubscription {
    const db = readDb();
    const list = db.pushSubscriptions ?? [];
    const now = new Date();
    const idx = list.findIndex((s) => s.endpoint === input.endpoint);
    if (idx >= 0) {
      const updated = {
        ...list[idx]!,
        keys: input.keys,
        userId: input.userId,
        updatedAt: now.toISOString(),
      };
      list[idx] = updated;
      db.pushSubscriptions = list;
      writeDb(db);
      return {
        ...updated,
        createdAt: new Date(updated.createdAt),
        updatedAt: now,
      };
    }
    const created = {
      endpoint: input.endpoint,
      keys: input.keys,
      userId: input.userId,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };
    list.push(created);
    db.pushSubscriptions = list;
    writeDb(db);
    return {
      ...created,
      createdAt: now,
      updatedAt: now,
    };
  },

  deletePushSubscriptionByEndpoint(endpoint: string, userId?: string): boolean {
    const db = readDb();
    const list = db.pushSubscriptions ?? [];
    const before = list.length;
    db.pushSubscriptions = list.filter((s) => {
      if (s.endpoint !== endpoint) return true;
      if (userId && s.userId !== userId) return true;
      return false;
    });
    if (db.pushSubscriptions.length === before) return false;
    writeDb(db);
    return true;
  },

  listPushSubscriptions(): StoredPushSubscription[] {
    const db = readDb();
    return (db.pushSubscriptions ?? []).map((s) => ({
      endpoint: s.endpoint,
      keys: s.keys,
      userId: s.userId,
      createdAt: new Date(s.createdAt),
      updatedAt: new Date(s.updatedAt),
    }));
  },
};
