import { useMemo, useState } from 'react';
import { Text } from 'react-native';
import { ANIMATION_NAMES } from '../../../src';
import type { AnimationName } from '../../../src';
import { Stage } from './Stage';
import type { Settings } from './Stage';

// The attention animations, such as "tada", work in both directions.
const IN_NAMES = ANIMATION_NAMES.filter((name) => !name.includes('Out'));
const OUT_NAMES = ANIMATION_NAMES.filter((name) => !name.includes('In'));

const DEFAULTS: Settings = {
  animationIn: 'bounceInUp',
  animationOut: 'zoomOutDown',
  duration: 600,
  position: 'center',
  backdropOpacity: 0.7,
  swipe: true,
};

/** The code that gives the modal on the stage. */
function code(settings: Settings): string {
  const bottom = settings.position === 'bottom';
  const props = [
    'isVisible={isVisible}',
    `animationIn="${settings.animationIn}"`,
    `animationOut="${settings.animationOut}"`,
    `animationInTiming={${settings.duration}}`,
    `animationOutTiming={${settings.duration}}`,
    ...(settings.backdropOpacity === 0.7 ? [] : [`backdropOpacity={${settings.backdropOpacity}}`]),
    ...(bottom ? ["style={{ justifyContent: 'flex-end', margin: 0 }}"] : []),
    ...(settings.swipe
      ? [`swipeDirection=${bottom ? '"down"' : "{['up', 'down', 'left', 'right']}"}`, 'onSwipeComplete={close}']
      : []),
    'onBackdropPress={close}',
    'onBackButtonPress={close}',
  ];
  return `<Modal\n${props.map((prop) => `  ${prop}`).join('\n')}\n>\n  {/* content */}\n</Modal>`;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-2 block text-[14px] font-semibold text-ink-2">{label}</span>
      {children}
    </label>
  );
}

const CONTROL =
  'min-h-11 w-full rounded-xl bg-surface-1 px-3 text-[15px] text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink';

export default function Playground() {
  const [settings, setSettings] = useState(DEFAULTS);
  const [visible, setVisible] = useState(false);
  const [events, setEvents] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  const snippet = useMemo(() => code(settings), [settings]);

  const set = <Key extends keyof Settings>(key: Key, value: Settings[Key]) =>
    setSettings((current) => ({ ...current, [key]: value }));
  const show = () => {
    setEvents((list) => [...list.slice(-3), 'shown']);
    setVisible(true);
  };
  const hide = () => {
    setEvents((list) => [...list.slice(-3), 'hidden']);
    setVisible(false);
  };

  return (
    <div className="grid gap-10 lg:grid-cols-[330px_minmax(0,1fr)] lg:gap-14">
      <div className="mx-auto w-full max-w-[330px]">
        <div className="stage-frame h-[600px] overflow-hidden rounded-[44px] border-[10px] border-[#05040f]">
          <Stage settings={settings} visible={visible} onShow={show} onHide={hide} hideButton>
            <Text style={{ fontSize: 14, color: '#5e5a78', marginTop: 4 }}>
              then {String(settings.animationOut)}
            </Text>
          </Stage>
        </div>
        <button
          type="button"
          onClick={visible ? hide : show}
          data-testid="toggle"
          className="primary mt-5 min-h-12 w-full rounded-full px-6 text-[16px] font-semibold"
        >
          {visible ? 'Hide the modal' : 'Show the modal'}
        </button>
      </div>

      <div className="min-w-0">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="animationIn">
            <select
              className={CONTROL}
              value={settings.animationIn as string}
              data-testid="animation-in"
              onChange={(event) => set('animationIn', event.target.value as AnimationName)}
            >
              {IN_NAMES.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </Field>
          <Field label="animationOut">
            <select
              className={CONTROL}
              value={settings.animationOut as string}
              data-testid="animation-out"
              onChange={(event) => set('animationOut', event.target.value as AnimationName)}
            >
              {OUT_NAMES.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </Field>
          <Field label={`Duration: ${settings.duration} ms`}>
            <input
              type="range"
              min={100}
              max={2000}
              step={50}
              value={settings.duration}
              onChange={(event) => set('duration', Number(event.target.value))}
              className="min-h-11 w-full accent-[#ff5e8a]"
            />
          </Field>
          <Field label={`backdropOpacity: ${settings.backdropOpacity}`}>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={settings.backdropOpacity}
              onChange={(event) => set('backdropOpacity', Number(event.target.value))}
              className="min-h-11 w-full accent-[#ff5e8a]"
            />
          </Field>
          <Field label="Position">
            <select
              className={CONTROL}
              value={settings.position}
              onChange={(event) => set('position', event.target.value as Settings['position'])}
            >
              <option value="center">In the center</option>
              <option value="bottom">Bottom sheet</option>
            </select>
          </Field>
          <Field label="Swipe to close">
            <select
              className={CONTROL}
              value={settings.swipe ? 'on' : 'off'}
              onChange={(event) => set('swipe', event.target.value === 'on')}
            >
              <option value="on">On</option>
              <option value="off">Off</option>
            </select>
          </Field>
        </div>

        <div className="relative mt-8">
          <pre className="overflow-x-auto rounded-3xl bg-surface-1 p-5 text-[14px] leading-[1.6] text-ink" data-testid="snippet">
            <code>{snippet}</code>
          </pre>
          <button
            type="button"
            className="absolute top-2.5 right-2.5 min-h-11 rounded-full bg-ground px-4 text-[13px] font-semibold text-ink"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(snippet);
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1600);
              } catch {
                // Without clipboard access, the code stays on the page to copy by hand.
              }
            }}
          >
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
        <p className="mt-4 text-[15px] text-ink-2" role="status">
          {events.length ? `Last actions: ${events.join(', ')}.` : 'Drag the card to swipe it away, or press outside it.'}
        </p>
      </div>
    </div>
  );
}
