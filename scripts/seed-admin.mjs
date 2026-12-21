import { randomBytes, scryptSync } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { MongoClient } from 'mongodb';

function loadEnvLocal() {
  const envPath = resolve(process.cwd(), '.env.local');
  if (!existsSync(envPath)) return;
  const content = readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    const val = line.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

function seedLocalStore({ adminName, adminDept, adminPassword }) {
  const dbPath = resolve(process.cwd(), 'data', 'local-db.json');
  let db = { counter: 0, users: [], sessions: [], attendance: [] };
  if (existsSync(dbPath)) {
    try {
      db = JSON.parse(readFileSync(dbPath, 'utf8'));
    } catch {
      db = { counter: 0, users: [], sessions: [], attendance: [] };
    }
  }

  const existingAdmin = db.users.find((u) => u.role === 'admin');
  if (existingAdmin) {
    console.log(
      `An admin account already exists in local store (${existingAdmin.userId} - ${existingAdmin.name}). No changes made.`
    );
    return;
  }

  db.counter = (db.counter || 0) + 1;
  const userId = `USR-${String(db.counter).padStart(2, '0')}`;
  const now = new Date().toISOString();

  db.users.push({
    userId,
    name: adminName,
    role: 'admin',
    department: adminDept,
    passwordHash: hashPassword(adminPassword),
    isActive: true,
    createdAt: now,
    updatedAt: now,
  });

  const dir = dirname(dbPath);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  writeFileSync(dbPath, JSON.stringify(db, null, 2), 'utf8');

  console.log('Initial admin account created in local store.');
  console.log(`  User ID:    ${userId}`);
  console.log(`  Name:       ${adminName}`);
  console.log(`  Department: ${adminDept}`);
  console.log(`  Role:       admin`);
}

async function main() {
  loadEnvLocal();

  const uri = process.env.MONGODB_URI?.trim();
  const dbName = process.env.MONGODB_DB_NAME?.trim() || 'sap_attendance';
  const adminName = process.env.INITIAL_ADMIN_NAME?.trim() || 'System Admin';
  const adminDept = process.env.INITIAL_ADMIN_DEPARTMENT?.trim() || 'Administration';
  const adminPassword = process.env.INITIAL_ADMIN_PASSWORD;

  if (!adminPassword || adminPassword.length < 8) {
    console.error(
      'Error: INITIAL_ADMIN_PASSWORD must be set (minimum 8 characters) to bootstrap the first admin.'
    );
    process.exit(1);
  }

  if (!uri) {
    if (process.env.NETLIFY === 'true') {
      console.error('Error: MONGODB_URI must be set in Netlify environments.');
      process.exit(1);
    }
    seedLocalStore({ adminName, adminDept, adminPassword });
    return;
  }

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10000 });
  try {
    await client.connect();
    const db = client.db(dbName);
    const users = db.collection('users');
    const counters = db.collection('counters');

    const existingAdmin = await users.findOne({ role: 'admin' });
    if (existingAdmin) {
      console.log(
        `An admin account already exists (${existingAdmin.userId} - ${existingAdmin.name}). No changes made.`
      );
      return;
    }

    await users.createIndex({ userId: 1 }, { unique: true });

    const counterResult = await counters.findOneAndUpdate(
      { _id: 'userId' },
      { $inc: { seq: 1 } },
      { upsert: true, returnDocument: 'after' }
    );
    const seq = counterResult?.seq ?? 1;
    const userId = `USR-${String(seq).padStart(2, '0')}`;
    const now = new Date();

    await users.insertOne({
      userId,
      name: adminName,
      role: 'admin',
      department: adminDept,
      passwordHash: hashPassword(adminPassword),
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });

    console.log('Initial admin account created successfully.');
    console.log(`  User ID:    ${userId}`);
    console.log(`  Name:       ${adminName}`);
    console.log(`  Department: ${adminDept}`);
    console.log(`  Role:       admin`);
    console.log('Remove INITIAL_ADMIN_PASSWORD from your environment after login.');
  } finally {
    await client.close();
  }
}

main().catch((err) => {
  console.error('Failed to seed admin:', err instanceof Error ? err.message : err);
  process.exit(1);
});
