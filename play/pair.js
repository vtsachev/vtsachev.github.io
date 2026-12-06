// Private pair mode: two fixed people who play each other over weeks, from their own short links.
// The link says who you are (?pair=<id>&me=<0|1>); the pair file says the room, both names and each
// person's identity key, so a person is the same player on every device they use.
import { importUserIdentity } from 'https://cdn.jsdelivr.net/npm/trystero@0.27.0/+esm';

const PAIR_ID_RE = /^[a-z0-9-]{1,24}$/;

export async function loadPair() {
  const params = new URLSearchParams(location.search);
  const id = params.get('pair');
  const me = Number(params.get('me'));
  if (!id || !PAIR_ID_RE.test(id) || (me !== 0 && me !== 1)) return null;

  let file;
  try {
    const res = await fetch(`./pairs/${id}.json`, { cache: 'no-cache' });
    if (!res.ok) throw new Error(String(res.status));
    file = await res.json();
  } catch {
    return { error: 'This game link is not set up.' };
  }

  const cfg = file;
  if (
    typeof cfg.room !== 'string' || typeof cfg.password !== 'string' ||
    !Array.isArray(cfg.names) || cfg.names.length !== 2 ||
    !Array.isArray(cfg.userIds) || cfg.userIds.length !== 2 ||
    !Array.isArray(cfg.keys) || typeof cfg.keys[me] !== 'string'
  ) {
    return { error: 'This game link is not set up.' };
  }

  const identity = await importUserIdentity(cfg.keys[me]);
  if (identity.userId !== cfg.userIds[me]) return { error: 'This game link is not set up.' };

  return {
    id,
    me,
    other: 1 - me,
    room: cfg.room,
    password: cfg.password,
    names: cfg.names.map(n => String(n).slice(0, 14)),
    userIds: cfg.userIds,
    photos: Array.isArray(cfg.photos) ? cfg.photos : [null, null],
    identity
  };
}

// "today", "yesterday", "3 days ago", "2 weeks ago"
export function agoText(ms) {
  if (!ms) return '';
  const days = Math.floor((startOfDay(Date.now()) - startOfDay(ms)) / 86400000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 14) return `${days} days ago`;
  return `${Math.floor(days / 7)} weeks ago`;
}

function startOfDay(ms) {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

// Backup code: the whole game and score in one copyable line.
export function encodeBackup(m) {
  const json = JSON.stringify(m);
  const b64 = btoa(String.fromCharCode(...new TextEncoder().encode(json)));
  return 'GAME1.' + b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeBackup(code) {
  const raw = String(code || '').trim();
  if (!raw.startsWith('GAME1.')) return null;
  try {
    const b64 = raw.slice(6).replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
    const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}
