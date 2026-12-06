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

const people = [...document.querySelectorAll('.person')].map(section => {
  const p = {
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
    img.onload = () => { p.cropper.load(img); p.hasNewPhoto = true; };
    img.onerror = () => setStatus("That photo couldn't be opened. Try a JPEG or PNG.", 'error');
    img.src = url;
  });
  return p;
});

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
  if (!Array.isArray(json.slots) || json.slots.length !== 2) throw new Error("That file isn't a game file.");
  return json;
}

function checkPhrases(phrases) {
  for (let i = 0; i < 2; i++) {
    const n = normalizePhrase(phrases[i]);
    if (n.split(' ').length < 2 || n.replace(/ /g, '').length < 8) {
      throw new Error(`The ${i === 0 ? 'first' : 'second'} player's phrase is too short: use 2–3 words.`);
    }
  }
  if (normalizePhrase(phrases[0]) === normalizePhrase(phrases[1])) {
    throw new Error('The two phrases must be different, so each opens only its own link.');
  }
}

async function makeFile() {
  const phrases = people.map(p => p.phrase.value);
  checkPhrases(phrases);
  const iterations = KDF_ITERATIONS;

  // Starting point: fresh room and identities, or the ones inside the current file.
  let base = null;
  const salts = [null, null];
  if (mode() === 'update') {
    const old = await readOldFile();
    setStatus('Opening the current file…');
    for (let i = 0; i < 2; i++) {
      try {
        const key = await deriveKey(phrases[i], old.slots[i].salt, old.iterations || KDF_ITERATIONS);
        const opened = await decryptJson(key, old.slots[i]);
        base = base || opened;
        if ((old.iterations || KDF_ITERATIONS) === iterations) salts[i] = old.slots[i].salt;
      } catch { /* changed phrase for this person */ }
    }
    if (!base) throw new Error("Neither phrase opens the current file. To keep the game, at least one phrase must be the current one.");
  } else {
    setStatus('Making new player keys…');
    const ids = [await createUserIdentity(), await createUserIdentity()];
    base = {
      room: `pair-${randomB64(15).replace(/[^a-zA-Z0-9]/g, '').toLowerCase().slice(0, 20)}`,
      password: randomB64(24),
      userIds: ids.map(id => id.userId),
      keys: [await exportUserIdentity(ids[0]), await exportUserIdentity(ids[1])],
      names: ['', ''],
      photos: [null, null]
    };
  }

  // Check the keys really belong to the players before locking them in.
  for (let i = 0; i < 2; i++) {
    const id = await importUserIdentity(base.keys[i]);
    if (id.userId !== base.userIds[i]) throw new Error('The current file looks damaged.');
  }

  const names = people.map((p, i) => p.name.value.trim().replace(/\s+/g, ' ').slice(0, 14) || base.names?.[i] || '');
  if (!names[0] || !names[1]) throw new Error('Type a name for both players.');
  const photos = people.map((p, i) => (p.hasNewPhoto ? p.cropper.export() : base.photos?.[i] || null));

  const content = { room: base.room, password: base.password, names, userIds: base.userIds, keys: base.keys, photos };
  const slots = [];
  for (let i = 0; i < 2; i++) {
    setStatus(`Locking with the ${i === 0 ? 'first' : 'second'} phrase…`);
    const salt = salts[i] || randomB64(16);
    const key = await deriveKey(phrases[i], salt, iterations);
    slots.push({ salt, ...(await encryptJson(key, { ...content, me: i })) });
  }
  const out = { format: 'pair-1', iterations, slots };
  return { json: JSON.stringify(out), kept: salts.map(Boolean) };
}

document.getElementById('make-btn').addEventListener('click', async e => {
  const btn = e.currentTarget;
  btn.disabled = true;
  try {
    const { json, kept } = await makeFile();
    const blob = new Blob([json], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = FILE_NAME;
    document.body.appendChild(a);
    a.click();
    a.remove();
    const keptNote = mode() === 'update'
      ? ` ${kept.filter(Boolean).length} of 2 phrases unchanged, so those devices stay unlocked.`
      : '';
    setStatus(`Done: ${FILE_NAME} downloaded (${Math.round(json.length / 1024)} KB).${keptNote} Send this file on; it opens only with the phrases.`, 'ok');
    window.__pairSetupLast = json; // for local testing only
  } catch (err) {
    setStatus(err.message || 'Something went wrong.', 'error');
  } finally {
    btn.disabled = false;
  }
});
