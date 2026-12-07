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

function playCaptureSnap(delay = 0, centerFreq = 1850, peakGain = 0.16) {
  const ac = ensureContext();
  if (!ac) return;

  const start = ac.currentTime + delay;
  const sampleCount = Math.max(1, Math.floor(ac.sampleRate * 0.035));
  const buffer = ac.createBuffer(1, sampleCount, ac.sampleRate);
  const data = buffer.getChannelData(0);

  for (let i = 0; i < sampleCount; i++) {
    const env = Math.pow(1 - i / sampleCount, 2.5);
    data[i] = (Math.random() * 2 - 1) * env;
  }

  const noise = ac.createBufferSource();
  noise.buffer = buffer;

  const filter = ac.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(centerFreq, start);
  filter.Q.setValueAtTime(2.4, start);

  const amp = ac.createGain();
  amp.gain.setValueAtTime(0.0001, start);
  amp.gain.exponentialRampToValueAtTime(peakGain, start + 0.004);
  amp.gain.exponentialRampToValueAtTime(0.0001, start + 0.035);

  noise.connect(filter);
  filter.connect(amp);
  amp.connect(ac.destination);
  noise.start(start);
  noise.stop(start + 0.04);
}

// Synthesizes a leather shaker cup tumble followed by two bone dice settling onto wool baize.
export function playDiceRollSound() {
  if (muted) return;
  const bounces = [
    { delay: 0.0, freq: 2150, tone: 340, gain: 0.13 },
    { delay: 0.055, freq: 2450, tone: 390, gain: 0.14 },
    { delay: 0.115, freq: 1950, tone: 295, gain: 0.12 },
    { delay: 0.175, freq: 1700, tone: 255, gain: 0.09 }
  ];
  for (const b of bounces) {
    playCaptureSnap(b.delay, b.freq, b.gain);
    playTone({
      freq: b.tone,
      endFreq: b.tone * 0.65,
      type: 'triangle',
      duration: 0.038,
      gain: b.gain * 0.65,
      delay: b.delay
    });
  }
}

export function playMoveSound(gameId, seat, dropRows = 1, isCapture = false) {
  if (muted) return;
  if (gameId === 'connect4') {
    // Turned boxwood/satinwood disc sliding down a mahogany chute & clacking onto the stack
    const settleDelay = Math.min(0.28, (90 + dropRows * 28) / 1000);
    playTone({
      freq: seat === 0 ? 330 : 385,
      endFreq: 165,
      type: 'triangle',
      duration: 0.058,
      gain: 0.14,
      delay: settleDelay
    });
    playCaptureSnap(settleDelay + 0.004, 1720, 0.11);
  } else if (gameId === 'chess') {
    playTone({
      freq: seat === 0 ? 290 : 250,
      endFreq: isCapture ? 135 : 165,
      type: 'triangle',
      duration: isCapture ? 0.08 : 0.07,
      gain: isCapture ? 0.15 : 0.13
    });
    if (isCapture) {
      playCaptureSnap(0.012);
    }
  } else if (gameId === 'backgammon') {
    // Turned boxwood/ebony checker clack against mahogany & baize, sharper snap when hitting a blot
    playTone({
      freq: seat === 0 ? 350 : 305,
      endFreq: isCapture ? 145 : 185,
      type: 'triangle',
      duration: isCapture ? 0.075 : 0.06,
      gain: isCapture ? 0.15 : 0.13
    });
    playCaptureSnap(0.006, isCapture ? 2050 : 1450, isCapture ? 0.16 : 0.075);
  } else {
    // Tic-Tac-Toe: Turned wood-and-brass Cross/Nought placed onto recessed wool baize
    playTone({
      freq: seat === 0 ? 320 : 370,
      endFreq: seat === 0 ? 180 : 210,
      type: 'triangle',
      duration: 0.062,
      gain: 0.13
    });
    playCaptureSnap(0.005, 1380, 0.07);
  }
}

export function playCheckSound() {
  if (muted) return;
  playTone({ freq: 587.33, type: 'triangle', duration: 0.085, gain: 0.11, delay: 0.05 });
  playTone({ freq: 440, type: 'triangle', duration: 0.12, gain: 0.11, delay: 0.145 });
}

// Soft rising "rewind" blip when a move is taken back.
export function playUndoSound() {
  if (muted) return;
  playTone({ freq: 260, endFreq: 420, type: 'sine', duration: 0.09, gain: 0.09 });
}

export function playWinSound() {
  if (muted) return;
  const notes = [523.25, 659.25, 783.99];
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

export function playConnectSound() {
  if (muted) return;
  playTone({ freq: 523, type: 'sine', duration: 0.09, gain: 0.08, delay: 0 });
  playTone({ freq: 784, type: 'sine', duration: 0.14, gain: 0.08, delay: 0.09 });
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

// "Your turn" reminder for a player who is in another app or tab: a soft, rising three-note
// bell (G4, C5, E5) with a long gentle fade, quieter than the move sounds. Inviting, not alarming.
export function playTurnReminder() {
  if (muted) return;
  const notes = [392, 523.25, 659.25];
  notes.forEach((freq, i) => {
    const delay = i * 0.18;
    playTone({ freq, type: 'sine', duration: 1.1, gain: 0.07, delay });
    // A faint overtone gives it a bell-like shimmer.
    playTone({ freq: freq * 2, type: 'sine', duration: 0.6, gain: 0.015, delay });
  });
}
