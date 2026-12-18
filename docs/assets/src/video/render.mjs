// Renders promo.html frame by frame with Chrome.
// Usage: node render.mjs <frames of the recordings> <output folder> [times in seconds, for a preview]
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [captures, out, ...preview] = process.argv.slice(2);
const FPS = 30;
const PORT = 9337;
const page = join(dirname(fileURLToPath(import.meta.url)), 'promo.html');
mkdirSync(out, { recursive: true });

const chrome = spawn(
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1',
    '--window-size=1920,1080', `--remote-debugging-port=${PORT}`, '--allow-file-access-from-files',
    `--user-data-dir=${join(out, '.chrome')}`, 'about:blank'],
  { stdio: 'ignore' }
);

const target = async () => {
  for (let attempt = 0; attempt < 50; attempt++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
      const tab = list.find((entry) => entry.type === 'page');
      if (tab) return tab.webSocketDebuggerUrl;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error('Chrome did not start');
};

const socket = new WebSocket(await target());
await new Promise((resolve) => socket.addEventListener('open', resolve));
let id = 0;
const pending = new Map();
socket.addEventListener('message', ({ data }) => {
  const message = JSON.parse(data);
  pending.get(message.id)?.(message);
  pending.delete(message.id);
});
const send = (method, params = {}) =>
  new Promise((resolve) => {
    pending.set(++id, resolve);
    socket.send(JSON.stringify({ id, method, params }));
  });

await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: `file://${page}?frames=${encodeURIComponent(captures)}` });
await new Promise((resolve) => setTimeout(resolve, 1500));
const { result } = await send('Runtime.evaluate', { expression: 'window.DURATION', returnByValue: true });
const duration = result.result.value;

const times = preview.length
  ? preview.map(Number)
  : Array.from({ length: Math.round(duration * FPS) }, (_, frame) => frame / FPS);
for (const [index, time] of times.entries()) {
  const done = await send('Runtime.evaluate', { expression: `setTime(${time})`, awaitPromise: true });
  if (done.result?.exceptionDetails) throw new Error(JSON.stringify(done.result.exceptionDetails));
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  const name = preview.length ? `preview-${time}.png` : `${String(index).padStart(5, '0')}.png`;
  writeFileSync(join(out, name), Buffer.from(shot.result.data, 'base64'));
}
console.log(`${times.length} frames`);
socket.close();
chrome.kill();
