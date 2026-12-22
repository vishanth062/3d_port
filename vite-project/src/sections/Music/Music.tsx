import { AnimatedSection } from '@/components/animations/AnimatedSection';
import { SectionHeading } from '@/components/common/SectionHeading';
import { GuitarPlayer } from './GuitarPlayer';
import styles from './Music.module.css';

export function Music() {
  return (
    <AnimatedSection id="music" className={`section ${styles.music}`}>
      <div className="section-inner">
        <div data-animate>
          <SectionHeading
            eyebrow="Off the clock"
            title="My Music"
            description="Press play, watch the fretboard, and see if you can name the tune."
          />
        </div>
        <div data-animate>
          <GuitarPlayer />
        </div>
      </div>
    </AnimatedSection>
  );
}
