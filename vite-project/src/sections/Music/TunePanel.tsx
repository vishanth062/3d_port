import { useState, type ChangeEvent, type DragEvent } from 'react';
import type { Song } from '@/types/portfolio';
import { cn } from '@/utils/cn';
import buttonStyles from '@/components/common/Button.module.css';
import styles from './Music.module.css';
import { MAX_FILE_BYTES, parseTune } from './tuneFile';

const SHOWN_ERRORS = 5;

interface TunePanelProps {
  onLoad: (song: Song) => void;
}

/** Loads a tune from the visitor's device. The file is read here and never sent. */
export function TunePanel({ onLoad }: TunePanelProps) {
  const [errors, setErrors] = useState<string[]>([]);
  const [over, setOver] = useState(false);

  const read = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      setErrors(['The file is larger than 1 MB.']);
      return;
    }
    let source: string;
    try {
      source = await file.text();
    } catch {
      setErrors(['The file could not be read.']);
      return;
    }
    const result = parseTune(source);
    if ('errors' in result) {
      setErrors(result.errors);
      return;
    }
    setErrors([]);
    onLoad(result.song);
  };

  const onChange = (event: ChangeEvent<HTMLInputElement>) => {
    void read(event.target.files?.[0]);
    // So choosing the same file again, once corrected, still counts as a change.
    event.target.value = '';
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    void read(event.dataTransfer.files[0]);
  };

  const hidden = errors.length - SHOWN_ERRORS;

  return (
    <div
      className={cn(styles.tunes, over && styles.over)}
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
    >
      <div className={styles.row}>
        <label className={cn(buttonStyles.button, buttonStyles.ghost, styles.upload)}>
          Upload a tune
          <input
            type="file"
            accept=".json,application/json"
            className="sr-only"
            onChange={onChange}
          />
        </label>
      </div>
      <p>
        Choose or drop a JSON file to see it played here. It stays on your device.{' '}
        <a
          href={`${import.meta.env.BASE_URL}tunes/sample.json`}
          download="sample-tune.json"
        >
          Download a sample
        </a>
      </p>
      <div role="alert">
        {errors.length > 0 ? (
          <ul className={styles.errors}>
            {errors.slice(0, SHOWN_ERRORS).map((error) => (
              <li key={error}>{error}</li>
            ))}
            {hidden > 0 ? <li>And {hidden} more.</li> : null}
          </ul>
        ) : null}
      </div>
    </div>
  );
}
