import type { ChordShape, NoteEvent, Song, StrumEvent } from '@/types/portfolio';

/** [string (1 = high e), fret, length in beats], played back to back. */
type Step = [string: number, fret: number, beats: number];

/** A run of sixteenth notes on the high e string; negative frets are on the B string. */
const run = (...frets: number[]): Step[] =>
  frets.map((fret) => [fret < 0 ? 2 : 1, Math.abs(fret), 0.25]);

interface Phrase {
  chord: string;
  steps: Step[];
  strum?: string;
}

const karzPhrases: Phrase[] = [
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

/** Low chugging rhythm on one note: a long and two shorts, twice. */
const gallop = (string: number, fret: number): Step[] =>
  [0.5, 0.25, 0.25, 0.5, 0.25, 0.25].map((beats) => [string, fret, beats]);

/** The same rhythm climbing through three notes at a time. */
const climb = (...notes: [string: number, fret: number][]): Step[] =>
  notes.map(([string, fret], i) => [string, fret, i % 3 === 0 ? 0.5 : 0.25]);

/** "Launch Window": an original tune written for this site. */
const launchPhrases: Phrase[] = [
  // Bars 1–4: engines start, low on the neck.
  { chord: 'Dm', steps: [...gallop(5, 5), [4, 3, 0.5], [4, 5, 0.5], [4, 7, 1]] },
  { chord: 'Bb', steps: [...gallop(5, 1), [5, 5, 0.5], [4, 3, 0.5], [3, 3, 1]] },
  { chord: 'C', steps: [...gallop(5, 3), [4, 2, 0.5], [4, 5, 0.5], [3, 5, 1]] },
  {
    chord: 'A7',
    steps: [...gallop(5, 0), [4, 2, 0.5], [4, 5, 0.5], [4, 7, 0.5], [3, 6, 0.5]],
  },
  // Bars 5–12: the fanfare.
  {
    chord: 'Dm',
    steps: [
      [2, 10, 0.5],
      [1, 10, 1],
      [1, 12, 0.5],
      [1, 13, 2],
    ],
  },
  {
    chord: 'Bb',
    steps: [
      [1, 13, 0.5],
      [1, 12, 0.5],
      [1, 10, 1],
      [2, 11, 2],
    ],
  },
  {
    chord: 'F',
    steps: [
      [2, 13, 0.5],
      [1, 13, 1],
      [1, 15, 0.5],
      [1, 17, 2],
    ],
  },
  {
    chord: 'C',
    steps: [
      [1, 15, 0.75],
      [1, 13, 0.75],
      [1, 12, 0.5],
      [2, 13, 2],
    ],
  },
  {
    chord: 'Gm',
    steps: [
      [2, 11, 0.5],
      [1, 10, 1],
      [1, 13, 0.5],
      [1, 15, 2],
    ],
  },
  {
    chord: 'Dm',
    steps: [
      [1, 17, 0.75],
      [1, 15, 0.75],
      [1, 13, 0.5],
      [1, 10, 2],
    ],
  },
  {
    chord: 'Bb',
    steps: [
      [1, 10, 0.5],
      [1, 13, 0.5],
      [1, 12, 0.5],
      [1, 10, 0.5],
      [2, 13, 0.5],
      [1, 10, 0.5],
      [2, 11, 1],
    ],
  },
  {
    chord: 'A7',
    steps: [
      [2, 10, 0.5],
      [2, 14, 0.5],
      [1, 12, 0.5],
      [1, 15, 0.5],
      [1, 12, 1],
      [2, 14, 1],
    ],
  },
  // Bars 13–16: lift-off.
  {
    chord: 'Dm',
    steps: [
      ...climb([3, 7], [3, 10], [2, 10], [3, 10], [2, 10], [1, 10]),
      ...climb([2, 10], [1, 10], [1, 13]),
      [1, 17, 1],
    ],
  },
  {
    chord: 'Gm',
    steps: [
      ...climb([3, 12], [2, 11], [1, 10], [2, 11], [1, 10], [1, 15]),
      ...climb([1, 10], [1, 15], [1, 18]),
      [1, 15, 1],
    ],
  },
  {
    chord: 'Bb',
    steps: [
      ...climb([3, 10], [2, 11], [1, 10], [2, 11], [1, 10], [1, 13]),
      ...climb([1, 10], [1, 13], [1, 18]),
      [1, 13, 1],
    ],
  },
  {
    chord: 'A7',
    steps: [
      ...climb([2, 10], [2, 14], [1, 12], [2, 14], [1, 12], [1, 15]),
      ...climb([1, 12], [1, 15], [1, 17]),
      [1, 17, 1],
    ],
  },
];

/** Every note is on the high e string; the gap after each phrase is filled by strums. */
const countdownPhrases: Phrase[] = [
  {
    chord: 'Em',
    steps: [
      [1, 7, 0.25],
      [1, 5, 0.25],
      [1, 7, 1],
      [1, 0, 1],
    ],
    strum: 'C',
  },
  {
    chord: 'C',
    steps: [
      [1, 8, 0.25],
      [1, 7, 0.25],
      [1, 8, 0.5],
      [1, 7, 0.5],
      [1, 5, 1],
    ],
    strum: 'Am',
  },
  {
    chord: 'Am',
    steps: [
      [1, 8, 0.25],
      [1, 7, 0.25],
      [1, 8, 1],
      [1, 0, 1],
    ],
    strum: 'D',
  },
  {
    chord: 'D',
    steps: [
      [1, 5, 0.25],
      [1, 3, 0.25],
      [1, 5, 0.5],
      [1, 3, 0.5],
      [1, 2, 0.5],
      [1, 5, 0.5],
    ],
    strum: 'Em',
  },
];

/**
 * Lays the phrases end to end; the loop is exactly as long as they are. A phrase with a
 * `strum` is followed by that chord on three eighth notes.
 */
function buildSong(
  details: Omit<Song, 'beatsPerBar' | 'length' | 'notes' | 'strums'>,
  phrases: Phrase[],
): Song {
  const secondsPerBeat = 60 / details.baseBpm;
  let beat = 0;
  const strums: StrumEvent[] = [];
  const notes = phrases.flatMap(({ chord, steps, strum }) => {
    const phrase = steps.map(([string, fret, beats]): NoteEvent => {
      const note = {
        time: beat * secondsPerBeat,
        string,
        fret,
        duration: beats * secondsPerBeat,
        chord,
      };
      beat += beats;
      return note;
    });
    for (let i = 0; strum && i < 3; i += 1) {
      strums.push({ time: beat * secondsPerBeat, chord: strum });
      beat += 0.5;
    }
    return phrase;
  });
  return {
    ...details,
    beatsPerBar: 4,
    length: beat * secondsPerBeat,
    notes,
    ...(strums.length > 0 && { strums }),
  };
}

/**
 * The tunes in the picker; the first is loaded to begin with. Each one's `notes` drive
 * its audio, fretboard, tab strip and chord card.
 */
export const songs: [Song, ...Song[]] = [
  buildSong(
    {
      title: 'Guess the Song?',
      key: 'E minor',
      baseBpm: 105,
      credits: [
        { label: 'Song', value: 'Karz Theme (“Ek Haseena Thi”)' },
        { label: 'Film', value: 'Karz (1980)' },
        { label: 'Composers', value: 'Laxmikant–Pyarelal' },
        { label: 'Guitar', value: 'Gorakh Sharma' },
      ],
    },
    karzPhrases,
  ),
  buildSong(
    { title: 'Launch Window', key: 'D minor', baseBpm: 126, credits: [] },
    launchPhrases,
  ),
  buildSong(
    {
      title: 'The Final Countdown',
      key: 'E minor',
      baseBpm: 110,
      credits: [
        { label: 'Song', value: 'The Final Countdown' },
        { label: 'Band', value: 'Europe' },
        { label: 'Album', value: 'The Final Countdown (1986)' },
        { label: 'Composer', value: 'Joey Tempest' },
      ],
    },
    countdownPhrases,
  ),
];

/**
 * Shapes within the first four frets, which is all the chord card shows. Every chord
 * in `songs` needs one; an uploaded chord without one is named but not strummed.
 */
export const chordShapes: Record<string, ChordShape> = {
  A: [null, 0, 2, 2, 2, 0],
  Bb: [null, 1, 3, 3, 3, 1],
  B: [null, 2, 4, 4, 4, 2],
  C: [null, 3, 2, 0, 1, 0],
  Db: [null, 4, 3, 1, 2, 1],
  D: [null, null, 0, 2, 3, 2],
  Eb: [null, null, 1, 3, 4, 3],
  E: [0, 2, 2, 1, 0, 0],
  F: [1, 3, 3, 2, 1, 1],
  'F#': [2, 4, 4, 3, 2, 2],
  G: [3, 2, 0, 0, 0, 3],
  Ab: [4, 3, 1, 1, 1, 4],
  Am: [null, 0, 2, 2, 1, 0],
  Bbm: [null, 1, 3, 3, 2, 1],
  Bm: [null, 2, 4, 4, 3, 2],
  Cm: [null, 3, 1, 0, 1, 3],
  'C#m': [null, 4, 2, 1, 2, 0],
  Dm: [null, null, 0, 2, 3, 1],
  Ebm: [null, null, 1, 3, 4, 2],
  Em: [0, 2, 2, 0, 0, 0],
  Fm: [1, 3, 3, 1, 1, 1],
  'F#m': [2, 4, 4, 2, 2, 2],
  Gm: [null, null, 0, 3, 3, 3],
  'G#m': [4, 2, 1, 1, 0, null],
  A7: [null, 0, 2, 0, 2, 0],
  B7: [null, 2, 1, 2, 0, 2],
  C7: [null, 3, 2, 3, 1, 0],
  D7: [null, null, 0, 2, 1, 2],
  E7: [0, 2, 0, 1, 0, 0],
  F7: [1, 3, 1, 2, 1, 1],
  G7: [3, 2, 0, 0, 0, 1],
  Am7: [null, 0, 2, 0, 1, 0],
  Dm7: [null, null, 0, 2, 1, 1],
  Em7: [0, 2, 0, 0, 0, 0],
  Cmaj7: [null, 3, 2, 0, 0, 0],
  Dmaj7: [null, null, 0, 2, 2, 2],
  Fmaj7: [null, null, 3, 2, 1, 0],
  Gmaj7: [3, 2, 0, 0, 0, 2],
};
