// Private game setup: crops two photos, takes two secret phrases and makes one locked file
// (fam.json). Runs only in this browser: nothing is uploaded anywhere.
import { createUserIdentity, exportUserIdentity, importUserIdentity } from 'https://cdn.jsdelivr.net/npm/trystero@0.27.0/+esm';
import { KDF_ITERATIONS, normalizePhrase, deriveKey, encryptJson, decryptJson, randomB64 } from './pair-crypto.js';

const FILE_NAME = 'fam.json';
const PHOTO_SIZE = 224; // pixels, square; shown as a circle

// ---- Photo cropper: drag to move, slider or wheel to zoom, circle shows what is kept ----
class Cropper {
  constructor(root) {
    this.root = root;
    this.canvas = root.querySelector('.crop-canvas');
    this.range = root.querySelector('.crop-range');
    this.ctx = this.canvas.getContext('2d');
    this.img = null;
    this.zoom = 1;
    this.ox = 0;
    this.oy = 0;
    this.radius = 128;
    this.range.addEventListener('input', () => { this.zoom = Number(this.range.value); this.clamp(); this.draw(); });
    this.canvas.addEventListener('wheel', e => {
      if (!this.img) return;
      e.preventDefault();
      this.zoom = Math.min(4, Math.max(1, this.zoom * (e.deltaY < 0 ? 1.06 : 1 / 1.06)));
      this.range.value = String(this.zoom);
      this.clamp();
      this.draw();
    }, { passive: false });
    let drag = null;
    this.canvas.addEventListener('pointerdown', e => {
      if (!this.img) return;
      drag = { x: e.clientX, y: e.clientY, ox: this.ox, oy: this.oy };
      this.canvas.setPointerCapture(e.pointerId);
    });
    this.canvas.addEventListener('pointermove', e => {
      if (!drag) return;
      const k = this.canvas.width / this.canvas.getBoundingClientRect().width;
      this.ox = drag.ox + (e.clientX - drag.x) * k;
      this.oy = drag.oy + (e.clientY - drag.y) * k;
      this.clamp();
      this.draw();
    });
    const end = () => { drag = null; };
    this.canvas.addEventListener('pointerup', end);
    this.canvas.addEventListener('pointercancel', end);
  }

  load(img) {
    this.img = img;
    this.zoom = 1;
    this.range.value = '1';
    this.ox = 0;
    this.oy = 0;
    this.root.hidden = false;
    this.draw();
  }

  // Scale at zoom 1: the image just covers the circle.
  baseScale() {
    return (this.radius * 2) / Math.min(this.img.naturalWidth, this.img.naturalHeight);
  }

  clamp() {
    const s = this.baseScale() * this.zoom;
    const maxX = Math.max(0, (this.img.naturalWidth * s) / 2 - this.radius);
    const maxY = Math.max(0, (this.img.naturalHeight * s) / 2 - this.radius);
    this.ox = Math.min(maxX, Math.max(-maxX, this.ox));
    this.oy = Math.min(maxY, Math.max(-maxY, this.oy));
  }

  drawImage(ctx, cx, cy, scale) {
    const w = this.img.naturalWidth * scale;
    const h = this.img.naturalHeight * scale;
    ctx.drawImage(this.img, cx - w / 2, cy - h / 2, w, h);
  }

  draw() {
    const { ctx, canvas } = this;
    const c = canvas.width / 2;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#ccc';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    this.drawImage(ctx, c + this.ox, c + this.oy, this.baseScale() * this.zoom);
    // Dim everything outside the circle.
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.beginPath();
    ctx.rect(0, 0, canvas.width, canvas.height);
    ctx.arc(c, c, this.radius, 0, Math.PI * 2, true);
    ctx.fill('evenodd');
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(c, c, this.radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // The square around the circle, as a small JPEG.
  export() {
    if (!this.img) return null;
    const out = document.createElement('canvas');
    out.width = PHOTO_SIZE;
    out.height = PHOTO_SIZE;
    const octx = out.getContext('2d');
    octx.fillStyle = '#fff';
    octx.fillRect(0, 0, PHOTO_SIZE, PHOTO_SIZE);
    const k = PHOTO_SIZE / (this.radius * 2);
    this.drawImage(octx, PHOTO_SIZE / 2 + this.ox * k, PHOTO_SIZE / 2 + this.oy * k, this.baseScale() * this.zoom * k);
    return out.toDataURL('image/jpeg', 0.84);
  }
}

// ---- Players: the main player (first) plays every opponent; opponents play only the main player ----
const LINKS = ['p8', 'p23', 'p7']; // served link pages, by slot
const MAX_PEOPLE = 6;
const peopleEl = document.getElementById('people');
const tpl = document.getElementById('person-tpl');
const people = [];

function addPerson() {
  if (people.length >= MAX_PEOPLE) return;
  const section = tpl.content.firstElementChild.cloneNode(true);
  peopleEl.appendChild(section);
  const p = {
    section,
    name: section.querySelector('.p-name'),
    photoInput: section.querySelector('.p-photo'),
    phrase: section.querySelector('.p-phrase'),
    cropper: new Cropper(section.querySelector('.cropper')),
    hasNewPhoto: false
  };
  p.photoInput.addEventListener('change', () => {
    const file = p.photoInput.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); p.cropper.load(img); p.hasNewPhoto = true; };
    img.onerror = () => { URL.revokeObjectURL(url); setStatus("That photo couldn't be opened. Try a JPEG or PNG.", 'error'); };
    img.src = url;
  });
  section.querySelector('.p-remove').addEventListener('click', () => {
    const i = people.indexOf(p);
    if (i > 0) { people.splice(i, 1); section.remove(); relabel(); }
  });
  people.push(p);
  relabel();
}

function relabel() {
  people.forEach((p, i) => {
    p.section.dataset.person = String(i);
    p.section.querySelector('.p-title').textContent = i === 0 ? 'Main player' : `Opponent ${i}`;
    p.section.querySelector('.setup-link').textContent = LINKS[i] ? `link: tsachev.us/${LINKS[i]}` : 'link: needs a new page';
    p.name.placeholder = i === 0 ? 'e.g. Sophie' : 'e.g. Grandpa';
    p.phrase.placeholder = i === 0 ? 'e.g. purple pancake dragon' : 'e.g. sunny violin turtle';
    p.section.querySelector('.p-hint').textContent = i === 0
      ? '2–3 easy words. Capitals, dashes and punctuation don\'t matter. Don\'t reuse it anywhere else.'
      : 'Must be different from everyone else\'s phrase.';
    p.section.querySelector('.p-remove').hidden = i === 0;
  });
  document.getElementById('add-person').hidden = people.length >= MAX_PEOPLE;
}

addPerson();
addPerson();
document.getElementById('add-person').addEventListener('click', addPerson);

const statusEl = document.getElementById('setup-status');
function setStatus(text, kind = '') {
  statusEl.textContent = text;
  statusEl.className = `setup-status ${kind}`;
}

const updateBox = document.getElementById('update-box');
for (const radio of document.querySelectorAll('input[name=mode]')) {
  radio.addEventListener('change', () => { updateBox.hidden = mode() !== 'update'; });
}
function mode() {
  return document.querySelector('input[name=mode]:checked').value;
}

async function readOldFile() {
  const file = document.getElementById('old-file').files?.[0];
  if (!file) throw new Error('Choose the current fam.json file to update it.');
  let json;
  try {
    json = JSON.parse(await file.text());
  } catch {
    throw new Error("That file isn't a game file.");
  }
  if (!Array.isArray(json.slots) || json.slots.length < 2) throw new Error("That file isn't a game file.");
  return json;
}
// Show a card for everyone already in the file.
document.getElementById('old-file').addEventListener('change', async () => {
  try {
    const old = await readOldFile();
    while (people.length < Math.min(old.slots.length, MAX_PEOPLE)) addPerson();
  } catch (err) {
    setStatus(err.message, 'error');
  }
});

function checkPhrases(phrases) {
  phrases.forEach((ph, i) => {
    const n = normalizePhrase(ph);
    if (n.split(' ').length < 2 || n.replace(/ /g, '').length < 8) {
      throw new Error(`${i === 0 ? "The main player's" : `Opponent ${i}'s`} phrase is too short: use 2–3 words.`);
    }
  });
  const seen = new Set(phrases.map(normalizePhrase));
  if (seen.size !== phrases.length) throw new Error('Every phrase must be different, so each opens only its own link.');
}

// What an opened slot tells us, whichever file version it came from.
function absorb(found, content) {
  if (Array.isArray(content.people)) {
    for (const p of content.people) found.people[p.id] = { ...(found.people[p.id] || {}), ...p };
    for (const [id, key] of Object.entries(content.keys || {})) found.keys[id] = key;
    for (const g of content.games || []) {
      if (!found.games.some(x => x.room === g.room)) found.games.push(g);
    }
    if (content.presence) found.presence = content.presence;
  } else {
    [0, 1].forEach(i => {
      found.people[i] = { id: i, name: content.names[i], userId: content.userIds[i], photo: content.photos?.[i] || null };
      if (content.keys?.[i]) found.keys[i] = content.keys[i];
    });
    if (!found.games.some(x => x.room === content.room)) {
      found.games.push({ room: content.room, password: content.password, players: [0, 1] });
    }
  }
}

const newRoomId = prefix => `${prefix}-${randomB64(15).replace(/[^a-zA-Z0-9]/g, '').toLowerCase().slice(0, 20)}`;

async function makeFile() {
  const phrases = people.map(p => p.phrase.value);
  checkPhrases(phrases);
  const iterations = KDF_ITERATIONS;
  const found = { people: {}, keys: {}, games: [], presence: null };
  const salts = people.map(() => null);

  if (mode() === 'update') {
    const old = await readOldFile();
    setStatus('Opening the current file…');
    let openedAny = false;
    for (let i = 0; i < Math.min(old.slots.length, people.length); i++) {
      try {
        const key = await deriveKey(phrases[i], old.slots[i].salt, old.iterations || KDF_ITERATIONS);
        absorb(found, await decryptJson(key, old.slots[i]));
        openedAny = true;
        if ((old.iterations || KDF_ITERATIONS) === iterations) salts[i] = old.slots[i].salt;
      } catch { /* changed phrase for this person */ }
    }
    if (!openedAny) throw new Error("None of the phrases opens the current file. To keep the games, at least the main player's current phrase is needed.");
    if (people.length < old.slots.length) throw new Error('The current file has more players than the cards above.');
  }

  // Everyone: keep their identity if known, else a new one (a new person).
  for (let i = 0; i < people.length; i++) {
    const known = found.people[i];
    if (known && !found.keys[i]) {
      throw new Error(`${known.name || `Player ${i + 1}`}'s current phrase (or the main player's) is needed to keep their game.`);
    }
    if (!known) {
      setStatus('Making new player keys…');
      const id = await createUserIdentity();
      found.people[i] = { id: i, name: '', userId: id.userId, photo: null };
      found.keys[i] = await exportUserIdentity(id);
    }
    const ident = await importUserIdentity(found.keys[i]);
    if (ident.userId !== found.people[i].userId) throw new Error('The current file looks damaged.');
  }

  const roster = people.map((p, i) => ({
    id: i,
    name: p.name.value.trim().replace(/\s+/g, ' ').slice(0, 14) || found.people[i].name || '',
    userId: found.people[i].userId,
    photo: p.hasNewPhoto ? p.cropper.export() : found.people[i].photo || null
  }));
  const unnamed = roster.findIndex(p => !p.name);
  if (unnamed >= 0) throw new Error(`Type a name for ${unnamed === 0 ? 'the main player' : `opponent ${unnamed}`}.`);

  // Games: the main player with each opponent. Existing games keep their room (and so their board and score).
  const games = [];
  for (let i = 1; i < roster.length; i++) {
    const existing = found.games.find(g => g.players.includes(0) && g.players.includes(i));
    games.push(existing || { room: newRoomId('pair'), password: randomB64(24), players: [0, i] });
  }
  const presence = found.presence || { room: newRoomId('fam'), password: randomB64(24) };

  const slots = [];
  for (let i = 0; i < roster.length; i++) {
    setStatus(`Locking for ${roster[i].name}…`);
    // The main player's slot holds everyone (so an update needs only that phrase); others hold just their game.
    const mine = games.filter(g => g.players.includes(i));
    const ids = i === 0 ? roster.map(p => p.id) : [0, i];
    const content = {
      self: i,
      people: roster.filter(p => ids.includes(p.id)),
      keys: Object.fromEntries((i === 0 ? roster.map(p => p.id) : [i]).map(id => [id, found.keys[id]])),
      games: mine,
      presence
    };
    const salt = salts[i] || randomB64(16);
    const key = await deriveKey(phrases[i], salt, iterations);
    slots.push({ salt, ...(await encryptJson(key, content)) });
  }
  const out = { format: 'family-1', iterations, slots };
  return { json: JSON.stringify(out), kept: salts.map(Boolean) };
}

document.getElementById('make-btn').addEventListener('click', async e => {
  const btn = e.currentTarget;
  btn.disabled = true;
  try {
    const { json, kept } = await makeFile();
    const blob = new Blob([json], { type: 'application/json' });
    const a = document.createElement('a');
    const url = URL.createObjectURL(blob);
    a.href = url;
    a.download = FILE_NAME;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    const keptNote = mode() === 'update'
      ? ` ${kept.filter(Boolean).length} of ${kept.length} phrases unchanged, so those devices stay unlocked.`
      : '';
    setStatus(`Done: ${FILE_NAME} downloaded (${Math.round(json.length / 1024)} KB).${keptNote} Send this file on; it opens only with the phrases.`, 'ok');
    window.__pairSetupLast = json; // for local testing only
  } catch (err) {
    setStatus(err.message || 'Something went wrong.', 'error');
  } finally {
    btn.disabled = false;
  }
});
