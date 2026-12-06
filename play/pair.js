// Private pair mode: two fixed people who play each other over weeks, from their own short links.
// The link says who you are (?pair=<id>&me=<0|1>); the pair file says the room, both names and each
// person's identity key, so a person is the same player on every device they use.
import { importUserIdentity } from 'https://cdn.jsdelivr.net/npm/trystero@0.27.0/+esm';
import { KDF_ITERATIONS, deriveKey, exportKey, importKey, decryptJson } from './pair-crypto.js';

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
    return { error: 'This game link is not set up yet.' };
  }

  // Locked file: each person's slot opens with their own secret phrase. Plain (unlocked) file: for local testing only.
  let cfg;
  if (Array.isArray(file.slots)) {
    const slot = file.slots[me];
    if (!slot?.salt || !slot.iv || !slot.data) return { error: 'This game link is not set up yet.' };
    const opened = (await openWithSavedKey(id, me, slot, file)) || (await askForPhrase(id, me, slot, file));
    cfg = { ...opened, key: Array.isArray(opened.keys) ? opened.keys[me] : opened.key };
  } else {
    cfg = { ...file, key: Array.isArray(file.keys) ? file.keys[me] : null };
  }

  if (
    !cfg || typeof cfg.room !== 'string' || typeof cfg.password !== 'string' ||
    !Array.isArray(cfg.names) || cfg.names.length !== 2 ||
    !Array.isArray(cfg.userIds) || cfg.userIds.length !== 2 ||
    typeof cfg.key !== 'string'
  ) {
    return { error: 'This game link is not set up yet.' };
  }

  const identity = await importUserIdentity(cfg.key);
  if (identity.userId !== cfg.userIds[me]) return { error: 'This game link is not set up yet.' };

  return {
    id,
    me,
    other: 1 - me,
    room: cfg.room,
    password: cfg.password,
    names: cfg.names.map(n => String(n).slice(0, 14)),
    userIds: cfg.userIds,
    photos: Array.isArray(cfg.photos) ? cfg.photos.map(p => (typeof p === 'string' && p.startsWith('data:image/') ? p : null)) : [null, null],
    identity,
    locked: Array.isArray(file.slots)
  };
}

// ---- Remembering the unlock on this device ----
// After the phrase is typed once, the derived key (not the phrase) is kept on this device. A new
// file made with the same phrase and salt (e.g. new photos) still opens; a new phrase asks again.
const unlockKey = (id, me) => `play:pair:${id}:${me}`;

async function openWithSavedKey(id, me, slot, file) {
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
