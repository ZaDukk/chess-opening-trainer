import { readLocal, writeLocal } from './prefs';

const KEY = 'opening-trainer:sound';
export const soundOn = () => readLocal(KEY) !== 'off';
export const setSound = (on: boolean) => writeLocal(KEY, on ? null : 'off');

/** Notes in Hz with their start in seconds. Made on the fly, so there are no files to load. */
const TUNES = { move: [[190, 0]], good: [[520, 0]], bad: [[150, 0], [120, 0.09]], done: [[520, 0], [660, 0.09], [780, 0.18]] } as const;
let audio: AudioContext | undefined;

export function sound(name: keyof typeof TUNES) {
  if (!soundOn()) return;
  try {
    audio ??= new AudioContext();
    // Browsers keep sound off until the first click or key press.
    if (audio.state === 'suspended') void audio.resume().catch(() => {});
    for (const [hz, after] of TUNES[name]) {
      const at = audio.currentTime + after;
      const tone = audio.createOscillator();
      const volume = audio.createGain();
      tone.type = 'triangle';
      tone.frequency.value = hz;
      volume.gain.setValueAtTime(0.09, at);
      volume.gain.exponentialRampToValueAtTime(0.0001, at + 0.13);
      tone.connect(volume).connect(audio.destination);
      tone.start(at);
      tone.stop(at + 0.14);
    }
  } catch {
    /* No audio device: silence is fine. */
  }
}
