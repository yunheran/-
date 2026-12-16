const CDP_HTTP = 'http://127.0.0.1:9222';
const BASE = 'http://127.0.0.1:4173/';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const targets = await (await fetch(`${CDP_HTTP}/json/list`)).json();
const target = targets.find((item) => item.type === 'page');
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve, { once: true });
  ws.addEventListener('error', reject, { once: true });
});
let nextId = 1;
const pending = new Map();
ws.addEventListener('message', (event) => {
  const message = JSON.parse(String(event.data));
  if (!message.id) return;
  const item = pending.get(message.id);
  if (!item) return;
  pending.delete(message.id);
  if (message.error) item.reject(new Error(message.error.message));
  else item.resolve(message.result);
});
function send(method, params = {}) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result.value;
}

await send('Page.enable');
await send('Runtime.enable');
await send('Page.navigate', { url: `${BASE}#/home` });
for (let i = 0; i < 100; i += 1) {
  try {
    if (await evaluate("document.readyState === 'complete' && !!document.querySelector('.home-title')")) break;
  } catch { /* navigating */ }
  await sleep(100);
}
await sleep(1800);

const manifest = await send('Page.getAppManifest');
console.log('manifest url:', manifest.url);
console.log('manifest errors:', manifest.errors);
console.log('manifest data:', (manifest.data || '').slice(0, 160));
console.log('manifest parsed keys:', manifest.parsed ? Object.keys(manifest.parsed) : manifest.parsed);
if (manifest.parsed) {
  const parsed = manifest.parsed;
  console.log('manifest:', {
    name: parsed.name,
    short_name: parsed.short_name,
    display: parsed.display,
    start_url: parsed.start_url,
    scope: parsed.scope,
    icons: parsed.icons?.map((icon) => `${icon.sizes}:${icon.purpose || 'any'}`),
  });
}

const installability = await send('Page.getInstallabilityErrors');
console.log('installability errors:', installability.installabilityErrors);

const sw = await evaluate(`Promise.race([
  navigator.serviceWorker.ready.then((r) => ({ active: !!r.active, scope: r.scope })),
  new Promise((resolve) => setTimeout(() => resolve(null), 4000)),
])`);
console.log('service worker:', sw);
console.log('standalone media:', await evaluate("matchMedia('(display-mode: standalone)').matches"));
ws.close();
