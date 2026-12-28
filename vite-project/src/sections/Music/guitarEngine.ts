import type { ChordShape, Song } from '@/types/portfolio';
import {
  chordSegments,
  hasVibrato,
  midiFor,
  OPEN_STRINGS,
  shapeFor,
} from './songTimeline';

const LOOK_AHEAD = 0.14;
const TICK_MS = 25;
const START_DELAY = 0.06;
const PLUCK_SECONDS = 3;
const LIVE_SECONDS = 2.5;

interface ScheduledEvent {
  time: number;
  midi: number;
  gain: number;
  duration: number;
  vibrato?: boolean;
}

interface Voice {
  source: AudioBufferSourceNode;
  gain: GainNode;
  startAt: number;
}

/** From `clock` (AudioContext time) on, the song runs from `position` at `rate`. */
interface TempoSegment {
  clock: number;
  position: number;
  rate: number;
}

function buildEvents(song: Song, shapes: Record<string, ChordShape>): ScheduledEvent[] {
  const events: ScheduledEvent[] = song.notes.map((note) => ({
    time: note.time,
    midi: midiFor(note.string, note.fret),
    gain: 0.75,
    duration: note.duration,
    vibrato: hasVibrato(song, note),
  }));

  const addStrum = (time: number, chord: string, duration: number, level: number) => {
    let order = 0;
    (shapeFor(shapes, chord) ?? []).forEach((fret, index) => {
      if (fret === null) return;
      events.push({
        time: time + order * 0.014,
        midi: (OPEN_STRINGS[index] ?? 40) + fret,
        gain: (order === 0 ? 0.2 : 0.1) * level,
        duration,
      });
      order += 1;
    });
  };

  if (song.strums) {
    // Written-out strums are part of the tune, so they are louder than the backing below.
    song.strums.forEach(({ time, chord }, i, strums) => {
      const end = Math.min(
        strums[i + 1]?.time ?? song.length,
        song.notes.find((note) => note.time > time)?.time ?? song.length,
      );
      addStrum(time, chord, end - time, 2);
    });
    return events.sort((a, b) => a.time - b.time);
  }

  // Soft strum on every chord change, then on each half bar while the chord lasts.
  const beat = 60 / song.baseBpm;
  const halfBar = beat * 2;
  for (const segment of chordSegments(song)) {
    const strums = [segment.start];
    // Leave at least a beat after the change so off-beat changes do not double up.
    let next = Math.ceil((segment.start + beat - 0.01) / halfBar) * halfBar;
    for (; next < segment.end - 0.01; next += halfBar) strums.push(next);
    strums.forEach((time, strum) => {
      addStrum(time, segment.chord, (strums[strum + 1] ?? segment.end) - time, 1);
    });
  }
  return events.sort((a, b) => a.time - b.time);
}

/** Karplus-Strong pluck, with an allpass filter so high notes stay in tune. */
function renderPluck(context: BaseAudioContext, midi: number): AudioBuffer {
  const { sampleRate } = context;
  const frequency = 440 * 2 ** ((midi - 69) / 12);
  const buffer = context.createBuffer(
    1,
    Math.ceil(sampleRate * PLUCK_SECONDS),
    sampleRate,
  );
  const out = buffer.getChannelData(0);

  // The averaging filter in the loop adds half a sample of delay.
  const period = sampleRate / frequency - 0.5;
  const size = Math.floor(period - 0.2);
  const fraction = period - size;
  const allpass = (1 - fraction) / (1 + fraction);
  const feedback = 10 ** (-3 / (frequency * 3.2));

  const noise = new Float32Array(size);
  let smooth = 0;
  for (let i = 0; i < size; i += 1) {
    smooth += (Math.random() * 2 - 1 - smooth) * 0.55;
    noise[i] = smooth;
  }
  // Comb out harmonics as a pick near the bridge would, and remove DC.
  const pick = Math.max(1, Math.round(size * 0.16));
  const line = noise.map(
    (value, i) => value - (noise[(i - pick + size) % size] as number),
  );

  let previous = 0;
  let allpassIn = 0;
  let allpassOut = 0;
  let peak = 0;
  for (let i = 0; i < out.length; i += 1) {
    const slot = i % size;
    const sample = line[slot] as number;
    out[i] = sample;
    peak = Math.max(peak, Math.abs(sample));
    const filtered = (sample + previous) * 0.5 * feedback;
    previous = sample;
    allpassOut = allpass * filtered + allpassIn - allpass * allpassOut;
    allpassIn = filtered;
    line[slot] = allpassOut;
  }

  const attack = Math.round(sampleRate * 0.0015);
  const fadeOut = Math.round(sampleRate * 0.2);
  for (let i = 0; i < out.length; i += 1) {
    const envelope = Math.min(1, i / attack, (out.length - i) / fadeOut);
    out[i] = ((out[i] as number) / (peak || 1)) * envelope;
  }
  return buffer;
}

/**
 * Plays a song in a loop. The AudioContext clock is the only clock: notes are
 * queued against it and `getPosition` is derived from it, so visuals cannot drift.
 */
export class GuitarEngine {
  private readonly context = new AudioContext();
  private readonly output: AudioNode;
  private readonly events: ScheduledEvent[];
  private readonly buffers = new Map<number, AudioBuffer>();
  private voices = new Set<Voice>();
  /** The last note a visitor played on each string. */
  private readonly live = new Map<number, Voice>();
  private segments: TempoSegment[] = [];
  private nextEvent = 0;
  private timer: number | undefined;
  private pausedAt = 0;
  private rate = 1;
  private easedLatency: number | undefined;

  constructor(
    private readonly song: Song,
    shapes: Record<string, ChordShape>,
  ) {
    this.events = buildEvents(song, shapes);
    this.output = this.createOutput();
    for (const event of this.events) this.bufferFor(event.midi);
  }

  play() {
    if (this.timer !== undefined) return;
    void this.context.resume();
    this.segments = [
      {
        clock: this.context.currentTime + START_DELAY,
        position: this.pausedAt,
        rate: this.rate,
      },
    ];
    this.nextEvent = this.firstEventFrom(this.pausedAt);
    this.timer = window.setInterval(() => this.schedule(), TICK_MS);
    this.schedule();
  }

  pause() {
    if (this.timer === undefined) return;
    this.pausedAt = this.getPosition();
    window.clearInterval(this.timer);
    this.timer = undefined;
    this.silence();
  }

  /** Plays one note now, cutting off whatever still rings on that string. */
  pluck(string: number, fret: number, delay = 0) {
    void this.context.resume();
    const at = this.context.currentTime + delay;
    const ringing = this.live.get(string);
    if (ringing && this.voices.has(ringing)) {
      ringing.gain.gain.cancelScheduledValues(at);
      ringing.gain.gain.setTargetAtTime(0, at, 0.012);
      ringing.source.stop(at + 0.08);
    }
    const midi = midiFor(string, fret);
    const note = { time: 0, midi, gain: 0.75, duration: LIVE_SECONDS };
    this.live.set(string, this.startVoice(note, at, 1));
  }

  setBpm(bpm: number) {
    const rate = bpm / this.song.baseBpm;
    if (rate === this.rate) return;
    this.rate = rate;
    const last = this.segments[this.segments.length - 1];
    if (this.timer === undefined || !last) return;

    const now = this.context.currentTime;
    if (now <= last.clock) {
      last.rate = rate;
    } else {
      const position = this.positionAt(now);
      const heard = now - this.latency() - 0.5;
      while ((this.segments[1]?.clock ?? Infinity) <= heard) this.segments.shift();
      this.segments.push({ clock: now, position, rate });
    }
    // Requeue notes that were placed ahead of time at the old tempo.
    this.dropQueued(now);
    this.nextEvent = this.firstEventFrom(this.positionAt(now));
    this.schedule();
  }

  /** Song position being heard right now; keeps growing across loops. */
  getPosition(): number {
    if (this.timer === undefined) return this.pausedAt;
    return Math.max(
      this.pausedAt,
      this.positionAt(this.context.currentTime - this.latency()),
    );
  }

  dispose() {
    this.pause();
    void this.context.close();
  }

  /** Browsers report a latency that wobbles by several ms, so ease towards it. */
  private latency(): number {
    const reported = this.context.outputLatency || this.context.baseLatency || 0;
    this.easedLatency ??= reported;
    this.easedLatency += (reported - this.easedLatency) * 0.03;
    return this.easedLatency;
  }

  private positionAt(clock: number): number {
    let current = this.segments[0];
    if (!current) return this.pausedAt;
    for (const segment of this.segments) {
      if (segment.clock <= clock) current = segment;
    }
    return current.position + Math.max(0, clock - current.clock) * current.rate;
  }

  private eventPosition(index: number): number {
    const count = this.events.length;
    const event = this.events[index % count] as ScheduledEvent;
    return Math.floor(index / count) * this.song.length + event.time;
  }

  private firstEventFrom(position: number): number {
    const loop = Math.floor(position / this.song.length);
    let index = Math.max(0, loop) * this.events.length;
    while (this.eventPosition(index) < position - 1e-6) index += 1;
    return index;
  }

  private schedule() {
    const segment = this.segments[this.segments.length - 1];
    if (!segment) return;
    const now = this.context.currentTime;
    for (;;) {
      const position = this.eventPosition(this.nextEvent);
      const at = segment.clock + (position - segment.position) / segment.rate;
      if (at > now + LOOK_AHEAD) return;
      // After a stalled timer, skip what was missed instead of bunching it up.
      if (at > now - 0.05) {
        const event = this.events[this.nextEvent % this.events.length] as ScheduledEvent;
        this.startVoice(event, Math.max(at, now), segment.rate);
      }
      this.nextEvent += 1;
    }
  }

  private startVoice(event: ScheduledEvent, at: number, rate: number): Voice {
    const source = this.context.createBufferSource();
    source.buffer = this.bufferFor(event.midi);
    const gain = this.context.createGain();
    const release = at + event.duration / rate;
    gain.gain.setValueAtTime(event.gain, at);
    gain.gain.setTargetAtTime(0, release, 0.05);
    if (event.vibrato) this.addVibrato(source, at, release + 0.4);
    source.connect(gain).connect(this.output);
    source.start(at);
    source.stop(release + 0.4);

    const voice = { source, gain, startAt: at };
    this.voices.add(voice);
    source.onended = () => {
      gain.disconnect();
      this.voices.delete(voice);
    };
    return voice;
  }

  /** Finger vibrato that swells in after the attack. */
  private addVibrato(source: AudioBufferSourceNode, at: number, end: number) {
    const wobble = this.context.createOscillator();
    wobble.frequency.value = 5.5;
    const cents = this.context.createGain();
    cents.gain.setValueAtTime(0, at);
    cents.gain.setTargetAtTime(14, at + 0.15, 0.15);
    wobble.connect(cents).connect(source.detune);
    wobble.start(at);
    wobble.stop(end);
  }

  private dropQueued(now: number) {
    for (const voice of this.voices) {
      if (voice.startAt < now) continue;
      voice.gain.disconnect();
      voice.source.stop();
      this.voices.delete(voice);
    }
  }

  private silence() {
    const now = this.context.currentTime;
    this.dropQueued(now);
    for (const { gain, source } of this.voices) {
      gain.gain.cancelScheduledValues(now);
      gain.gain.setTargetAtTime(0, now, 0.02);
      source.stop(now + 0.15);
    }
  }

  private bufferFor(midi: number): AudioBuffer {
    let buffer = this.buffers.get(midi);
    if (!buffer) {
      buffer = renderPluck(this.context, midi);
      this.buffers.set(midi, buffer);
    }
    return buffer;
  }

  /** Guitar body resonance, a short echo, and a limiter-style compressor. */
  private createOutput(): AudioNode {
    const { context } = this;
    const input = context.createGain();
    const body = context.createBiquadFilter();
    body.type = 'peaking';
    body.frequency.value = 210;
    body.Q.value = 0.9;
    body.gain.value = 4;
    const tone = context.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 5200;
    const echo = context.createDelay(0.5);
    echo.delayTime.value = 0.19;
    const echoLevel = context.createGain();
    echoLevel.gain.value = 0.18;
    const compressor = context.createDynamicsCompressor();
    compressor.threshold.value = -14;

    input.connect(body).connect(tone).connect(compressor);
    tone.connect(echo).connect(echoLevel).connect(compressor);
    compressor.connect(context.destination);
    return input;
  }
}
