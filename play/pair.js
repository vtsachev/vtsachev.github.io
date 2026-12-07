// Private pair mode: fixed people who play each other over weeks, from their own short links.
// The link says who you are (?pair=<file>&me=<slot>); the file (locked with each person's phrase)
// says who's in the family, which games they play with whom, and each person's identity key, so a
// person is the same player on every device. Someone with several opponents (a grandchild with two
// grandparents) keeps one link and switches between games with ?vs=<opponent id>.
import { importUserIdentity } from 'https://cdn.jsdelivr.net/npm/trystero@0.27.0/+esm';
import { KDF_ITERATIONS, deriveKey, exportKey, importKey, decryptJson, toB64, fromB64 } from './pair-crypto.js';

const PAIR_ID_RE = /^[a-z0-9-]{1,24}$/;
const NOT_SET_UP = { error: 'This game link is not set up yet.' };

export async function loadPair() {
  const params = new URLSearchParams(location.search);
  const id = params.get('pair');
  const slotIndex = Number(params.get('me'));
  if (!id || !PAIR_ID_RE.test(id) || !Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex > 15) return null;

  let file;
  try {
    const res = await fetch(`./pairs/${id}.json`, { cache: 'no-cache' });
    if (!res.ok) throw new Error(String(res.status));
    file = await res.json();
  } catch {
    return NOT_SET_UP;
  }

  // Locked file: each person's slot opens with their own phrase. Plain file: local testing only.
  let opened;
  if (Array.isArray(file.slots)) {
    const slot = file.slots[slotIndex];
    if (!slot?.salt || !slot.iv || !slot.data) return NOT_SET_UP;
    opened = (await openWithSavedKey(id, slotIndex, slot)) || (await askForPhrase(id, slotIndex, slot, file));
  } else if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
    opened = file;
  } else {
    return NOT_SET_UP;
  }

  const fam = toFamily(opened, slotIndex);
  if (!fam) return NOT_SET_UP;
  const self = fam.people.find(p => p.id === fam.selfId);
  const myGames = fam.games.filter(g => g.players.includes(fam.selfId));
  if (!self || !myGames.length || typeof fam.key !== 'string') return NOT_SET_UP;

  const identity = await importUserIdentity(fam.key);
  if (identity.userId !== self.userId) return NOT_SET_UP;

  // Which game: the one asked for (?vs=), else the last one played on this device, else the first.
  const opponentOf = g => g.players[0] === fam.selfId ? g.players[1] : g.players[0];
  const lastKey = `play:pair:${id}:${slotIndex}:vs`;
  const wanted = params.has('vs') ? Number(params.get('vs')) : Number(localStorage.getItem(lastKey));
  const game = myGames.find(g => opponentOf(g) === wanted) || myGames[0];
  try { localStorage.setItem(lastKey, String(opponentOf(game))); } catch { /* ignore */ }

  const person = pid => fam.people.find(p => p.id === pid);
  const players = game.players.map(person);
  if (players.some(p => !p)) return NOT_SET_UP;
  const me = game.players.indexOf(fam.selfId);

  return {
    id,
    slot: slotIndex,
    selfId: fam.selfId,
    me,
    other: 1 - me,
    room: game.room,
    password: game.password,
    names: players.map(p => p.name),
    userIds: players.map(p => p.userId),
    photos: players.map(p => p.photo),
    identity,
    locked: Array.isArray(file.slots),
    vs: opponentOf(game),
    // Every game this person has, for the opponent switcher.
    games: myGames.map(g => {
      const opp = person(opponentOf(g));
      return { vs: opp.id, name: opp.name, photo: opp.photo, userId: opp.userId, room: g.room };
    }),
    presence: fam.presence,
    self: { id: self.id, name: self.name }
  };
}

// Photos come from the setup page as JPEG data URLs. Accept only plain raster images of sane size
// (no SVG, which can carry script).
const PHOTO_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/;
const cleanPhoto = p => (typeof p === 'string' && p.length <= 300000 && PHOTO_RE.test(p) ? p : null);
const cleanName = n => String(n || '').slice(0, 14);

// Both file versions become one shape: { selfId, people, key, games, presence }.
function toFamily(c, slotIndex) {
  if (!c || typeof c !== 'object') return null;
  if (Array.isArray(c.people) && Array.isArray(c.games)) {
    // family-1: several people and games
    const people = c.people
      .filter(p => p && Number.isInteger(p.id) && typeof p.userId === 'string')
      .map(p => ({ id: p.id, name: cleanName(p.name), userId: p.userId, photo: cleanPhoto(p.photo) }));
    const games = c.games.filter(g =>
      g && typeof g.room === 'string' && typeof g.password === 'string' &&
      Array.isArray(g.players) && g.players.length === 2 && g.players.every(Number.isInteger));
    const selfId = Number.isInteger(c.self) ? c.self : slotIndex;
    const presence = c.presence && typeof c.presence.room === 'string' && typeof c.presence.password === 'string'
      ? { room: c.presence.room, password: c.presence.password } : null;
    return { selfId, people, games, key: c.keys?.[selfId] ?? c.keys?.[String(selfId)], presence };
  }
  // pair-1: two people, one game
  if (typeof c.room !== 'string' || typeof c.password !== 'string' ||
      !Array.isArray(c.names) || c.names.length !== 2 || !Array.isArray(c.userIds) || c.userIds.length !== 2) {
    return null;
  }
  if (slotIndex > 1) return null;
  const photos = Array.isArray(c.photos) ? c.photos : [null, null];
  return {
    selfId: slotIndex,
    people: [0, 1].map(i => ({ id: i, name: cleanName(c.names[i]), userId: c.userIds[i], photo: cleanPhoto(photos[i]) })),
    games: [{ room: c.room, password: c.password, players: [0, 1] }],
    key: Array.isArray(c.keys) ? c.keys[slotIndex] : c.key,
    presence: null
  };
}

// ---- Remembering the unlock on this device ----
// After the phrase is typed once, the derived key (not the phrase) is kept on this device. A new
// file made with the same phrase and salt (e.g. new photos) still opens; a new phrase asks again.
const unlockKey = (id, me) => `play:pair:${id}:${me}`;

async function openWithSavedKey(id, me, slot) {
  try {
    const saved = JSON.parse(localStorage.getItem(unlockKey(id, me)) || 'null');
    if (!saved || saved.salt !== slot.salt) return null;
    return await decryptJson(await importKey(saved.key), slot);
  } catch {
    localStorage.removeItem(unlockKey(id, me));
    return null;
  }
}

export function forgetDevice(id, me) {
  localStorage.removeItem(unlockKey(id, me));
}

function askForPhrase(id, me, slot, file) {
  return new Promise(resolve => {
    const cover = document.createElement('div');
    cover.className = 'pair-lock';
    cover.innerHTML = `
      <form class="pair-lock-card" autocomplete="off">
        <div class="pair-lock-icon" aria-hidden="true">♞</div>
        <h1>Welcome!</h1>
        <p>Type your secret phrase to open your game.</p>
        <label class="pair-lock-label" for="pair-phrase">Secret phrase</label>
        <input id="pair-phrase" type="password" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="go" required>
        <label class="pair-lock-show"><input type="checkbox" id="pair-show"> Show what I type</label>
        <button type="submit" class="primary-btn">Open my game</button>
        <p class="pair-lock-error" role="alert" hidden></p>
        <p class="pair-lock-note">You only need to do this once on this device.</p>
      </form>`;
    document.body.appendChild(cover);
    const form = cover.querySelector('form');
    const input = cover.querySelector('#pair-phrase');
    const errEl = cover.querySelector('.pair-lock-error');
    const btn = cover.querySelector('button[type=submit]');
    cover.querySelector('#pair-show').addEventListener('change', e => {
      input.type = e.target.checked ? 'text' : 'password';
    });
    setTimeout(() => input.focus(), 50);

    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (btn.disabled) return;
      btn.disabled = true;
      btn.textContent = 'Opening…';
      errEl.hidden = true;
      try {
        const key = await deriveKey(input.value, slot.salt, file.iterations || KDF_ITERATIONS);
        const cfg = await decryptJson(key, slot);
        try {
          localStorage.setItem(unlockKey(id, me), JSON.stringify({ salt: slot.salt, key: await exportKey(key) }));
        } catch { /* private browsing: works now, asks again next time */ }
        cover.remove();
        resolve(cfg);
      } catch {
        errEl.textContent = "That's not quite it. Check the words and try again.";
        errEl.hidden = false;
        btn.disabled = false;
        btn.textContent = 'Open my game';
        input.select();
      }
    });
  });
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
  const b64 = toB64(new TextEncoder().encode(JSON.stringify(m)));
  return 'GAME1.' + b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeBackup(code) {
  const raw = String(code || '').trim();
  if (!raw.startsWith('GAME1.')) return null;
  try {
    const b64 = raw.slice(6).replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(new TextDecoder().decode(fromB64(b64 + '='.repeat((4 - (b64.length % 4)) % 4))));
  } catch {
    return null;
  }
}
