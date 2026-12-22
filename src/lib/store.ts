import { ObjectId, type Filter } from 'mongodb';
import { USER_ID_PATTERN, type AttendanceStatus, type UserRole } from './constants';
import { isLocalStoreActive } from './env';
import {
  localStore,
  type AttendanceQuery,
  type StoredAttendance,
  type StoredPushSubscription,
  type StoredSession,
  type StoredUser,
} from './local-store';
import {
  getCollections,
  getDb,
  getNextUserId,
  type AttendanceDoc,
  type UserDoc,
} from './mongodb';
import { escapeRegex } from './security';

export type {
  AttendanceQuery,
  StoredAttendance,
  StoredPushSubscription,
  StoredSession,
  StoredUser,
};

function fromMongoUser(doc: UserDoc): StoredUser {
  return {
    userId: doc.userId,
    name: doc.name,
    role: doc.role,
    department: doc.department,
    passwordHash: doc.passwordHash,
    isActive: doc.isActive,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function fromMongoAttendance(doc: AttendanceDoc): StoredAttendance {
  return {
    id: doc._id ? doc._id.toHexString() : '',
    userId: doc.userId,
    name: doc.name,
    roleDepartment: doc.roleDepartment,
    date: doc.date,
    checkIn: doc.checkIn ?? null,
    checkOut: doc.checkOut ?? null,
    totalHours: typeof doc.totalHours === 'number' ? doc.totalHours : null,
    status: doc.status,
    location: doc.location,
    areaNote: doc.areaNote ?? '',
    latitude:
      typeof doc.latitude === 'number' && Number.isFinite(doc.latitude)
        ? doc.latitude
        : null,
    longitude:
      typeof doc.longitude === 'number' && Number.isFinite(doc.longitude)
        ? doc.longitude
        : null,
    checkOutLatitude:
      typeof doc.checkOutLatitude === 'number' && Number.isFinite(doc.checkOutLatitude)
        ? doc.checkOutLatitude
        : null,
    checkOutLongitude:
      typeof doc.checkOutLongitude === 'number' && Number.isFinite(doc.checkOutLongitude)
        ? doc.checkOutLongitude
        : null,
    notes: doc.notes ?? '',
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    updatedBy: doc.updatedBy,
    history: Array.isArray(doc.history) ? doc.history : [],
  };
}

export async function pingDatabase(): Promise<{ mode: 'mongodb' | 'local' }> {
  if (isLocalStoreActive()) {
    localStore.ping();
    return { mode: 'local' };
  }
  const db = await getDb();
  await db.command({ ping: 1 });
  return { mode: 'mongodb' };
}

export async function findUserById(userId: string): Promise<StoredUser | null> {
  if (isLocalStoreActive()) return localStore.findUserById(userId);
  const { users } = await getCollections();
  const doc = await users.findOne({ userId });
  return doc ? fromMongoUser(doc) : null;
}

export async function findUserForLogin(
  identifier: string
): Promise<
  | { status: 'found'; user: StoredUser }
  | { status: 'ambiguous' }
  | { status: 'not_found' }
> {
  const trimmed = identifier.trim();
  if (!trimmed) return { status: 'not_found' };

  if (USER_ID_PATTERN.test(trimmed.toUpperCase())) {
    const user = await findUserById(trimmed.toUpperCase());
    return user ? { status: 'found', user } : { status: 'not_found' };
  }

  if (isLocalStoreActive()) {
    const matches = localStore.findUsersByName(trimmed);
    if (matches.length === 1) return { status: 'found', user: matches[0]! };
    if (matches.length > 1) return { status: 'ambiguous' };
    return { status: 'not_found' };
  }

  const { users } = await getCollections();
  const nameRegex = new RegExp(`^${escapeRegex(trimmed)}$`, 'i');
  const docs = await users.find({ name: nameRegex }).limit(2).toArray();
  if (docs.length === 1) return { status: 'found', user: fromMongoUser(docs[0]!) };
  if (docs.length > 1) return { status: 'ambiguous' };
  return { status: 'not_found' };
}

export async function findActiveUserById(userId: string): Promise<StoredUser | null> {
  if (isLocalStoreActive()) return localStore.findActiveUserById(userId);
  const { users } = await getCollections();
  const doc = await users.findOne({ userId, isActive: true });
  return doc ? fromMongoUser(doc) : null;
}

export async function listAllUsers(): Promise<StoredUser[]> {
  if (isLocalStoreActive()) return localStore.listUsers();
  const { users } = await getCollections();
  const docs = await users
    .find({}, { projection: { passwordHash: 0 } })
    .sort({ userId: 1 })
    .toArray();
  return docs.map((d) =>
    fromMongoUser({ ...d, passwordHash: '' } as UserDoc)
  );
}

export async function listActiveUsersSummary(): Promise<
  Array<{ userId: string; name: string; department: string }>
> {
  if (isLocalStoreActive()) return localStore.listActiveUsersSummary();
  const { users } = await getCollections();
  const docs = await users
    .find({ isActive: true }, { projection: { userId: 1, name: 1, department: 1 } })
    .sort({ userId: 1 })
    .toArray();
  return docs.map((u) => ({
    userId: u.userId,
    name: u.name,
    department: u.department,
  }));
}

export async function createUserRecord(input: {
  name: string;
  role: UserRole;
  department: string;
  passwordHash: string;
}): Promise<StoredUser> {
  if (isLocalStoreActive()) return localStore.createUser(input);
  const { users } = await getCollections();
  const userId = await getNextUserId();
  const now = new Date();
  const doc: UserDoc = {
    userId,
    name: input.name,
    role: input.role,
    department: input.department,
    passwordHash: input.passwordHash,
    isActive: true,
    createdAt: now,
    updatedAt: now,
  };
  await users.insertOne(doc);
  return fromMongoUser(doc);
}

export async function updateUserRecord(
  userId: string,
  updates: Partial<Pick<StoredUser, 'name' | 'department' | 'role' | 'isActive' | 'passwordHash' | 'updatedAt'>>
): Promise<StoredUser | null> {
  if (isLocalStoreActive()) return localStore.updateUser(userId, updates);
  const { users } = await getCollections();
  const existing = await users.findOne({ userId });
  if (!existing) return null;
  await users.updateOne({ userId }, { $set: updates });
  return fromMongoUser({ ...existing, ...updates });
}

export async function deleteUserRecord(userId: string): Promise<boolean> {
  if (isLocalStoreActive()) return localStore.deleteUser(userId);
  const { users } = await getCollections();
  const result = await users.deleteOne({ userId });
  return result.deletedCount > 0;
}

export async function insertSessionRecord(session: StoredSession): Promise<void> {
  if (isLocalStoreActive()) {
    localStore.insertSession(session);
    return;
  }
  const { sessions } = await getCollections();
  await sessions.insertOne(session);
}

export async function findSessionRecord(tokenHash: string): Promise<StoredSession | null> {
  if (isLocalStoreActive()) return localStore.findSessionByTokenHash(tokenHash);
  const { sessions } = await getCollections();
  const doc = await sessions.findOne({ tokenHash });
  if (!doc) return null;
  return {
    tokenHash: doc.tokenHash,
    userId: doc.userId,
    createdAt: doc.createdAt,
    expiresAt: doc.expiresAt,
  };
}

export async function deleteSessionRecord(tokenHash: string): Promise<void> {
  if (isLocalStoreActive()) {
    localStore.deleteSessionByTokenHash(tokenHash);
    return;
  }
  const { sessions } = await getCollections();
  await sessions.deleteOne({ tokenHash });
}

export async function deleteSessionsForUser(userId: string): Promise<void> {
  if (isLocalStoreActive()) {
    localStore.deleteSessionsByUserId(userId);
    return;
  }
  const { sessions } = await getCollections();
  await sessions.deleteMany({ userId });
}

export async function listAttendanceRecords(
  query: AttendanceQuery
): Promise<StoredAttendance[]> {
  if (isLocalStoreActive()) return localStore.listAttendance(query);

  const filter: Filter<AttendanceDoc> = {};
  if (query.date) {
    filter.date = query.date;
  } else if (query.startDate && query.endDate) {
    filter.date = { $gte: query.startDate, $lte: query.endDate };
  }
  if (query.userId) filter.userId = query.userId;
  if (query.status) filter.status = query.status;
  if (query.location) filter.location = query.location;
  if (query.q) {
    const safeRegex = new RegExp(escapeRegex(query.q), 'i');
    filter.$or = [
      { userId: safeRegex },
      { name: safeRegex },
      { roleDepartment: safeRegex },
      { areaNote: safeRegex },
    ];
  }

  const { attendance } = await getCollections();
  const docs = await attendance
    .find(filter)
    .sort({ date: -1, userId: 1 })
    .limit(query.limit ?? 1000)
    .toArray();
  return docs.map(fromMongoAttendance);
}

export async function listAttendanceByDateSummary(
  date: string
): Promise<Array<{ userId: string; status: AttendanceStatus }>> {
  if (isLocalStoreActive()) return localStore.listAttendanceByDate(date);
  const { attendance } = await getCollections();
  const docs = await attendance
    .find({ date }, { projection: { userId: 1, status: 1 } })
    .toArray();
  return docs.map((d) => ({ userId: d.userId, status: d.status }));
}

export async function findAttendanceRecordById(
  id: string
): Promise<StoredAttendance | null> {
  if (isLocalStoreActive()) return localStore.findAttendanceById(id);
  const { attendance } = await getCollections();
  const doc = await attendance.findOne({ _id: new ObjectId(id) });
  return doc ? fromMongoAttendance(doc) : null;
}

export async function findAttendanceByUserDate(
  userId: string,
  date: string
): Promise<StoredAttendance | null> {
  if (isLocalStoreActive()) return localStore.findAttendanceByUserAndDate(userId, date);
  const { attendance } = await getCollections();
  const doc = await attendance.findOne({ userId, date });
  return doc ? fromMongoAttendance(doc) : null;
}

export async function createAttendanceRecord(
  input: Omit<StoredAttendance, 'id'>
): Promise<StoredAttendance> {
  if (isLocalStoreActive()) return localStore.createAttendance(input);
  const { attendance } = await getCollections();
  const doc: AttendanceDoc = { ...input };
  const res = await attendance.insertOne(doc);
  doc._id = res.insertedId;
  return fromMongoAttendance(doc);
}

export async function updateAttendanceRecord(
  id: string,
  updates: Partial<Omit<StoredAttendance, 'id' | 'userId' | 'date' | 'createdAt'>>
): Promise<StoredAttendance | null> {
  if (isLocalStoreActive()) return localStore.updateAttendanceById(id, updates);
  const { attendance } = await getCollections();
  const objectId = new ObjectId(id);
  const existing = await attendance.findOne({ _id: objectId });
  if (!existing) return null;
  await attendance.updateOne({ _id: objectId }, { $set: updates });
  return fromMongoAttendance({ ...existing, ...updates });
}

export async function deleteAttendanceRecord(id: string): Promise<boolean> {
  if (isLocalStoreActive()) return localStore.deleteAttendanceById(id);
  const { attendance } = await getCollections();
  const res = await attendance.deleteOne({ _id: new ObjectId(id) });
  return res.deletedCount > 0;
}

export async function savePushSubscription(input: {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  userId: string;
}): Promise<StoredPushSubscription> {
  if (isLocalStoreActive()) return localStore.upsertPushSubscription(input);
  const { pushSubscriptions } = await getCollections();
  const now = new Date();
  await pushSubscriptions.updateOne(
    { endpoint: input.endpoint },
    {
      $set: {
        keys: input.keys,
        userId: input.userId,
        updatedAt: now,
      },
      $setOnInsert: {
        endpoint: input.endpoint,
        createdAt: now,
      },
    },
    { upsert: true }
  );
  return {
    endpoint: input.endpoint,
    keys: input.keys,
    userId: input.userId,
    createdAt: now,
    updatedAt: now,
  };
}

export async function removePushSubscription(
  endpoint: string,
  userId?: string
): Promise<boolean> {
  if (isLocalStoreActive()) {
    return localStore.deletePushSubscriptionByEndpoint(endpoint, userId);
  }
  const { pushSubscriptions } = await getCollections();
  const filter = userId ? { endpoint, userId } : { endpoint };
  const res = await pushSubscriptions.deleteOne(filter);
  return res.deletedCount > 0;
}

export async function listAllPushSubscriptions(): Promise<StoredPushSubscription[]> {
  if (isLocalStoreActive()) return localStore.listPushSubscriptions();
  const { pushSubscriptions } = await getCollections();
  const docs = await pushSubscriptions.find({}).toArray();
  return docs.map((d) => ({
    endpoint: d.endpoint,
    keys: d.keys,
    userId: d.userId,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
  }));
}
