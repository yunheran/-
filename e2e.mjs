import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PREVIEW = path.resolve(ROOT, '..', 'preview');
const SHOTS = path.join(ROOT, 'shots');
const DOWNLOADS = path.join(ROOT, 'downloads', `run-${Date.now()}`);
const CDP_HTTP = 'http://127.0.0.1:9222';
const BASE = 'http://127.0.0.1:4173/';

class CDP {
  constructor(url) {
    this.url = url;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.errors = [];
  }

  async connect() {
    this.ws = new WebSocket(this.url);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data));
      if (message.id) {
        const pending = this.pending.get(message.id);
        if (!pending) return;
        this.pending.delete(message.id);
        if (message.error) pending.reject(new Error(`${message.error.code}: ${message.error.message}`));
        else pending.resolve(message.result);
        return;
      }
      const list = this.listeners.get(message.method) || [];
      for (const listener of list) listener(message.params);
    });
  }

  on(method, listener) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(listener);
  }

  send(method, params = {}) {
    const id = this.nextId;
    this.nextId += 1;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  close() {
    this.ws.close();
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  await fs.rm(PREVIEW, { recursive: true, force: true });
  await fs.rm(SHOTS, { recursive: true, force: true });
  await fs.mkdir(PREVIEW, { recursive: true });
  await fs.mkdir(SHOTS, { recursive: true });
  await fs.mkdir(DOWNLOADS, { recursive: true });

  const targets = await (await fetch(`${CDP_HTTP}/json/list`)).json();
  const target = targets.find((item) => item.type === 'page');
  if (!target) throw new Error('No page target available');

  const cdp = new CDP(target.webSocketDebuggerUrl);
  await cdp.connect();

  cdp.on('Runtime.exceptionThrown', (params) => {
    cdp.errors.push(`Exception: ${params.exceptionDetails.exception?.description || params.exceptionDetails.text}`);
  });
  cdp.on('Runtime.consoleAPICalled', (params) => {
    if (params.type === 'error') {
      const text = params.args.map((arg) => arg.value || arg.description || '').join(' ');
      cdp.errors.push(`Console error: ${text}`);
    }
  });

  function assert(condition, message) {
    if (!condition) throw new Error(`ASSERT FAILED: ${message}`);
    console.log(`PASS  ${message}`);
  }

  async function evaluate(expression) {
    const result = await cdp.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    });
    if (result.exceptionDetails) {
      throw new Error(`Evaluate failed: ${result.exceptionDetails.exception?.description || result.exceptionDetails.text}`);
    }
    return result.result.value;
  }

  async function waitFor(expression, timeout = 6000, label = expression) {
    const started = Date.now();
    while (Date.now() - started < timeout) {
      try {
        const value = await evaluate(expression);
        if (value) return value;
      } catch {
        /* page may be navigating */
      }
      await sleep(100);
    }
    throw new Error(`Timed out waiting for: ${label}`);
  }

  async function waitForApp() {
    await waitFor(
      "document.readyState === 'complete' && !!document.querySelector('#main .page, #main .home-head, #main .detail-topbar')",
      8000,
      'app shell'
    );
    await sleep(150);
  }

  function selectorJson(selector) {
    return JSON.stringify(selector);
  }

  async function click(selector, { quiet = false } = {}) {
    const result = await evaluate(`(() => {
      const el = document.querySelector(${selectorJson(selector)});
      if (!el) return 'not-found';
      if (el.disabled) return 'disabled';
      el.click();
      return 'clicked';
    })()`);
    if (result !== 'clicked') throw new Error(`click(${selector}) -> ${result}`);
    if (!quiet) await sleep(120);
  }

  async function clickText(selector, text, { quiet = false } = {}) {
    const result = await evaluate(`(() => {
      const els = [...document.querySelectorAll(${selectorJson(selector)})];
      const el = els.find((item) => (item.innerText || item.textContent || '').includes(${JSON.stringify(text)}));
      if (!el) return 'not-found';
      if (el.disabled) return 'disabled';
      el.click();
      return 'clicked';
    })()`);
    if (result !== 'clicked') throw new Error(`clickText(${selector}, ${text}) -> ${result}`);
    if (!quiet) await sleep(120);
  }

  async function setInput(selector, value) {
    const result = await evaluate(`(() => {
      const el = document.querySelector(${selectorJson(selector)});
      if (!el) return 'not-found';
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return el.value;
    })()`);
    if (result !== value) throw new Error(`setInput(${selector}) -> ${result}`);
    await sleep(100);
  }

  async function text(selector) {
    return evaluate(`(document.querySelector(${selectorJson(selector)})?.innerText || '').trim()`);
  }

  async function screenshot(name, { fullPage = false, clean = false } = {}) {
    let params = { format: 'png', fromSurface: true };
    if (fullPage) {
      const metrics = await cdp.send('Page.getLayoutMetrics');
      const size = metrics.cssContentSize || metrics.contentSize;
      params = {
        format: 'png',
        fromSurface: true,
        captureBeyondViewport: true,
        clip: { x: 0, y: 0, width: size.width, height: size.height, scale: 1 },
      };
    }
    const result = await cdp.send('Page.captureScreenshot', params);
    const output = path.join(clean ? PREVIEW : SHOTS, name);
    await fs.writeFile(output, Buffer.from(result.data, 'base64'));
    console.log(`SHOT  ${clean ? 'preview/' : 'shots/'}${name}`);
  }

  async function navigate(url) {
    await cdp.send('Page.navigate', { url });
    await waitForApp();
  }

  async function resetToEmpty() {
    await evaluate("localStorage.clear(); location.hash = '#/home'; location.reload();");
    await waitForApp();
    await waitFor("!!document.querySelector('.home-title')");
    await sleep(400);
  }

  async function loadDemo() {
    await click('[data-action="load-demo"]');
    await waitFor("!!document.querySelector('.hero-count')");
    await sleep(350);
  }

  async function appState() {
    return evaluate("JSON.parse(localStorage.getItem('sampling-reminder:v1') || 'null')");
  }

  async function waitForSheetOpen() {
    await waitFor("document.querySelector('#sheet')?.open === true", 3000, 'sheet open');
    await sleep(200);
  }

  async function waitForSheetClosed() {
    await waitFor("document.querySelector('#sheet')?.open === false", 3000, 'sheet closed');
    await sleep(200);
  }

  async function waitForDownload(extension, timeout = 8000) {
    const started = Date.now();
    while (Date.now() - started < timeout) {
      const names = await fs.readdir(DOWNLOADS);
      const files = names.filter((name) => name.endsWith(extension));
      const partial = names.some((name) => name.endsWith('.crdownload'));
      if (files.length && !partial) return path.join(DOWNLOADS, files[0]);
      await sleep(150);
    }
    throw new Error(`No ${extension} download after ${timeout}ms`);
  }

  async function clearDownloads() {
    // Kept for readability at call sites; each run gets its own download folder
    // so files still held open by Chrome never block cleanup.
  }

  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');
  await cdp.send('Network.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    deviceScaleFactor: 2,
    mobile: true,
    screenWidth: 390,
    screenHeight: 844,
  });
  try {
    await cdp.send('Browser.setDownloadBehavior', {
      behavior: 'allow',
      downloadPath: DOWNLOADS,
      eventsEnabled: true,
    });
  } catch (error) {
    console.warn('Browser.setDownloadBehavior failed:', error.message);
  }

  await navigate(`${BASE}#/home`);
  // Make every test run start from a clean PWA state so code changes are visible
  // even when an older service worker is still installed in the test profile.
  await evaluate(`(async () => {
    const registrations = await navigator.serviceWorker.getRegistrations();
    await Promise.all(registrations.map((registration) => registration.unregister()));
    const keys = await caches.keys();
    await Promise.all(keys.map((key) => caches.delete(key)));
    return true;
  })()`);
  await evaluate('location.reload()');
  await waitForApp();
  await sleep(500);
  await resetToEmpty();
  await screenshot('home-empty.png');
  assert((await text('.home-title')) === '取样管家', 'empty home renders');

  /* ---------- create flow ---------- */
  await click('[data-action="new-specimen"]');
  await waitForSheetOpen();
  await screenshot('create-sheet.png');
  await setInput('#createName', '测试件 7075 铝合金');
  await clickText('#createTypePicker .choice-chip', '短期观察');
  await setInput('#createStart', '2026-12-10');
  const previewText = await text('#createPreview');
  assert(previewText.includes('5 个取样日'), 'create preview shows auto-generated 5 sampling days');
  assert(previewText.includes('早于今天'), 'create preview flags past dates');
  await screenshot('create-sheet-filled.png');
  await clickText('#sheet .sheet-footer .btn', '创建并查看计划');
  await waitFor("location.hash.startsWith('#/specimen/')", 3000, 'navigate to detail after create');
  await waitFor("!!document.querySelector('.detail-topbar')");
  await sleep(300);
  assert((await text('.detail-hero h1')) === '测试件 7075 铝合金', 'created specimen opens detail');
  const createdCount = await evaluate("document.querySelectorAll('.timeline-item').length");
  assert(createdCount === 5, 'new specimen timeline has 5 sampling points');
  let currentState = await appState();
  const createdSpecimen = currentState.specimens.find((item) => item.name === '测试件 7075 铝合金');
  assert(createdSpecimen && createdSpecimen.typeId === 'type-short', 'created specimen uses selected type');
  assert(createdSpecimen.points.length === 5, 'created specimen persisted with 5 points');
  await screenshot('detail-created.png');

  /* ---------- create a new type from inside the create sheet ---------- */
  await click('[data-action="detail-back"]');
  await waitFor("!!document.querySelector('.home-head')", 3000, 'home after back');
  await click('#tabbar [data-action="new-specimen"]');
  await waitForSheetOpen();
  await setInput('#createName', '临时验证件');
  await click('[data-create-new-type]');
  await waitFor("document.querySelector('#sheet')?.open === true && !!document.getElementById('typeForm')", 3000, 'type form inside create flow');
  assert(!!(await evaluate("document.querySelector('#sheetBackBtn')")), 'type form has a back button in create flow');
  await setInput('#typeName', '临时种类');
  for (const day of ['3', '7']) {
    await click(`#typeDaysPicker [data-day="${day}"]`);
  }
  await setInput('#typeCustomDay', '14');
  await click('#typeAddDayBtn');
  await sleep(150);
  await screenshot('type-form-in-create.png');
  await clickText('#sheet .sheet-footer .btn', '保存种类');
  await waitFor("document.querySelector('#sheet')?.open === true && !!document.getElementById('createForm')", 3000, 'return to create form');
  assert((await evaluate("document.getElementById('createName').value")) === '临时验证件', 'create draft is preserved after new type');
  assert((await text('#createPreview')).includes('3 个取样日'), 'new type plan is previewed on return');
  assert((await evaluate("document.querySelector('#createTypePicker .choice-chip.is-selected')?.innerText.includes('临时种类')")) === true, 'new type is selected on return');
  await click('#sheet .sheet-head [data-action="close-sheet"]');
  await waitForSheetClosed();

  /* ---------- template flow ---------- */
  await resetToEmpty();
  await loadDemo();
  currentState = await appState();
  assert(currentState.specimens.length === 5, 'demo data contains 5 specimens');
  const widthInfo = await evaluate('({ scrollWidth: document.documentElement.scrollWidth, innerWidth })');
  assert(widthInfo.scrollWidth <= widthInfo.innerWidth, 'home has no horizontal overflow at 390px');
  assert((await text('.hero-count')) === '1', 'home hero shows 1 today sampling');
  await screenshot('home.png');
  await screenshot('home-full.png', { fullPage: true });

  /* ---------- specimen list, search, filters ---------- */
  await click('#tabbar [data-nav="specimens"]');
  await waitFor("document.querySelector('.page-title')?.innerText === '实验件'", 3000, 'specimens page');
  await sleep(250);
  assert((await evaluate("document.querySelectorAll('.specimen-card').length")) === 4, 'active filter shows four active specimens');
  await screenshot('specimens.png');
  await setInput('#specimenSearch', 'TC4');
  await waitFor("document.querySelector('#resultCount')?.innerText.includes('找到 1 个')", 3000, 'search result count');
  assert((await evaluate("document.querySelectorAll('.specimen-card').length")) === 1, 'search narrows specimen list');
  assert((await evaluate("document.querySelector('#specimenList')?.innerText.includes('TC4')")) === true, 'search shows matching specimen');
  await setInput('#specimenSearch', '没有这个实验件');
  await waitFor("!!document.querySelector('#specimenList .empty-inline')", 3000, 'search empty state');
  assert((await text('#specimenList')).includes('没有找到'), 'search shows an empty state');
  await clickText('#specimenList .empty-inline .btn', '清空搜索');
  await sleep(200);
  assert((await evaluate("document.querySelectorAll('.specimen-card').length")) === 5, 'clearing search and filter shows all five');
  await click('[data-action="set-specimen-filter"][data-filter="ended"]');
  await sleep(250);
  assert((await evaluate("document.querySelectorAll('.specimen-card').length")) === 1, 'ended filter shows one specimen');
  await screenshot('specimens-ended.png');
  await click('[data-action="set-specimen-filter"][data-filter="active"]');
  await sleep(250);
  await click('#tabbar [data-nav="home"]');
  await waitFor("!!document.querySelector('.home-head')", 3000, 'home after specimen list');
  await sleep(250);

  /* ---------- detail, add day, toggle, remove, end/restore ---------- */
  await clickText('#main .task-card a.task-body', 'TC4 钛合金拉伸试样');
  await waitFor("!!document.querySelector('.detail-topbar')", 3000, 'detail open');
  await sleep(300);
  assert((await text('.detail-hero h1')).includes('TC4'), 'opened TC4 detail');
  const beforeDetailState = await appState();
  const tc4 = beforeDetailState.specimens.find((item) => item.name.includes('TC4'));
  const beforePointIds = tc4.points.map((point) => point.id);
  await screenshot('detail-overdue.png');
  await screenshot('detail-overdue-full.png', { fullPage: true });

  await click('.detail-bottom-bar [data-action="add-point"]');
  await waitForSheetOpen();
  await screenshot('add-point-sheet.png');
  await click('[data-quick-day="210"]');
  await waitFor(`(() => {
    const raw = JSON.parse(localStorage.getItem('sampling-reminder:v1'));
    const spec = raw.specimens.find((item) => item.name.includes('TC4'));
    return spec.points.some((point) => point.day === 210);
  })()`, 3000, 'quick add day 210');
  await sleep(200);
  assert((await text('#addQuickDays')).includes('第 210 天'), 'quick-add day 210 is shown as used');
  await setInput('#addCustomDay', '230');
  assert((await text('#addDayPreview')).includes('第 230 天'), 'custom day preview updates');
  assert((await evaluate("document.querySelector('#addCustomDayBtn').disabled")) === false, 'custom add button enables');
  await click('#addCustomDayBtn');
  await waitFor(`(() => {
    const raw = JSON.parse(localStorage.getItem('sampling-reminder:v1'));
    const spec = raw.specimens.find((item) => item.name.includes('TC4'));
    return spec.points.some((point) => point.day === 230);
  })()`, 3000, 'custom add day 230');
  await sleep(200);
  await setInput('#addCustomDay', '230');
  assert((await evaluate("document.querySelector('#addCustomDayBtn').disabled")) === true, 'duplicate custom day is rejected');
  assert((await text('#addDayPreview')).includes('已经安排过'), 'duplicate day shows feedback');
  await screenshot('add-point-sheet-after.png');
  await clickText('#sheet .sheet-footer .btn', '完成');
  await waitForSheetClosed();
  await waitFor("!!document.querySelector('.detail-topbar')");
  let afterAddState = await appState();
  let tc4AfterAdd = afterAddState.specimens.find((item) => item.name.includes('TC4'));
  assert(tc4AfterAdd.points.length === beforePointIds.length + 2, 'two sampling points appended');
  assert((await text('.timeline')).includes('手动追加'), 'manual additions are labelled in timeline');
  await screenshot('detail-after-add.png');

  // toggle first open point twice
  const firstOpenPoint = [...tc4AfterAdd.points].sort((a, b) => a.date.localeCompare(b.date)).find((point) => !point.done);
  await click(`.timeline-check[data-point="${firstOpenPoint.id}"]`);
  afterAddState = await appState();
  tc4AfterAdd = afterAddState.specimens.find((item) => item.name.includes('TC4'));
  assert(tc4AfterAdd.points.find((point) => point.id === firstOpenPoint.id).done === true, 'task can be marked done');
  await click(`.timeline-check[data-point="${firstOpenPoint.id}"]`);
  afterAddState = await appState();
  tc4AfterAdd = afterAddState.specimens.find((item) => item.name.includes('TC4'));
  assert(tc4AfterAdd.points.find((point) => point.id === firstOpenPoint.id).done === false, 'completion can be undone');

  // remove the manually added day 230
  const manualPoint = tc4AfterAdd.points.find((point) => point.day === 230);
  await click(`.mini-btn[data-point="${manualPoint.id}"]`);
  await waitFor("document.querySelector('#confirmDialog')?.open === true", 3000, 'confirm open');
  await click('#confirmOkBtn');
  await waitFor("document.querySelector('#confirmDialog')?.open === false", 3000, 'confirm closed');
  await sleep(300);
  afterAddState = await appState();
  tc4AfterAdd = afterAddState.specimens.find((item) => item.name.includes('TC4'));
  assert(!tc4AfterAdd.points.some((point) => point.day === 230), 'manual sampling day removed');

  // end then restore the overdue specimen C
  const cSpec = afterAddState.specimens.find((item) => item.name.includes('C-12'));
  await evaluate(`location.hash = '#/specimen/${encodeURIComponent(cSpec.id)}'`);
  await waitFor("!!document.querySelector('.detail-topbar')");
  await waitFor("document.querySelector('.detail-hero h1')?.innerText.includes('C-12')");
  await sleep(250);
  await click('.detail-footer-actions [data-action="end-experiment"]');
  await waitFor("document.querySelector('#confirmDialog')?.open === true", 3000, 'end confirm open');
  await click('#confirmOkBtn');
  await waitFor("document.querySelector('#confirmDialog')?.open === false", 3000, 'end confirm closed');
  await sleep(350);
  assert((await evaluate("JSON.parse(localStorage.getItem('sampling-reminder:v1')).specimens.find((item) => item.name.includes('C-12')).status")) === 'ended', 'experiment can be ended');
  await click('.detail-bottom-bar [data-action="restore-experiment"]');
  await sleep(350);
  assert((await evaluate("JSON.parse(localStorage.getItem('sampling-reminder:v1')).specimens.find((item) => item.name.includes('C-12')).status")) === 'active', 'ended experiment can be restored');

  /* ---------- calendar ---------- */
  await click('#tabbar [data-nav="calendar"]');
  await waitFor("!!document.querySelector('.cal-grid')", 3000, 'calendar open');
  await sleep(300);
  assert((await evaluate("document.querySelectorAll('.cal-day').length")) === 42, 'calendar renders 42 cells');
  assert((await text('.page-title')) === '取样日历', 'calendar page title');
  await screenshot('calendar.png');
  const beforeMonth = await text('.cal-month');
  await click('[data-action="calendar-next"]');
  await sleep(250);
  const afterMonth = await text('.cal-month');
  assert(beforeMonth !== afterMonth, 'calendar month navigation works');
  await click('[data-action="calendar-today"]');
  await sleep(250);
  const selectedBefore = await evaluate("document.querySelector('.cal-day.is-selected')?.dataset.date");
  const hasDot = await evaluate("!!document.querySelector('.cal-day:not(.is-selected) .cal-dot')");
  if (hasDot) {
    await click('.cal-day:not(.is-selected):has(.cal-dot)');
    await sleep(250);
    const selectedAfter = await evaluate("document.querySelector('.cal-day.is-selected')?.dataset.date");
    assert(selectedBefore !== selectedAfter, 'calendar date selection works');
    await screenshot('calendar-selected.png');
  }
  assert((await evaluate('document.documentElement.scrollWidth <= innerWidth')) === true, 'calendar has no horizontal overflow');

  /* ---------- settings, type create, downloads ---------- */
  await click('#tabbar [data-nav="settings"]');
  await waitFor("!!document.querySelector('.settings-hero')", 3000, 'settings open');
  await sleep(250);
  assert((await text('.page-title')) === '设置', 'settings page title');
  await screenshot('settings.png');
  await screenshot('settings-full.png', { fullPage: true });
  const stateBeforeType = await appState();
  await click('.add-type-row');
  await waitForSheetOpen();
  await setInput('#typeName', '高温老化');
  for (const day of ['3', '7', '15', '30']) {
    await click(`#typeDaysPicker [data-day="${day}"]`);
  }
  await setInput('#typeCustomDay', '60');
  await click('#typeAddDayBtn');
  await sleep(150);
  await screenshot('type-sheet.png');
  await clickText('#sheet .sheet-footer .btn', '保存种类');
  await waitForSheetClosed();
  const stateAfterType = await appState();
  assert(stateAfterType.types.length === stateBeforeType.types.length + 1, 'new type saved');
  const newType = stateAfterType.types.find((type) => type.name === '高温老化');
  assert(newType && newType.days.join(',') === '3,7,15,30,60', 'new type days are saved and sorted');

  await clearDownloads();
  await clickText('#main .settings-actions .btn', '导出全部待取样日');
  const icsPath = await waitForDownload('.ics');
  const icsContent = await fs.readFile(icsPath, 'utf8');
  assert(icsContent.includes('BEGIN:VCALENDAR') && icsContent.includes('BEGIN:VEVENT'), 'ICS export produced a calendar');
  assert(icsContent.includes('TRIGGER:-P1D') && icsContent.includes('TRIGGER:-PT0M'), 'ICS includes two reminders per event');
  assert(icsContent.includes('BEGIN:VALARM') && icsContent.includes('DTSTART:'), 'ICS structure looks valid');

  await clearDownloads();
  await clickText('#main .settings-actions .btn', '导出备份');
  const backupPath = await waitForDownload('.json');
  const backupRaw = await fs.readFile(backupPath, 'utf8');
  const backupJson = JSON.parse(backupRaw);
  assert(backupJson.app === 'sampling-reminder' && backupJson.data.specimens.length === 5, 'JSON backup contains demo data');
  assert(backupJson.data.types.length === 4, 'JSON backup contains custom type as well');

  /* ---------- clear all, then restore from backup ---------- */
  await clickText('#main .settings-text-action .text-btn', '清空所有数据');
  await waitFor("document.querySelector('#confirmDialog')?.open === true", 3000, 'clear confirm open');
  await screenshot('clear-confirm.png');
  await click('#confirmOkBtn');
  await waitFor("location.hash === '#/home'", 3000, 'home after clear');
  await waitForApp();
  await sleep(400);
  let clearedState = await appState();
  assert(clearedState.specimens.length === 0, 'clear all removes specimens');
  assert(clearedState.types.length === 3, 'clear all restores default types');
  assert(!!(await evaluate("document.querySelector('.empty-card')")), 'clear all shows empty home');

  await click('#tabbar [data-nav="settings"]');
  await waitFor("!!document.querySelector('.settings-hero')", 3000, 'settings after clear');
  await sleep(200);
  await evaluate(`(() => {
    const content = ${JSON.stringify(backupRaw)};
    const file = new File([content], '取样管家_备份.json', { type: 'application/json' });
    const transfer = new DataTransfer();
    transfer.items.add(file);
    const input = document.getElementById('importFile');
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  await waitFor("document.querySelector('#confirmDialog')?.open === true", 3000, 'import confirm open');
  await screenshot('import-confirm.png');
  assert((await text('#confirmTitle')).includes('导入这份备份'), 'import confirmation is shown');
  await click('#confirmOkBtn');
  await waitFor("location.hash === '#/home'", 3000, 'home after import');
  await waitForApp();
  await sleep(400);
  const importedState = await appState();
  assert(importedState.specimens.length === 5, 'import restores all 5 specimens');
  assert(importedState.types.length === 4, 'import restores custom type');
  assert(!!(await evaluate("document.querySelector('.hero-count')")), 'import lands on populated home');

  /* ---------- detail action sheet + edit ---------- */
  await clickText('#main .task-card a.task-body', 'TC4 钛合金拉伸试样');
  await waitFor("!!document.querySelector('.detail-topbar')", 3000, 'detail after import');
  await sleep(250);
  await click('[data-action="detail-more"]');
  await waitForSheetOpen();
  assert(await evaluate("!!document.querySelector('#sheet .action-item[data-action=\"edit-specimen\"]')"), 'detail action sheet opens');
  await click('#sheet .action-item[data-action="edit-specimen"]');
  await waitFor("document.querySelector('#sheet')?.open === true && !!document.getElementById('editSpecimenForm')", 3000, 'edit form open');
  await sleep(200);
  await setInput('#editSpecimenName', 'TC4 钛合金拉伸试样 A-01（编辑）');
  await setInput('#editSpecimenNote', '已核对 45 天节点，实验继续。');
  await screenshot('edit-specimen-sheet.png');
  await clickText('#sheet .sheet-footer .btn', '保存修改');
  await waitForSheetClosed();
  await waitFor("!!document.querySelector('.detail-topbar')");
  await sleep(250);
  const editedState = await appState();
  const editedSpecimen = editedState.specimens.find((item) => item.id.includes('_') && item.name.includes('（编辑）'));
  assert(editedSpecimen && editedSpecimen.note.includes('已核对'), 'specimen name and note can be edited');
  assert((await text('.detail-hero h1')).includes('（编辑）'), 'edited name updates detail');

  /* ---------- service worker ---------- */
  const swReady = await evaluate(`Promise.race([
    navigator.serviceWorker.ready.then((registration) => ({ active: !!registration.active, scope: registration.scope })),
    new Promise((resolve) => setTimeout(() => resolve(null), 4000)),
  ])`);
  assert(swReady && swReady.active, 'service worker is active');

  /* ---------- responsive checks ---------- */
  for (const width of [320, 360, 430]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
      screenWidth: width,
      screenHeight: 844,
    });
    await sleep(200);
    const overflow = await evaluate(`({
      width: innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      settings: !!document.querySelector('.settings-hero'),
    })`);
    assert(overflow.scrollWidth <= overflow.width, `no horizontal overflow at ${width}px`);
  }
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    deviceScaleFactor: 2,
    mobile: true,
    screenWidth: 390,
    screenHeight: 844,
  });

  /* ---------- offline app shell ---------- */
  await navigate(`${BASE}#/home`);
  await waitForApp();
  await sleep(250);
  let offlineLoaded = false;
  try {
    await cdp.send('Network.emulateNetworkConditions', {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0,
    });
    await cdp.send('Page.reload');
    await waitForApp();
    await waitFor("!!document.querySelector('.home-head')", 6000, 'home offline');
    offlineLoaded = true;
  } finally {
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });
    await cdp.send('Page.reload');
    await waitForApp();
  }
  assert(offlineLoaded, 'app shell still loads offline through service worker');

  /* ---------- clean gallery screenshots ---------- */
  await resetToEmpty();
  await loadDemo();
  await sleep(3300);
  await evaluate('window.scrollTo(0, 0)');
  await screenshot('home.png', { clean: true });

  await click('#tabbar [data-nav="specimens"]');
  await waitFor("document.querySelector('.page-title')?.innerText === '实验件'", 3000, 'specimens for gallery');
  await sleep(250);
  await screenshot('specimens.png', { clean: true });

  await click('#tabbar [data-nav="home"]');
  await waitFor("!!document.querySelector('.home-head')", 3000, 'home for gallery');
  await sleep(250);
  await clickText('#main .task-card a.task-body', 'TC4 钛合金拉伸试样');
  await waitFor("!!document.querySelector('.detail-topbar')", 3000, 'detail for gallery');
  await sleep(300);
  await evaluate('window.scrollTo(0, 0)');
  await screenshot('detail.png', { clean: true });

  await click('.detail-bottom-bar [data-action="add-point"]');
  await waitForSheetOpen();
  await screenshot('add-point.png', { clean: true });
  await click('#sheet .sheet-head [data-action="close-sheet"]');
  await waitForSheetClosed();

  await click('[data-action="detail-back"]');
  await waitFor("!!document.querySelector('.home-head')", 3000, 'home before calendar gallery');
  await click('#tabbar [data-nav="calendar"]');
  await waitFor("!!document.querySelector('.cal-grid')", 3000, 'calendar for gallery');
  await sleep(300);
  await evaluate('window.scrollTo(0, 0)');
  await screenshot('calendar.png', { clean: true });

  await click('#tabbar [data-nav="settings"]');
  await waitFor("!!document.querySelector('.settings-hero')", 3000, 'settings for gallery');
  await sleep(300);
  await evaluate('window.scrollTo(0, 0)');
  await screenshot('settings.png', { clean: true });

  await click('#tabbar [data-action="new-specimen"]');
  await waitForSheetOpen();
  await screenshot('create.png', { clean: true });
  await click('#sheet .sheet-head [data-action="close-sheet"]');
  await waitForSheetClosed();

  console.log('Browser errors:', cdp.errors.length ? cdp.errors : 'none');
  cdp.close();

  if (cdp.errors.length) throw new Error(`Browser reported ${cdp.errors.length} error(s)`);
  console.log('ALL TESTS PASSED');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
