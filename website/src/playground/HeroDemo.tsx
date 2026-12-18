import { useEffect, useRef, useState } from 'react';
import { Text } from 'react-native';
import { Stage } from './Stage';
import type { Settings } from './Stage';

const DEMOS: { label: string; settings: Settings }[] = [
  { label: 'Slide', settings: { animationIn: 'slideInUp', animationOut: 'slideOutDown', duration: 350, position: 'bottom', backdropOpacity: 0.6, swipe: true } },
  { label: 'Bounce', settings: { animationIn: 'bounceInUp', animationOut: 'bounceOutDown', duration: 700, position: 'center', backdropOpacity: 0.6, swipe: true } },
  { label: 'Flip', settings: { animationIn: 'flipInX', animationOut: 'flipOutX', duration: 700, position: 'center', backdropOpacity: 0.6, swipe: true } },
  { label: 'Zoom', settings: { animationIn: 'zoomInDown', animationOut: 'zoomOutUp', duration: 700, position: 'center', backdropOpacity: 0.6, swipe: true } },
  { label: 'Speed', settings: { animationIn: 'lightSpeedIn', animationOut: 'lightSpeedOut', duration: 600, position: 'center', backdropOpacity: 0.6, swipe: true } },
];

const HOLD = 1900;
const REST = 1100;

/** The hero: the real modal, which plays through five animations until you take over. */
export default function HeroDemo() {
  const [index, setIndex] = useState(0);
  const [visible, setVisible] = useState(false);
  const [playing, setPlaying] = useState(
    () => !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
  const frame = useRef<HTMLDivElement>(null);
  const inView = useRef(true);

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => {
      inView.current = entry?.isIntersecting ?? true;
    });
    if (frame.current) observer.observe(frame.current);
    return () => observer.disconnect();
  }, []);

  // Shows the modal, holds it, hides it, then shows the next animation.
  const [tick, setTick] = useState(0);
  const shown = useRef(false);
  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(
      () => {
        if (!inView.current) {
          // Out of sight: look again later.
          setTick((value) => value + 1);
        } else if (visible) {
          setVisible(false);
        } else {
          if (shown.current) setIndex((value) => (value + 1) % DEMOS.length);
          shown.current = true;
          setVisible(true);
        }
      },
      visible ? HOLD : REST
    );
    return () => window.clearTimeout(timer);
  }, [playing, visible, tick]);

  const choose = (next: number) => {
    setPlaying(false);
    setIndex(next);
    setVisible(true);
  };

  const demo = DEMOS[index]!;
  return (
    <div className="flex flex-col items-center gap-5">
      <div
        ref={frame}
        className="stage-frame h-[560px] w-full max-w-[330px] overflow-hidden rounded-[44px] border-[10px] border-[#05040f]"
      >
        <Stage
          settings={demo.settings}
          visible={visible}
          onShow={() => {
            setPlaying(false);
            setVisible(true);
          }}
          onHide={() => {
            setPlaying(false);
            setVisible(false);
          }}
        >
          <Text style={{ fontSize: 14, color: '#5e5a78', marginTop: 4 }}>
            then {String(demo.settings.animationOut)}
          </Text>
        </Stage>
      </div>

      <div className="flex items-center gap-2">
        <div role="tablist" aria-label="Animation" className="flex rounded-full bg-surface-1 p-1">
          {DEMOS.map(({ label }, position) => (
            <button
              key={label}
              type="button"
              role="tab"
              aria-selected={position === index}
              onClick={() => choose(position)}
              className={`min-h-11 rounded-full px-3.5 text-[14px] font-semibold transition-colors sm:px-4 ${
                position === index ? 'bg-ground text-ink' : 'text-ink-2 hover:text-ink'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          type="button"
          aria-label={playing ? 'Pause' : 'Play'}
          onClick={() => setPlaying((value) => !value)}
          className="grid size-11 place-items-center rounded-full bg-surface-1 text-ink"
        >
          {playing ? (
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><rect x="2" width="3.5" height="14" rx="1" fill="currentColor" /><rect x="8.5" width="3.5" height="14" rx="1" fill="currentColor" /></svg>
          ) : (
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 1.2v11.6a.8.8 0 0 0 1.2.7l9-5.8a.8.8 0 0 0 0-1.4l-9-5.8A.8.8 0 0 0 3 1.2Z" fill="currentColor" /></svg>
          )}
        </button>
      </div>
    </div>
  );
}
