import { Collection, Db, MongoClient, ObjectId } from 'mongodb';
import { getDbName, getMongoUri } from './env';
import type { AttendanceLocation, AttendanceStatus, UserRole } from './constants';
import type { AttendanceHistoryEntry } from './types';

export interface CounterDoc {
  _id: string;
  seq: number;
}

export interface UserDoc {
  _id?: ObjectId;
  userId: string;
  name: string;
  role: UserRole;
  department: string;
  passwordHash: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface SessionDoc {
  _id?: ObjectId;
  tokenHash: string;
  userId: string;
  expiresAt: Date;
  createdAt: Date;
}

export interface PushSubscriptionDoc {
  _id?: ObjectId;
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  userId: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface AttendanceDoc {
  _id?: ObjectId;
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
  history?: AttendanceHistoryEntry[];
}

declare global {
  var __sapAttendanceMongoPromise: Promise<MongoClient> | undefined;
  var __sapAttendanceIndexesReady: Promise<void> | undefined;
}

function getClientPromise(): Promise<MongoClient> {
  if (!global.__sapAttendanceMongoPromise) {
    const client = new MongoClient(getMongoUri(), {
      maxPoolSize: 5,
      minPoolSize: 0,
      serverSelectionTimeoutMS: 8000,
      connectTimeoutMS: 8000,
    });
    global.__sapAttendanceMongoPromise = client.connect().catch((err) => {
      global.__sapAttendanceMongoPromise = undefined;
      throw err;
    });
  }
  return global.__sapAttendanceMongoPromise;
}

export async function getDb(): Promise<Db> {
  const client = await getClientPromise();
  const db = client.db(getDbName());
  await ensureIndexes(db);
  return db;
}

async function ensureIndexes(db: Db): Promise<void> {
  if (!global.__sapAttendanceIndexesReady) {
    global.__sapAttendanceIndexesReady = (async () => {
      await Promise.all([
        db.collection<UserDoc>('users').createIndex({ userId: 1 }, { unique: true }),
        db.collection<UserDoc>('users').createIndex({ isActive: 1, role: 1 }),
        db.collection<SessionDoc>('sessions').createIndex({ tokenHash: 1 }, { unique: true }),
        db.collection<SessionDoc>('sessions').createIndex({ userId: 1 }),
        db
          .collection<SessionDoc>('sessions')
          .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
        db
          .collection<AttendanceDoc>('attendance')
          .createIndex({ userId: 1, date: 1 }, { unique: true }),
        db.collection<AttendanceDoc>('attendance').createIndex({ date: -1 }),
        db.collection<AttendanceDoc>('attendance').createIndex({ status: 1, date: -1 }),
        db
          .collection<PushSubscriptionDoc>('push_subscriptions')
          .createIndex({ endpoint: 1 }, { unique: true }),
        db.collection<PushSubscriptionDoc>('push_subscriptions').createIndex({ userId: 1 }),
      ]);
    })().catch((err) => {
      global.__sapAttendanceIndexesReady = undefined;
      throw err;
    });
  }
  return global.__sapAttendanceIndexesReady;
}

export async function getCollections(): Promise<{
  db: Db;
  users: Collection<UserDoc>;
  sessions: Collection<SessionDoc>;
  attendance: Collection<AttendanceDoc>;
  counters: Collection<CounterDoc>;
  pushSubscriptions: Collection<PushSubscriptionDoc>;
}> {
  const db = await getDb();
  return {
    db,
    users: db.collection<UserDoc>('users'),
    sessions: db.collection<SessionDoc>('sessions'),
    attendance: db.collection<AttendanceDoc>('attendance'),
    counters: db.collection<CounterDoc>('counters'),
    pushSubscriptions: db.collection<PushSubscriptionDoc>('push_subscriptions'),
  };
}

export function formatUserId(seq: number): string {
  return `USR-${String(seq).padStart(2, '0')}`;
}

/**
 * Atomically allocates the next sequential User ID (e.g., USR-01, USR-02, ...).
 * Ensures the counter is always ahead of any existing numeric user ID.
 */
export async function getNextUserId(): Promise<string> {
  const { counters } = await getCollections();
  const result = await counters.findOneAndUpdate(
    { _id: 'userId' },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after' }
  );

  const nextSeq = result?.seq ?? 1;
  return formatUserId(nextSeq);
}
