let audioContext: AudioContext | undefined;

export function audioFeedbackEnabled() {
  if (typeof window === 'undefined') return true;
  try { return localStorage.getItem('pcms-audio-feedback') !== 'off'; }
  catch { return true; }
}

export function setAudioFeedback(enabled: boolean) {
  try { localStorage.setItem('pcms-audio-feedback', enabled ? 'on' : 'off'); } catch {}
}

export function prepareAudioFeedback() {
  if (typeof window === 'undefined' || !audioFeedbackEnabled()) return;
  try {
    audioContext ??= new window.AudioContext();
    if (audioContext.state === 'suspended') void audioContext.resume().catch(() => {});
  } catch {}
}

function playFeedback(frequencies: readonly number[]) {
  if (!audioFeedbackEnabled()) return;
  prepareAudioFeedback();
  const context = audioContext;
  if (!context) return;
  for (const [index, frequency] of frequencies.entries()) {
    const start = context.currentTime + index * .075;
    const oscillator = context.createOscillator();
    const volume = context.createGain();
    oscillator.frequency.value = frequency;
    volume.gain.setValueAtTime(.001, start);
    volume.gain.exponentialRampToValueAtTime(.048, start + .012);
    volume.gain.exponentialRampToValueAtTime(.001, start + .115);
    oscillator.connect(volume).connect(context.destination);
    oscillator.onended = () => { oscillator.disconnect(); volume.disconnect(); };
    oscillator.start(start);
    oscillator.stop(start + .12);
  }
}

export function playSuccessChime() { playFeedback([660, 880]); }
export function playErrorBuzzer() { playFeedback([380, 285]); }
