import type { NoteEvent, Song } from '@/types/portfolio';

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

export function chordSegments(song: Song): ChordSegment[] {
  const segments: ChordSegment[] = [];
  for (const note of song.notes) {
    const last = segments[segments.length - 1];
    if (last?.chord === note.chord) continue;
    if (last) last.end = note.time;
    segments.push({ chord: note.chord, start: note.time, end: song.length });
  }
  return segments;
}

/** Notes held for a beat or longer are played, and drawn, with vibrato. */
export function hasVibrato(song: Song, note: NoteEvent): boolean {
  return note.duration > (60 / song.baseBpm) * 0.99;
}
