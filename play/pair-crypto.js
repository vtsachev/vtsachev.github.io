// Locking and unlocking a private pair file with a secret phrase. Runs entirely in the browser
// (Web Crypto): PBKDF2-SHA-256 turns the phrase into an AES-256-GCM key.
export const KDF_ITERATIONS = 600000;

// "Purple  Pancake, Dragon!" and "purple pancake dragon" unlock the same way.
export function normalizePhrase(raw) {
  return String(raw || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function toB64(bytes) {
  let bin = '';
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i += 0x8000) bin += String.fromCharCode(...arr.subarray(i, i + 0x8000));
  return btoa(bin);
}

export function fromB64(b64) {
  return Uint8Array.from(atob(b64), c => c.charCodeAt(0));
}

export async function deriveKey(phrase, saltB64, iterations = KDF_ITERATIONS) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(normalizePhrase(phrase)), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: fromB64(saltB64), iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  );
}

export async function exportKey(key) {
  return toB64(await crypto.subtle.exportKey('raw', key));
}

export async function importKey(rawB64) {
  return crypto.subtle.importKey('raw', fromB64(rawB64), { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']);
}

export async function encryptJson(key, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(obj)));
  return { iv: toB64(iv), data: toB64(data) };
}

// Throws if the key is wrong (AES-GCM checks integrity).
export async function decryptJson(key, slot) {
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(slot.iv) }, key, fromB64(slot.data));
  return JSON.parse(new TextDecoder().decode(plain));
}

export function randomB64(n) {
  return toB64(crypto.getRandomValues(new Uint8Array(n)));
}
