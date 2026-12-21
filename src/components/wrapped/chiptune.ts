/**
 * A small 8-bit soundtrack for Year in Code, synthesised with Web Audio.
 * No audio files: an original four-bar loop (Am - F - C - G) on square,
 * triangle and noise voices, scheduled a little ahead of the clock.
 *
 * Browsers only allow audio after a user gesture, so `start()` must run
 * inside a click or tap handler.
 */

const BPM = 132;
const STEP_SECONDS = 60 / BPM / 4; // sixteenth notes
const LOOKAHEAD_SECONDS = 0.12;
const TICK_MS = 25;
const MASTER_VOLUME = 0.16;

// 64 sixteenth steps; null is a rest.
const _ = null;
const LEAD: (number | null)[] = [
  // Am
  69,
  _,
  72,
  _,
  76,
  _,
  72,
  _,
  74,
  _,
  72,
  _,
  69,
  _,
  67,
  _,
  // F
  65,
  _,
  69,
  _,
  72,
  _,
  69,
  _,
  74,
  _,
  72,
  _,
  69,
  _,
  _,
  _,
  // C
  67,
  _,
  72,
  _,
  76,
  _,
  79,
  _,
  76,
  _,
  74,
  _,
  72,
  _,
  _,
  _,
  // G
  71,
  _,
  74,
  _,
  79,
  _,
  74,
  _,
  76,
  74,
  72,
  _,
  71,
  _,
  74,
  _,
];
const BASS_ROOTS = [45, 41, 48, 43];
const CHORDS = [
  [57, 60, 64],
  [53, 57, 60],
  [55, 60, 64],
  [55, 59, 62],
];

function midiToHz(note: number) {
  return 440 * 2 ** ((note - 69) / 12);
}

type AudioContextCtor = typeof AudioContext;

function audioContextCtor(): AudioContextCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as Window & { webkitAudioContext?: AudioContextCtor };
  return window.AudioContext ?? w.webkitAudioContext ?? null;
}

export function isChiptuneSupported() {
  return audioContextCtor() !== null;
}

export class Chiptune {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private nextStepTime = 0;
  private step = 0;
  private muted = false;

  get playing() {
    return this.timer !== null;
  }

  /** Starts (or resumes) the loop. Call from a user gesture. */
  async start() {
    const Ctor = audioContextCtor();
    if (!Ctor) return;
    if (!this.ctx) {
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0;
      this.master.connect(this.ctx.destination);
      this.noise = this.makeNoise(this.ctx);
    }
    if (this.ctx.state === "suspended") await this.ctx.resume();
    if (this.timer) return;
    const now = this.ctx.currentTime;
    this.master!.gain.cancelScheduledValues(now);
    this.master!.gain.setValueAtTime(this.master!.gain.value, now);
    this.master!.gain.linearRampToValueAtTime(
      this.muted ? 0 : MASTER_VOLUME,
      now + 0.6
    );
    this.nextStepTime = now + 0.05;
    this.timer = setInterval(() => this.schedule(), TICK_MS);
  }

  /** Fades out and stops scheduling; `start()` picks up again. */
  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.ctx && this.master) {
      const now = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setValueAtTime(this.master.gain.value, now);
      this.master.gain.linearRampToValueAtTime(0, now + 0.25);
    }
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (!this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setValueAtTime(this.master.gain.value, now);
    this.master.gain.linearRampToValueAtTime(
      muted || !this.timer ? 0 : MASTER_VOLUME,
      now + 0.2
    );
  }

  /** A short coin pickup, played when a slide changes. */
  blip() {
    if (!this.ctx || !this.master || this.muted || !this.timer) return;
    const t = this.ctx.currentTime;
    this.tone("square", 988, t, 0.06, 0.35);
    this.tone("square", 1319, t + 0.06, 0.12, 0.35);
  }

  dispose() {
    this.stop();
    const ctx = this.ctx;
    this.ctx = null;
    this.master = null;
    if (ctx) void ctx.close().catch(() => undefined);
  }

  private schedule() {
    if (!this.ctx) return;
    while (this.nextStepTime < this.ctx.currentTime + LOOKAHEAD_SECONDS) {
      this.playStep(this.step, this.nextStepTime);
      this.nextStepTime += STEP_SECONDS;
      this.step = (this.step + 1) % LEAD.length;
    }
  }

  private playStep(step: number, time: number) {
    const bar = Math.floor(step / 16);
    const inBar = step % 16;

    const lead = LEAD[step];
    if (lead !== null)
      this.tone("square", midiToHz(lead), time, STEP_SECONDS * 1.8, 0.28);

    // Quiet arpeggio over the chord, every sixteenth.
    const chord = CHORDS[bar];
    this.tone(
      "triangle",
      midiToHz(chord[inBar % 3] + 12),
      time,
      STEP_SECONDS * 0.9,
      0.12
    );

    // Octave-jumping bass on eighth notes.
    if (inBar % 2 === 0) {
      const root = BASS_ROOTS[bar] + (inBar % 4 === 2 ? 12 : 0);
      this.tone("triangle", midiToHz(root), time, STEP_SECONDS * 1.7, 0.5);
    }

    // Drums: kick on 1 and 3, snare on 2 and 4, closed hat on the off-beats.
    if (inBar % 8 === 0) this.kick(time);
    if (inBar % 8 === 4) this.hit(time, 0.12, 0.35, 1200);
    if (inBar % 2 === 1) this.hit(time, 0.03, 0.12, 7000);
  }

  private tone(
    type: OscillatorType,
    frequency: number,
    time: number,
    duration: number,
    volume: number
  ) {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, time);
    gain.gain.setValueAtTime(volume, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + duration);
    osc.connect(gain).connect(this.master!);
    osc.start(time);
    osc.stop(time + duration + 0.02);
  }

  private kick(time: number) {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(150, time);
    osc.frequency.exponentialRampToValueAtTime(40, time + 0.12);
    gain.gain.setValueAtTime(0.9, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.14);
    osc.connect(gain).connect(this.master!);
    osc.start(time);
    osc.stop(time + 0.16);
  }

  private hit(time: number, duration: number, volume: number, cutoff: number) {
    const ctx = this.ctx!;
    if (!this.noise) return;
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = "highpass";
    filter.frequency.value = cutoff;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + duration);
    source.connect(filter).connect(gain).connect(this.master!);
    source.start(time);
    source.stop(time + duration + 0.02);
  }

  private makeNoise(ctx: AudioContext) {
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
    return buffer;
  }
}
