import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/common/Button';
import { chordShapes, song } from '@/data/music';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';
import { cn } from '@/utils/cn';
import { drawFretboard, frameFor } from './drawFretboard';
import { GuitarEngine } from './guitarEngine';
import styles from './Music.module.css';

const MIN_BPM = 50;
const MAX_BPM = 160;
const CONTROLS_IDLE_MS = 2200;
/** Keeps drawing smooth on 4K screens. */
const MAX_PIXELS = 2560 * 1440;

export function GuitarPlayer() {
  const reducedMotion = usePrefersReducedMotion();
  const engineRef = useRef<GuitarEngine | null>(null);
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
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

  const toggle = useCallback(() => {
    if (playing) {
      engineRef.current?.pause();
      setPlaying(false);
      return;
    }
    // Browsers only allow audio to start from a click, so create it here.
    engineRef.current ??= new GuitarEngine(song, chordShapes);
    engineRef.current.setBpm(bpm);
    engineRef.current.play();
    setPlaying(true);
  }, [bpm, playing]);

  const changeBpm = (next: number) => {
    setBpm(next);
    engineRef.current?.setBpm(next);
  };

  useEffect(() => {
    const onVisibility = () => {
      if (!document.hidden) return;
      engineRef.current?.pause();
      setPlaying(false);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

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
      if (playing) loop();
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
  }, [bpm, canvas, playing, reducedMotion]);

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
        className={styles.canvas}
        role="img"
        aria-label="Animated guitar fretboard with scrolling tablature and the current chord"
      />
      {playing ? null : (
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
          min={MIN_BPM}
          max={MAX_BPM}
          value={bpm}
          aria-valuetext={`${bpm} beats per minute`}
          onChange={(event) => changeBpm(Number(event.target.value))}
        />
      </label>
    </>
  );

  return (
    <div className={styles.player}>
      <div className={styles.frame}>{fullscreen ? null : stage}</div>
      <div className={styles.controls}>
        {transport}
        <Button variant="ghost" onClick={() => void openFullscreen()}>
          Fullscreen
        </Button>
        <details className={styles.reveal}>
          <summary>Reveal the song</summary>
          <dl>
            {song.credits.map((credit) => (
              <div key={credit.label}>
                <dt>{credit.label}</dt>
                <dd>{credit.value}</dd>
              </div>
            ))}
          </dl>
        </details>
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
              <div className={styles.overlay}>
                {transport}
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
