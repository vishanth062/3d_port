import type { ChordShape, NoteEvent, Song } from '@/types/portfolio';

export interface ChordSegment {
  chord: string;
  start: number;
  end: number;
}

/** Splits an ever-growing playback position into loop number and time in the loop. */
export function wrapPosition(song: Song, position: number) {
  const loop = Math.floor(position / song.length);
  return { loop, time: position - loop * song.length };
}

/** Index of the latest note started at `time`. */
export function noteIndexAt(notes: NoteEvent[], time: number): number {
  let index = 0;
  for (let i = 0; i < notes.length; i += 1) {
    if ((notes[i] as NoteEvent).time > time) break;
    index = i;
  }
  return index;
}

const segmentCache = new WeakMap<Song, ChordSegment[]>();

/** Stretches of the song that share a chord. Read every frame, so cached per song. */
export function chordSegments(song: Song): ChordSegment[] {
  const cached = segmentCache.get(song);
  if (cached) return cached;
  const segments: ChordSegment[] = [];
  for (const note of song.notes) {
    const last = segments[segments.length - 1];
    if (last?.chord === note.chord) continue;
    if (last) last.end = note.time;
    segments.push({ chord: note.chord, start: note.time, end: song.length });
  }
  segmentCache.set(song, segments);
  return segments;
}

/** The chord sounding at `time`: the last one strummed, which rings on into the next loop. */
export function chordAt(song: Song, time: number): string | undefined {
  if (!song.strums) return chordSegments(song).find(({ end }) => time < end)?.chord;
  const strum =
    song.strums.filter((event) => event.time <= time).at(-1) ?? song.strums.at(-1);
  return strum?.chord;
}

const ENHARMONIC: Record<string, string> = {
  'A#': 'Bb',
  'C#': 'Db',
  'D#': 'Eb',
  'G#': 'Ab',
  Db: 'C#',
  Gb: 'F#',
  Ab: 'G#',
};

/** Looks a chord up by name, or by the same chord's other spelling. */
export function shapeFor(
  shapes: Record<string, ChordShape>,
  chord: string,
): ChordShape | undefined {
  if (Object.hasOwn(shapes, chord)) return shapes[chord];
  const root = chord.slice(0, 2);
  const other = Object.hasOwn(ENHARMONIC, root) ? ENHARMONIC[root] + chord.slice(2) : '';
  return Object.hasOwn(shapes, other) ? shapes[other] : undefined;
}

/** MIDI pitch of the open strings, low E to high e. */
export const OPEN_STRINGS = [40, 45, 50, 55, 59, 64] as const;

export const midiFor = (string: number, fret: number) =>
  (OPEN_STRINGS[6 - string] ?? 64) + fret;

/** Fretted notes held for a beat or longer are played, and drawn, with vibrato. */
export function hasVibrato(song: Song, note: NoteEvent): boolean {
  return (
    song.vibrato !== false && note.fret > 0 && note.duration > (60 / song.baseBpm) * 0.99
  );
}

const PITCHES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/** Such as "F#4". */
export function noteName(string: number, fret: number): string {
  const midi = midiFor(string, fret);
  return `${PITCHES[midi % 12]}${Math.floor(midi / 12) - 1}`;
}
