import type { NoteEvent, Song, SongCredit } from '@/types/portfolio';

export const MAX_FILE_BYTES = 1024 * 1024;
export const MAX_NOTES = 2000;
const MAX_SECONDS = 20 * 60;
const DEFAULT_BPM = 105;
const LAST_FRET = 22;
/** The camera and tab strip look one loop either side, so a loop cannot be tiny. */
const MIN_LOOP_SECONDS = 4;

type Fields = Record<string, unknown>;

export type TuneResult = { song: Song } | { errors: string[] };

const isObject = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const text = (value: unknown, limit = 80) =>
  typeof value === 'string' ? value.trim().slice(0, limit) : '';

const isPositive = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

const LENGTHS: Record<string, number> = {
  whole: 4,
  half: 2,
  quarter: 1,
  eighth: 0.5,
  sixteenth: 0.25,
  'thirty-second': 0.125,
};

/** A length in beats, from a number or a name such as "dotted quarter". */
function beatsOf(value: unknown): number | null {
  if (isPositive(value)) return value;
  const name = text(value).toLowerCase();
  const dotted = /^dotted[\s-]+/.test(name);
  const plain = name.replace(/^dotted[\s-]+/, '');
  if (!Object.hasOwn(LENGTHS, plain)) return null;
  return (LENGTHS[plain] as number) * (dotted ? 1.5 : 1);
}

/** 1 (high e) to 6 (low E), from a number or a string name. */
function stringOf(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value >= 1 && value <= 6 ? value : null;
  }
  const name = text(value);
  if (/^[1-6]$/.test(name)) return Number(name);
  const index = ['e', 'B', 'G', 'D', 'A', 'E'].indexOf(name);
  return index < 0 ? null : index + 1;
}

function beatsPerBarOf(file: Fields): number {
  if (isPositive(file.beatsPerBar) && file.beatsPerBar <= 16) return file.beatsPerBar;
  const match = /^(\d{1,2})\/(2|4|8|16)$/.exec(text(file.time_signature));
  const beats = match ? (Number(match[1]) * 4) / Number(match[2]) : 0;
  return beats >= 1 ? beats : 4;
}

function creditsOf(file: Fields): SongCredit[] {
  const labels: [key: string, label: string][] = [
    ['artist', 'Artist'],
    ['film', 'Film'],
    ['composer', 'Composer'],
    ['composers', 'Composers'],
    ['guitarist', 'Guitar'],
  ];
  return labels.flatMap(([key, label]) => {
    const raw = file[key];
    const value = Array.isArray(raw)
      ? raw
          .map((item) => text(item))
          .filter(Boolean)
          .slice(0, 6)
          .join(', ')
      : text(raw);
    return value ? [{ label, value }] : [];
  });
}

/** Loop length that ends on a bar line after the last note. */
export function loopLength(notes: NoteEvent[], bpm: number, beatsPerBar: number): number {
  const bar = (60 / bpm) * beatsPerBar;
  const end = notes.reduce((last, note) => Math.max(last, note.time + note.duration), 0);
  return Math.max(1, Math.ceil((Math.max(end, MIN_LOOP_SECONDS) - 0.01) / bar)) * bar;
}

/**
 * Reads a tune in either layout: notes with a `time` in seconds, or notes without one
 * that follow each other and give their length in beats or by name.
 */
export function parseTune(source: string): TuneResult {
  if (source.length > MAX_FILE_BYTES)
    return { errors: ['The file is larger than 1 MB.'] };
  let data: unknown;
  try {
    data = JSON.parse(source);
  } catch {
    return { errors: ['This is not a valid JSON file.'] };
  }

  const file: Fields = Array.isArray(data) ? { notes: data } : isObject(data) ? data : {};
  const raw: unknown = file.notes;
  if (!Array.isArray(raw) || raw.length === 0) {
    return { errors: ['The file needs a "notes" list with at least one note.'] };
  }
  if (raw.length > MAX_NOTES) {
    return { errors: [`The tune has ${raw.length} notes; the limit is ${MAX_NOTES}.`] };
  }

  const errors: string[] = [];
  const bpm = file.bpm ?? file.tempo_bpm ?? DEFAULT_BPM;
  if (!isPositive(bpm) || bpm < 30 || bpm > 300) {
    return { errors: ['The BPM must be a number from 30 to 300.'] };
  }
  const tuning = (Array.isArray(file.tuning) ? file.tuning.join('') : text(file.tuning))
    .replace(/[\s,-]/g, '')
    .toUpperCase();
  if (tuning && tuning !== 'EADGBE') {
    errors.push('Only standard tuning (E A D G B e) is supported.');
  }

  const timed = raw.some((note) => isObject(note) && note.time !== undefined);
  const notes: NoteEvent[] = [];
  let beat = 0;
  raw.forEach((note: unknown, i) => {
    const fail = (problem: string) => errors.push(`Note ${i + 1}: ${problem}.`);
    if (!isObject(note)) {
      fail('must be an object');
      return;
    }
    const { fret } = note;
    const string = stringOf(note.string);
    if (string === null) fail('string must be 1 to 6, or one of e B G D A E');
    const fretOk =
      typeof fret === 'number' &&
      Number.isInteger(fret) &&
      fret >= 0 &&
      fret <= LAST_FRET;
    if (!fretOk) fail(`fret must be a whole number from 0 to ${LAST_FRET}`);

    let time: number | null = null;
    let duration: number | null = null;
    if (timed) {
      if (typeof note.time === 'number' && note.time >= 0) time = note.time;
      else fail('time must be a number of seconds, 0 or more');
      if (isPositive(note.duration)) duration = note.duration;
      else fail('duration must be a number of seconds above 0');
    } else {
      const beats = beatsOf(note.duration);
      if (beats === null) {
        fail('duration must be a number of beats or a name such as "quarter"');
      } else {
        time = (beat * 60) / bpm;
        duration = (beats * 60) / bpm;
        beat += beats;
      }
    }
    if (string === null || !fretOk || time === null || duration === null) return;
    if (time + duration > MAX_SECONDS) {
      fail('ends after the 20 minute limit');
      return;
    }
    notes.push({ time, string, fret, duration, chord: text(note.chord, 12) });
  });
  if (errors.length > 0) return { errors };

  notes.sort((a, b) => a.time - b.time);
  const beatsPerBar = beatsPerBarOf(file);
  return {
    song: {
      title: text(file.title) || 'Your tune',
      key: text(file.key, 24),
      baseBpm: bpm,
      beatsPerBar,
      length: loopLength(notes, bpm, beatsPerBar),
      notes,
      vibrato: file.vibrato !== false,
      credits: creditsOf(file),
    },
  };
}

/** Writes a tune in the timed layout that `parseTune` reads. */
export function serializeTune(song: Song): string {
  const round = (seconds: number) => Math.round(seconds * 1000) / 1000;
  const { title, key, baseBpm, beatsPerBar, vibrato } = song;
  const notes = song.notes.map(({ time, string, fret, duration, chord }) => ({
    time: round(time),
    string,
    fret,
    duration: round(duration),
    ...(chord ? { chord } : {}),
  }));
  return JSON.stringify(
    { title, key, bpm: baseBpm, beatsPerBar, vibrato: vibrato !== false, notes },
    null,
    2,
  );
}
