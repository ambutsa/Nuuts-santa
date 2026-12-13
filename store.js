// Tiny JSON-file database. Good for a handful of groups.
import fs from 'node:fs';
import path from 'node:path';

const FILE = process.env.DATA_FILE || path.join(process.cwd(), 'data', 'santa.json');
fs.mkdirSync(path.dirname(FILE), { recursive: true });

let db = { groups: {} };
try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { /* first run */ }

export function save() {
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, FILE);
}

export const groups = () => db.groups;

export function findByAdmin(token) {
  return Object.values(db.groups).find(g => g.adminToken === token) || null;
}

export function findMember(token) {
  for (const g of Object.values(db.groups)) {
    const m = g.members.find(m => m.token === token);
    if (m) return { group: g, member: m };
  }
  return null;
}
