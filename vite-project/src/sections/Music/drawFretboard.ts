import type { ChordShape, NoteEvent, Song } from '@/types/portfolio';
import {
  chordAt,
  hasVibrato,
  noteIndexAt,
  noteName,
  shapeFor,
  wrapPosition,
} from './songTimeline';

/** Size of the picture in drawing units: 1080×1920 at 9:16. */
export interface Frame {
  width: number;
  height: number;
}

const FRAME_WIDTH = 1080;
const FRAME_HEIGHT = 1920;
const WIDE_HEIGHT = 1560;
/** Room for the chord card at the bottom of the frame. */
const CARD_SPACE = 400;

export interface DrawOptions {
  frame: Frame;
  bpm: number;
  shapes: Record<string, ChordShape>;
  reducedMotion: boolean;
}

interface Point {
  x: number;
  y: number;
  /** Pixels per millimetre at this depth. */
  scale: number;
}

type Project = (x: number, v: number) => Point;

export interface Camera {
  project: Project;
  /** The board position under a point of the picture; the reverse of `project`. */
  unproject: (x: number, y: number) => { x: number; v: number };
}

/** A string set ringing `age` seconds ago. */
export interface Pluck {
  string: number;
  fret: number;
  age: number;
}

interface Spot {
  x: number;
  v: number;
  /** Height above the board during a jump, in millimetres. */
  lift: number;
}

export const DISPLAY = "'Space Grotesk', 'Segoe UI', sans-serif";
export const AMBER = '255, 179, 71';

// Fretboard geometry in millimetres; v runs from the nut towards the bridge.
const SCALE_LENGTH = 648;
export const LAST_FRET = 22;
export const NECK_HALF = 27;
export const STRING_GAP = 8.6;
const BALL_RADIUS = 2.7;
/** Resting height, so the ball does not hide the fret number. */
const BALL_HOVER = 7.5;
const NECK_ANGLE = -1.02;
/** Closer to level, so the neck spans a wide screen. */
const WIDE_NECK_ANGLE = -1.44;
const NECK_END = 470;
/** Far enough behind the nut to run off the picture. */
const HEAD_START = -150;
const INLAYS = [3, 5, 7, 9, 12, 15, 17, 19, 21];
/** Half-thickness, high e first. Exaggerated a little so strings read on a phone. */
const STRING_RADIUS = [0.32, 0.4, 0.5, 0.66, 0.82, 1];

export const fretV = (fret: number) => SCALE_LENGTH * (1 - 2 ** (-fret / 12));
export const stringX = (string: number) => (3.5 - string) * STRING_GAP;
/** Fingers sit just behind the fret. */
export const noteV = (fret: number) =>
  fret === 0 ? 0 : fretV(fret - 1) + (fretV(fret) - fretV(fret - 1)) * 0.6;

const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));
export const smooth = (value: number) => {
  const t = clamp(value);
  return t * t * (3 - 2 * t);
};

/** 0 for a 9:16 or taller frame, 1 for 16:9 or wider. */
export const wideness = (aspect: number) => smooth((aspect - 9 / 16) / (16 / 9 - 9 / 16));

/** Drawing units that fill an area of this shape without bars or stretching. */
export function frameFor(width: number, height: number): Frame {
  const aspect = width / height;
  if (aspect <= FRAME_WIDTH / FRAME_HEIGHT) {
    return { width: FRAME_WIDTH, height: FRAME_WIDTH / aspect };
  }
  const units = FRAME_HEIGHT + (WIDE_HEIGHT - FRAME_HEIGHT) * wideness(aspect);
  return { width: units * aspect, height: units };
}

/**
 * Smoothed view of the notes around `time`: each note counts by how much of a soft
 * window it fills, so the camera anticipates moves and never jerks.
 */
function cameraFocus(song: Song, time: number) {
  const reach = 1.6;
  const cumulative = (at: number) => smooth((at - time) / (2 * reach) + 0.5);
  let mean = 0;
  let square = 0;
  let total = 0;
  const { notes, length } = song;
  for (let loop = -1; loop <= 1; loop += 1) {
    const shift = loop * length;
    if (shift > time + reach || shift + length < time - reach) continue;
    // Only the notes inside the window count, and uploaded tunes can have thousands.
    for (let i = noteIndexAt(notes, time - reach - shift); i < notes.length; i += 1) {
      const note = notes[i] as NoteEvent;
      // A rest before the first note belongs to that note.
      const start = (i === 0 ? 0 : note.time) + shift;
      if (start > time + reach) break;
      const end = (notes[i + 1]?.time ?? length) + shift;
      const weight = cumulative(end) - cumulative(start);
      const v = noteV(note.fret);
      mean += v * weight;
      square += v * v * weight;
      total += weight;
    }
  }
  mean /= total;
  return { v: mean, spread: Math.sqrt(Math.max(0, square / total - mean * mean)) };
}

/** How far along the neck, in millimetres, a note may lie from the centre of the view. */
function viewReach(frame: Frame): number {
  const perMillimetre =
    BASE_SCALE * Math.cos(CAMERA_TILT) * Math.abs(Math.sin(neckAngle(frame)));
  // Less room for the slanted strings, and for notes looking bigger on the near side.
  return ((frame.width / 2 - 60) / perMillimetre - 11) * 0.9;
}

interface CameraPath {
  step: number;
  /** Millimetres to add to `cameraFocus` at each step of the loop. */
  shift: Float32Array;
}

const pathCache = new WeakMap<Song, Map<number, CameraPath>>();

/**
 * `cameraFocus` settles midway between notes that are far apart, where a narrow picture
 * shows neither. This plans the least extra movement that has every note within `reach`
 * by the time it is played: smooth the path, put it back in bounds, and repeat.
 */
function cameraPath(song: Song, reach: number): CameraPath {
  const cached = pathCache.get(song)?.get(reach);
  if (cached) return cached;

  const count = Math.ceil(Math.min(song.length * 30, 20_000));
  const step = song.length / count;
  const lowest = new Float32Array(count).fill(-Infinity);
  const highest = new Float32Array(count).fill(Infinity);
  let bound = false;
  song.notes.forEach((note, i) => {
    const next = song.notes[i + 1]?.time ?? song.length;
    // The rest of the time is for travelling to the next note, along with the ball.
    const until = note.time + Math.min((next - note.time) * 0.4, 0.6);
    const v = noteV(note.fret);
    const last = Math.ceil(until / step);
    for (let k = Math.floor((note.time - 0.04) / step); k <= last; k += 1) {
      const slot = (k + count) % count;
      const focus = cameraFocus(song, slot * step).v;
      lowest[slot] = v - reach - focus;
      highest[slot] = v + reach - focus;
      bound ||= Math.abs(v - focus) > reach;
    }
  });

  let shift = new Float32Array(count);
  if (bound) {
    const blur = (values: Float32Array) => {
      const size = Math.max(1, Math.round(0.1 / step));
      return values.map((_, k) => {
        let sum = 0;
        for (let d = -size; d <= size; d += 1) {
          sum += values[(k + d + count * size) % count] as number;
        }
        return sum / (2 * size + 1);
      });
    };
    for (let round = 0; round < 60; round += 1) {
      shift = blur(shift).map((value, k) =>
        clamp(value, lowest[k] as number, highest[k] as number),
      );
    }
    shift = blur(blur(shift));
  }

  const path = { step, shift };
  const paths = pathCache.get(song) ?? new Map<number, CameraPath>();
  pathCache.set(song, paths.set(reach, path));
  return path;
}

function pathShift(song: Song, time: number, reach: number): number {
  const { step, shift } = cameraPath(song, reach);
  const at = time / step;
  const k = Math.floor(at);
  const from = shift[k % shift.length] as number;
  const to = shift[(k + 1) % shift.length] as number;
  return from + (to - from) * (at - k);
}

/**
 * Without motion the view cuts instead of gliding: at each chord, and sooner if its notes
 * do not fit in one picture.
 */
function stillFocus(song: Song, time: number, reach: number): number {
  let low = Infinity;
  let high = -Infinity;
  let chord: string | undefined;
  for (const note of song.notes) {
    const v = noteV(note.fret);
    const cut = note.chord !== chord || Math.max(high, v) - Math.min(low, v) > reach * 2;
    if (cut) {
      if (note.time > time && chord !== undefined) break;
      low = v;
      high = v;
      chord = note.chord;
    } else {
      low = Math.min(low, v);
      high = Math.max(high, v);
    }
  }
  return (low + high) / 2;
}

const CAMERA_DISTANCE = 190;
const CAMERA_TILT = 0.36;
/** Drawing units per millimetre at the centre of the view, at zoom 1. */
const BASE_SCALE = 10.4;

const neckAngle = (frame: Frame) =>
  NECK_ANGLE + (WIDE_NECK_ANGLE - NECK_ANGLE) * wideness(frame.width / frame.height);

/** Looks at `v` in mid-neck, which runs from the upper left (nut) to the lower right. */
export function createCamera(frame: Frame, v: number, zoom: number, sway = 0): Camera {
  const focal = BASE_SCALE * CAMERA_DISTANCE * zoom;
  const sin = Math.sin(neckAngle(frame));
  const cos = Math.cos(neckAngle(frame));
  const centreX = frame.width / 2 - 10 + sway;
  const centreY = frame.height / 2;
  return {
    project: (x, along) => {
      const offset = along - v;
      const scale = focal / (CAMERA_DISTANCE - offset * Math.sin(CAMERA_TILT));
      const px = x * scale;
      const py = offset * Math.cos(CAMERA_TILT) * scale;
      return {
        x: centreX + px * cos - py * sin,
        y: centreY + px * sin + py * cos,
        scale,
      };
    },
    unproject: (x, y) => {
      const px = (x - centreX) * cos + (y - centreY) * sin;
      const py = (y - centreY) * cos - (x - centreX) * sin;
      const offset =
        (py * CAMERA_DISTANCE) /
        (focal * Math.cos(CAMERA_TILT) + py * Math.sin(CAMERA_TILT));
      const scale = focal / (CAMERA_DISTANCE - offset * Math.sin(CAMERA_TILT));
      return { x: px / scale, v: v + offset };
    },
  };
}

/** The largest zoom, up to 1, at which `reach` mm either side of the centre fits. */
export function zoomToFit(frame: Frame, reach: number): number {
  const nearScale =
    (BASE_SCALE * CAMERA_DISTANCE) / (CAMERA_DISTANCE - reach * Math.sin(CAMERA_TILT));
  const needed =
    reach * Math.cos(CAMERA_TILT) * nearScale * Math.abs(Math.sin(neckAngle(frame)));
  return Math.min(1, (frame.width / 2 - 50) / needed);
}

function followSong(
  song: Song,
  position: number,
  { frame, reducedMotion }: DrawOptions,
): Camera {
  const { time } = wrapPosition(song, position);
  const reach = viewReach(frame);
  if (reducedMotion) return createCamera(frame, stillFocus(song, time, reach), 1);
  const focus = cameraFocus(song, time);
  const zoom =
    1.12 - Math.min(0.2, focus.spread * 0.009) + Math.sin(position * 0.45) * 0.02;
  const v = focus.v + pathShift(song, time, reach);
  return createCamera(frame, v, zoom, Math.sin(position * 0.31) * 14);
}

function fillPolygon(ctx: CanvasRenderingContext2D, points: Point[]) {
  ctx.beginPath();
  points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.closePath();
  ctx.fill();
}

export function drawNeck(
  ctx: CanvasRenderingContext2D,
  project: Project,
  vEnd: number,
  activeFrets: number[],
) {
  const slab = (left: number, right: number, from: number, to: number) =>
    fillPolygon(ctx, [
      project(left, from),
      project(right, from),
      project(right, to),
      project(left, to),
    ]);

  // Drop shadow, the pale side of the neck, then the board.
  ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
  slab(-NECK_HALF - 9, NECK_HALF, HEAD_START, vEnd);
  ctx.fillStyle = '#b9ad98';
  slab(-NECK_HALF - 2.6, NECK_HALF + 0.8, HEAD_START, vEnd);

  const left = project(-NECK_HALF, 200);
  const right = project(NECK_HALF, 200);
  const wood = ctx.createLinearGradient(left.x, left.y, right.x, right.y);
  wood.addColorStop(0, '#38190f');
  wood.addColorStop(0.35, '#5c2f1d');
  wood.addColorStop(0.7, '#6b3a24');
  wood.addColorStop(1, '#4a2416');
  ctx.fillStyle = wood;
  slab(-NECK_HALF, NECK_HALF, 0, vEnd);

  // Quiet wood grain.
  for (let i = 0; i < 34; i += 1) {
    const x = -NECK_HALF + 1.5 + ((i * 7.3) % (NECK_HALF * 2 - 3));
    ctx.fillStyle = i % 2 ? 'rgba(255, 205, 160, 0.05)' : 'rgba(20, 6, 2, 0.2)';
    slab(x, x + 0.35 + (i % 3) * 0.25, 0, vEnd);
  }

  // Binding along both edges.
  ctx.fillStyle = 'rgba(240, 232, 214, 0.75)';
  slab(-NECK_HALF, -NECK_HALF + 0.5, 0, vEnd);
  slab(NECK_HALF - 0.5, NECK_HALF, 0, vEnd);

  for (const fret of INLAYS) {
    const v = (fretV(fret - 1) + fretV(fret)) / 2;
    for (const x of fret === 12 ? [-STRING_GAP * 1.5, STRING_GAP * 1.5] : [0]) {
      const p = project(x, v);
      const radius = 3.1 * p.scale;
      const pearl = ctx.createRadialGradient(
        p.x - radius * 0.35,
        p.y - radius * 0.3,
        radius * 0.1,
        p.x,
        p.y,
        radius,
      );
      pearl.addColorStop(0, 'rgba(250, 248, 255, 0.85)');
      pearl.addColorStop(0.5, 'rgba(196, 206, 222, 0.7)');
      pearl.addColorStop(0.8, 'rgba(222, 208, 224, 0.62)');
      pearl.addColorStop(1, 'rgba(150, 164, 184, 0.55)');
      ctx.fillStyle = pearl;
      const rim = Array.from({ length: 28 }, (_, i) => {
        const angle = (i / 28) * Math.PI * 2;
        return project(x + Math.cos(angle) * 3.1, v + Math.sin(angle) * 3.1);
      });
      fillPolygon(ctx, rim);
    }
  }

  for (let fret = 0; fret <= LAST_FRET && fretV(fret) < vEnd; fret += 1) {
    const v = fretV(fret);
    const thickness = fret === 0 ? 3.4 : 1.5;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
    slab(-NECK_HALF, NECK_HALF, v, v + thickness * 0.95);
    const a = project(-NECK_HALF, v);
    const b = project(NECK_HALF, v);
    const metal = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
    metal.addColorStop(0, '#6d747f');
    metal.addColorStop(0.35, '#e9edf3');
    metal.addColorStop(0.6, '#aeb6c2');
    metal.addColorStop(1, '#626973');
    ctx.fillStyle = metal;
    slab(-NECK_HALF, NECK_HALF, v - thickness / 2, v + thickness / 2);

    if (fret > 0) {
      const label = project(NECK_HALF + 6, noteV(fret));
      const active = activeFrets.includes(fret);
      ctx.fillStyle = active ? '#ffc56e' : 'rgba(206, 224, 218, 0.55)';
      ctx.font = `${active ? 700 : 500} ${Math.round((active ? 4.6 : 3.4) * label.scale)}px ${DISPLAY}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(fret), label.x, label.y);
    }
  }
}

export function drawStrings(
  ctx: CanvasRenderingContext2D,
  project: Project,
  vEnd: number,
  frameWidth: number,
  plucks: Pluck[],
) {
  const parts = 60;
  for (let string = 6; string >= 1; string -= 1) {
    const radius = STRING_RADIUS[string - 1] ?? 0.4;
    const pluck = plucks.find((candidate) => candidate.string === string);
    const from = pluck ? noteV(pluck.fret) : 0;
    const swing = pluck
      ? Math.exp(-pluck.age * 5) * 1.5 * Math.sin(pluck.age * Math.PI * 2 * 17)
      : 0;
    const offset = (v: number) => (v > from ? swing * smooth((v - from) / 45) : 0);

    const ribbon = (half: number, shift: number, wobble: number) => {
      const left: Point[] = [];
      const right: Point[] = [];
      for (let i = 0; i <= parts; i += 1) {
        const v = HEAD_START + ((vEnd - HEAD_START) * i) / parts;
        const x = stringX(string) + shift + offset(v) * wobble;
        left.push(project(x - half, v));
        right.push(project(x + half, v));
      }
      fillPolygon(ctx, [...left, ...right.reverse()]);
    };

    ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
    ribbon(radius, -1.3, 1);
    if (Math.abs(swing) > 0.03) {
      ctx.fillStyle = `rgba(${AMBER}, 0.28)`;
      ribbon(radius, 0, -1);
      ribbon(radius, 0, 0.4);
    }
    const wound = string >= 4;
    ctx.fillStyle = wound ? '#83796b' : '#929baa';
    ribbon(radius, 0, 1);
    ctx.fillStyle = wound ? '#d9cdb8' : '#f3f6fb';
    ribbon(radius * 0.38, -radius * 0.25, 1);

    if (wound) {
      ctx.strokeStyle = 'rgba(20, 17, 14, 0.5)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (let v = 0; v < vEnd; v += 1.1) {
        const a = project(stringX(string) - radius + offset(v), v);
        if (a.x < -10 || a.x > frameWidth + 10) continue;
        const b = project(stringX(string) + radius + offset(v), v + 0.35);
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      }
      ctx.stroke();
    }
  }
}

/** Where the ball is at `time`: resting above a note, or leaping to the next one. */
function ballAt(song: Song, time: number): Spot {
  const { notes } = song;
  const index = noteIndexAt(notes, time);
  const note = notes[index] as NoteEvent;
  const from = { x: stringX(note.string), v: noteV(note.fret), lift: 0 };
  if (time < note.time) return from;

  const next = (notes[index + 1] ?? notes[0]) as NoteEvent;
  const nextTime = notes[index + 1]?.time ?? song.length;
  const travel = Math.min(0.3, (nextTime - note.time) * 0.85);
  const progress = clamp((time - (nextTime - travel)) / travel);
  if (progress === 0) return from;
  const eased = smooth(progress);
  const moves = next.string !== note.string || next.fret !== note.fret;
  return {
    x: from.x + (stringX(next.string) - from.x) * eased,
    v: from.v + (noteV(next.fret) - from.v) * eased,
    lift: Math.sin(progress * Math.PI) * (moves ? 13 : 6),
  };
}

function disc(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
}

/** The amber disc on a fretted note. */
export function drawCoin(
  ctx: CanvasRenderingContext2D,
  project: Project,
  { string, fret }: { string: number; fret: number },
  alpha: number,
  pulse: number,
) {
  const p = project(stringX(string), noteV(fret));
  const radius = 3.9 * p.scale * pulse;
  const core = ctx.createRadialGradient(
    p.x - radius * 0.3,
    p.y - radius * 0.35,
    0,
    p.x,
    p.y,
    radius,
  );
  core.addColorStop(0, '#fff4dc');
  core.addColorStop(0.55, '#ffbe55');
  core.addColorStop(1, '#f08a24');
  ctx.globalAlpha = alpha;
  ctx.fillStyle = core;
  disc(ctx, p.x, p.y, radius);
  ctx.fill();
  ctx.fillStyle = '#2a1500';
  ctx.font = `700 ${Math.round(radius * 1.15)}px ${DISPLAY}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(fret), p.x, p.y + radius * 0.06);
  ctx.globalAlpha = 1;
}

/** Light under a note, at `level` from 0 to 1. */
export function drawGlow(ctx: CanvasRenderingContext2D, origin: Point, level: number) {
  const radius = 17 * origin.scale;
  const glow = ctx.createRadialGradient(
    origin.x,
    origin.y,
    0,
    origin.x,
    origin.y,
    radius,
  );
  glow.addColorStop(0, `rgba(${AMBER}, ${0.8 * level})`);
  glow.addColorStop(0.4, `rgba(255, 138, 40, ${0.3 * level})`);
  glow.addColorStop(1, 'rgba(255, 120, 30, 0)');
  ctx.fillStyle = glow;
  disc(ctx, origin.x, origin.y, radius);
  ctx.fill();
}

/** Two rings that spread from a note as it is plucked. */
export function drawRipples(ctx: CanvasRenderingContext2D, origin: Point, age: number) {
  for (const delay of [0, 0.13]) {
    const t = (age - delay) / 0.6;
    if (t <= 0 || t >= 1) continue;
    ctx.strokeStyle = `rgba(${AMBER}, ${(1 - t) ** 1.6 * 0.85})`;
    ctx.lineWidth = 9 * (1 - t) + 1;
    disc(ctx, origin.x, origin.y, (4 + 11 * (1 - (1 - t) ** 2)) * origin.scale);
    ctx.stroke();
  }
}

/** Notes struck together with the one at `index`, such as the rest of a strum. */
function struckWith(notes: NoteEvent[], index: number): NoteEvent[] {
  const note = notes[index] as NoteEvent;
  const group: NoteEvent[] = [];
  for (let i = index - 1; i >= 0; i -= 1) {
    const other = notes[i] as NoteEvent;
    if (note.time - other.time > 0.09) break;
    if ([note, ...group].every(({ string }) => string !== other.string))
      group.push(other);
  }
  return group;
}

function drawIndicator(
  ctx: CanvasRenderingContext2D,
  project: Project,
  song: Song,
  position: number,
  note: NoteEvent,
  age: number,
  reducedMotion: boolean,
) {
  const place = (spot: Spot) => {
    const p = project(spot.x, spot.v);
    return { x: p.x, y: p.y - (spot.lift + BALL_HOVER) * p.scale, scale: p.scale };
  };
  // Dim once the note has rung out.
  const level = 1 - 0.65 * smooth((age - note.duration) / 0.35);
  const origin = project(stringX(note.string), noteV(note.fret));

  drawGlow(ctx, origin, level);
  const index = song.notes.indexOf(note);
  const alpha = 0.35 + 0.65 * level;
  for (const other of struckWith(song.notes, index)) {
    drawCoin(ctx, project, other, alpha, 1);
  }

  if (reducedMotion) {
    drawCoin(ctx, project, note, alpha, 1);
    return;
  }

  const next = song.notes[(index + 1) % song.notes.length] as NoteEvent;
  if (next.string !== note.string || next.fret !== note.fret) {
    drawCoin(ctx, project, next, 0.3, 0.85);
  }

  drawRipples(ctx, origin, age);
  drawCoin(ctx, project, note, alpha, 1 + 0.25 * Math.exp(-age * 9));

  // The ball leaves a tapering trail while it is in the air.
  for (let i = 28; i >= 1; i -= 1) {
    const past = position - i * 0.0045;
    if (past < 0) continue;
    const spot = ballAt(song, wrapPosition(song, past).time);
    if (spot.lift < 0.2) continue;
    const p = place(spot);
    ctx.fillStyle = `rgba(255, 244, 224, ${0.13 * (1 - i / 29)})`;
    disc(ctx, p.x, p.y, BALL_RADIUS * (1 - i * 0.0225) * p.scale);
    ctx.fill();
  }

  const ball = place(ballAt(song, wrapPosition(song, position).time));
  const radius = BALL_RADIUS * ball.scale;
  const halo = ctx.createRadialGradient(ball.x, ball.y, 0, ball.x, ball.y, radius * 3);
  halo.addColorStop(0, 'rgba(255, 240, 210, 0.6)');
  halo.addColorStop(1, 'rgba(255, 220, 160, 0)');
  ctx.fillStyle = halo;
  disc(ctx, ball.x, ball.y, radius * 3);
  ctx.fill();
  const shine = ctx.createRadialGradient(
    ball.x - radius * 0.3,
    ball.y - radius * 0.35,
    0,
    ball.x,
    ball.y,
    radius,
  );
  shine.addColorStop(0, '#ffffff');
  shine.addColorStop(0.65, '#fffaf0');
  shine.addColorStop(1, '#ecd9b8');
  ctx.fillStyle = shine;
  disc(ctx, ball.x, ball.y, radius);
  ctx.fill();
}

function glassPanel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
) {
  const glass = ctx.createLinearGradient(x, y, x, y + height);
  glass.addColorStop(0, 'rgba(24, 47, 45, 0.86)');
  glass.addColorStop(1, 'rgba(10, 23, 23, 0.92)');
  ctx.fillStyle = glass;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, 36);
  ctx.fill();
  ctx.stroke();
}

function drawTab(
  ctx: CanvasRenderingContext2D,
  song: Song,
  position: number,
  frameWidth: number,
) {
  const panel = { x: 40, y: 64, width: frameWidth - 80, height: 340 };
  const playhead = frameWidth / 2;
  const pixelsPerSecond = 430;
  const lineY = (string: number) => panel.y + 58 + (string - 1) * 45;
  const names = ['e', 'B', 'G', 'D', 'A', 'E'];

  glassPanel(ctx, panel.x, panel.y, panel.width, panel.height);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(panel.x, panel.y, panel.width, panel.height, 36);
  ctx.clip();

  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(214, 222, 235, 0.3)';
  ctx.beginPath();
  for (let string = 1; string <= 6; string += 1) {
    ctx.moveTo(panel.x + 74, lineY(string));
    ctx.lineTo(panel.x + panel.width, lineY(string));
  }
  ctx.stroke();

  const { loop: currentLoop, time } = wrapPosition(song, position);
  const activeIndex = noteIndexAt(song.notes, time);
  const barLength = (60 / song.baseBpm) * song.beatsPerBar;
  const edge = panel.x + 74;
  const fade = (x: number) =>
    clamp((x - edge - 10) / 90) * clamp((panel.x + panel.width - x) / 90);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let loop = Math.max(0, currentLoop - 1); loop <= currentLoop + 1; loop += 1) {
    const toX = (at: number) =>
      playhead + (loop * song.length + at - position) * pixelsPerSecond;

    for (let bar = 0; bar < song.length - 0.01; bar += barLength) {
      // Drawn slightly before the beat so it does not cross the note.
      const x = toX(bar) - 34;
      if (x < edge || x > frameWidth - 40) continue;
      ctx.fillStyle = `rgba(214, 222, 235, ${0.35 * fade(x)})`;
      ctx.fillRect(x, lineY(1), 2, lineY(6) - lineY(1));
    }

    song.notes.forEach((note, i) => {
      const x = toX(note.time);
      if (toX(note.time + note.duration) < edge || x > frameWidth - 10) return;
      const active = loop === currentLoop && i === activeIndex && time >= note.time;
      const y = lineY(note.string);
      if (hasVibrato(song, note)) {
        const from = Math.max(edge + 40, x + 34);
        const to = Math.min(frameWidth - 70, toX(note.time + note.duration) - 40);
        ctx.strokeStyle = active ? `rgba(${AMBER}, 0.9)` : 'rgba(214, 222, 235, 0.35)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        for (let wave = from; wave < to; wave += 3) {
          ctx.lineTo(wave, y - 13 + Math.sin((wave - x) * 0.35) * 4);
        }
        ctx.stroke();
      }
      if (x < edge) return;
      ctx.globalAlpha = fade(x) * (x < playhead - 4 && !active ? 0.5 : 1);
      ctx.fillStyle = active ? '#ffb347' : '#17302e';
      ctx.beginPath();
      ctx.arc(x, y, active ? 27 : 21, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = active ? '#2a1500' : '#f1f4fa';
      ctx.font = `700 ${active ? 36 : 31}px ${DISPLAY}`;
      ctx.fillText(String(note.fret), x, y + 2);
      ctx.globalAlpha = 1;
    });
  }

  ctx.fillStyle = 'rgba(190, 200, 216, 0.75)';
  ctx.font = `600 28px ${DISPLAY}`;
  names.forEach((name, i) => ctx.fillText(name, panel.x + 42, lineY(i + 1) + 1));
  ctx.restore();

  ctx.fillStyle = `rgba(${AMBER}, 0.16)`;
  ctx.fillRect(playhead - 9, panel.y + 14, 18, panel.height - 28);
  ctx.fillStyle = `rgba(${AMBER}, 0.95)`;
  ctx.fillRect(playhead - 2, panel.y + 14, 4, lineY(1) - panel.y - 44);
  ctx.fillRect(playhead - 2, lineY(6) + 18, 4, panel.y + panel.height - 32 - lineY(6));
  ctx.beginPath();
  ctx.moveTo(playhead - 14, panel.y);
  ctx.lineTo(playhead + 14, panel.y);
  ctx.lineTo(playhead, panel.y + 20);
  ctx.fill();
}

function drawChordDiagram(
  ctx: CanvasRenderingContext2D,
  shape: ChordShape,
  x: number,
  y: number,
) {
  const gap = 38;
  const row = 47;
  const rows = 4;
  const width = gap * 5;
  ctx.strokeStyle = 'rgba(220, 227, 238, 0.45)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  for (let i = 0; i < 6; i += 1) {
    ctx.moveTo(x + i * gap, y);
    ctx.lineTo(x + i * gap, y + rows * row);
  }
  for (let i = 1; i <= rows; i += 1) {
    ctx.moveTo(x, y + i * row);
    ctx.lineTo(x + width, y + i * row);
  }
  ctx.stroke();
  ctx.fillStyle = '#e6ebf3';
  ctx.fillRect(x - 2, y - 7, width + 4, 8);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `600 27px ${DISPLAY}`;
  shape.forEach((fret, i) => {
    const cx = x + i * gap;
    if (fret === null || fret === 0) {
      ctx.fillStyle = 'rgba(214, 222, 235, 0.75)';
      ctx.fillText(fret === null ? '×' : '○', cx, y - 28);
      return;
    }
    ctx.fillStyle = '#ffb347';
    ctx.beginPath();
    ctx.arc(cx, y + (fret - 0.5) * row, 15, 0, Math.PI * 2);
    ctx.fill();
  });
}

/** Shortens text to fit, squeezing it only slightly. */
function fitText(ctx: CanvasRenderingContext2D, value: string, width: number): string {
  let fitted = value;
  while (fitted.length > 1 && ctx.measureText(fitted).width > width * 1.1) {
    fitted = `${fitted.replace(/…$/, '').slice(0, -1).trimEnd()}…`;
  }
  return fitted;
}

/** The panel at the bottom: a big value, an optional chord diagram, title and badges. */
export function drawCard(
  ctx: CanvasRenderingContext2D,
  frame: Frame,
  card: {
    label: string;
    value: string;
    shape?: ChordShape;
    title: string;
    badges: string[];
  },
) {
  const top = frame.height - CARD_SPACE;
  ctx.save();
  ctx.translate((frame.width - FRAME_WIDTH) / 2, 0);
  glassPanel(ctx, 40, top, 1000, 336);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = 'rgba(190, 200, 216, 0.8)';
  ctx.font = `600 28px ${DISPLAY}`;
  ctx.fillText(card.label, 92, top + 82);
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 150px ${DISPLAY}`;
  ctx.fillText(card.value, 84, top + 236, card.shape ? 280 : 540);

  if (card.shape) drawChordDiagram(ctx, card.shape, 392, top + 88);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#ffffff';
  ctx.font = `600 42px ${DISPLAY}`;
  if (ctx.measureText(card.title).width > 350) ctx.font = `600 34px ${DISPLAY}`;
  ctx.fillText(fitText(ctx, card.title, 350), 660, top + 122, 350);

  ctx.font = `600 29px ${DISPLAY}`;
  let x = 660;
  for (const label of card.badges) {
    const width = ctx.measureText(label).width + 40;
    ctx.fillStyle = `rgba(${AMBER}, 0.14)`;
    ctx.strokeStyle = `rgba(${AMBER}, 0.5)`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x, top + 172, width, 58, 29);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffd092';
    ctx.fillText(label, x + 20, top + 211);
    x += width + 14;
  }
  ctx.restore();
}

function drawSongCard(
  ctx: CanvasRenderingContext2D,
  song: Song,
  time: number,
  note: NoteEvent,
  { bpm, frame, shapes }: DrawOptions,
) {
  const chord = chordAt(song, time) ?? note.chord;
  drawCard(ctx, frame, {
    label: chord ? 'Chord' : 'Note',
    value: chord || noteName(note.string, note.fret),
    shape: shapeFor(shapes, chord),
    title: song.title,
    // A long key name would push the tempo off the card.
    badges: [...(song.key && song.key.length <= 10 ? [song.key] : []), `${bpm} BPM`],
  });
}

export function drawBackdrop(ctx: CanvasRenderingContext2D, { width, height }: Frame) {
  const backdrop = ctx.createRadialGradient(
    width / 2,
    height * 0.47,
    80,
    width / 2,
    height / 2,
    Math.max(width, height) * 0.625,
  );
  backdrop.addColorStop(0, '#2f5a54');
  backdrop.addColorStop(0.55, '#173533');
  backdrop.addColorStop(1, '#0a1919');
  ctx.fillStyle = backdrop;
  ctx.fillRect(0, 0, width, height);
}

/** Draws one frame. The picture depends only on the arguments. */
export function drawFretboard(
  ctx: CanvasRenderingContext2D,
  song: Song,
  position: number,
  options: DrawOptions,
) {
  const { time } = wrapPosition(song, position);
  const note = song.notes[noteIndexAt(song.notes, time)];
  if (!note) return;
  // During a rest before the first note, that note is shown as already rung out.
  const waiting = time < note.time;
  const age = waiting ? note.duration + 1 : time - note.time;
  const { width, height } = options.frame;
  const { project } = followSong(song, position, options);

  drawBackdrop(ctx, options.frame);
  drawNeck(ctx, project, NECK_END, waiting ? [] : [note.fret]);
  // Nothing has been plucked yet at the very start.
  const still = position === 0 || waiting || options.reducedMotion;
  const plucks = still ? [] : [{ string: note.string, fret: note.fret, age }];
  drawStrings(ctx, project, NECK_END, width, plucks);
  drawIndicator(ctx, project, song, position, note, age, options.reducedMotion);

  // Fade the neck out behind both HUD panels.
  const shade = ctx.createLinearGradient(0, 0, 0, height);
  shade.addColorStop(0, 'rgba(7, 18, 18, 0.95)');
  shade.addColorStop(384 / height, 'rgba(7, 18, 18, 0.55)');
  shade.addColorStop(576 / height, 'rgba(7, 18, 18, 0)');
  shade.addColorStop(1 - 538 / height, 'rgba(7, 18, 18, 0)');
  shade.addColorStop(1 - 346 / height, 'rgba(7, 18, 18, 0.6)');
  shade.addColorStop(1, 'rgba(7, 18, 18, 0.95)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, width, height);

  drawTab(ctx, song, position, width);
  drawSongCard(ctx, song, time, note, options);
}
