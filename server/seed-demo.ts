import path from 'node:path';
import { hashPassword } from './auth.ts';
import { BarClubDb, getLocalTodayKey } from './db.ts';

const DB_PATH = process.env.BAR_CLUB_DB_PATH ?? path.resolve(process.cwd(), 'data/bar-club.sqlite');
const db = new BarClubDb(DB_PATH);

if (db.countUsers() > 0) {
  console.log(`[seed-demo] Database already has ${db.countUsers()} users; skipping.`);
  db.close();
  process.exit(0);
}

function addDays(dateKey: string, delta: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, m - 1, d + delta, 12, 0, 0, 0);
  return getLocalTodayKey(dt);
}

function isWeekend(dateKey: string): boolean {
  const [y, m, d] = dateKey.split('-').map(Number);
  const day = new Date(y, m - 1, d, 12, 0, 0, 0).getDay();
  return day === 0 || day === 6;
}

const todayKey = getLocalTodayKey();
const joinedAt = addDays(todayKey, -35);
const demoPassHash = hashPassword('barclub123');

const people = [
  { id: 'roger', username: 'roger', displayName: 'Roger', role: 'Data Eng', color: '#1D5CE0', forceAdmin: true },
  { id: 'maya', username: 'maya', displayName: 'Maya', role: 'Design', color: '#D94B1F', forceAdmin: false },
  { id: 'liam', username: 'liam', displayName: 'Liam', role: 'Backend', color: '#147D55', forceAdmin: false },
  { id: 'clara', username: 'clara', displayName: 'Clara', role: 'Product', color: '#7C3AED', forceAdmin: false },
  { id: 'tomas', username: 'tomas', displayName: 'Tomás', role: 'Infra', color: '#B45309', forceAdmin: false },
];

for (const person of people) {
  db.createUser({ ...person, passwordHash: demoPassHash, joinedAt });
}

const full = { pullUps: true, hang: true, pushUps: true };
const empty = { pullUps: false, hang: false, pushUps: false };

const pastWorkdays: string[] = [];
for (let offset = 30; offset >= 1; offset--) {
  const key = addDays(todayKey, -offset);
  if (!isWeekend(key)) pastWorkdays.push(key);
}

pastWorkdays.forEach((key, idx) => {
  const fromEnd = pastWorkdays.length - idx;
  if (fromEnd <= 11 || idx % 4 !== 0) db.upsertDayLog('maya', key, { am: full, pm: full });
  if (fromEnd <= 8 || idx % 5 !== 1) db.upsertDayLog('roger', key, { am: full, pm: full });
  if (fromEnd <= 6 || idx % 3 !== 0) db.upsertDayLog('liam', key, { am: full, pm: full });
  if (fromEnd <= 4 || idx % 2 === 0) db.upsertDayLog('clara', key, { am: full, pm: full });
  if (fromEnd <= 2 || (fromEnd >= 8 && fromEnd <= 14)) db.upsertDayLog('tomas', key, { am: full, pm: full });
});

db.upsertDayLog('roger', todayKey, { am: full, pm: empty });
db.upsertDayLog('maya', todayKey, { am: full, pm: full });
db.upsertDayLog('liam', todayKey, { am: full, pm: { pullUps: true, hang: false, pushUps: false } });
db.upsertDayLog('clara', todayKey, { am: full, pm: empty });

console.log(`[seed-demo] Seeded 5 demo users into ${DB_PATH} (password for all: barclub123, admin: roger)`);
db.close();
