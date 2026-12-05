const MUTE_KEY = 'play:muted';

let ctx = null;
let muted = localStorage.getItem(MUTE_KEY) === '1';

function ensureContext() {
  if (muted) return null;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;
  if (!ctx) {
    ctx = new AudioCtx();
  }
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
  return ctx;
}

export function unlockAudio() {
  if (muted) return;
  const ac = ensureContext();
  if (!ac) return;
  // Play silent 1-sample buffer to unlock Web Audio on iOS Safari
  const buf = ac.createBuffer(1, 1, 22050);
  const src = ac.createBufferSource();
  src.buffer = buf;
  src.connect(ac.destination);
  src.start(0);
}

function playTone({ freq, endFreq = freq, type = 'triangle', duration = 0.065, gain = 0.12, delay = 0 }) {
  const ac = ensureContext();
  if (!ac) return;

  const start = ac.currentTime + delay;
  const osc = ac.createOscillator();
  const amp = ac.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  if (endFreq !== freq) {
    osc.frequency.exponentialRampToValueAtTime(endFreq, start + duration);
  }

  amp.gain.setValueAtTime(0.0001, start);
  amp.gain.exponentialRampToValueAtTime(gain, start + 0.008);
  amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);

  osc.connect(amp);
  amp.connect(ac.destination);
  osc.start(start);
  osc.stop(start + duration + 0.01);
}

export function playMoveSound(gameId, seat, dropRows = 1) {
  if (muted) return;
  if (gameId === 'connect4') {
    const settleDelay = Math.min(0.28, (90 + dropRows * 28) / 1000);
    playTone({
      freq: seat === 0 ? 310 : 370,
      endFreq: 170,
      type: 'triangle',
      duration: 0.055,
      gain: 0.14,
      delay: settleDelay
    });
  } else if (gameId === 'chess') {
    playTone({
      freq: seat === 0 ? 290 : 250,
      endFreq: 165,
      type: 'triangle',
      duration: 0.07,
      gain: 0.13
    });
  } else {
    playTone({
      freq: seat === 0 ? 420 : 520,
      endFreq: seat === 0 ? 280 : 350,
      type: 'sine',
      duration: 0.06,
      gain: 0.12
    });
  }
}

export function playWinSound() {
  if (muted) return;
  const notes = [523.25, 659.25, 783.99]; // C5 - E5 - G5
  notes.forEach((freq, idx) => {
    playTone({
      freq,
      type: 'triangle',
      duration: 0.18,
      gain: 0.13,
      delay: idx * 0.085
    });
  });
}

export function playDrawSound() {
  if (muted) return;
  playTone({ freq: 392, type: 'sine', duration: 0.11, gain: 0.09, delay: 0 });
  playTone({ freq: 330, type: 'sine', duration: 0.14, gain: 0.09, delay: 0.1 });
}

export function isMuted() {
  return muted;
}

export function toggleMute() {
  muted = !muted;
  localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
  if (!muted) {
    unlockAudio();
  }
  return muted;
}