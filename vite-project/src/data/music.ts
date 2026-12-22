import type { ChordShape, NoteEvent, Song } from '@/types/portfolio';

const BASE_BPM = 105;
const LOOP_BEATS = 44;
const SECONDS_PER_BEAT = 60 / BASE_BPM;

/** [string (1 = high e), fret, length in beats], played back to back. */
type Step = [string: number, fret: number, beats: number];

/** A run of sixteenth notes on the high e string; negative frets are on the B string. */
const run = (...frets: number[]): Step[] =>
  frets.map((fret) => [fret < 0 ? 2 : 1, Math.abs(fret), 0.25]);

const phrases: { chord: string; steps: Step[] }[] = [
  // Bars 1–4: fast intro. The last three notes of bar 1 and the first three of bar 2
  // were missing from the reference recording and are filled in from the pattern.
  {
    chord: 'Em',
    steps: run(15, 14, 15, 14, 12, 14, 12, 14, 15, 14, 12, 15, 14, 12, 14, 12),
  },
  {
    chord: 'D',
    steps: run(14, 12, 14, 12, 10, 12, 10, 12, 14, 12, 10, 14, 12, 10, 12, 10),
  },
  { chord: 'C', steps: run(12, 10, 12, 10, 8, 10, 8, 10, 12, 10, 8, 12, 10, 8, 7, -10) },
  { chord: 'B7', steps: run(7, 7, 7, 7, 7, 7, 7, 7, 8, 7, -10, 7, 10, 8, 7, -10) },
  // Bars 5–11: main theme.
  {
    chord: 'Em',
    steps: [
      [2, 7, 1],
      [3, 9, 0.5],
      [2, 7, 1],
      [2, 8, 1.5],
      [2, 7, 1],
      [3, 9, 0.5],
      [2, 7, 1],
      [2, 8, 1.5],
    ],
  },
  {
    chord: 'C',
    steps: [
      [2, 7, 1],
      [3, 9, 0.5],
      [2, 7, 1],
      [2, 8, 1],
    ],
  },
  {
    chord: 'Em',
    steps: [
      [3, 9, 3.25],
      [3, 8, 0.25],
      [3, 9, 1],
      [3, 9, 1],
      [3, 6, 0.5],
      [3, 9, 1],
      [2, 7, 1],
    ],
  },
  {
    chord: 'B7',
    steps: [
      [3, 8, 2.5],
      [3, 8, 0.75],
      [3, 9, 0.75],
      [2, 7, 0.5],
      [3, 9, 0.25],
    ],
  },
  {
    chord: 'Em',
    steps: [
      [2, 7, 1.25],
      [3, 9, 2.5],
    ],
  },
];

function toNoteEvents(): NoteEvent[] {
  let beat = 0;
  return phrases.flatMap(({ chord, steps }) =>
    steps.map(([string, fret, beats]) => {
      const note = {
        time: beat * SECONDS_PER_BEAT,
        string,
        fret,
        duration: beats * SECONDS_PER_BEAT,
        chord,
      };
      beat += beats;
      return note;
    }),
  );
}

/** Audio, fretboard, tab strip and chord card are all driven by `song.notes`. */
export const song: Song = {
  title: 'Guess the Song?',
  key: 'E minor',
  baseBpm: BASE_BPM,
  beatsPerBar: 4,
  length: LOOP_BEATS * SECONDS_PER_BEAT,
  notes: toNoteEvents(),
  credits: [
    { label: 'Song', value: 'Karz Theme (“Ek Haseena Thi”)' },
    { label: 'Film', value: 'Karz (1980)' },
    { label: 'Composers', value: 'Laxmikant–Pyarelal' },
    { label: 'Guitar', value: 'Gorakh Sharma' },
  ],
};

/** Every chord named in the notes needs a shape here. */
export const chordShapes: Record<string, ChordShape> = {
  Em: [0, 2, 2, 0, 0, 0],
  D: [null, null, 0, 2, 3, 2],
  C: [null, 3, 2, 0, 1, 0],
  B7: [null, 2, 1, 2, 0, 2],
};
