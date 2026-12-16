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
async function waitFor(expression) {
  for (let i = 0; i < 80; i += 1) {
    try {
      if (await evaluate(expression)) return;
    } catch { /* navigating */ }
    await sleep(100);
  }
  throw new Error(`timeout: ${expression}`);
}

await send('Runtime.enable');
await send('Page.enable');
await send('Page.navigate', { url: `${BASE}#/settings` });
await waitFor("document.readyState === 'complete' && !!document.querySelector('.settings-hero')");
await sleep(350);

console.log('before permission:', await evaluate('Notification.permission'));
await send('Browser.grantPermissions', { origin: new URL(BASE).origin, permissions: ['notifications'] });
await send('Page.reload');
await waitFor("document.readyState === 'complete' && !!document.querySelector('.settings-hero')");
await sleep(500);
console.log('after grant:', await evaluate('Notification.permission'));
console.log('permission UI:', (await evaluate("document.querySelector('.permission-pill')?.innerText || ''")).trim());
console.log('test button present:', await evaluate("!!document.querySelector('[data-action=\"test-notification\"]')"));

await evaluate("document.querySelector('[data-action=\"test-notification\"]')?.click()");
await sleep(2000);
console.log('toast:', (await evaluate("document.getElementById('toast').innerText || ''")).trim());

const result = await evaluate(`(async () => {
  try {
    const registration = await navigator.serviceWorker.ready;
    const list = await registration.getNotifications();
    const titles = list.map((item) => item.title);
    await Promise.all(list.map((item) => item.close()));
    return { ok: true, titles };
  } catch (error) {
    return { ok: false, error: error.name + ': ' + error.message };
  }
})()`);
console.log('active notifications:', result);

await send('Browser.resetPermissions');
await send('Page.reload');
await waitFor("document.readyState === 'complete' && !!document.querySelector('.settings-hero')");
await sleep(400);
console.log('after reset:', await evaluate('Notification.permission'));
ws.close();
