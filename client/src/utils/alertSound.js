// A short two-note chime for new alerts, made with the Web Audio API (no sound file to ship).
// Browsers keep audio locked until the person has clicked or pressed a key on the page, so the first
// chime after a fresh page load may stay silent until then. All failures are swallowed: no sound
// must never break the page. The person can turn it off; the choice is remembered per browser.

const PREF_KEY = 'tasa:alertSound';

export const isAlertSoundOn = () => {
  try { return window.localStorage.getItem(PREF_KEY) !== 'off'; } catch { return true; }
};
export const setAlertSoundOn = (on) => {
  try { window.localStorage.setItem(PREF_KEY, on ? 'on' : 'off'); } catch { /* not remembered */ }
};

let ctx = null;
const getContext = () => {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  return ctx;
};

// Unlock audio on the first real interaction, so a later chime is allowed to play.
if (typeof window !== 'undefined') {
  const unlock = () => {
    try { const c = getContext(); if (c && c.state === 'suspended') c.resume(); } catch { /* ignore */ }
  };
  ['pointerdown', 'keydown'].forEach((e) => window.addEventListener(e, unlock, { once: true, passive: true }));
}

export const playAlertSound = () => {
  try {
    if (!isAlertSoundOn()) return;
    const c = getContext();
    if (!c) return;
    if (c.state === 'suspended') c.resume();
    const note = (freq, start, length) => {
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const t = c.currentTime + start;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
      osc.connect(gain).connect(c.destination);
      osc.start(t);
      osc.stop(t + length + 0.05);
    };
    note(880, 0, 0.35);
    note(1318.5, 0.18, 0.5);
  } catch { /* no sound is fine */ }
};
