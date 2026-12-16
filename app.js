(() => {
  'use strict';

  /* =========================================================
     Constants & DOM
     ========================================================= */

  const STORAGE_KEY = 'sampling-reminder:v1';
  const NOTIFY_LOG_KEY = 'sampling-reminder:notify-log';
  const MAX_DAY = 3650;

  const SEED_TYPES = [
    { id: 'type-standard', name: '标准周期', days: [3, 7, 15, 30, 45, 60, 90, 120, 150, 180] },
    { id: 'type-short', name: '短期观察', days: [1, 3, 7, 15, 30] },
    { id: 'type-long', name: '长期追踪', days: [7, 30, 60, 90, 180, 270, 365] },
  ];

  const TYPE_QUICK_DAYS = [0, 1, 3, 7, 15, 30, 45, 60, 90, 120, 150, 180, 365];
  const ADD_QUICK_DAYS = [1, 3, 7, 15, 30, 45, 60, 90, 120, 150, 180, 210, 240, 270, 300, 365];

  const WEEKDAYS_SHORT = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const MONTH_WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];

  const main = document.getElementById('main');
  const tabbar = document.getElementById('tabbar');
  const sheet = document.getElementById('sheet');
  const sheetInner = document.getElementById('sheetInner');
  const confirmDialog = document.getElementById('confirmDialog');
  const confirmInner = document.getElementById('confirmInner');
  const toastEl = document.getElementById('toast');
  const importFileInput = document.getElementById('importFile');

  /* =========================================================
     Small utilities
     ========================================================= */

  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, (ch) => {
      switch (ch) {
        case '&': return '&amp;';
        case '<': return '&lt;';
        case '>': return '&gt;';
        case '"': return '&quot;';
        default: return '&#39;';
      }
    });
  }

  function icon(name, extraClass = '') {
    return `<svg class="icon ${extraClass}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
  }

  function cleanSingleLine(value, max = 80) {
    return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
  }

  function cleanMultiline(value, max = 300) {
    return String(value ?? '').replace(/\r\n?/g, '\n').trim().slice(0, max);
  }

  function sanitizeId(value, prefix = 'id') {
    const raw = typeof value === 'string' ? value.trim() : '';
    return /^[A-Za-z0-9_-]{1,80}$/.test(raw) ? raw : uid(prefix);
  }

  let uidCounter = 0;
  function uid(prefix = 'id') {
    uidCounter += 1;
    const time = Date.now().toString(36);
    const count = uidCounter.toString(36);
    const random = Math.random().toString(36).slice(2, 7);
    return `${prefix}_${time}${count}${random}`;
  }

  function pad2(number) {
    return String(number).padStart(2, '0');
  }

  function dateToStr(date) {
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
  }

  function parseDate(value) {
    const [year, month, day] = String(value).split('-').map(Number);
    return new Date(year, month - 1, day);
  }

  function todayStr() {
    return dateToStr(new Date());
  }

  function validDateStr(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return false;
    const date = parseDate(value);
    return !Number.isNaN(date.getTime()) && dateToStr(date) === value;
  }

  function addDays(value, days) {
    const date = parseDate(value);
    date.setDate(date.getDate() + days);
    return dateToStr(date);
  }

  function dayDiff(from, to) {
    const a = parseDate(from);
    const b = parseDate(to);
    const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
    const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
    return Math.round((utcB - utcA) / 86400000);
  }

  function isoNow() {
    return new Date().toISOString();
  }

  function validTime(value) {
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(value));
  }

  function formatMonthDayCN(value) {
    const date = parseDate(value);
    return `${date.getMonth() + 1}月${date.getDate()}日`;
  }

  function formatFullDateCN(value) {
    const date = parseDate(value);
    return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
  }

  function formatDateSmart(value) {
    const date = parseDate(value);
    const thisYear = new Date().getFullYear();
    return date.getFullYear() === thisYear
      ? `${date.getMonth() + 1}月${date.getDate()}日`
      : `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
  }

  function formatPlanDate(value, startDate) {
    const date = parseDate(value);
    const startYear = parseDate(startDate).getFullYear();
    return date.getFullYear() === startYear
      ? `${date.getMonth() + 1}月${date.getDate()}日`
      : `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
  }

  function weekdayCN(value) {
    return WEEKDAYS_SHORT[parseDate(value).getDay()];
  }

  function sortNumberList(values) {
    return [...new Set(values)].sort((a, b) => a - b);
  }

  function daysToText(days) {
    return days.map((day) => `第 ${day} 天`).join('、');
  }

  function relativeCompact(value) {
    const diff = dayDiff(todayStr(), value);
    if (diff === 0) return '今天';
    if (diff === 1) return '明天';
    if (diff > 1) return `${diff} 天后`;
    return `逾期 ${-diff} 天`;
  }

  function relativeLong(value) {
    const diff = dayDiff(todayStr(), value);
    if (diff === 0) return '今天';
    if (diff === 1) return '明天';
    if (diff > 1) return `还有 ${diff} 天`;
    return `已逾期 ${-diff} 天`;
  }

  function taskStatus(date, today = todayStr()) {
    if (date < today) return 'overdue';
    if (date === today) return 'today';
    return 'upcoming';
  }

  function formatFileStem(value) {
    return String(value).replace(/[\\/:*?"<>|\s]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 36) || '实验';
  }

  /* =========================================================
     Persistence & data model
     ========================================================= */

  function createDefaultState() {
    return {
      version: 1,
      types: SEED_TYPES.map((type) => ({ ...type, days: [...type.days] })),
      specimens: [],
      settings: {
        remindersEnabled: true,
        reminderTime: '09:00',
      },
      meta: {
        createdAt: isoNow(),
      },
    };
  }

  function normalizeDays(days) {
    const list = Array.isArray(days) ? days : [];
    const valid = [];
    for (const item of list) {
      const day = Number(item);
      if (Number.isInteger(day) && day >= 0 && day <= MAX_DAY) valid.push(day);
    }
    return sortNumberList(valid);
  }

  function comparePoints(a, b) {
    return a.date.localeCompare(b.date) || a.day - b.day || a.id.localeCompare(b.id);
  }

  function normalizeState(raw) {
    const base = createDefaultState();
    if (!raw || typeof raw !== 'object') return base;

    const seenTypeIds = new Set();
    const types = [];
    for (const item of Array.isArray(raw.types) ? raw.types : []) {
      if (!item || typeof item !== 'object') continue;
      const days = normalizeDays(item.days);
      if (!days.length) continue;
      let id = sanitizeId(item.id, 'type');
      while (seenTypeIds.has(id)) id = uid('type');
      seenTypeIds.add(id);
      const name = cleanSingleLine(item.name, 32) || '未命名种类';
      types.push({ id, name, days });
    }

    if (!types.length) {
      return {
        ...base,
        settings: {
          remindersEnabled: raw.settings?.remindersEnabled !== false,
          reminderTime: validTime(raw.settings?.reminderTime) ? raw.settings.reminderTime : '09:00',
        },
      };
    }

    const typeIds = new Set(types.map((type) => type.id));
    const fallbackTypeId = types[0].id;
    const seenSpecimenIds = new Set();
    const specimens = [];

    for (const item of Array.isArray(raw.specimens) ? raw.specimens : []) {
      if (!item || typeof item !== 'object') continue;
      const name = cleanSingleLine(item.name, 80);
      if (!name) continue;

      let id = sanitizeId(item.id, 'sp');
      while (seenSpecimenIds.has(id)) id = uid('sp');
      seenSpecimenIds.add(id);

      const typeId = typeof item.typeId === 'string' && typeIds.has(item.typeId) ? item.typeId : fallbackTypeId;
      const fallbackType = types.find((type) => type.id === typeId) || types[0];
      const startDate = validDateStr(item.startDate) ? item.startDate : todayStr();
      const rawPoints = Array.isArray(item.points)
        ? item.points
        : fallbackType.days.map((day) => ({ day, date: addDays(startDate, day), source: 'plan', done: false }));

      const seenPointIds = new Set();
      const points = [];
      for (const point of rawPoints) {
        if (!point || typeof point !== 'object') continue;
        const day = Number(point.day);
        if (!Number.isInteger(day) || day < 0 || day > MAX_DAY) continue;
        let pointId = sanitizeId(point.id, 'pt');
        while (seenPointIds.has(pointId)) pointId = uid('pt');
        seenPointIds.add(pointId);
        const date = validDateStr(point.date) ? point.date : addDays(startDate, day);
        const done = Boolean(point.done);
        points.push({
          id: pointId,
          day,
          date,
          source: point.source === 'added' ? 'added' : 'plan',
          done,
          doneAt: done && typeof point.doneAt === 'string' ? point.doneAt : null,
        });
      }
      points.sort(comparePoints);

      const status = item.status === 'ended' ? 'ended' : 'active';
      specimens.push({
        id,
        name,
        typeId,
        startDate,
        note: cleanMultiline(item.note, 300),
        status,
        createdAt: typeof item.createdAt === 'string' ? item.createdAt : isoNow(),
        endedAt: status === 'ended'
          ? (typeof item.endedAt === 'string' ? item.endedAt : isoNow())
          : null,
        points,
      });
    }

    return {
      version: 1,
      types,
      specimens,
      settings: {
        remindersEnabled: raw.settings?.remindersEnabled !== false,
        reminderTime: validTime(raw.settings?.reminderTime) ? raw.settings.reminderTime : '09:00',
      },
      meta: {
        createdAt: typeof raw.meta?.createdAt === 'string' ? raw.meta.createdAt : isoNow(),
      },
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return createDefaultState();
      return normalizeState(JSON.parse(raw));
    } catch (error) {
      console.warn('读取本地数据失败，使用初始数据。', error);
      return createDefaultState();
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (error) {
      console.warn('保存本地数据失败。', error);
      showToast('本地保存失败，请检查浏览器存储空间', { iconName: 'alert' });
      return false;
    }
  }

  /* =========================================================
     Runtime state
     ========================================================= */

  let state = loadState();
  let route = { view: 'home', id: null };
  let lastTabView = 'home';
  let homeDueExpanded = false;
  let specimenFilter = 'active';
  let specimenQuery = '';
  let creationDraft = null;
  let typeFormState = null;
  let pendingImport = null;
  let deferredInstallPrompt = null;
  let toastTimer = null;
  let lastRenderedDay = todayStr();

  const initialNow = new Date();
  let calendarState = {
    year: initialNow.getFullYear(),
    month: initialNow.getMonth(),
    selected: todayStr(),
  };

  /* =========================================================
     Derived data
     ========================================================= */

  function activeSpecimens() {
    return state.specimens.filter((specimen) => specimen.status === 'active');
  }

  function getSpecimen(id) {
    return state.specimens.find((specimen) => specimen.id === id) || null;
  }

  function getType(typeId) {
    return state.types.find((type) => type.id === typeId) || null;
  }

  function typeNameOf(specimen) {
    return getType(specimen.typeId)?.name || '未分类';
  }

  function sortedPoints(specimen) {
    return [...specimen.points].sort(comparePoints);
  }

  function nextPointOf(specimen) {
    return sortedPoints(specimen).find((point) => !point.done) || null;
  }

  function progressOf(specimen) {
    const total = specimen.points.length;
    const done = specimen.points.filter((point) => point.done).length;
    return { total, done, percent: total ? Math.round((done / total) * 100) : 0 };
  }

  function getOpenTasks() {
    const tasks = [];
    for (const specimen of activeSpecimens()) {
      for (const point of specimen.points) {
        if (!point.done) tasks.push({ specimen, point, date: point.date, day: point.day });
      }
    }
    return tasks;
  }

  function sortTasks(tasks) {
    return [...tasks].sort((a, b) =>
      a.date.localeCompare(b.date) ||
      a.specimen.name.localeCompare(b.specimen.name, 'zh-CN') ||
      a.day - b.day
    );
  }

  function createSpecimen({ name, typeId, startDate }) {
    const type = getType(typeId);
    const days = type ? sortNumberList(type.days) : [];
    const specimen = {
      id: uid('sp'),
      name: cleanSingleLine(name, 80),
      typeId,
      startDate,
      note: '',
      status: 'active',
      createdAt: isoNow(),
      endedAt: null,
      points: days.map((day) => ({
        id: uid('pt'),
        day,
        date: addDays(startDate, day),
        source: 'plan',
        done: false,
        doneAt: null,
      })),
    };
    specimen.points.sort(comparePoints);
    state.specimens.push(specimen);
    saveState();
    return specimen;
  }

  function appendSamplingPoint(specimen, day) {
    if (specimen.points.some((point) => point.day === day)) {
      return { ok: false, reason: 'duplicate' };
    }
    const point = {
      id: uid('pt'),
      day,
      date: addDays(specimen.startDate, day),
      source: 'added',
      done: false,
      doneAt: null,
    };
    specimen.points.push(point);
    specimen.points.sort(comparePoints);
    if (!saveState()) {
      specimen.points = specimen.points.filter((item) => item.id !== point.id);
      return { ok: false, reason: 'save' };
    }
    return { ok: true, point };
  }

  /* =========================================================
     Toast, navigation, dialogs
     ========================================================= */

  function hideToast() {
    try {
      if (toastEl.matches(':popover-open')) toastEl.hidePopover();
    } catch (error) {
      /* popover API may not exist */
    }
    toastEl.classList.remove('is-visible');
  }

  function showToast(message, { iconName = 'check-circle', duration = 2600 } = {}) {
    toastEl.innerHTML = `${icon(iconName)}<span>${esc(message)}</span>`;
    window.clearTimeout(toastTimer);

    try {
      if (toastEl.matches(':popover-open')) toastEl.hidePopover();
    } catch (error) {
      /* ignore */
    }
    toastEl.classList.remove('is-visible');

    try {
      if (typeof toastEl.showPopover === 'function') {
        toastEl.showPopover();
      } else {
        toastEl.classList.add('is-visible');
      }
    } catch (error) {
      toastEl.classList.add('is-visible');
    }

    toastTimer = window.setTimeout(hideToast, duration);
  }

  function getRouteFromHash() {
    const raw = location.hash.replace(/^#\/?/, '');
    const path = raw.split('?')[0];
    const segments = path.split('/').filter(Boolean);

    if (segments[0] === 'specimen' && segments[1]) {
      let id = segments[1];
      try {
        id = decodeURIComponent(id);
      } catch (error) {
        /* keep raw id */
      }
      return { view: 'specimen', id };
    }
    if (['specimens', 'calendar', 'settings'].includes(segments[0])) {
      return { view: segments[0], id: null };
    }
    return { view: 'home', id: null };
  }

  function navigateTo(view) {
    if (!['home', 'specimens', 'calendar', 'settings'].includes(view)) return;
    const target = `#/${view}`;
    if (location.hash === target) return;
    location.hash = target;
  }

  function goBackFromDetail() {
    const target = ['home', 'specimens', 'calendar', 'settings'].includes(lastTabView)
      ? lastTabView
      : 'specimens';
    navigateTo(target);
  }

  function updateBodyLock() {
    document.body.classList.toggle('sheet-open', sheet.open || confirmDialog.open);
  }

  function closeSheet({ refresh = true } = {}) {
    if (sheet.open) sheet.close();
    updateBodyLock();
    if (refresh) refreshView({ preserveScroll: true });
  }

  function closeConfirmOnly() {
    if (confirmDialog.open) confirmDialog.close();
    updateBodyLock();
  }

  function closeOverlays() {
    if (confirmDialog.open) confirmDialog.close();
    if (sheet.open) sheet.close();
    updateBodyLock();
  }

  function openSheet({ title, subtitle = '', body = '', footer = '', showBack = false, onBack = null, onMount = null }) {
    const backButton = showBack
      ? `<button type="button" class="sheet-icon-btn" id="sheetBackBtn" aria-label="返回">${icon('arrow-left')}</button>`
      : '';

    sheetInner.innerHTML = `
      <div class="sheet-head">
        <div class="sheet-head-left">${backButton}</div>
        <div class="sheet-titles">
          <h2 class="sheet-title" id="sheetTitle">${esc(title)}</h2>
          ${subtitle ? `<p class="sheet-subtitle">${esc(subtitle)}</p>` : ''}
        </div>
        <div class="sheet-head-right">
          <button type="button" class="sheet-icon-btn" data-action="close-sheet" aria-label="关闭">${icon('close')}</button>
        </div>
      </div>
      <div class="sheet-body">${body}</div>
      ${footer ? `<div class="sheet-footer">${footer}</div>` : ''}
    `;

    if (!sheet.open) sheet.showModal();
    updateBodyLock();

    if (showBack && onBack) {
      const backBtn = sheetInner.querySelector('#sheetBackBtn');
      backBtn?.addEventListener('click', onBack);
    }
    if (onMount) onMount();
  }

  function openConfirm({
    title,
    subtitle = '',
    bodyHtml = '',
    confirmText = '确认',
    cancelText = '取消',
    tone = 'danger',
    iconName = 'trash',
    onConfirm = null,
    onCancel = null,
  }) {
    const toneClass = tone === 'danger' ? '' : tone === 'warning' ? ' is-warning' : ' is-normal';
    const buttonClass = tone === 'danger' ? 'btn-danger' : 'btn-primary';

    confirmInner.innerHTML = `
      <div class="sheet-head">
        <div class="sheet-head-left"></div>
        <div class="sheet-titles">
          <h2 class="sheet-title" id="confirmTitle">${esc(title)}</h2>
          ${subtitle ? `<p class="sheet-subtitle">${esc(subtitle)}</p>` : ''}
        </div>
        <div class="sheet-head-right">
          <button type="button" class="sheet-icon-btn" id="confirmCloseBtn" aria-label="关闭">${icon('close')}</button>
        </div>
      </div>
      <div class="sheet-body">
        <div class="confirm-wrap">
          <div class="confirm-icon${toneClass}">${icon(iconName)}</div>
          <div class="confirm-text">${bodyHtml}</div>
        </div>
      </div>
      <div class="sheet-footer">
        <div class="sheet-footer-row">
          <button type="button" class="btn btn-secondary" id="confirmCancelBtn">${esc(cancelText)}</button>
          <button type="button" class="btn ${buttonClass}" id="confirmOkBtn">${esc(confirmText)}</button>
        </div>
      </div>
    `;

    if (!confirmDialog.open) confirmDialog.showModal();
    updateBodyLock();

    confirmInner.querySelector('#confirmCloseBtn')?.addEventListener('click', () => {
      closeConfirmOnly();
      if (onCancel) onCancel();
    });
    confirmInner.querySelector('#confirmCancelBtn')?.addEventListener('click', () => {
      closeConfirmOnly();
      if (onCancel) onCancel();
    });
    confirmInner.querySelector('#confirmOkBtn')?.addEventListener('click', () => {
      closeConfirmOnly();
      if (onConfirm) onConfirm();
    });
  }

  function refreshView({ preserveScroll = true } = {}) {
    const scrollY = window.scrollY;
    renderRoute();
    if (preserveScroll) window.scrollTo(0, scrollY);
    else window.scrollTo(0, 0);
  }

  /* =========================================================
     Shared HTML pieces
     ========================================================= */

  function taskCardHTML(task) {
    const specimen = task.specimen;
    const point = task.point;
    const status = taskStatus(task.date);
    const label = relativeCompact(task.date);
    return `
      <article class="task-card is-${status}">
        <button type="button" class="task-check" data-action="toggle-task" data-specimen="${esc(specimen.id)}" data-point="${esc(point.id)}" aria-label="把 ${esc(specimen.name)} 第 ${point.day} 天取样标记为已完成" title="标记为已完成">
          ${icon('check')}
        </button>
        <a class="task-body" href="#/specimen/${encodeURIComponent(specimen.id)}">
          <div class="task-title">${esc(specimen.name)}</div>
          <div class="task-meta">
            <span>${esc(typeNameOf(specimen))}</span>
            <span class="dot-sep"></span>
            <span class="meta-strong">第 ${point.day} 天</span>
            <span class="dot-sep"></span>
            <span>${formatDateSmart(point.date)}</span>
          </div>
        </a>
        <span class="status-pill is-${status}">${esc(label)}</span>
      </article>
    `;
  }

  function agendaItemHTML(task) {
    const date = parseDate(task.date);
    return `
      <a class="agenda-item" href="#/specimen/${encodeURIComponent(task.specimen.id)}">
        <span class="date-tile">
          <b>${date.getDate()}</b>
          <span>${date.getMonth() + 1} 月</span>
        </span>
        <span class="agenda-body">
          <span class="agenda-title">${esc(task.specimen.name)}</span>
          <span class="agenda-meta">${esc(typeNameOf(task.specimen))} · 第 ${task.day} 天</span>
        </span>
        <span class="agenda-relative">${esc(relativeCompact(task.date))}</span>
      </a>
    `;
  }

  function emptyCardHTML({ title, desc, primaryLabel = '新建第一个实验件', secondaryHtml = '', showSteps = true }) {
    return `
      <section class="empty-card">
        <div class="empty-art" aria-hidden="true">
          <img src="icons/icon-192.png" alt="">
        </div>
        <h2>${esc(title)}</h2>
        <p>${esc(desc)}</p>
        <div class="empty-actions">
          <button type="button" class="btn btn-primary btn-block" data-action="new-specimen">
            ${icon('plus')} ${esc(primaryLabel)}
          </button>
          ${secondaryHtml}
        </div>
        ${showSteps ? `
          <div class="empty-steps" aria-label="使用步骤">
            <span class="empty-step"><b>1</b>选种类</span>
            <span class="empty-step"><b>2</b>自动排期</span>
            <span class="empty-step"><b>3</b>追样与提醒</span>
          </div>
        ` : ''}
      </section>
    `;
  }

  /* =========================================================
     HOME
     ========================================================= */

  function homeHeaderHTML(dueCount) {
    const today = todayStr();
    return `
      <header class="home-head">
        <div class="home-brand">
          <img src="icons/icon-192.png" alt="">
          <div>
            <p class="home-date">${formatMonthDayCN(today)} · ${weekdayCN(today)}</p>
            <h1 class="home-title">取样管家</h1>
          </div>
        </div>
        <button type="button" class="icon-btn home-bell ${dueCount ? 'has-due' : ''}" data-nav="settings" aria-label="打开提醒设置">
          ${icon('bell')}
        </button>
      </header>
    `;
  }

  function homeEmptyCardHTML(hasAnySpecimen) {
    if (hasAnySpecimen) {
      return emptyCardHTML({
        title: '目前没有进行中的实验',
        desc: '所有实验件都已结束。可以新建一个实验件，或到“实验件”里恢复已结束的实验。',
        secondaryHtml: `
          <button type="button" class="btn btn-secondary btn-block" data-nav="specimens">
            ${icon('flask')} 查看已结束的实验件
          </button>
        `,
      });
    }
    return emptyCardHTML({
      title: '把取样计划交给它',
      desc: '输入实验件名称和种类，自动安排取样日；实验继续时随时追加，漏不掉每一次取样。',
      secondaryHtml: `
        <button type="button" class="btn btn-secondary btn-block" data-action="load-demo">
          ${icon('sparkles')} 用示例数据体验
        </button>
      `,
    });
  }

  function renderHomePage() {
    const today = todayStr();
    const active = activeSpecimens();
    const allTasks = sortTasks(getOpenTasks());
    const due = allTasks.filter((task) => task.date <= today);
    const overdue = due.filter((task) => task.date < today);
    const todayTasks = due.filter((task) => task.date === today);
    const todayPlus7 = addDays(today, 7);
    const future7 = allTasks.filter((task) => task.date > today && task.date <= todayPlus7);
    const exportable = allTasks.filter((task) => task.date >= today);
    const header = homeHeaderHTML(due.length);

    if (!active.length) {
      return `${header}<div class="home-content">${homeEmptyCardHTML(state.specimens.length > 0)}</div>`;
    }

    let heroNote = '今天没有取样安排，按计划进行中。';
    if (todayTasks.length && overdue.length) {
      heroNote = `今天有 ${todayTasks.length} 项，另有 ${overdue.length} 项已逾期；完成后点左侧圆圈记录。`;
    } else if (todayTasks.length) {
      heroNote = `今天按计划有 ${todayTasks.length} 项取样，完成后点左侧圆圈记录。`;
    } else if (overdue.length) {
      heroNote = `今天没有取样；另有 ${overdue.length} 项已逾期，建议优先处理。`;
    }

    const hero = `
      <section class="home-hero" aria-label="今日取样概览">
        <div class="hero-top">
          <span class="hero-label">今日取样</span>
          <span class="hero-date-pill">${formatMonthDayCN(today)}</span>
        </div>
        <div class="hero-main">
          <span class="hero-count">${todayTasks.length}</span>
          <span class="hero-unit">项待取样</span>
        </div>
        <p class="hero-note">${heroNote}</p>
        <div class="hero-stats">
          <div class="hero-stat ${overdue.length ? 'is-alert' : ''}"><span>已逾期</span><b>${overdue.length}</b></div>
          <div class="hero-stat"><span>未来 7 天</span><b>${future7.length}</b></div>
          <div class="hero-stat"><span>进行中</span><b>${active.length}</b></div>
        </div>
      </section>
    `;

    let actionSection = '';
    if (due.length) {
      const visible = homeDueExpanded ? due : due.slice(0, 5);
      actionSection = `
        <section class="section" aria-labelledby="dueTitle">
          <div class="section-head">
            <div class="section-title-row">
              <h2 id="dueTitle">现在要取样</h2>
              <span class="count-pill ${overdue.length ? 'is-alert' : ''}">${due.length}</span>
            </div>
          </div>
          <div class="task-list">
            ${visible.map(taskCardHTML).join('')}
          </div>
          ${due.length > 5 ? `
            <div class="task-list-more">
              <button type="button" class="link-btn" data-action="toggle-due-expand">
                ${homeDueExpanded ? '收起' : `展开其余 ${due.length - 5} 项`} ${icon('chevron-down')}
              </button>
            </div>
          ` : ''}
        </section>
      `;
    } else {
      const next = allTasks[0] || null;
      actionSection = `
        <div class="section">
          <div class="clear-card">
            <span class="clear-icon">${icon(allTasks.length ? 'check-circle' : 'check-circle')}</span>
            <div class="clear-body">
              <h3>${allTasks.length ? '今天没有取样' : '计划取样已全部完成'}</h3>
              <p>${next
                ? `下一项：${formatDateSmart(next.date)} · ${esc(next.specimen.name)}（第 ${next.day} 天）`
                : '如实验还在继续，可以进入实验件详情追加取样日。'}</p>
            </div>
          </div>
        </div>
      `;
    }

    let futureSection = '';
    if (future7.length) {
      futureSection = `
        <section class="section" aria-labelledby="futureTitle">
          <div class="section-head">
            <div class="section-title-row">
              <h2 id="futureTitle">接下来 7 天</h2>
              <span class="count-pill">${future7.length}</span>
            </div>
            <button type="button" class="link-btn" data-nav="calendar">日历 ${icon('chevron-right')}</button>
          </div>
          <div class="agenda-list">
            ${future7.slice(0, 5).map(agendaItemHTML).join('')}
          </div>
          ${future7.length > 5 ? `
            <div class="task-list-more">
              <button type="button" class="link-btn" data-nav="calendar">查看全部 ${future7.length} 项 ${icon('chevron-right')}</button>
            </div>
          ` : ''}
        </section>
      `;
    } else {
      const nextFuture = allTasks.find((task) => task.date > today) || null;
      const emptyText = nextFuture
        ? `未来 7 天没有安排；下一次是 ${formatDateSmart(nextFuture.date)} · ${esc(nextFuture.specimen.name)}（第 ${nextFuture.day} 天）。`
        : (allTasks.length
          ? `所有未完成日期都已超过 ${formatDateSmart(today)}，请到“现在要取样”中处理。`
          : '所有计划取样都已完成；如实验继续，可在实验件详情中追加取样日。');
      futureSection = `
        <section class="section" aria-labelledby="futureTitle">
          <div class="section-head">
            <div class="section-title-row"><h2 id="futureTitle">接下来 7 天</h2></div>
            <button type="button" class="link-btn" data-nav="calendar">日历 ${icon('chevron-right')}</button>
          </div>
          <div class="subtle-empty">${emptyText}</div>
        </section>
      `;
    }

    const tipSection = exportable.length ? `
      <div class="tip-card">
        <span class="tip-icon">${icon('calendar-plus')}</span>
        <div class="tip-body">
          <b>让手机准时提醒你</b>
          <p>导出到系统日历，关闭应用也能收到提醒。</p>
        </div>
        <button type="button" class="link-btn" data-action="export-all-ics">导出 ${icon('chevron-right')}</button>
      </div>
    ` : '';

    return `${header}${hero}<div class="home-content">${actionSection}${futureSection}${tipSection}</div>`;
  }

  /* =========================================================
     SPECIMENS
     ========================================================= */

  function sortSpecimens(list) {
    return [...list].sort((a, b) => {
      if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
      if (a.status === 'active') {
        const nextA = nextPointOf(a)?.date || '9999-12-31';
        const nextB = nextPointOf(b)?.date || '9999-12-31';
        return nextA.localeCompare(nextB) || a.name.localeCompare(b.name, 'zh-CN');
      }
      const endedA = a.endedAt || '';
      const endedB = b.endedAt || '';
      return endedB.localeCompare(endedA) || a.name.localeCompare(b.name, 'zh-CN');
    });
  }

  function specimenCardHTML(specimen) {
    const next = specimen.status === 'active' ? nextPointOf(specimen) : null;
    const progress = progressOf(specimen);
    const ended = specimen.status === 'ended';
    const status = next ? taskStatus(next.date) : 'none';

    let topStatus = '';
    if (ended) topStatus = '<span class="status-pill is-ended">已结束</span>';
    else if (!next) topStatus = '<span class="status-pill">计划完成</span>';

    let nextBlock = '';
    if (next) {
      nextBlock = `
        <span class="next-label">${icon('calendar')} 下次取样 <b>${formatDateSmart(next.date)}</b></span>
        <span class="next-relative is-${status}">${esc(relativeCompact(next.date))}</span>
      `;
    } else if (ended) {
      nextBlock = `
        <span class="next-label is-muted">${icon('archive-box')} 实验已结束</span>
        <span class="next-relative is-none">已停止提醒</span>
      `;
    } else {
      nextBlock = `
        <span class="next-label is-muted">${icon('check-circle')} 计划取样已完成</span>
        <span class="next-relative is-none">${progress.total ? '可追加' : '暂无取样日'}</span>
      `;
    }

    return `
      <a class="specimen-card ${ended ? 'is-ended' : ''}" href="#/specimen/${encodeURIComponent(specimen.id)}">
        <div class="specimen-top">
          <div class="specimen-tags">
            <span class="type-badge">${esc(typeNameOf(specimen))}</span>
            ${topStatus}
          </div>
        </div>
        <div class="specimen-name">${esc(specimen.name)}</div>
        <div class="specimen-start">开始日 ${formatFullDateCN(specimen.startDate)}</div>
        <div class="progress-row">
          <div class="progress-bar"><span style="width:${progress.percent}%"></span></div>
          <span class="progress-text">${progress.done} / ${progress.total} 已完成</span>
        </div>
        <div class="specimen-next">${nextBlock}</div>
      </a>
    `;
  }

  function filteredSpecimens() {
    const query = specimenQuery.trim().toLowerCase();
    const list = state.specimens.filter((specimen) => {
      if (specimenFilter === 'active' && specimen.status !== 'active') return false;
      if (specimenFilter === 'ended' && specimen.status !== 'ended') return false;
      if (!query) return true;
      return specimen.name.toLowerCase().includes(query) || typeNameOf(specimen).toLowerCase().includes(query);
    });
    return sortSpecimens(list);
  }

  function specimenListEmptyHTML() {
    const query = specimenQuery.trim();
    const activeCount = state.specimens.filter((specimen) => specimen.status === 'active').length;
    const endedCount = state.specimens.length - activeCount;

    if (query) {
      return `
        <div class="empty-inline">
          <div class="empty-inline-icon">${icon('search')}</div>
          <h3>没有找到“${esc(query)}”</h3>
          <p>试试更短的关键词，或者切换到“全部”再找找。</p>
          <button type="button" class="btn btn-secondary btn-small" data-action="reset-specimen-filter">清空搜索</button>
        </div>
      `;
    }
    if (specimenFilter === 'active') {
      return `
        <div class="empty-inline">
          <div class="empty-inline-icon">${icon('flask')}</div>
          <h3>${activeCount ? '没有匹配的实验件' : '没有进行中的实验件'}</h3>
          <p>${endedCount ? '已结束的实验件还保留在“已结束”里。' : '新建实验件后，会自动生成取样计划。'}</p>
          ${endedCount ? '<button type="button" class="btn btn-secondary btn-small" data-action="set-specimen-filter" data-filter="ended">查看已结束</button>' : '<button type="button" class="btn btn-primary btn-small" data-action="new-specimen">新建实验件</button>'}
        </div>
      `;
    }
    if (specimenFilter === 'ended') {
      return `
        <div class="empty-inline">
          <div class="empty-inline-icon">${icon('archive-box')}</div>
          <h3>还没有已结束的实验件</h3>
          <p>实验结束或被中断后，会收进这里，且停止取样提醒。</p>
        </div>
      `;
    }
    return `
      <div class="empty-inline">
        <div class="empty-inline-icon">${icon('flask')}</div>
        <h3>没有实验件</h3>
        <p>新建实验件，开始安排取样计划。</p>
        <button type="button" class="btn btn-primary btn-small" data-action="new-specimen">新建实验件</button>
      </div>
    `;
  }

  function specimenListCountText() {
    const count = filteredSpecimens().length;
    if (specimenQuery.trim()) return `找到 ${count} 个实验件`;
    if (specimenFilter === 'active') return `进行中 ${count} 个`;
    if (specimenFilter === 'ended') return `已结束 ${count} 个`;
    return `全部 ${count} 个`;
  }

  function specimenListHTML() {
    const list = filteredSpecimens();
    if (!list.length) return specimenListEmptyHTML();
    return list.map(specimenCardHTML).join('');
  }

  function updateSpecimenResults() {
    const listEl = document.getElementById('specimenList');
    const countEl = document.getElementById('resultCount');
    if (listEl) listEl.innerHTML = specimenListHTML();
    if (countEl) countEl.textContent = specimenListCountText();
  }

  function renderSpecimensPage() {
    const total = state.specimens.length;
    const activeCount = state.specimens.filter((specimen) => specimen.status === 'active').length;
    const endedCount = total - activeCount;
    const header = `
      <header class="page-head">
        <div>
          <p class="page-eyebrow">Specimens</p>
          <h1 class="page-title">实验件</h1>
          <p class="page-subtitle">共 ${total} 个 · 进行中 ${activeCount}</p>
        </div>
        <div class="page-head-action">
          <button type="button" class="btn btn-primary btn-small" data-action="new-specimen">${icon('plus')} 新建</button>
        </div>
      </header>
    `;

    if (!total) {
      return `
        <div class="page">
          ${header}
          ${emptyCardHTML({
            title: '还没有实验件',
            desc: '输入名称和种类，应用会按该种类的标准周期自动排好取样日；之后可以随时追加取样日。',
            secondaryHtml: `<button type="button" class="btn btn-secondary btn-block" data-action="load-demo">${icon('sparkles')} 用示例数据体验</button>`,
            showSteps: false,
          })}
        </div>
      `;
    }

    const filters = [
      ['active', '进行中', activeCount],
      ['ended', '已结束', endedCount],
      ['all', '全部', total],
    ];

    return `
      <div class="page">
        ${header}
        <div class="search-field">
          ${icon('search')}
          <input id="specimenSearch" type="search" inputmode="search" autocomplete="off" maxlength="80" placeholder="搜索名称或种类" value="${esc(specimenQuery)}" aria-label="搜索实验件">
        </div>
        <div class="segment-control" role="group" aria-label="按状态筛选">
          ${filters.map(([value, label, count]) => `
            <button type="button" class="segment-btn ${specimenFilter === value ? 'is-active' : ''}" data-action="set-specimen-filter" data-filter="${value}" aria-pressed="${specimenFilter === value}">
              ${label}<span class="segment-count">${count}</span>
            </button>
          `).join('')}
        </div>
        <div class="result-count" id="resultCount">${specimenListCountText()}</div>
        <div class="specimen-list" id="specimenList">${specimenListHTML()}</div>
      </div>
    `;
  }

  /* =========================================================
     CALENDAR
     ========================================================= */

  function resetCalendarToToday() {
    const now = new Date();
    calendarState = {
      year: now.getFullYear(),
      month: now.getMonth(),
      selected: todayStr(),
    };
  }

  function selectableDateForMonth(year, month) {
    const now = new Date();
    if (now.getFullYear() === year && now.getMonth() === month) return todayStr();
    const prefix = `${year}-${pad2(month + 1)}-`;
    const tasks = sortTasks(getOpenTasks());
    const firstInMonth = tasks.find((task) => task.date.startsWith(prefix));
    return firstInMonth ? firstInMonth.date : dateToStr(new Date(year, month, 1));
  }

  function shiftCalendarMonth(delta) {
    const next = new Date(calendarState.year, calendarState.month + delta, 1);
    calendarState.year = next.getFullYear();
    calendarState.month = next.getMonth();
    calendarState.selected = selectableDateForMonth(calendarState.year, calendarState.month);
    refreshView({ preserveScroll: true });
  }

  function buildCalendarCellsHTML(tasksByDate, today) {
    const year = calendarState.year;
    const month = calendarState.month;
    const first = new Date(year, month, 1);
    const leading = (first.getDay() + 6) % 7;

    let html = '';
    for (let index = 0; index < 42; index += 1) {
      const date = new Date(year, month, 1 - leading + index);
      const value = dateToStr(date);
      const outside = date.getMonth() !== month;
      const isToday = value === today;
      const isSelected = value === calendarState.selected;
      const dayTasks = tasksByDate.get(value) || [];
      const dots = dayTasks.slice(0, 3).map((task) => {
        const status = task.date < today ? ' is-overdue' : task.date === today ? ' is-today' : '';
        return `<span class="cal-dot${status}"></span>`;
      }).join('');
      const label = `${formatFullDateCN(value)}${isToday ? '，今天' : ''}，${dayTasks.length ? `${dayTasks.length} 项取样` : '没有取样'}`;

      html += `
        <button type="button" class="cal-day ${outside ? 'is-outside' : ''} ${isToday ? 'is-today' : ''} ${isSelected ? 'is-selected' : ''}" data-action="calendar-select" data-date="${value}" aria-label="${esc(label)}" aria-pressed="${isSelected}">
          <span class="cal-num">${date.getDate()}</span>
          <span class="cal-dots" aria-hidden="true">${dots}</span>
        </button>
      `;
    }
    return html;
  }

  function renderCalendarPage() {
    const today = todayStr();
    const tasks = sortTasks(getOpenTasks());
    const tasksByDate = new Map();
    for (const task of tasks) {
      if (!tasksByDate.has(task.date)) tasksByDate.set(task.date, []);
      tasksByDate.get(task.date).push(task);
    }

    if (!validDateStr(calendarState.selected)) {
      calendarState.selected = today;
    }

    const selectedTasks = tasksByDate.get(calendarState.selected) || [];
    const selectedIsToday = calendarState.selected === today;
    const monthLabel = `${calendarState.year}年${calendarState.month + 1}月`;

    const selectedEmpty = tasks.length
      ? `
        <div class="cal-empty">
          <b>这一天没有取样安排</b>
          可以切换日期，或点“今天”查看最近的计划。
        </div>
      `
      : `
        <div class="cal-empty">
          <b>还没有待取样安排</b>
          新建实验件后，取样日会自动显示在日历中。
          <div><button type="button" class="link-btn" data-action="new-specimen">${icon('plus')} 新建实验件</button></div>
        </div>
      `;

    return `
      <div class="page">
        <header class="page-head">
          <div>
            <p class="page-eyebrow">Calendar</p>
            <h1 class="page-title">取样日历</h1>
            <p class="page-subtitle">${tasks.length ? `${tasks.length} 项待取样 · 点击日期查看当天安排` : '暂无待取样安排'}</p>
          </div>
          <div class="page-head-action">
            <button type="button" class="btn btn-secondary btn-small" data-action="export-all-ics">${icon('download')} 导出</button>
          </div>
        </header>

        <section class="cal-card" aria-label="月历">
          <div class="cal-head">
            <h2 class="cal-month">${monthLabel}</h2>
            <div class="cal-nav">
              <button type="button" class="cal-nav-btn" data-action="calendar-prev" aria-label="上个月">${icon('chevron-left')}</button>
              <button type="button" class="cal-nav-btn" data-action="calendar-next" aria-label="下个月">${icon('chevron-right')}</button>
              <button type="button" class="cal-today-btn" data-action="calendar-today">今天</button>
            </div>
          </div>
          <div class="cal-weekdays" aria-hidden="true">
            ${MONTH_WEEKDAYS.map((label) => `<span>${label}</span>`).join('')}
          </div>
          <div class="cal-grid">
            ${buildCalendarCellsHTML(tasksByDate, today)}
          </div>
        </section>

        <div class="cal-selected-head">
          <h2>${selectedIsToday ? '今天 · ' : ''}${formatDateSmart(calendarState.selected)} ${weekdayCN(calendarState.selected)}</h2>
          ${selectedTasks.length ? `<span class="count-pill">${selectedTasks.length}</span>` : ''}
        </div>

        ${selectedTasks.length
          ? `<div class="task-list">${selectedTasks.map(taskCardHTML).join('')}</div>`
          : selectedEmpty}
      </div>
    `;
  }

  /* =========================================================
     DETAIL
     ========================================================= */

  function timelineItemHTML(specimen, point, isLast, today) {
    const specimenEnded = specimen.status === 'ended';
    const pointStatus = point.done
      ? 'done'
      : specimenEnded
        ? 'ended'
        : taskStatus(point.date, today);

    let stateLabel = '未取样';
    if (point.done) stateLabel = '已取样';
    else if (specimenEnded) stateLabel = '已结束';
    else stateLabel = relativeLong(point.date);

    const canRemove = specimen.status === 'active' && point.source === 'added' && !point.done;
    const disabled = specimenEnded ? 'disabled' : '';
    const checkLabel = point.done
      ? `撤销 ${specimen.name} 第 ${point.day} 天取样的完成标记`
      : `把 ${specimen.name} 第 ${point.day} 天取样标记为已完成`;

    return `
      <li class="timeline-item is-${pointStatus}">
        <div class="timeline-rail">
          <button type="button" class="timeline-check ${point.done ? 'is-checked' : ''}" data-action="toggle-task" data-specimen="${esc(specimen.id)}" data-point="${esc(point.id)}" aria-label="${esc(checkLabel)}" aria-pressed="${point.done}" ${disabled}>
            ${icon('check')}
          </button>
          ${isLast ? '' : '<span class="timeline-line" aria-hidden="true"></span>'}
        </div>
        <div class="timeline-card">
          <div class="timeline-main">
            <div class="timeline-date">
              ${formatDateSmart(point.date)}
              <span class="weekday">${weekdayCN(point.date)}</span>
            </div>
            <div class="timeline-tags">
              <span>第 ${point.day} 天</span>
              ${point.source === 'added' ? '<span class="tag-added">手动追加</span>' : ''}
            </div>
          </div>
          <div class="timeline-tail">
            <span class="point-state is-${pointStatus}">${esc(stateLabel)}</span>
            ${canRemove ? `<button type="button" class="mini-btn" data-action="remove-point" data-specimen="${esc(specimen.id)}" data-point="${esc(point.id)}" aria-label="移除第 ${point.day} 天取样日" title="移除这个取样日">${icon('trash')}</button>` : ''}
          </div>
        </div>
      </li>
    `;
  }

  function renderSpecimenDetail(id) {
    const specimen = getSpecimen(id);
    if (!specimen) {
      return `
        <div class="detail-topbar">
          <button type="button" class="icon-btn" data-action="detail-back" aria-label="返回">${icon('arrow-left')}</button>
          <div class="detail-topbar-title">实验件详情</div>
          <span></span>
        </div>
        <div class="detail-content">
          <div class="empty-inline">
            <div class="empty-inline-icon">${icon('flask')}</div>
            <h3>没有找到这个实验件</h3>
            <p>它可能已被删除，或者链接已经失效。</p>
            <button type="button" class="btn btn-primary btn-small" data-action="detail-back">返回</button>
          </div>
        </div>
      `;
    }

    const today = todayStr();
    const points = sortedPoints(specimen);
    const next = nextPointOf(specimen);
    const progress = progressOf(specimen);
    const elapsed = dayDiff(specimen.startDate, today);
    const ended = specimen.status === 'ended';
    const angle = Math.round(progress.percent * 3.6);

    let startText = `开始于 ${formatFullDateCN(specimen.startDate)}`;
    if (elapsed > 0) startText += ` · 今天是实验第 ${elapsed} 天`;
    else if (elapsed === 0) startText += ' · 今天是实验开始日';
    else startText += ` · 还有 ${-elapsed} 天开始`;

    let nextBlock = '';
    if (ended) {
      nextBlock = `
        <div class="detail-next">
          <div class="eyebrow">${icon('archive-box')} 实验已结束</div>
          <strong>已停止提醒</strong>
          <p>共完成 ${progress.done} 项取样；恢复实验后可继续记录或追加取样日。</p>
        </div>
      `;
    } else if (next) {
      const nextStatus = taskStatus(next.date, today);
      let eyebrow = '下次取样';
      if (nextStatus === 'overdue') eyebrow = '已逾期';
      if (nextStatus === 'today') eyebrow = '今天取样';
      const nextDetail = nextStatus === 'today'
        ? `第 ${next.day} 天 · ${weekdayCN(next.date)}`
        : `${relativeLong(next.date)} · 第 ${next.day} 天 · ${weekdayCN(next.date)}`;
      nextBlock = `
        <div class="detail-next is-${nextStatus}">
          <div class="eyebrow">${icon(nextStatus === 'overdue' ? 'alert' : nextStatus === 'today' ? 'bell' : 'calendar')} ${eyebrow}</div>
          <strong>${formatDateSmart(next.date)}</strong>
          <p>${nextDetail}</p>
        </div>
      `;
    } else {
      nextBlock = `
        <div class="detail-next">
          <div class="eyebrow">${icon('check-circle')} 取样计划</div>
          <strong>已全部完成</strong>
          <p>共完成 ${progress.done} 项。如果实验还在继续，可以在下方追加取样日。</p>
        </div>
      `;
    }

    const timeline = points.length
      ? points.map((point, index) => timelineItemHTML(specimen, point, index === points.length - 1, today)).join('')
      : `<li><div class="subtle-empty">还没有取样日，点击下方“追加取样日”开始安排。</div></li>`;

    return `
      <div class="detail-topbar">
        <button type="button" class="icon-btn" data-action="detail-back" aria-label="返回">${icon('arrow-left')}</button>
        <div class="detail-topbar-title">实验件详情</div>
        <button type="button" class="icon-btn" data-action="detail-more" data-specimen="${esc(specimen.id)}" aria-label="更多操作">${icon('more')}</button>
      </div>
      <div class="detail-content">
        <section class="detail-hero">
          <div class="detail-tags">
            <span class="type-badge">${esc(typeNameOf(specimen))}</span>
            ${ended ? '<span class="status-pill is-ended">已结束</span>' : '<span class="status-pill">进行中</span>'}
          </div>
          <h1>${esc(specimen.name)}</h1>
          <p class="detail-start">${startText}</p>
          ${specimen.note ? `<p class="detail-note">${esc(specimen.note)}</p>` : ''}
          <div class="detail-progress">
            <div class="progress-ring" style="--angle:${angle}deg" role="img" aria-label="已完成 ${progress.done} 项，共 ${progress.total} 项">
              <div class="progress-ring-inner">
                <b>${progress.done}/${progress.total}</b>
                <span>已完成</span>
              </div>
            </div>
            ${nextBlock}
          </div>
        </section>

        <section class="timeline-section" aria-labelledby="planTitle">
          <div class="section-head">
            <div class="section-title-row">
              <h2 id="planTitle">取样计划</h2>
              <span class="count-pill">${points.length}</span>
            </div>
          </div>
          <ol class="timeline">
            ${timeline}
          </ol>
        </section>

        <div class="detail-footer-actions">
          ${ended
            ? `<button type="button" class="text-btn" data-action="restore-experiment" data-specimen="${esc(specimen.id)}">${icon('rotate-ccw')} 恢复实验</button>`
            : `<button type="button" class="text-btn is-danger" data-action="end-experiment" data-specimen="${esc(specimen.id)}">${icon('archive-box')} 结束本次实验</button>`}
        </div>
        <p class="detail-footnote">取样日以开始日为第 0 天计算；追加取样日不会改变原有计划。</p>
      </div>

      <div class="detail-bottom-bar">
        ${ended
          ? `<button type="button" class="btn btn-primary" data-action="restore-experiment" data-specimen="${esc(specimen.id)}">${icon('rotate-ccw')} 恢复实验</button>`
          : `
            <button type="button" class="btn btn-primary" data-action="add-point" data-specimen="${esc(specimen.id)}">${icon('plus')} 追加取样日</button>
            <button type="button" class="btn btn-secondary" data-action="export-specimen-ics" data-specimen="${esc(specimen.id)}" aria-label="导出到手机日历">${icon('calendar-plus')} <span>导出日历</span></button>
          `}
      </div>
    `;
  }

  /* =========================================================
     SETTINGS
     ========================================================= */

  function notificationUnsupportedReason() {
    if (!window.isSecureContext) return 'insecure';
    if (typeof window.Notification === 'undefined') return 'unsupported';
    return 'denied';
  }

  function notificationPermission() {
    if (!window.isSecureContext || typeof window.Notification === 'undefined') return 'unsupported';
    return window.Notification.permission || 'default';
  }

  function isStandaloneApp() {
    return window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;
  }

  function renderSettingsPage() {
    const permission = notificationPermission();
    const activeCount = activeSpecimens().length;
    const standalone = isStandaloneApp();

    let permissionControl = '';
    let permissionDesc = '';
    if (permission === 'granted') {
      permissionControl = '<span class="permission-pill is-granted"><span class="permission-dot"></span>已允许</span>';
      permissionDesc = '已允许发送系统通知。';
    } else if (permission === 'default') {
      permissionControl = '<button type="button" class="btn btn-small btn-soft" data-action="request-notifications">开启</button>';
      permissionDesc = '尚未授权。开启后才能进入手机或浏览器通知栏。';
    } else if (permission === 'denied') {
      permissionControl = '<button type="button" class="btn btn-small btn-secondary" data-action="notification-help" data-reason="denied">查看方法</button>';
      permissionDesc = '已被浏览器禁止，需要在浏览器设置中重新允许。';
    } else {
      const insecure = !window.isSecureContext;
      permissionControl = '<span class="permission-pill is-warning">不可用</span>';
      permissionDesc = insecure
        ? '当前不是 HTTPS 地址，系统通知不可用。'
        : '当前浏览器不支持系统通知。';
    }

    const typesRows = state.types.map((type) => {
      const usedCount = state.specimens.filter((specimen) => specimen.typeId === type.id).length;
      return `
        <button type="button" class="type-row" data-action="edit-type" data-type-id="${esc(type.id)}">
          <span class="type-mark">${icon('flask')}</span>
          <span class="type-row-main">
            <span class="type-row-name">${esc(type.name)}</span>
            <span class="type-row-days">${esc(daysToText(type.days))}</span>
          </span>
          <span class="type-row-meta"><span>${usedCount} 件</span>${icon('chevron-right')}</span>
        </button>
      `;
    }).join('');

    return `
      <div class="page">
        <header class="page-head">
          <div>
            <p class="page-eyebrow">Settings</p>
            <h1 class="page-title">设置</h1>
            <p class="page-subtitle">提醒、取样周期和数据，都在这里。</p>
          </div>
        </header>

        <section class="settings-hero">
          <img src="icons/icon-192.png" alt="">
          <div class="settings-hero-copy">
            <h2>取样管家</h2>
            <p>本地保存 · 离线可用 · 无需账号<br>${activeCount} 个实验件正在进行</p>
          </div>
        </section>

        <section class="settings-group" aria-labelledby="reminderGroupTitle">
          <div class="settings-group-title" id="reminderGroupTitle">提醒</div>
          <div class="settings-card">
            <div class="setting-row">
              <span class="setting-icon">${icon('bell')}</span>
              <div class="setting-body">
                <div class="setting-title">到期通知</div>
                <div class="setting-desc">应用打开时，到点检查待取样并发送通知。</div>
              </div>
              <div class="setting-control">
                <label class="switch">
                  <input id="reminderToggle" type="checkbox" aria-label="到期通知" ${state.settings.remindersEnabled ? 'checked' : ''}>
                  <span class="switch-track"></span>
                </label>
              </div>
            </div>
            <div class="setting-row">
              <span class="setting-icon">${icon('clock')}</span>
              <div class="setting-body">
                <div class="setting-title">提醒时间</div>
                <div class="setting-desc">每天从这时起检查一次，同一项每天最多提醒一次。</div>
              </div>
              <div class="setting-control">
                <input id="reminderTime" class="time-input" type="time" value="${esc(state.settings.reminderTime)}" ${state.settings.remindersEnabled ? '' : 'disabled'} aria-label="每日提醒时间">
              </div>
            </div>
            <div class="setting-row">
              <span class="setting-icon">${icon('info')}</span>
              <div class="setting-body">
                <div class="setting-title">系统通知权限</div>
                <div class="setting-desc">${permissionDesc}</div>
              </div>
              <div class="setting-control">${permissionControl}</div>
            </div>
            <div class="settings-callout">
              <strong>提醒范围：</strong>网页通知只在本应用打开时有效，手机系统可能暂停后台网页。关闭应用后，请用下面的手机日历提醒。
            </div>
            ${permission === 'granted' ? `
              <div class="settings-actions">
                <button type="button" class="btn btn-soft btn-small" data-action="test-notification">${icon('bell')} 发送测试通知</button>
              </div>
            ` : ''}
          </div>
        </section>

        <section class="settings-group" aria-labelledby="calendarGroupTitle">
          <div class="settings-group-title" id="calendarGroupTitle">手机日历提醒</div>
          <div class="settings-card">
            <div class="setting-row">
              <span class="setting-icon is-accent">${icon('calendar-plus')}</span>
              <div class="setting-body">
                <div class="setting-title">导出到手机日历</div>
                <div class="setting-desc">生成 .ics 日程文件；导入后由手机系统提醒，关闭应用也有效。</div>
              </div>
            </div>
            <div class="settings-actions">
              <button type="button" class="btn btn-primary btn-block" data-action="export-all-ics">${icon('calendar-plus')} 导出全部待取样日</button>
            </div>
            <div class="settings-text-action">
              <button type="button" class="text-btn" data-action="calendar-help">${icon('info')} 查看导入方法</button>
            </div>
          </div>
        </section>

        <section class="settings-group" aria-labelledby="typesGroupTitle">
          <div class="settings-group-title" id="typesGroupTitle">取样周期 · 按种类</div>
          <div class="settings-card">
            ${typesRows}
            <button type="button" class="add-type-row" data-action="new-type">${icon('plus')} 新建种类</button>
          </div>
          <p class="settings-footnote">种类用于给实验件套用一套标准取样日，例如“金属拉伸件”或“盐雾涂层件”。修改只影响之后新建的实验件；已有实验件会保持原来的取样日，仍可在详情中追加。</p>
        </section>

        <section class="settings-group" aria-labelledby="installGroupTitle">
          <div class="settings-group-title" id="installGroupTitle">应用</div>
          <div class="settings-card">
            <div class="setting-row">
              <span class="setting-icon">${icon('install')}</span>
              <div class="setting-body">
                <div class="setting-title">${standalone ? '已安装到手机 / 桌面' : '安装到手机 / 桌面'}</div>
                <div class="setting-desc">${standalone ? '可以离线打开，数据仍保存在这台设备上。' : '像原生 App 一样全屏打开，并可离线使用。'}</div>
              </div>
              <div class="setting-control">
                ${standalone
                  ? '<span class="permission-pill is-granted">已安装</span>'
                  : `<button type="button" class="btn btn-small btn-secondary" data-action="install-app">${icon('install')} 安装</button>`}
              </div>
            </div>
          </div>
        </section>

        <section class="settings-group" aria-labelledby="dataGroupTitle">
          <div class="settings-group-title" id="dataGroupTitle">数据与备份</div>
          <div class="settings-card">
            <div class="setting-row">
              <span class="setting-icon">${icon('database')}</span>
              <div class="setting-body">
                <div class="setting-title">只保存在本机</div>
                <div class="setting-desc">没有账号和云端同步。更换设备、清理浏览器前，请先导出备份。</div>
              </div>
            </div>
            <div class="settings-actions">
              <button type="button" class="btn btn-secondary btn-small" data-action="backup-export">${icon('download')} 导出备份</button>
              <button type="button" class="btn btn-secondary btn-small" data-action="backup-import">${icon('upload')} 导入备份</button>
            </div>
            <div class="settings-text-action">
              <button type="button" class="text-btn is-danger" data-action="clear-all">${icon('trash')} 清空所有数据</button>
            </div>
          </div>
        </section>

        <p class="settings-about">
          <b>取样管家</b> v1.0<br>
          所有数据仅保存在当前浏览器，不会上传到服务器。
        </p>
      </div>
    `;
  }

  /* =========================================================
     Route rendering
     ========================================================= */

  function setActiveTab() {
    const isMain = ['home', 'specimens', 'calendar', 'settings'].includes(route.view);
    tabbar.hidden = !isMain;
    tabbar.querySelectorAll('[data-nav]').forEach((button) => {
      if (button.dataset.nav === route.view) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
  }

  function renderRoute() {
    let html = '';
    switch (route.view) {
      case 'specimens':
        html = renderSpecimensPage();
        break;
      case 'calendar':
        html = renderCalendarPage();
        break;
      case 'settings':
        html = renderSettingsPage();
        break;
      case 'specimen':
        html = renderSpecimenDetail(route.id);
        break;
      default:
        html = renderHomePage();
        break;
    }

    main.innerHTML = html;
    main.classList.toggle('is-detail', route.view === 'specimen');
    setActiveTab();

    const specimen = route.view === 'specimen' ? getSpecimen(route.id) : null;
    document.title = route.view === 'specimen'
      ? `${specimen ? specimen.name : '实验件'} · 取样管家`
      : '取样管家 · 实验取样提醒';
    lastRenderedDay = todayStr();
  }

  function refreshIfDayChanged() {
    if (todayStr() === lastRenderedDay) return;
    if (sheet.open || confirmDialog.open) return;
    refreshView({ preserveScroll: true });
  }

  function handleHashChange() {
    const previousView = route.view;
    closeOverlays();
    const next = getRouteFromHash();
    if (next.view === 'specimen') {
      if (previousView && previousView !== 'specimen') lastTabView = previousView;
    } else {
      lastTabView = next.view;
    }
    route = next;
    renderRoute();
    window.scrollTo(0, 0);
  }

  /* =========================================================
     CREATE SPECIMEN SHEET
     ========================================================= */

  function createTypeChipsHTML() {
    return state.types.map((type) => `
        <button type="button" class="choice-chip ${type.id === creationDraft.typeId ? 'is-selected' : ''}" data-create-type="${esc(type.id)}" aria-pressed="${type.id === creationDraft.typeId}">
          ${esc(type.name)}<small>${type.days.length} 次</small>
        </button>
      `).join('') + `
        <button type="button" class="choice-chip is-add" data-create-new-type>${icon('plus')}新建种类</button>
      `;
  }

  function createPreviewHTML() {
    const type = getType(creationDraft.typeId);
    if (!type) {
      return '<div class="plan-note is-error">请先选择一个种类，或新建种类。</div>';
    }
    if (!validDateStr(creationDraft.startDate)) {
      return '<div class="plan-note is-error">请选择有效的实验开始日期。</div>';
    }
    const days = sortNumberList(type.days);
    if (!days.length) return '<div class="plan-note is-error">这个种类还没有标准取样日，请先编辑种类。</div>';

    const today = todayStr();
    const points = days.map((day) => ({ day, date: addDays(creationDraft.startDate, day) }));
    const past = points.filter((point) => point.date < today).length;
    const todayCount = points.filter((point) => point.date === today).length;

    const notes = [];
    if (past) notes.push(`${past} 个日期早于今天，创建后会显示为逾期。`);
    if (todayCount) notes.push(`今天有 ${todayCount} 项取样。`);

    return `
      <div class="plan-box">
        <div class="plan-head">自动生成 <span>${points.length} 个取样日</span></div>
        <div class="plan-day-list">
          ${points.map((point) => `
            <span class="plan-day ${point.date < today ? 'is-past' : point.date === today ? 'is-today' : ''}">
              <b>第 ${point.day} 天</b>${formatPlanDate(point.date, creationDraft.startDate)}
            </span>
          `).join('')}
        </div>
        <p class="plan-note ${notes.length ? 'is-warning' : ''}">${notes.join(' ') || '创建后仍可随时在详情中追加取样日。'}</p>
      </div>
    `;
  }

  function createFormHTML() {
    return `
      <form id="createForm" class="sheet-form" novalidate>
        <div class="field">
          <label class="field-label" for="createName">实验件名称 <em>*</em></label>
          <input id="createName" class="input" type="text" maxlength="80" autocomplete="off" placeholder="例如：A-01 钛合金拉伸试样" value="${esc(creationDraft.name)}">
        </div>
        <div class="field">
          <div class="field-label">种类 <em>*</em><span class="field-hint">决定默认取样日</span></div>
          <div class="type-picker" id="createTypePicker">
            ${createTypeChipsHTML()}
          </div>
        </div>
        <div class="field">
          <label class="field-label" for="createStart">实验开始日期 <em>*</em><span class="field-hint">视为第 0 天</span></label>
          <input id="createStart" class="input" type="date" value="${esc(creationDraft.startDate)}">
        </div>
        <div class="field">
          <div class="field-label">取样计划预览</div>
          <div id="createPreview">${createPreviewHTML()}</div>
        </div>
        <div class="form-error" id="createError" role="alert"></div>
      </form>
    `;
  }

  function openCreateSheet(draft = null) {
    const preferred = draft ? getType(draft.typeId) : null;
    creationDraft = {
      name: draft?.name || '',
      typeId: preferred ? preferred.id : (state.types[0]?.id || null),
      startDate: draft?.startDate && validDateStr(draft.startDate) ? draft.startDate : todayStr(),
    };

    openSheet({
      title: '新建实验件',
      subtitle: '输入名称和种类，自动排好取样日',
      body: createFormHTML(),
      footer: `<button type="submit" form="createForm" class="btn btn-primary">${icon('plus')} 创建并查看计划</button>`,
      onMount: bindCreateSheet,
    });
  }

  function bindCreateSheet() {
    const form = document.getElementById('createForm');
    if (!form) return;
    const nameInput = document.getElementById('createName');
    const startInput = document.getElementById('createStart');
    const picker = document.getElementById('createTypePicker');
    const preview = document.getElementById('createPreview');
    const errorBox = document.getElementById('createError');

    function hideError() {
      errorBox.classList.remove('is-visible');
      errorBox.textContent = '';
    }

    function showError(message) {
      errorBox.textContent = message;
      errorBox.classList.add('is-visible');
    }

    function syncTypeChips() {
      picker.querySelectorAll('[data-create-type]').forEach((chip) => {
        const selected = chip.dataset.createType === creationDraft.typeId;
        chip.classList.toggle('is-selected', selected);
        chip.setAttribute('aria-pressed', String(selected));
      });
    }

    nameInput.addEventListener('input', () => {
      creationDraft.name = nameInput.value;
      hideError();
    });

    startInput.addEventListener('change', () => {
      creationDraft.startDate = startInput.value;
      preview.innerHTML = createPreviewHTML();
      hideError();
    });

    picker.addEventListener('click', (event) => {
      const newTypeBtn = event.target.closest('[data-create-new-type]');
      if (newTypeBtn) {
        creationDraft.name = nameInput.value;
        creationDraft.startDate = startInput.value || creationDraft.startDate;
        openTypeForm({ returnTo: 'create' });
        return;
      }
      const chip = event.target.closest('[data-create-type]');
      if (!chip) return;
      creationDraft.typeId = chip.dataset.createType;
      creationDraft.startDate = startInput.value || creationDraft.startDate;
      creationDraft.name = nameInput.value;
      syncTypeChips();
      preview.innerHTML = createPreviewHTML();
      hideError();
    });

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const name = cleanSingleLine(nameInput.value, 80);
      if (!name) {
        showError('请先填写实验件名称。');
        nameInput.focus();
        return;
      }
      const type = getType(creationDraft.typeId);
      if (!type) {
        showError('请选择一个种类，或先新建种类。');
        return;
      }
      if (!validDateStr(startInput.value)) {
        showError('请选择有效的实验开始日期。');
        startInput.focus();
        return;
      }
      if (!type.days.length) {
        showError('这个种类还没有标准取样日，请先编辑种类。');
        return;
      }

      creationDraft.name = name;
      creationDraft.startDate = startInput.value;
      const specimen = createSpecimen({
        name,
        typeId: type.id,
        startDate: startInput.value,
      });
      closeSheet({ refresh: false });
      location.hash = `#/specimen/${encodeURIComponent(specimen.id)}`;
      showToast(`已生成 ${specimen.points.length} 个取样日`, { iconName: 'sparkles' });
    });
  }

  /* =========================================================
     TYPE FORM
     ========================================================= */

  function typeDayChipsHTML() {
    const days = sortNumberList([...TYPE_QUICK_DAYS, ...typeFormState.days]);
    return days.map((day) => {
      const selected = typeFormState.days.has(day);
      return `
        <button type="button" class="day-chip ${selected ? 'is-selected' : ''}" data-day="${day}" aria-pressed="${selected}">
          ${selected ? icon('check') : ''}<span>第 ${day} 天</span>
        </button>
      `;
    }).join('');
  }

  function typeDaySummaryHTML() {
    const days = sortNumberList([...typeFormState.days]);
    if (!days.length) return '还没有选择取样日';
    return `<b>已选 ${days.length} 个</b> · ${esc(daysToText(days))}`;
  }

  function typeFormBodyHTML() {
    const editing = Boolean(typeFormState.id);
    const usedCount = editing
      ? state.specimens.filter((specimen) => specimen.typeId === typeFormState.id).length
      : 0;
    const showDelete = editing && typeFormState.returnTo === 'settings';
    const canDelete = showDelete && usedCount === 0 && state.types.length > 1;

    let deleteZone = '';
    if (showDelete) {
      if (usedCount > 0) {
        deleteZone = `<div class="notice">${icon('info')}<span>已有 ${usedCount} 个实验件使用这个种类，无法删除。可以修改名称或标准取样日。</span></div>`;
      } else if (state.types.length <= 1) {
        deleteZone = `<div class="notice">${icon('info')}<span>至少需要保留一个种类。</span></div>`;
      } else if (canDelete) {
        deleteZone = `
          <div class="type-delete-zone">
            <button type="button" class="text-btn is-danger" id="typeDeleteBtn">${icon('trash')} 删除这个种类</button>
          </div>
        `;
      }
    }

    return `
      <form id="typeForm" class="sheet-form" novalidate>
        <div class="field">
          <label class="field-label" for="typeName">种类名称 <em>*</em></label>
          <input id="typeName" class="input" type="text" maxlength="24" autocomplete="off" placeholder="例如：涂层盐雾试样" value="${esc(typeFormState.name)}">
        </div>
        <div class="field">
          <div class="field-label">标准取样日 <em>*</em><span class="field-hint">按实验开始日计算</span></div>
          <div class="type-days-picker" id="typeDaysPicker">
            ${typeDayChipsHTML()}
          </div>
          <div class="type-selected-summary" id="typeDaysSummary">${typeDaySummaryHTML()}</div>
        </div>
        <div class="field">
          <label class="field-label" for="typeCustomDay">自定义天数</label>
          <div class="inline-add">
            <div class="input-wrap">
              <input id="typeCustomDay" class="input" type="number" inputmode="numeric" min="0" max="${MAX_DAY}" step="1" placeholder="例如：210">
              <span class="input-suffix">天</span>
            </div>
            <button type="button" class="btn btn-soft" id="typeAddDayBtn">添加</button>
          </div>
          <div class="form-error" id="typeDayError" role="alert"></div>
        </div>
        <div class="form-error" id="typeFormError" role="alert"></div>
        ${editing ? `<div class="notice">${icon('info')}<span>修改只影响之后新建的实验件；已有 ${usedCount} 个实验件保持原来的取样日。</span></div>` : ''}
        ${deleteZone}
      </form>
    `;
  }

  function openTypeForm({ typeId = null, returnTo = 'settings' } = {}) {
    const editing = typeId ? state.types.find((type) => type.id === typeId) : null;
    typeFormState = {
      id: editing?.id || null,
      name: editing?.name || '',
      days: new Set(editing?.days || []),
      returnTo,
    };

    openSheet({
      title: editing ? '编辑种类' : '新建种类',
      subtitle: editing ? '修改取样周期' : '设置这个种类的标准取样日',
      body: typeFormBodyHTML(),
      footer: `<button type="submit" form="typeForm" class="btn btn-primary">${icon('check')} 保存种类</button>`,
      showBack: returnTo === 'create',
      onBack: returnTo === 'create' ? () => openCreateSheet(creationDraft) : null,
      onMount: bindTypeForm,
    });
  }

  function bindTypeForm() {
    const form = document.getElementById('typeForm');
    if (!form) return;
    const nameInput = document.getElementById('typeName');
    const picker = document.getElementById('typeDaysPicker');
    const summary = document.getElementById('typeDaysSummary');
    const customInput = document.getElementById('typeCustomDay');
    const addDayBtn = document.getElementById('typeAddDayBtn');
    const dayError = document.getElementById('typeDayError');
    const formError = document.getElementById('typeFormError');

    function hideError(box) {
      if (!box) return;
      box.classList.remove('is-visible');
      box.textContent = '';
    }

    function showError(box, message) {
      if (!box) return;
      box.textContent = message;
      box.classList.add('is-visible');
    }

    function refreshDaysUI() {
      picker.innerHTML = typeDayChipsHTML();
      summary.innerHTML = typeDaySummaryHTML();
    }

    function addCustomDay() {
      const raw = customInput.value.trim();
      if (!/^\d+$/.test(raw)) {
        showError(dayError, '请输入 0 到 ' + MAX_DAY + ' 之间的整数天数。');
        return;
      }
      const day = Number(raw);
      if (day > MAX_DAY) {
        showError(dayError, `天数不能超过 ${MAX_DAY} 天。`);
        return;
      }
      if (typeFormState.days.has(day)) {
        showError(dayError, `第 ${day} 天已经在取样计划中。`);
        return;
      }
      typeFormState.days.add(day);
      customInput.value = '';
      hideError(dayError);
      refreshDaysUI();
    }

    nameInput.addEventListener('input', () => {
      typeFormState.name = nameInput.value;
      hideError(formError);
    });

    picker.addEventListener('click', (event) => {
      const chip = event.target.closest('[data-day]');
      if (!chip) return;
      const day = Number(chip.dataset.day);
      if (typeFormState.days.has(day)) typeFormState.days.delete(day);
      else typeFormState.days.add(day);
      hideError(dayError);
      refreshDaysUI();
    });

    addDayBtn.addEventListener('click', addCustomDay);
    customInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        addCustomDay();
      }
    });

    const deleteBtn = document.getElementById('typeDeleteBtn');
    deleteBtn?.addEventListener('click', () => {
      if (!typeFormState.id) return;
      const type = state.types.find((item) => item.id === typeFormState.id);
      if (!type) return;
      openConfirm({
        title: '删除这个种类？',
        tone: 'danger',
        iconName: 'trash',
        bodyHtml: `“${esc(type.name)}”会从种类列表中移除。已有实验件不会受影响；它们保留原来的取样计划。`,
        confirmText: '删除种类',
        onConfirm: () => {
          const index = state.types.findIndex((item) => item.id === type.id);
          if (index !== -1 && typeFormState.returnTo === 'settings') {
            state.types.splice(index, 1);
            saveState();
            closeSheet({ refresh: true });
            showToast('种类已删除', { iconName: 'trash' });
          }
        },
      });
    });

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      hideError(formError);
      hideError(dayError);
      const name = cleanSingleLine(nameInput.value, 24);
      if (!name) {
        showError(formError, '请先填写种类名称。');
        nameInput.focus();
        return;
      }
      const days = sortNumberList([...typeFormState.days]);
      if (!days.length) {
        showError(formError, '请至少选择一个标准取样日。');
        return;
      }
      const duplicateName = state.types.some((type) =>
        type.id !== typeFormState.id &&
        type.name.trim().toLowerCase() === name.toLowerCase()
      );
      if (duplicateName) {
        showError(formError, '已有同名种类，请换一个名称。');
        nameInput.focus();
        return;
      }

      let savedType = null;
      if (typeFormState.id) {
        const type = state.types.find((item) => item.id === typeFormState.id);
        if (!type) {
          showError(formError, '找不到这个种类，请关闭后重试。');
          return;
        }
        type.name = name;
        type.days = days;
        savedType = type;
        saveState();
        closeSheet({ refresh: true });
        showToast('种类已保存');
        return;
      }

      savedType = { id: uid('type'), name, days };
      state.types.push(savedType);
      saveState();

      if (typeFormState.returnTo === 'create' && creationDraft) {
        creationDraft.typeId = savedType.id;
        openCreateSheet(creationDraft);
        showToast('已新建种类，取样计划已更新', { iconName: 'sparkles' });
      } else {
        closeSheet({ refresh: true });
        showToast('种类已新建');
      }
    });
  }

  /* =========================================================
     ADD SAMPLING DAY SHEET
     ========================================================= */

  function addQuickDaysFor(specimen) {
    return sortNumberList([...ADD_QUICK_DAYS, ...specimen.points.map((point) => point.day)]);
  }

  function addQuickDaysHTML(specimen) {
    const days = addQuickDaysFor(specimen);
    return days.map((day) => {
      const exists = specimen.points.some((point) => point.day === day);
      return `
        <button type="button" class="day-chip ${exists ? 'is-used' : 'is-add-day'}" data-quick-day="${day}" ${exists ? 'disabled' : ''} aria-label="${exists ? `第 ${day} 天已安排` : `追加第 ${day} 天`}">
          ${icon(exists ? 'check' : 'plus')}<span>第 ${day} 天</span>
        </button>
      `;
    }).join('');
  }

  function addSummaryHTML(specimen) {
    const lastDay = specimen.points.length ? Math.max(...specimen.points.map((point) => point.day)) : null;
    return `
      实验开始日 <b>${formatFullDateCN(specimen.startDate)}</b> · 当前共 <b>${specimen.points.length}</b> 个取样日${lastDay !== null ? ` · 最晚到 <b>第 ${lastDay} 天</b>` : ''}。
    `;
  }

  function addPointPreviewHTML(specimen, rawValue) {
    const raw = String(rawValue ?? '').trim();
    if (!raw) {
      return { html: '输入天数后，这里会显示对应的取样日期。', className: '', canAdd: false };
    }
    if (!/^\d+$/.test(raw)) {
      return { html: '请输入 0 到 ' + MAX_DAY + ' 之间的整数天数。', className: ' is-error', canAdd: false };
    }
    const day = Number(raw);
    if (day > MAX_DAY) {
      return { html: `天数不能超过 ${MAX_DAY} 天。`, className: ' is-error', canAdd: false };
    }
    if (specimen.points.some((point) => point.day === day)) {
      return { html: `第 ${day} 天已经安排过取样。`, className: ' is-error', canAdd: false };
    }
    const date = addDays(specimen.startDate, day);
    const diff = dayDiff(todayStr(), date);
    let relativeText = '';
    let warning = '';
    if (diff < 0) {
      relativeText = `已逾期 ${-diff} 天`;
      warning = ' is-warning';
    } else if (diff === 0) {
      relativeText = '今天';
    } else {
      relativeText = `还有 ${diff} 天`;
    }
    return {
      html: `${icon('calendar')}<span>第 ${day} 天 → ${formatFullDateCN(date)} · ${relativeText}</span>`,
      className: warning,
      canAdd: true,
    };
  }

  function addPointBodyHTML(specimen) {
    return `
      <div class="sheet-form">
        <div class="add-summary" id="addSummary">${addSummaryHTML(specimen)}</div>

        <div>
          <div class="sheet-section-title">快捷追加 <span>点击即添加</span></div>
          <div class="quick-days" id="addQuickDays">
            ${addQuickDaysHTML(specimen)}
          </div>
        </div>

        <div class="sheet-sep"></div>

        <div class="field">
          <label class="field-label" for="addCustomDay">自定义天数 <span class="field-hint">从实验开始日算起</span></label>
          <div class="inline-add">
            <div class="input-wrap">
              <input id="addCustomDay" class="input" type="number" inputmode="numeric" min="0" max="${MAX_DAY}" step="1" placeholder="例如：210">
              <span class="input-suffix">天</span>
            </div>
            <button type="button" class="btn btn-primary" id="addCustomDayBtn" disabled>添加</button>
          </div>
          <div class="day-preview" id="addDayPreview">输入天数后，这里会显示对应的取样日期。</div>
          <div class="form-error" id="addDayError" role="alert"></div>
        </div>

        <div class="notice">
          ${icon('info')}
          <span>快捷按钮会直接追加。新加的取样日带有“手动追加”标记，可在计划中移除；原有取样日不受影响。</span>
        </div>
      </div>
    `;
  }

  function openAddPointSheet(specimenId) {
    const specimen = getSpecimen(specimenId);
    if (!specimen) return;
    if (specimen.status === 'ended') {
      showToast('实验已结束，恢复后才能追加取样日', { iconName: 'info' });
      return;
    }

    openSheet({
      title: '追加取样日',
      subtitle: specimen.name,
      body: addPointBodyHTML(specimen),
      footer: `<button type="button" class="btn btn-primary" data-action="close-sheet">${icon('check')} 完成</button>`,
      onMount: () => bindAddPointSheet(specimen),
    });
  }

  function bindAddPointSheet(specimen) {
    const quickWrap = document.getElementById('addQuickDays');
    const summary = document.getElementById('addSummary');
    const input = document.getElementById('addCustomDay');
    const addBtn = document.getElementById('addCustomDayBtn');
    const preview = document.getElementById('addDayPreview');
    const errorBox = document.getElementById('addDayError');
    if (!quickWrap || !summary || !input || !addBtn || !preview) return;

    function updatePreview() {
      if (!document.body.contains(preview)) return;
      const result = addPointPreviewHTML(specimen, input.value);
      preview.className = `day-preview${result.className}`;
      preview.innerHTML = result.html;
      addBtn.disabled = !result.canAdd;
    }

    function refresh() {
      quickWrap.innerHTML = addQuickDaysHTML(specimen);
      summary.innerHTML = addSummaryHTML(specimen);
      updatePreview();
    }

    function addDay(day) {
      const result = appendSamplingPoint(specimen, day);
      if (!result.ok) {
        if (result.reason === 'duplicate') showToast(`第 ${day} 天已经安排过取样`, { iconName: 'info' });
        return;
      }
      refresh();
      if (Number(input.value) === day) input.value = '';
      updatePreview();
      showToast(`已追加第 ${day} 天 · ${formatFullDateCN(result.point.date)}`, { iconName: 'sparkles' });
    }

    quickWrap.addEventListener('click', (event) => {
      const button = event.target.closest('[data-quick-day]');
      if (!button || button.disabled) return;
      addDay(Number(button.dataset.quickDay));
    });

    input.addEventListener('input', () => {
      errorBox.classList.remove('is-visible');
      errorBox.textContent = '';
      updatePreview();
    });

    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        if (!addBtn.disabled) addDay(Number(input.value));
      }
    });

    addBtn.addEventListener('click', () => {
      if (!addBtn.disabled) addDay(Number(input.value));
    });

    updatePreview();
  }

  /* =========================================================
     EDIT SPECIMEN / DETAIL ACTIONS
     ========================================================= */

  function openEditSpecimenSheet(specimenId) {
    const specimen = getSpecimen(specimenId);
    if (!specimen) return;

    const body = `
      <form id="editSpecimenForm" class="sheet-form" novalidate>
        <div class="add-summary">
          种类 <b>${esc(typeNameOf(specimen))}</b> · 开始日 <b>${formatFullDateCN(specimen.startDate)}</b>
        </div>
        <div class="notice">
          ${icon('info')}
          <span>种类和开始日期创建后固定，以保持记录一致；需要延长实验时，请在取样计划中追加取样日。</span>
        </div>
        <div class="field">
          <label class="field-label" for="editSpecimenName">实验件名称 <em>*</em></label>
          <input id="editSpecimenName" class="input" type="text" maxlength="80" autocomplete="off" value="${esc(specimen.name)}">
        </div>
        <div class="field">
          <label class="field-label" for="editSpecimenNote">备注 <span class="field-hint">可留空</span></label>
          <textarea id="editSpecimenNote" class="textarea" maxlength="300" placeholder="例如：第一批，重点观察 45 天节点">${esc(specimen.note)}</textarea>
        </div>
        <div class="form-error" id="editSpecimenError" role="alert"></div>
      </form>
    `;

    openSheet({
      title: '编辑实验件',
      subtitle: specimen.name,
      body,
      footer: `<button type="submit" form="editSpecimenForm" class="btn btn-primary">${icon('check')} 保存修改</button>`,
      onMount: () => {
        const form = document.getElementById('editSpecimenForm');
        const nameInput = document.getElementById('editSpecimenName');
        const noteInput = document.getElementById('editSpecimenNote');
        const errorBox = document.getElementById('editSpecimenError');
        if (!form) return;
        form.addEventListener('submit', (event) => {
          event.preventDefault();
          const name = cleanSingleLine(nameInput.value, 80);
          if (!name) {
            errorBox.textContent = '请填写实验件名称。';
            errorBox.classList.add('is-visible');
            nameInput.focus();
            return;
          }
          specimen.name = name;
          specimen.note = cleanMultiline(noteInput.value, 300);
          saveState();
          closeSheet({ refresh: true });
          showToast('实验件信息已保存');
        });
      },
    });
  }

  function openDetailActions(specimenId) {
    const specimen = getSpecimen(specimenId);
    if (!specimen) return;
    const ended = specimen.status === 'ended';

    const body = `
      <div class="action-list">
        <button type="button" class="action-item" data-action="edit-specimen" data-specimen="${esc(specimen.id)}">
          ${icon('edit')}
          <span class="action-copy">编辑名称和备注<small>修改显示信息，不会改变取样日</small></span>
          ${icon('chevron-right', 'action-chevron')}
        </button>
        <button type="button" class="action-item" data-action="export-specimen-ics" data-specimen="${esc(specimen.id)}">
          ${icon('calendar-plus')}
          <span class="action-copy">导出到手机日历<small>只写入今天及之后的待取样日</small></span>
          ${icon('chevron-right', 'action-chevron')}
        </button>
        <button type="button" class="action-item" data-action="${ended ? 'restore-experiment' : 'end-experiment'}" data-specimen="${esc(specimen.id)}">
          ${icon(ended ? 'rotate-ccw' : 'archive-box')}
          <span class="action-copy">${ended ? '恢复实验' : '结束实验'}<small>${ended ? '重新开始取样提醒' : '停止提醒，保留已有记录'}</small></span>
          ${icon('chevron-right', 'action-chevron')}
        </button>
        <button type="button" class="action-item is-danger" data-action="delete-specimen" data-specimen="${esc(specimen.id)}">
          ${icon('trash')}
          <span class="action-copy">删除实验件<small>取样日和完成记录会一并删除</small></span>
          ${icon('chevron-right', 'action-chevron')}
        </button>
      </div>
    `;

    openSheet({
      title: '更多操作',
      subtitle: specimen.name,
      body,
    });
  }

  /* =========================================================
     CONFIRMATION FLOWS
     ========================================================= */

  function confirmEndExperiment(specimenId) {
    const specimen = getSpecimen(specimenId);
    if (!specimen) return;
    if (specimen.status === 'ended') {
      showToast('这个实验已经结束', { iconName: 'info' });
      return;
    }

    openConfirm({
      title: '结束这个实验？',
      tone: 'warning',
      iconName: 'archive-box',
      bodyHtml: `
        结束后会停止 <b>${esc(specimen.name)}</b> 的取样提醒，未完成的取样日不再计入逾期。
        <div class="confirm-highlight">结束不会删除记录；之后可以随时在实验件详情中恢复。</div>
      `,
      confirmText: '结束实验',
      onConfirm: () => {
        closeSheet({ refresh: false });
        specimen.status = 'ended';
        specimen.endedAt = isoNow();
        saveState();
        refreshView({ preserveScroll: true });
        showToast('实验已结束，已停止提醒', { iconName: 'archive-box' });
      },
    });
  }

  function confirmDeleteSpecimen(specimenId) {
    const specimen = getSpecimen(specimenId);
    if (!specimen) return;

    openConfirm({
      title: '删除这个实验件？',
      tone: 'danger',
      iconName: 'trash',
      bodyHtml: `
        删除后，它的 <b>${specimen.points.length}</b> 个取样日和已完成记录都会被永久移除，无法恢复。
        <div class="confirm-highlight">${esc(specimen.name)}</div>
      `,
      confirmText: '永久删除',
      onConfirm: () => {
        closeSheet({ refresh: false });
        state.specimens = state.specimens.filter((item) => item.id !== specimen.id);
        saveState();
        const target = '#/specimens';
        if (location.hash === target) refreshView({ preserveScroll: false });
        else location.hash = target;
        showToast('实验件已删除', { iconName: 'trash' });
      },
    });
  }

  function confirmRemovePoint(specimenId, pointId) {
    const specimen = getSpecimen(specimenId);
    const point = specimen?.points.find((item) => item.id === pointId);
    if (!specimen || !point) return;
    if (specimen.status !== 'active' || point.source !== 'added' || point.done) {
      showToast('这个取样日不能移除', { iconName: 'info' });
      return;
    }

    openConfirm({
      title: '移除这个取样日？',
      tone: 'warning',
      iconName: 'trash',
      bodyHtml: `
        将移除手动追加的取样日：
        <div class="confirm-highlight">第 ${point.day} 天 · ${formatFullDateCN(point.date)}</div>
        原有的标准取样日不会受影响。
      `,
      confirmText: '移除取样日',
      onConfirm: () => {
        specimen.points = specimen.points.filter((item) => item.id !== point.id);
        saveState();
        refreshView({ preserveScroll: true });
        showToast('已移除手动追加的取样日', { iconName: 'trash' });
      },
    });
  }

  function confirmClearAll() {
    openConfirm({
      title: '清空所有数据？',
      tone: 'danger',
      iconName: 'trash',
      bodyHtml: `
        所有实验件、完成记录、自定义种类和提醒设置都会被清空，并恢复为初始状态。此操作无法撤销。
        <div class="confirm-highlight">建议先在“数据与备份”中导出备份。</div>
      `,
      confirmText: '清空所有数据',
      onConfirm: () => {
        state = createDefaultState();
        saveState();
        resetAfterDataReplace();
        showToast('所有数据已清空', { iconName: 'trash' });
      },
    });
  }

  /* =========================================================
     TASK / EXPERIMENT ACTIONS
     ========================================================= */

  function toggleTask(specimenId, pointId) {
    const specimen = getSpecimen(specimenId);
    const point = specimen?.points.find((item) => item.id === pointId);
    if (!specimen || !point) return;
    if (specimen.status === 'ended') {
      showToast('实验已结束，恢复后才能修改记录', { iconName: 'info' });
      return;
    }

    const previousDone = point.done;
    point.done = !point.done;
    point.doneAt = point.done ? isoNow() : null;

    if (!saveState()) {
      point.done = previousDone;
      point.doneAt = previousDone ? isoNow() : null;
      refreshView({ preserveScroll: true });
      return;
    }

    refreshView({ preserveScroll: true });
    showToast(point.done
      ? `已记录：${specimen.name} · 第 ${point.day} 天`
      : '已撤销完成标记');
  }

  function restoreExperiment(specimenId) {
    const specimen = getSpecimen(specimenId);
    if (!specimen) return;
    if (specimen.status === 'active') return;
    if (sheet.open) closeSheet({ refresh: false });
    specimen.status = 'active';
    specimen.endedAt = null;
    saveState();
    refreshView({ preserveScroll: true });
    showToast('实验已恢复，取样提醒重新开始', { iconName: 'rotate-ccw' });
  }

  function resetAfterDataReplace() {
    specimenFilter = 'active';
    specimenQuery = '';
    homeDueExpanded = false;
    resetCalendarToToday();
    closeSheet({ refresh: false });
    if (location.hash === '#/home') refreshView({ preserveScroll: false });
    else location.hash = '#/home';
  }

  /* =========================================================
     CALENDAR HELPERS
     ========================================================= */

  function openCalendarHelp() {
    openSheet({
      title: '手机日历提醒',
      subtitle: '关闭应用后也能准时提醒',
      body: `
        <div class="notice">
          ${icon('info')}
          <span>导出的日历事件设在取样当天 <b>09:00</b>，并会在<b>前一天 09:00</b>和<b>当天 09:00</b>各提醒一次；时间可以在手机日历中调整。</span>
        </div>

        <div class="help-platform">
          <b>${icon('install')} Android</b>
          <ol>
            <li>点击“导出全部待取样日”，下载 .ics 文件。</li>
            <li>在通知栏或“文件”中点击这个 .ics 文件，选择“日历”打开。</li>
            <li>按提示导入即可。</li>
          </ol>
          <b>${icon('install')} iPhone / iPad</b>
          <ol>
            <li>点击“导出全部待取样日”，Safari 会下载 .ics 文件。</li>
            <li>打开“文件”App，找到刚下载的 .ics 文件并点击。</li>
            <li>选择“添加到日历”，再确认导入。</li>
          </ol>
        </div>

        <p class="help-note">
          导出是当前计划的快照：新增取样日、结束实验或修改时间后，请重新导出并导入。建议在手机日历中单独建一个“实验取样”日历，方便整体删除后重新导入，避免重复提醒。“全部导出”和单个实验件导出不要同时导入，以免同一取样出现两次提醒。
        </p>
      `,
      footer: `<button type="button" class="btn btn-primary" data-action="close-sheet">知道了</button>`,
    });
  }

  function buildICS(tasks, scope, calendarName) {
    const encoder = new TextEncoder();
    function foldLine(line) {
      let result = '';
      let bytes = 0;
      for (const char of line) {
        const size = encoder.encode(char).length;
        if (bytes + size > 75) {
          result += '\r\n ';
          bytes = 1;
        }
        result += char;
        bytes += size;
      }
      return result;
    }
    function escapeICS(value) {
      return String(value ?? '')
        .replace(/\\/g, '\\\\')
        .replace(/\r\n|\r|\n/g, '\\n')
        .replace(/;/g, '\\;')
        .replace(/,/g, '\\,');
    }

    const now = new Date();
    const stamp = `${now.getUTCFullYear()}${pad2(now.getUTCMonth() + 1)}${pad2(now.getUTCDate())}T${pad2(now.getUTCHours())}${pad2(now.getUTCMinutes())}${pad2(now.getUTCSeconds())}Z`;
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//SamplingReminder//Sampling Manager//CN',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      `X-WR-CALNAME:${escapeICS(calendarName)}`,
    ];

    const groups = new Map();
    for (const task of sortTasks(tasks)) {
      if (!groups.has(task.date)) groups.set(task.date, []);
      groups.get(task.date).push(task);
    }

    for (const [date, items] of groups) {
      const dtstart = `${date.replace(/-/g, '')}T090000`;
      const dtend = `${date.replace(/-/g, '')}T093000`;
      const names = items.map((task) => `${task.specimen.name}（第 ${task.day} 天）`);
      const summary = items.length === 1
        ? `取样：${names[0]}`
        : `取样：${items.length} 个实验件`;
      const description = items.map((task) =>
        `· ${task.specimen.name}（第 ${task.day} 天，${typeNameOf(task.specimen)}）`
      ).join('\n') + '\n\n来自取样管家，请以实际实验安排为准。';
      const uid = `sampling-${scope}-${date.replace(/-/g, '')}@sampling-reminder.local`;

      lines.push(
        'BEGIN:VEVENT',
        `UID:${uid}`,
        `DTSTAMP:${stamp}`,
        `DTSTART:${dtstart}`,
        `DTEND:${dtend}`,
        `SUMMARY:${escapeICS(summary)}`,
        `DESCRIPTION:${escapeICS(description)}`,
        'TRANSP:TRANSPARENT',
        'STATUS:CONFIRMED',
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        `DESCRIPTION:${escapeICS(`提前提醒：明天有 ${items.length} 项取样`)}`,
        'TRIGGER:-P1D',
        'END:VALARM',
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        `DESCRIPTION:${escapeICS(`取样提醒：今天有 ${items.length} 项取样`)}`,
        'TRIGGER:-PT0M',
        'END:VALARM',
        'END:VEVENT'
      );
    }

    lines.push('END:VCALENDAR');
    return `${lines.map(foldLine).join('\r\n')}\r\n`;
  }

  function downloadFile(filename, content, mime) {
    const blob = new Blob([content], { type: `${mime};charset=utf-8` });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.rel = 'noopener';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  function exportCalendar({ specimenId = null } = {}) {
    const allOpen = sortTasks(getOpenTasks());
    const scopedTasks = specimenId
      ? allOpen.filter((task) => task.specimen.id === specimenId)
      : allOpen;
    const today = todayStr();
    const included = scopedTasks.filter((task) => task.date >= today);
    const overdueCount = scopedTasks.length - included.length;

    if (!included.length) {
      showToast(overdueCount
        ? '只有已逾期的取样日，没有可写入日历的未来安排'
        : '没有可写入日历的待取样日', { iconName: 'info' });
      return false;
    }

    const specimen = specimenId ? getSpecimen(specimenId) : null;
    const calendarName = specimen ? `取样提醒 · ${specimen.name}` : '取样提醒';
    const content = buildICS(included, specimen ? specimen.id : 'all', calendarName);
    const filename = specimen
      ? `取样提醒_${formatFileStem(specimen.name)}_${today}.ics`
      : `取样提醒_全部计划_${today}.ics`;

    downloadFile(filename, content, 'text/calendar');
    showToast(`已导出 ${included.length} 个待取样日${overdueCount ? `（${overdueCount} 项逾期未写入）` : ''}`, { iconName: 'calendar-plus' });
    return true;
  }

  /* =========================================================
     NOTIFICATIONS
     ========================================================= */

  async function getServiceWorkerRegistration() {
    if (!('serviceWorker' in navigator)) return null;
    try {
      return await Promise.race([
        navigator.serviceWorker.ready,
        new Promise((resolve) => window.setTimeout(() => resolve(null), 1500)),
      ]);
    } catch (error) {
      return null;
    }
  }

  async function sendBrowserNotification(title, options = {}) {
    const baseOptions = {
      icon: new URL('icons/icon-192.png', location.href).href,
      badge: new URL('icons/icon-192.png', location.href).href,
      data: { url: new URL('./', location.href).href },
      ...options,
    };

    const registration = await getServiceWorkerRegistration();
    if (registration) {
      try {
        await registration.showNotification(title, baseOptions);
        return true;
      } catch (error) {
        console.warn('通过 Service Worker 发送通知失败，尝试直接发送。', error);
      }
    }

    try {
      const notification = new Notification(title, baseOptions);
      notification.onclick = () => {
        window.focus();
        notification.close();
      };
      return true;
    } catch (error) {
      console.warn('发送通知失败。', error);
      return false;
    }
  }

  function afterNotificationPermission(result) {
    if (result === 'granted') {
      state.settings.remindersEnabled = true;
      saveState();
      refreshView({ preserveScroll: true });
      sendBrowserNotification('取样管家通知已开启', {
        body: '到期时会在这里提醒你。关闭应用后请使用手机日历提醒。',
        tag: 'sampling-permission-test',
      });
      showToast('系统通知已开启', { iconName: 'bell' });
      window.setTimeout(checkReminders, 400);
    } else if (result === 'denied') {
      openNotificationHelp('denied');
    } else {
      showToast('还没有授权，可以稍后再试', { iconName: 'info' });
    }
  }

  function requestNotifications() {
    const permission = notificationPermission();
    if (permission === 'unsupported') {
      openNotificationHelp(notificationUnsupportedReason());
      return;
    }
    if (permission === 'granted') {
      showToast('系统通知已经开启', { iconName: 'bell' });
      return;
    }
    if (permission === 'denied') {
      openNotificationHelp('denied');
      return;
    }

    let settled = false;
    const settle = (result) => {
      if (settled) return;
      settled = true;
      afterNotificationPermission(result);
    };

    try {
      const maybePromise = window.Notification.requestPermission(settle);
      if (maybePromise && typeof maybePromise.then === 'function') {
        maybePromise.then(settle).catch(() => settle('denied'));
      }
    } catch (error) {
      openNotificationHelp(notificationUnsupportedReason());
    }
  }

  function testNotification() {
    if (notificationPermission() !== 'granted') {
      showToast('请先开启系统通知权限', { iconName: 'info' });
      return;
    }
    sendBrowserNotification('测试通知', {
      body: '取样管家可以在通知栏提醒你了。',
      tag: 'sampling-test-notification',
    }).then((success) => {
      showToast(success ? '测试通知已发送' : '通知发送失败，请检查系统设置', {
        iconName: success ? 'bell' : 'alert',
      });
    });
  }

  function openNotificationHelp(reason = 'denied') {
    let intro = '';
    if (reason === 'insecure') {
      intro = '当前页面不是 HTTPS 地址，浏览器不允许开启系统通知。请改用 HTTPS 地址（或本机的 localhost）打开本应用。';
    } else if (reason === 'unsupported') {
      intro = '当前浏览器不支持网页系统通知。可以安装到手机桌面，或直接使用手机日历提醒。';
    } else {
      intro = '系统通知权限已被浏览器禁止。需要在浏览器或系统设置中重新允许。';
    }

    openSheet({
      title: '开启系统通知',
      subtitle: '可选提醒方式',
      body: `
        <div class="notice">${icon('info')}<span>${esc(intro)}</span></div>

        <div class="help-platform">
          <b>${icon('install')} Android（Chrome / Edge）</b>
          <ol>
            <li>点击地址栏左侧的站点图标，进入“权限”或“网站设置”。</li>
            <li>找到“通知”，改为“允许”。</li>
            <li>回到本应用刷新后，再点“开启”。</li>
          </ol>
          <b>${icon('install')} iPhone / iPad</b>
          <ol>
            <li>先把应用“添加到主屏幕”，并从主屏幕打开。</li>
            <li>打开系统“设置 → 通知”，找到“取样管家”并允许通知。</li>
            <li>回到应用的“设置”，再点“开启”。</li>
          </ol>
        </div>

        <p class="help-note">
          网页通知只有在本应用打开时才能检查并推送；关闭应用后最可靠的方式仍是导出到手机日历。两条提醒方式可以同时使用。
        </p>
      `,
      footer: `<button type="button" class="btn btn-primary" data-action="close-sheet">知道了</button>`,
    });
  }

  function checkReminders() {
    if (!state.settings.remindersEnabled) return;
    if (notificationPermission() !== 'granted') return;

    const now = new Date();
    const currentMinutes = now.getHours() * 60 + now.getMinutes();
    const [hour, minute] = state.settings.reminderTime.split(':').map(Number);
    if (currentMinutes < hour * 60 + minute) return;

    const today = todayStr();
    let log = null;
    try {
      log = JSON.parse(localStorage.getItem(NOTIFY_LOG_KEY) || 'null');
    } catch (error) {
      log = null;
    }
    if (log && log.date === today) return;

    const due = sortTasks(getOpenTasks()).filter((task) => task.date <= today);
    if (!due.length) return;

    const overdueCount = due.filter((task) => task.date < today).length;
    const preview = due.slice(0, 3).map((task) => `${task.specimen.name}（第 ${task.day} 天）`).join('、');
    const body = `${preview}${due.length > 3 ? ` 等 ${due.length} 项` : ''}需要取样${overdueCount ? `，其中 ${overdueCount} 项已逾期` : ''}。`;

    sendBrowserNotification(`取样提醒 · ${due.length} 项待处理`, {
      body,
      tag: `sampling-reminder-${today}`,
    }).then((success) => {
      if (!success) return;
      try {
        localStorage.setItem(NOTIFY_LOG_KEY, JSON.stringify({ date: today, count: due.length }));
      } catch (error) {
        /* storage full or disabled */
      }
    });
  }

  /* =========================================================
     INSTALL
     ========================================================= */

  function openInstallHelp() {
    openSheet({
      title: '安装到手机',
      subtitle: '像 App 一样全屏使用',
      body: `
        <div class="notice">
          ${icon('info')}
          <span>需要通过 HTTPS 地址访问（或本机 localhost）。普通 HTTP 局域网地址无法安装，也无法使用离线功能和系统通知。</span>
        </div>

        <div class="help-platform">
          <b>${icon('install')} Android</b>
          <ol>
            <li>用 Chrome 或 Edge 打开本应用。</li>
            <li>点浏览器菜单，选择“安装应用”或“添加到主屏幕”。</li>
            <li>确认后，从桌面图标打开。</li>
          </ol>
          <b>${icon('install')} iPhone / iPad</b>
          <ol>
            <li>用 Safari 打开本应用。</li>
            <li>点底部分享按钮，选择“添加到主屏幕”。</li>
            <li>从主屏幕打开；通知权限也需要在主屏幕应用中开启。</li>
          </ol>
        </div>

        <p class="help-note">
          安装后可以离线打开，但数据仍只保存在这台设备上。更换设备或清理浏览器数据前，请先在设置里导出备份。
        </p>
      `,
      footer: `<button type="button" class="btn btn-primary" data-action="close-sheet">知道了</button>`,
    });
  }

  function installApp() {
    if (isStandaloneApp()) {
      showToast('应用已经安装', { iconName: 'check-circle' });
      return;
    }
    if (!deferredInstallPrompt) {
      openInstallHelp();
      return;
    }
    const promptEvent = deferredInstallPrompt;
    deferredInstallPrompt = null;

    promptEvent.prompt();
    promptEvent.userChoice.then((choice) => {
      if (choice.outcome === 'accepted') showToast('正在安装到桌面', { iconName: 'install' });
      else showToast('已取消安装', { iconName: 'info' });
      if (route.view === 'settings' && !sheet.open && !confirmDialog.open) {
        refreshView({ preserveScroll: true });
      }
    }).catch(() => {
      openInstallHelp();
    });
  }

  /* =========================================================
     BACKUP / DEMO
     ========================================================= */

  function exportBackup() {
    const payload = {
      app: 'sampling-reminder',
      version: 1,
      exportedAt: isoNow(),
      data: state,
    };
    downloadFile(`取样管家_备份_${todayStr()}.json`, JSON.stringify(payload, null, 2), 'application/json');
    showToast('备份已导出', { iconName: 'download' });
  }

  function handleImportFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const rawData = parsed && typeof parsed === 'object' && parsed.data ? parsed.data : parsed;
        if (!rawData || typeof rawData !== 'object' || !Array.isArray(rawData.types) || !Array.isArray(rawData.specimens)) {
          throw new Error('invalid backup');
        }
        pendingImport = normalizeState(rawData);
        openConfirm({
          title: '导入这份备份？',
          subtitle: file.name,
          tone: 'warning',
          iconName: 'upload',
          bodyHtml: `
            导入后会覆盖当前设备上的所有数据：现在有 <b>${state.specimens.length}</b> 个实验件，备份中有 <b>${pendingImport.specimens.length}</b> 个实验件、<b>${pendingImport.types.length}</b> 个种类。
            <div class="confirm-highlight">当前数据将被替换，建议先导出一份备份。</div>
          `,
          confirmText: '覆盖并导入',
          onConfirm: () => {
            if (!pendingImport) return;
            state = pendingImport;
            pendingImport = null;
            saveState();
            resetAfterDataReplace();
            showToast('备份已导入', { iconName: 'upload' });
          },
          onCancel: () => {
            pendingImport = null;
          },
        });
      } catch (error) {
        showToast('无法识别这个文件，请选择取样管家导出的 JSON 备份', { iconName: 'alert' });
      }
    };
    reader.onerror = () => {
      showToast('读取备份文件失败', { iconName: 'alert' });
    };
    reader.readAsText(file, 'utf-8');
  }

  function pickDemoType(preferredIds) {
    for (const id of preferredIds) {
      const found = state.types.find((type) => type.id === id);
      if (found) return found;
    }
    return state.types[0];
  }

  function buildDemoSpecimens() {
    const today = todayStr();
    const now = isoNow();
    const standard = pickDemoType(['type-standard']);
    const short = pickDemoType(['type-short', 'type-standard']);
    const long = pickDemoType(['type-long', 'type-standard']);
    const endedAt = new Date(Date.now() - 6 * 86400000).toISOString();

    function buildSpecimen({
      name,
      type,
      startDate,
      extraDays = [],
      doneRule = () => false,
      status = 'active',
      endedAtValue = null,
      note = '',
    }) {
      const points = sortNumberList([...type.days, ...extraDays]).map((day) => {
        const point = {
          id: uid('pt'),
          day,
          date: addDays(startDate, day),
          source: type.days.includes(day) ? 'plan' : 'added',
          done: false,
          doneAt: null,
        };
        if (doneRule(point)) {
          point.done = true;
          point.doneAt = now;
        }
        return point;
      });
      points.sort(comparePoints);
      return {
        id: uid('sp'),
        name,
        typeId: type.id,
        startDate,
        note,
        status,
        createdAt: now,
        endedAt: status === 'ended' ? (endedAtValue || now) : null,
        points,
      };
    }

    const standardDays = new Set(standard.days);
    const shortDays = new Set(short.days);
    const longDays = new Set(long.days);

    // A：今天有一项，且有一个手动追加的后续节点
    const specimenA = buildSpecimen({
      name: 'TC4 钛合金拉伸试样 A-01',
      type: standard,
      startDate: addDays(today, -45),
      extraDays: [...(standardDays.has(45) ? [] : [45]), 55],
      doneRule: (point) => point.date < today,
      note: '第一批，重点观察 45 天与 55 天节点。',
    });

    // B：2 天后有一项
    const specimenB = buildSpecimen({
      name: '丁腈密封圈老化试样 B-07',
      type: long,
      startDate: addDays(today, -88),
      extraDays: longDays.has(90) ? [] : [90],
      doneRule: (point) => point.date < today,
    });

    // C：有一项已逾期
    const specimenC = buildSpecimen({
      name: '环氧涂层盐雾试样 C-12',
      type: short,
      startDate: addDays(today, -34),
      extraDays: shortDays.has(30) ? [] : [30],
      doneRule: (point) => point.date < today && point.day < 30,
      note: '30 天节点已逾期，等待补取。',
    });

    // D：计划取样全部完成，但实验继续，追加了第 210 天
    const specimenD = buildSpecimen({
      name: 'PCB 湿热老化试样 D-03',
      type: standard,
      startDate: addDays(today, -185),
      extraDays: [210],
      doneRule: (point) => point.date < today,
      note: '原计划已完成，实验继续到第 210 天。',
    });

    // E：提前结束，保留历史
    const specimenE = buildSpecimen({
      name: '橡胶压缩永久变形 E-05',
      type: long,
      startDate: addDays(today, -120),
      doneRule: (point) => point.date < today,
      status: 'ended',
      endedAtValue: endedAt,
      note: '设备故障，实验提前结束。',
    });

    return [specimenA, specimenB, specimenC, specimenD, specimenE];
  }

  function loadDemoData() {
    if (state.specimens.length) {
      showToast('示例数据只能载入到空数据中', { iconName: 'info' });
      return;
    }
    state.specimens = buildDemoSpecimens();
    saveState();
    homeDueExpanded = false;
    specimenFilter = 'active';
    specimenQuery = '';
    resetCalendarToToday();
    refreshView({ preserveScroll: false });
    showToast('已载入 5 个示例实验件，可随意修改或清空', { iconName: 'sparkles', duration: 3200 });
  }

  /* =========================================================
     GLOBAL EVENT HANDLERS
     ========================================================= */

  function handleAction(element) {
    const action = element.dataset.action;
    switch (action) {
      case 'close-sheet':
        closeSheet();
        break;
      case 'new-specimen':
        openCreateSheet();
        break;
      case 'toggle-task':
        toggleTask(element.dataset.specimen, element.dataset.point);
        break;
      case 'toggle-due-expand':
        homeDueExpanded = !homeDueExpanded;
        refreshView({ preserveScroll: true });
        break;
      case 'load-demo':
        loadDemoData();
        break;
      case 'set-specimen-filter':
        specimenFilter = element.dataset.filter || 'active';
        refreshView({ preserveScroll: true });
        break;
      case 'reset-specimen-filter':
        specimenFilter = 'all';
        specimenQuery = '';
        refreshView({ preserveScroll: true });
        break;
      case 'detail-back':
        goBackFromDetail();
        break;
      case 'detail-more':
        openDetailActions(element.dataset.specimen);
        break;
      case 'edit-specimen':
        openEditSpecimenSheet(element.dataset.specimen);
        break;
      case 'add-point':
        openAddPointSheet(element.dataset.specimen);
        break;
      case 'export-specimen-ics':
        exportCalendar({ specimenId: element.dataset.specimen });
        if (sheet.open) closeSheet({ refresh: false });
        break;
      case 'export-all-ics':
        exportCalendar({});
        break;
      case 'end-experiment':
        confirmEndExperiment(element.dataset.specimen);
        break;
      case 'restore-experiment':
        restoreExperiment(element.dataset.specimen);
        break;
      case 'delete-specimen':
        confirmDeleteSpecimen(element.dataset.specimen);
        break;
      case 'remove-point':
        confirmRemovePoint(element.dataset.specimen, element.dataset.point);
        break;
      case 'calendar-prev':
        shiftCalendarMonth(-1);
        break;
      case 'calendar-next':
        shiftCalendarMonth(1);
        break;
      case 'calendar-today':
        resetCalendarToToday();
        refreshView({ preserveScroll: true });
        break;
      case 'calendar-select': {
        const value = element.dataset.date;
        if (!validDateStr(value)) break;
        const selectedDate = parseDate(value);
        calendarState.selected = value;
        calendarState.year = selectedDate.getFullYear();
        calendarState.month = selectedDate.getMonth();
        refreshView({ preserveScroll: true });
        break;
      }
      case 'edit-type':
        openTypeForm({ typeId: element.dataset.typeId, returnTo: 'settings' });
        break;
      case 'new-type':
        openTypeForm({ returnTo: 'settings' });
        break;
      case 'calendar-help':
        openCalendarHelp();
        break;
      case 'notification-help':
        openNotificationHelp(element.dataset.reason || notificationUnsupportedReason());
        break;
      case 'request-notifications':
        requestNotifications();
        break;
      case 'test-notification':
        testNotification();
        break;
      case 'install-app':
        installApp();
        break;
      case 'backup-export':
        exportBackup();
        break;
      case 'backup-import':
        importFileInput.click();
        break;
      case 'clear-all':
        confirmClearAll();
        break;
      default:
        console.warn('未处理的操作', action);
    }
  }

  function bindGlobalEvents() {
    document.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;

      const navButton = target.closest('[data-nav]');
      if (navButton) {
        event.preventDefault();
        navigateTo(navButton.dataset.nav);
        return;
      }

      const actionElement = target.closest('[data-action]');
      if (actionElement) {
        event.preventDefault();
        handleAction(actionElement);
      }
    });

    document.addEventListener('input', (event) => {
      const target = event.target;
      if (target instanceof HTMLInputElement && target.id === 'specimenSearch') {
        specimenQuery = target.value;
        updateSpecimenResults();
      }
    });

    document.addEventListener('change', (event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;

      if (target.id === 'reminderToggle') {
        state.settings.remindersEnabled = target.checked;
        saveState();
        refreshView({ preserveScroll: true });
        if (state.settings.remindersEnabled) window.setTimeout(checkReminders, 300);
      } else if (target.id === 'reminderTime') {
        if (validTime(target.value)) {
          state.settings.reminderTime = target.value;
          saveState();
          refreshView({ preserveScroll: true });
          window.setTimeout(checkReminders, 300);
        }
      }
    });

    window.addEventListener('hashchange', handleHashChange);

    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      deferredInstallPrompt = event;
      if (route.view === 'settings' && !sheet.open && !confirmDialog.open) {
        refreshView({ preserveScroll: true });
      }
    });

    window.addEventListener('appinstalled', () => {
      deferredInstallPrompt = null;
      if (route.view === 'settings' && !sheet.open && !confirmDialog.open) {
        refreshView({ preserveScroll: true });
      }
      showToast('已安装到手机 / 桌面', { iconName: 'install' });
    });

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        refreshIfDayChanged();
        checkReminders();
      }
    });

    sheet.addEventListener('click', (event) => {
      if (event.target === sheet) closeSheet();
    });
    confirmDialog.addEventListener('click', (event) => {
      if (event.target === confirmDialog) closeConfirmOnly();
    });
    sheet.addEventListener('cancel', (event) => {
      event.preventDefault();
      closeSheet();
    });
    confirmDialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      closeConfirmOnly();
    });

    importFileInput.addEventListener('change', () => {
      const file = importFileInput.files?.[0] || null;
      importFileInput.value = '';
      handleImportFile(file);
    });
  }

  /* =========================================================
     BOOT
     ========================================================= */

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    if (!window.isSecureContext) return;
    navigator.serviceWorker.register('./sw.js').catch((error) => {
      console.warn('Service Worker 注册失败，离线能力可能不可用。', error);
    });
  }

  function boot() {
    route = getRouteFromHash();
    if (route.view !== 'specimen') lastTabView = route.view;
    renderRoute();
    bindGlobalEvents();
    registerServiceWorker();
    window.setTimeout(checkReminders, 1400);
    window.setInterval(checkReminders, 30000);
    window.setInterval(refreshIfDayChanged, 30000);
  }

  boot();
})();
