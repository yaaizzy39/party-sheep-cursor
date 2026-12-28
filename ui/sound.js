// The sheep's voice, and small noises that are made up on the spot.
import { VOICE } from "./voice.js";

const LOUD = ["mee1", "mee2", "mee3"],
  pick = (list) => list[Math.floor(Math.random() * list.length)];

export class Sound {
  constructor() {
    this.volume = 0.5;
    this.clips = {};
  }
  start() {
    if (this.audio) return;
    this.audio = new AudioContext();
    this.out = this.audio.createGain();
    this.out.connect(this.audio.destination);
    for (const [name, code] of Object.entries(VOICE)) {
      const bytes = Uint8Array.from(atob(code), (c) => c.charCodeAt(0));
      this.audio.decodeAudioData(bytes.buffer).then(
        (clip) => (this.clips[name] = clip),
        (error) => console.error(name, error),
      );
    }
  }

  play(name) {
    if (!this.volume) return;
    this.start();
    if (this.audio.state === "suspended") this.audio.resume();
    this.out.gain.value = this.volume * this.volume;
    this[name]?.(this.audio.currentTime + 0.01);
  }

  // One soft note. `slide` is the frequency it ends on.
  tone(at, frequency, seconds, loud, type = "triangle", slide = frequency) {
    const o = this.audio.createOscillator(),
      v = this.audio.createGain();
    o.type = type;
    o.frequency.setValueAtTime(frequency, at);
    o.frequency.exponentialRampToValueAtTime(slide, at + seconds);
    v.gain.setValueAtTime(0, at);
    v.gain.linearRampToValueAtTime(loud, at + 0.012);
    v.gain.exponentialRampToValueAtTime(0.0008, at + seconds);
    o.connect(v).connect(this.out);
    o.start(at);
    o.stop(at + seconds + 0.02);
  }
  // A breath of noise through a filter.
  breath(at, seconds, from, to, loud) {
    const { audio } = this,
      size = Math.ceil(audio.sampleRate * seconds),
      noise = audio.createBuffer(1, size, audio.sampleRate),
      data = noise.getChannelData(0);
    for (let i = 0; i < size; i++) data[i] = Math.random() * 2 - 1;
    const source = audio.createBufferSource(),
      filter = audio.createBiquadFilter(),
      v = audio.createGain();
    source.buffer = noise;
    filter.type = "bandpass";
    filter.Q.value = 3;
    filter.frequency.setValueAtTime(from, at);
    filter.frequency.linearRampToValueAtTime(to, at + seconds);
    v.gain.setValueAtTime(0, at);
    v.gain.linearRampToValueAtTime(loud, at + 0.4 * seconds);
    v.gain.linearRampToValueAtTime(0, at + seconds);
    source.connect(filter).connect(v).connect(this.out);
    source.start(at);
  }

  call(at) {
    const clip = this.clips[pick(LOUD)];
    if (!clip) return;
    const source = this.audio.createBufferSource();
    source.buffer = clip;
    source.connect(this.out);
    source.start(at + 0.1);
  }
  slap(at) {
    this.tone(at, 210, 0.13, 0.7, "sine", 70);
    this.tone(at, pick([784, 880, 988]), 0.16, 0.12);
  }
  // A little fanfare on a toy piano.
  twirl(at) {
    [523, 659, 784, 1047, 784, 880, 1047, 1319, 1175, 1047].forEach((f, i) => {
      this.tone(at + 0.2 + 0.2 * i, f, 0.42, 0.3);
      this.tone(at + 0.2 + 0.2 * i, 2 * f, 0.2, 0.07, "sine");
      if (i % 2 === 0) this.tone(at + 0.2 + 0.2 * i, i % 4 ? 196 : 262, 0.3, 0.22);
    });
  }
  dizzy(at) {
    for (let i = 0; i < 7; i++) this.tone(at + 0.28 * i, 760 - 60 * i, 0.27, 0.16, "sine", i % 2 ? 560 - 40 * i : 960 - 60 * i);
    this.tone(at + 2.35, 160, 0.25, 0.7, "sine", 60);
  }
  snore(at) {
    this.breath(at, 1.3, 260, 420, 0.32);
    this.breath(at + 1.9, 1.1, 900, 600, 0.09);
  }
}
