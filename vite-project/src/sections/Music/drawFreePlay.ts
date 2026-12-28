import {
  AMBER,
  createCamera,
  DISPLAY,
  drawBackdrop,
  drawCard,
  drawCoin,
  drawGlow,
  drawNeck,
  drawRipples,
  drawStrings,
  fretV,
  LAST_FRET,
  NECK_HALF,
  noteV,
  smooth,
  STRING_GAP,
  stringX,
  wideness,
  zoomToFit,
  type Frame,
  type Pluck,
} from './drawFretboard';
import { noteName } from './songTimeline';

/** Keyboard keys for the frets in view, from the lowest. */
export const FRET_KEYS = ['S', 'D', 'F', 'G', 'H', 'J', 'K', 'L'];
export const STRING_NAMES = ['high e', 'B', 'G', 'D', 'A', 'low E'];

/** How far the board is drawn past the centre; much more would pass the camera. */
const BOARD_REACH = 330;
/** Room left of the nut, where a tap plays the open string. */
const NUT_ROOM = 14;
const RING_SECONDS = 2.5;

export interface FreePlayView {
  frame: Frame;
  /** Lowest fret in view. */
  first: number;
  /** At most one per string. */
  plucks: Pluck[];
  last: { string: number; fret: number } | null;
  /** The string the keyboard plays, or null while it is not in use. */
  keyString: number | null;
  /** Seconds recorded so far, or null. */
  recorded: number | null;
  reducedMotion: boolean;
}

/** How many frets fit in view: a hand position on a phone, two on a wide screen. */
export const fretsInView = (frame: Frame) =>
  wideness(frame.width / frame.height) > 0.5 ? 8 : 4;

export const highestFirst = (frame: Frame) => LAST_FRET - fretsInView(frame) + 1;

function cameraAt(frame: Frame, first: number) {
  const from = first === 1 ? -NUT_ROOM : fretV(first - 1);
  const to = fretV(first + fretsInView(frame) - 1);
  const centre = (from + to) / 2;
  const camera = createCamera(frame, centre, zoomToFit(frame, (to - from) / 2));
  return { ...camera, boardEnd: centre + BOARD_REACH };
}

/**
 * What lies under a point of the picture. `across` is a fractional string number and
 * runs past 1 and 6 beside the neck; null means there is no fret there.
 */
export function boardAt(
  frame: Frame,
  first: number,
  x: number,
  y: number,
): { across: number; fret: number } | null {
  const spot = cameraAt(frame, first).unproject(x, y);
  // Anywhere past the last fret there is nothing to press.
  if (spot.v < -40 || spot.v > fretV(LAST_FRET)) return null;
  if (Math.abs(spot.x) > NECK_HALF + 12) return null;
  let fret = 0;
  while (fretV(fret) < spot.v - 1.5) fret += 1;
  return { across: 3.5 - spot.x / STRING_GAP, fret: Math.min(fret, LAST_FRET) };
}

export function drawFreePlay(ctx: CanvasRenderingContext2D, view: FreePlayView) {
  const { frame, first, last, keyString, recorded, reducedMotion } = view;
  const { project, boardEnd } = cameraAt(frame, first);
  const ringing = view.plucks.filter(({ age }) => age < RING_SECONDS);

  drawBackdrop(ctx, frame);
  drawNeck(
    ctx,
    project,
    boardEnd,
    ringing.map(({ fret }) => fret),
  );
  drawStrings(ctx, project, boardEnd, frame.width, reducedMotion ? [] : ringing);

  if (keyString !== null) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    FRET_KEYS.slice(0, fretsInView(frame)).forEach((key, i) => {
      const p = project(stringX(keyString), noteV(first + i));
      ctx.fillStyle = 'rgba(8, 24, 23, 0.82)';
      ctx.strokeStyle = `rgba(${AMBER}, 0.8)`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3.4 * p.scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffd092';
      ctx.font = `600 ${Math.round(3.6 * p.scale)}px ${DISPLAY}`;
      ctx.fillText(key, p.x, p.y + 0.2 * p.scale);
    });
  }

  for (const pluck of ringing) {
    const level = 1 - smooth(pluck.age / RING_SECONDS);
    const origin = project(stringX(pluck.string), noteV(pluck.fret));
    drawGlow(ctx, origin, level);
    if (!reducedMotion) drawRipples(ctx, origin, pluck.age);
    const pulse = reducedMotion ? 1 : 1 + 0.25 * Math.exp(-pluck.age * 9);
    drawCoin(ctx, project, pluck, Math.min(1, level * 1.6), pulse);
  }

  const place = last?.fret === 0 ? 'open' : `fret ${last?.fret}`;
  drawCard(ctx, frame, {
    label: 'Note',
    value: last ? noteName(last.string, last.fret) : '–',
    title: last ? `${STRING_NAMES[last.string - 1]}, ${place}` : 'Tap any fret',
    badges:
      recorded === null
        ? ['Drag to strum']
        : [
            `Recording ${Math.floor(recorded / 60)}:${String(Math.floor(recorded % 60)).padStart(2, '0')}`,
          ],
  });
}
