import { useCallback, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import type { NoteEvent, Song } from '@/types/portfolio';
import {
  boardAt,
  drawFreePlay,
  FRET_KEYS,
  fretsInView,
  highestFirst,
} from './drawFreePlay';
import { frameFor, type Frame } from './drawFretboard';
import type { GuitarEngine } from './guitarEngine';
import { loopLength, MAX_NOTES } from './tuneFile';

const RECORDING_BPM = 105;
const MAX_RECORDING_SECONDS = 5 * 60;
const RING_SECONDS = 2.5;
const STRUM_GAP_SECONDS = 0.014;

interface Struck {
  string: number;
  fret: number;
  /** `performance.now()` in seconds. */
  at: number;
}

interface Drag {
  fret: number;
  /** Last string crossed; 0 and 7 are beside the neck. */
  string: number;
}

const now = () => performance.now() / 1000;

/** Turns what was played into a tune that starts at its first note. */
function toSong(struck: Struck[], stoppedAt: number): Song | null {
  const sorted = [...struck].sort((a, b) => a.at - b.at);
  const start = sorted[0]?.at;
  if (start === undefined) return null;
  const notes: NoteEvent[] = sorted.map((note, i) => {
    const next = sorted.slice(i + 1).find(({ string }) => string === note.string);
    const end = Math.min(next?.at ?? stoppedAt, note.at + RING_SECONDS);
    return {
      time: note.at - start,
      string: note.string,
      fret: note.fret,
      duration: Math.max(0.05, end - note.at),
      chord: '',
    };
  });
  return {
    title: 'My recording',
    key: '',
    baseBpm: RECORDING_BPM,
    beatsPerBar: 4,
    length: loopLength(notes, RECORDING_BPM, 4),
    notes,
    vibrato: false,
    credits: [],
  };
}

/** Lets a visitor play the drawn guitar by pointer or keyboard, and record it. */
export function useFreePlay(getEngine: () => GuitarEngine) {
  const [first, setFirst] = useState(1);
  const [recording, setRecording] = useState(false);
  const [recorded, setRecorded] = useState<Song | null>(null);
  const struck = useRef(new Map<number, Struck>());
  const last = useRef<Struck | null>(null);
  const drags = useRef(new Map<number, Drag>());
  const take = useRef<Struck[] | null>(null);
  const keyString = useRef(2);
  const keyFret = useRef(0);
  const usingKeys = useRef(false);

  const stopRecording = useCallback(() => {
    if (!take.current) return;
    setRecorded(toSong(take.current, now()));
    take.current = null;
    setRecording(false);
  }, []);

  useEffect(() => {
    if (!recording) return;
    const timer = window.setTimeout(stopRecording, MAX_RECORDING_SECONDS * 1000);
    return () => window.clearTimeout(timer);
  }, [recording, stopRecording]);

  const startRecording = () => {
    take.current = [];
    setRecorded(null);
    setRecording(true);
  };

  /** `eventTime` is when the visitor acted, which a busy page may handle late. */
  const pluck = (string: number, fret: number, eventTime: number, delay = 0) => {
    getEngine().pluck(string, fret, delay);
    const note = { string, fret, at: eventTime / 1000 + delay };
    struck.current.set(string, note);
    last.current = note;
    take.current?.push(note);
    if (take.current && take.current.length >= MAX_NOTES) stopRecording();
  };

  const move = (frame: Frame, frets: number) =>
    setFirst((from) => Math.min(highestFirst(frame), Math.max(1, from + frets)));

  /** A point of the event in drawing units, and the frame it belongs to. */
  const locate = (event: PointerEvent<HTMLCanvasElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const frame = frameFor(box.width, box.height);
    return boardAt(
      frame,
      Math.min(first, highestFirst(frame)),
      ((event.clientX - box.left) / box.width) * frame.width,
      ((event.clientY - box.top) / box.height) * frame.height,
    );
  };

  const onPointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0) return;
    usingKeys.current = false;
    const spot = locate(event);
    if (!spot) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    // Starting beside the neck readies a strum without sounding a note.
    const string = Math.min(7, Math.max(0, Math.round(spot.across)));
    drags.current.set(event.pointerId, { fret: spot.fret, string });
    if (string >= 1 && string <= 6) pluck(string, spot.fret, event.timeStamp);
  };

  const onPointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    const drag = drags.current.get(event.pointerId);
    const spot = drag && locate(event);
    if (!drag || !spot) return;
    // Past the midpoint by a margin, so a shaky finger does not repeat a string.
    while (Math.abs(spot.across - drag.string) > 0.65) {
      const next = drag.string + Math.sign(spot.across - drag.string);
      if (next < 0 || next > 7) break;
      drag.string = next;
      // The whole strum keeps the fret it began on, like a barre.
      if (next >= 1 && next <= 6) pluck(next, drag.fret, event.timeStamp);
    }
  };

  const endDrag = (event: PointerEvent<HTMLCanvasElement>) => {
    drags.current.delete(event.pointerId);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLCanvasElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const { clientWidth, clientHeight } = event.currentTarget;
    const frame = frameFor(clientWidth, clientHeight);
    const lowest = Math.min(first, highestFirst(frame));
    const index = FRET_KEYS.slice(0, fretsInView(frame)).indexOf(event.code.slice(3));

    if (event.code === 'ArrowUp') keyString.current = Math.max(1, keyString.current - 1);
    else if (event.code === 'ArrowDown')
      keyString.current = Math.min(6, keyString.current + 1);
    else if (event.code === 'ArrowLeft') move(frame, -1);
    else if (event.code === 'ArrowRight') move(frame, 1);
    else if (event.code === 'Space') {
      if (!event.repeat) {
        for (let i = 0; i < 6; i += 1) {
          pluck(6 - i, keyFret.current, event.timeStamp, i * STRUM_GAP_SECONDS);
        }
      }
    } else if (event.code === 'KeyA' || index >= 0) {
      if (!event.repeat) {
        keyFret.current = index >= 0 ? lowest + index : 0;
        pluck(keyString.current, keyFret.current, event.timeStamp);
      }
    } else return;
    usingKeys.current = true;
    event.preventDefault();
  };

  const draw = useCallback(
    (ctx: CanvasRenderingContext2D, frame: Frame, reducedMotion: boolean) => {
      const time = now();
      const start = take.current?.[0]?.at ?? time;
      const focused = document.activeElement === ctx.canvas;
      const keys = focused && (usingKeys.current || ctx.canvas.matches(':focus-visible'));
      drawFreePlay(ctx, {
        frame,
        first: Math.min(first, highestFirst(frame)),
        plucks: [...struck.current.values()]
          .map(({ string, fret, at }) => ({ string, fret, age: time - at }))
          .filter(({ age }) => age >= 0),
        last: last.current,
        keyString: keys ? keyString.current : null,
        recorded: take.current ? Math.max(0, time - start) : null,
        reducedMotion,
      });
    },
    [first],
  );

  return {
    draw,
    move,
    recording,
    recorded,
    startRecording,
    stopRecording,
    canvasProps: {
      onPointerDown,
      onPointerMove,
      onPointerUp: endDrag,
      onPointerCancel: endDrag,
      onKeyDown,
    },
  };
}
