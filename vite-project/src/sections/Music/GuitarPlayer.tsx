import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/common/Button';
import { chordShapes, songs } from '@/data/music';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';
import type { Song } from '@/types/portfolio';
import { cn } from '@/utils/cn';
import { drawFretboard, frameFor } from './drawFretboard';
import { GuitarEngine } from './guitarEngine';
import styles from './Music.module.css';
import { TunePanel } from './TunePanel';
import { serializeTune } from './tuneFile';
import { useFreePlay } from './useFreePlay';

const MIN_BPM = 50;
const MAX_BPM = 160;
/** Frets moved by the Lower and Higher buttons. */
const NECK_STEP = 3;
const CONTROLS_IDLE_MS = 2200;
/** Keeps drawing smooth on 4K screens. */
const MAX_PIXELS = 2560 * 1440;

function downloadTune(song: Song) {
  const url = URL.createObjectURL(
    new Blob([serializeTune(song)], { type: 'application/json' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = 'my-tune.json';
  link.click();
  // Some browsers start the download after the click has returned.
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function GuitarPlayer() {
  const reducedMotion = usePrefersReducedMotion();
  const engineRef = useRef<GuitarEngine | null>(null);
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const [song, setSong] = useState(songs[0]);
  /** The visitor plays the guitar instead of watching the tune. */
  const [freePlay, setFreePlay] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [bpm, setBpm] = useState(song.baseBpm);
  const [fullscreen, setFullscreen] = useState(false);
  /** Fullscreen shows the 9:16 frame for recording instead of filling the screen. */
  const [portrait, setPortrait] = useState(false);
  const [controlsIdle, setControlsIdle] = useState(false);

  useEffect(
    () => () => {
      engineRef.current?.dispose();
      engineRef.current = null;
    },
    [],
  );

  // Browsers only allow audio to start from a click, so create it on demand.
  const getEngine = useCallback(() => {
    engineRef.current ??= new GuitarEngine(song, chordShapes);
    return engineRef.current;
  }, [song]);

  const toggle = useCallback(() => {
    if (playing) {
      engineRef.current?.pause();
      setPlaying(false);
      return;
    }
    const engine = getEngine();
    engine.setBpm(bpm);
    engine.play();
    setPlaying(true);
  }, [bpm, getEngine, playing]);

  const pause = useCallback(() => {
    engineRef.current?.pause();
    setPlaying(false);
  }, []);

  const loadSong = (next: Song, start = false) => {
    engineRef.current?.dispose();
    engineRef.current = null;
    if (start) {
      engineRef.current = new GuitarEngine(next, chordShapes);
      engineRef.current.play();
    }
    setSong(next);
    setBpm(Math.round(next.baseBpm));
    setPlaying(start);
    setFreePlay(false);
  };

  const guitar = useFreePlay(getEngine);
  const { draw: drawGuitar, recording, stopRecording } = guitar;

  const changeMode = (next: boolean) => {
    if (next) {
      pause();
      // Made during the click, which is what lets the first touch sound at once.
      getEngine();
    } else {
      stopRecording();
    }
    setFreePlay(next);
  };

  const moveNeck = (frets: number) => {
    if (canvas) guitar.move(frameFor(canvas.clientWidth, canvas.clientHeight), frets);
  };

  const changeBpm = (next: number) => {
    setBpm(next);
    engineRef.current?.setBpm(next);
  };

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) pause();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [pause]);

  useEffect(() => {
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    let request = 0;
    let onScreen = true;

    const draw = () => {
      const frame = frameFor(canvas.width, canvas.height);
      ctx.setTransform(
        canvas.width / frame.width,
        0,
        0,
        canvas.height / frame.height,
        0,
        0,
      );
      if (freePlay) {
        drawGuitar(ctx, frame, reducedMotion);
        return;
      }
      drawFretboard(ctx, song, engineRef.current?.getPosition() ?? 0, {
        bpm,
        frame,
        shapes: chordShapes,
        reducedMotion,
      });
    };
    const loop = () => {
      draw();
      request = requestAnimationFrame(loop);
    };
    const restart = () => {
      cancelAnimationFrame(request);
      if (!onScreen) return;
      if (playing || freePlay) loop();
      else draw();
    };

    const resizer = new ResizeObserver(() => {
      const { clientWidth, clientHeight } = canvas;
      if (clientWidth === 0 || clientHeight === 0) return;
      const ratio = Math.min(
        window.devicePixelRatio || 1,
        2,
        Math.sqrt(MAX_PIXELS / (clientWidth * clientHeight)),
      );
      const width = Math.round(clientWidth * ratio);
      const height = Math.round(clientHeight * ratio);
      if (width !== canvas.width || height !== canvas.height) {
        canvas.width = width;
        canvas.height = height;
      }
      restart();
    });
    const observer = new IntersectionObserver((entries) => {
      onScreen = entries[entries.length - 1]?.isIntersecting ?? true;
      restart();
    });
    resizer.observe(canvas);
    observer.observe(canvas);
    void document.fonts.ready.then(() => {
      if (!playing && onScreen && canvas.isConnected) draw();
    });

    return () => {
      cancelAnimationFrame(request);
      resizer.disconnect();
      observer.disconnect();
    };
  }, [bpm, canvas, drawGuitar, freePlay, playing, reducedMotion, song]);

  const openFullscreen = async () => {
    // The page goes fullscreen first: a dialog cannot, and has to open on top of it.
    // Where that is unavailable (iPhone), the dialog still fills the browser window.
    try {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    } catch {
      // Not supported or not allowed.
    }
    setFullscreen(true);
  };

  useEffect(() => {
    if (!fullscreen) return;
    const dialog = dialogRef.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    if (dialog && !dialog.open) dialog.showModal();
    // Esc leaves browser fullscreen without telling the dialog.
    const onFullscreenChange = () => {
      if (!document.fullscreenElement) dialog?.close();
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      if (document.fullscreenElement) void document.exitFullscreen();
      document.body.style.overflow = previousOverflow;
    };
  }, [fullscreen]);

  // Hide the fullscreen controls while playing, so recordings stay clean.
  useEffect(() => {
    if (!fullscreen || !playing) {
      setControlsIdle(false);
      return;
    }
    let timer = 0;
    const wake = () => {
      setControlsIdle(false);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setControlsIdle(true), CONTROLS_IDLE_MS);
    };
    wake();
    window.addEventListener('pointermove', wake);
    window.addEventListener('pointerdown', wake);
    window.addEventListener('keydown', wake);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointermove', wake);
      window.removeEventListener('pointerdown', wake);
      window.removeEventListener('keydown', wake);
    };
  }, [fullscreen, playing]);

  const stage = (
    <div className={styles.stage}>
      <canvas
        ref={setCanvas}
        className={cn(styles.canvas, freePlay && styles.playable)}
        {...(freePlay
          ? {
              ...guitar.canvasProps,
              role: 'application',
              tabIndex: 0,
              'aria-label':
                'Playable guitar. A plays the open string and S to L the frets in view. Up and Down choose the string, Left and Right move along the neck, Space strums.',
            }
          : {
              role: 'img',
              'aria-label':
                'Animated guitar fretboard with scrolling tablature and the current chord',
            })}
      />
      {playing || freePlay ? null : (
        <button type="button" className={styles.bigPlay} onClick={toggle}>
          <span className="sr-only">Play the guitar tune</span>
          <svg viewBox="0 0 24 24" aria-hidden>
            <path d="M8 5.2v13.6L19 12z" />
          </svg>
        </button>
      )}
    </div>
  );

  const transport = (
    <>
      <Button onClick={toggle}>{playing ? 'Pause' : 'Play'}</Button>
      <label className={styles.tempo}>
        <span>
          Tempo <output>{bpm} BPM</output>
        </span>
        <input
          type="range"
          min={Math.min(MIN_BPM, Math.floor(song.baseBpm))}
          max={Math.max(MAX_BPM, Math.ceil(song.baseBpm))}
          value={bpm}
          aria-valuetext={`${bpm} beats per minute`}
          onChange={(event) => changeBpm(Number(event.target.value))}
        />
      </label>
    </>
  );

  const modes = (
    <div className={styles.modes} role="group" aria-label="Guitar mode">
      <button type="button" aria-pressed={!freePlay} onClick={() => changeMode(false)}>
        Watch
      </button>
      <button type="button" aria-pressed={freePlay} onClick={() => changeMode(true)}>
        Play it yourself
      </button>
    </div>
  );

  const picker = (
    <label className={styles.picker}>
      Tune
      <select
        value={songs.indexOf(song)}
        onChange={(event) => {
          const tune = songs[Number(event.target.value)];
          if (tune) loadSong(tune, playing);
        }}
      >
        {songs.includes(song) ? null : <option value={-1}>{song.title}</option>}
        {songs.map((tune, index) => (
          <option key={tune.title} value={index}>
            {tune.title}
          </option>
        ))}
      </select>
    </label>
  );

  const guitarControls = (
    <>
      <div className={styles.row}>
        <Button variant="ghost" onClick={() => moveNeck(-NECK_STEP)}>
          Lower frets
        </Button>
        <Button variant="ghost" onClick={() => moveNeck(NECK_STEP)}>
          Higher frets
        </Button>
      </div>
      <div className={styles.row}>
        <Button onClick={recording ? stopRecording : guitar.startRecording}>
          {recording ? 'Stop' : 'Record'}
        </Button>
        {guitar.recorded ? (
          <>
            <Button
              variant="ghost"
              onClick={() => guitar.recorded && loadSong(guitar.recorded, true)}
            >
              Play it back
            </Button>
            <Button
              variant="ghost"
              onClick={() => guitar.recorded && downloadTune(guitar.recorded)}
            >
              Download JSON
            </Button>
          </>
        ) : null}
      </div>
    </>
  );

  return (
    <div className={styles.player}>
      <div className={styles.frame}>{fullscreen ? null : stage}</div>
      <div className={styles.controls}>
        {modes}
        {freePlay ? null : picker}
        {freePlay ? guitarControls : transport}
        <Button variant="ghost" onClick={() => void openFullscreen()}>
          Fullscreen
        </Button>
        {freePlay ? (
          <dl className={styles.keys}>
            <dt>A</dt>
            <dd>Open string</dd>
            <dt>S D F G…</dt>
            <dd>Frets in view, from the lowest</dd>
            <dt>↑ ↓</dt>
            <dd>Choose the string</dd>
            <dt>← →</dt>
            <dd>Move along the neck</dd>
            <dt>Space</dt>
            <dd>Strum</dd>
          </dl>
        ) : (
          <>
            <TunePanel onLoad={(next) => loadSong(next)} />
            {song.credits.length > 0 ? (
              <details key={song.title} className={styles.reveal}>
                <summary>
                  {song.credits.some(({ value }) => value === song.title)
                    ? 'Credits'
                    : 'Reveal the song'}
                </summary>
                <dl>
                  {song.credits.map((credit) => (
                    <div key={credit.label}>
                      <dt>{credit.label}</dt>
                      <dd>{credit.value}</dd>
                    </div>
                  ))}
                </dl>
              </details>
            ) : null}
          </>
        )}
      </div>

      {fullscreen
        ? createPortal(
            <dialog
              ref={dialogRef}
              className={cn(
                styles.dialog,
                portrait && styles.portrait,
                controlsIdle && styles.idle,
              )}
              aria-label="Guitar player, fullscreen"
              onClose={() => setFullscreen(false)}
            >
              {stage}
              <div className={cn(styles.overlay, freePlay && styles.toolbar)}>
                {modes}
                {freePlay ? null : picker}
                {freePlay ? guitarControls : transport}
                <Button
                  variant="ghost"
                  className={styles.shape}
                  onClick={() => setPortrait(!portrait)}
                >
                  {portrait ? 'Fill screen' : '9:16 frame'}
                </Button>
                <Button variant="ghost" onClick={() => dialogRef.current?.close()}>
                  Close
                </Button>
              </div>
            </dialog>,
            document.body,
          )
        : null}
    </div>
  );
}
