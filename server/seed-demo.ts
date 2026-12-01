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
const joinedAt = addDays(todayKey, -21);
const demoPassHash = hashPassword('barclub123');

const people = [
  {
    id: 'roger',
    username: 'roger',
    displayName: 'Roger',
    role: 'Data Eng',
    color: '#1D5CE0',
    forceAdmin: true,
    baselines: { pull_ups: 5, dead_hang: 60, push_ups: 10 },
  },
  {
    id: 'maya',
    username: 'maya',
    displayName: 'Maya',
    role: 'Design',
    color: '#D94B1F',
    forceAdmin: false,
    baselines: { pull_ups: 3, dead_hang: 45, push_ups: 8 },
  },
  {
    id: 'liam',
    username: 'liam',
    displayName: 'Liam',
    role: 'Backend',
    color: '#147D55',
    forceAdmin: false,
    baselines: { pull_ups: 7, dead_hang: 60, push_ups: 15 },
  },
  {
    id: 'clara',
    username: 'clara',
    displayName: 'Clara',
    role: 'Product',
    color: '#7C3AED',
    forceAdmin: false,
    baselines: { pull_ups: 2, dead_hang: 30, push_ups: 6 },
  },
];

const createdUsers = people.map((p) =>
  db.createUser({ ...p, passwordHash: demoPassHash, joinedAt }),
);

const allDone = { pull_ups: true, dead_hang: true, push_ups: true };
const none = {};

const pastWorkdays: string[] = [];
for (let offset = 21; offset >= 1; offset--) {
  const key = addDays(todayKey, -offset);
  if (!isWeekend(key)) pastWorkdays.push(key);
}

const byId = new Map(createdUsers.map((u) => [u.id, u]));

pastWorkdays.forEach((key, idx) => {
  const fromEnd = pastWorkdays.length - idx;
  if (fromEnd <= 8 || idx % 4 !== 0) {
    db.replaceUserDayLog(byId.get('maya')!, key, { am: allDone, pm: allDone, night: allDone });
  }
  if (fromEnd <= 6 || idx % 5 !== 1) {
    db.replaceUserDayLog(byId.get('roger')!, key, { am: allDone, pm: allDone, night: allDone });
  }
  if (fromEnd <= 4 || idx % 3 !== 0) {
    db.replaceUserDayLog(byId.get('liam')!, key, { am: allDone, pm: allDone, night: allDone });
  }
  if (fromEnd <= 3 || idx % 2 === 0) {
    db.replaceUserDayLog(byId.get('clara')!, key, { am: allDone, pm: allDone, night: none });
  }
});

db.replaceUserDayLog(byId.get('roger')!, todayKey, { am: allDone, pm: allDone, night: none });
db.replaceUserDayLog(byId.get('maya')!, todayKey, { am: allDone, pm: allDone, night: allDone });
db.replaceUserDayLog(byId.get('liam')!, todayKey, { am: allDone, pm: { pull_ups: true }, night: none });
db.replaceUserDayLog(byId.get('clara')!, todayKey, { am: allDone, pm: none, night: none });

console.log(`[seed-demo] Seeded 4 demo users with custom baselines & AM/PM/Night logs into ${DB_PATH}`);
db.close();
