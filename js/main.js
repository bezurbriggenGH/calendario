'use strict';

// ================= Navegación =================

function setView(v) {
  // La Semana siempre se abre arrancando hoy (después se avanza con ← →)
  if (v === 'week' && ui.view !== 'week') ui.cursor = todayKey();
  ui.view = v;
  state.settings.view = v;
  save();
  render();
}

function nav(dir) {
  if (ui.view === 'day') ui.cursor = addDays(ui.cursor, dir);
  else if (ui.view === 'week') ui.cursor = addDays(weekStart(), dir * 7);
  else {
    const d = parseKey(ui.cursor);
    ui.cursor = dateKey(new Date(d.getFullYear(), d.getMonth() + dir, 1));
  }
  render();
}

function goToday() {
  ui.cursor = todayKey();
  render();
}

// ================= Carga rápida =================

const qi = $('#quickInput');

function renderPreview() {
  const box = $('#quickPreview');
  const text = qi.value.trim();
  if (!text) { box.innerHTML = ''; box.classList.remove('on'); return; }
  const d = parseQuick(text);
  const c = [];
  c.push(`<span class="chip strong">${d.title ? esc(d.title) : '<em>falta el título</em>'}</span>`);
  c.push(`<span class="chip">${d.date ? (d.recur ? 'desde ' : '') + dayLabel(d.date) : 'bandeja'}</span>`);
  if (d.kind === 'fixed') c.push(`<span class="chip">${fmtTime(d.start)} fija</span>`);
  else if (d.window) c.push(`<span class="chip">franja ${fmtTime(d.window.from)}–${fmtTime(d.window.to)}</span>`);
  c.push(`<span class="chip">${fmtDur(d.duration)}${d.durationDefault ? ' (por defecto)' : ''}</span>`);
  c.push(`<span class="chip">${PRIO[d.prio].emoji} ${PRIO[d.prio].label.toLowerCase()}</span>`);
  if (d.deadline) c.push(`<span class="chip">límite ${dayLabel(d.deadline)}</span>`);
  if (d.recur) c.push(`<span class="chip">${recurLabel(d.recur)}</span>`);
  c.push('<span class="hint">Enter para crear</span>');
  box.innerHTML = c.join('');
  box.classList.add('on');
}

function createFromDraft(d) {
  const v = {
    title: d.title, notes: '', prio: d.prio, kind: d.kind, duration: d.duration,
    date: d.date, start: d.start, window: d.window, deadline: d.deadline, subtasks: [], attachments: [], recur: d.recur,
  };
  if (v.recur) createSeries(v);
  else saveTask(null, v);
}

qi.addEventListener('input', renderPreview);
qi.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    const d = parseQuick(qi.value);
    if (!d.title) return;
    createFromDraft(d);
    qi.value = '';
    renderPreview();
  } else if (e.key === 'Escape') {
    qi.value = '';
    renderPreview();
    qi.blur();
  }
});
$('#quickMore').addEventListener('click', () => {
  const d = qi.value.trim() ? parseQuick(qi.value) : null;
  qi.value = '';
  renderPreview();
  openEditor(null, { draft: d || undefined });
});

// ================= Clicks =================

$('#prevBtn').innerHTML = ICON.left;
$('#nextBtn').innerHTML = ICON.right;
$('#doneBtn').innerHTML = ICON.done;
$('#settingsBtn').innerHTML = ICON.gear;

$('#viewSeg').addEventListener('click', (e) => {
  const b = e.target.closest('[data-view]');
  if (b) setView(b.dataset.view);
});
$('#prevBtn').onclick = () => nav(-1);
$('#nextBtn').onclick = () => nav(1);
$('#todayBtn').onclick = goToday;
$('#doneBtn').onclick = openDone;
$('#settingsBtn').onclick = openSettings;

document.addEventListener('click', (e) => {
  if (e.target.closest('#modalRoot')) return;
  const chk = e.target.closest('[data-check]');
  if (chk) { completeTask(chk.dataset.check, chk.closest('.card, .mini, .ib')); return; }
  const att = e.target.closest('[data-open-att]');
  if (att) { openAttachment(att.dataset.openTask, att.dataset.openAtt); return; }
  const sch = e.target.closest('[data-schedule]');
  if (sch) { scheduleFromInbox(sch.dataset.schedule); return; }
  const dec = e.target.closest('[data-decide]');
  if (dec) {
    const t = getTask(dec.dataset.tid);
    if (!t) return;
    if (dec.dataset.decide === 'split') openSplit(t);
    else if (dec.dataset.decide === 'resched') openEditor(t, { resched: true });
    else deleteTaskWithUndo(t);
    return;
  }
  const card = e.target.closest('[data-id]');
  if (card) { const t = getTask(card.dataset.id); if (t) openEditor(t); return; }
  const go = e.target.closest('[data-goto]');
  if (go) { ui.cursor = go.dataset.goto; setView('day'); }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && modalOpen()) { closeModal(); return; }
  const tag = document.activeElement && document.activeElement.tagName;
  if (modalOpen() || /INPUT|TEXTAREA|SELECT/.test(tag) || e.ctrlKey || e.altKey || e.metaKey) return;
  const k = e.key.toLowerCase();
  if (k === 'n' || k === '/') { e.preventDefault(); qi.focus(); }
  else if (e.key === 'ArrowLeft') nav(-1);
  else if (e.key === 'ArrowRight') nav(1);
  else if (k === 't') goToday();
  else if (k === 'd') setView('day');
  else if (k === 's') setView('week');
  else if (k === 'm') setView('month');
});

// ================= Ventana =================

// Al cambiar el tamaño se vuelve a dibujar (las tarjetas dependen del alto disponible).
let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { render(); saveBounds(); }, 150);
});

// Pantalla completa: botón o F11
function syncFullBtn() {
  const full = !!document.fullscreenElement;
  $('#fullBtn').innerHTML = full ? ICON.shrink : ICON.expand;
  $('#fullBtn').title = full ? 'Salir de pantalla completa (Esc)' : 'Pantalla completa';
}
$('#fullBtn').onclick = () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen().catch(() => toast('No se pudo pasar a pantalla completa'));
};
document.addEventListener('fullscreenchange', syncFullBtn);
syncFullBtn();

// La ventana principal guarda dónde y de qué tamaño la dejaste, para abrir igual la próxima vez.
const IS_MAIN_WINDOW = HAS_SERVER && new URLSearchParams(location.search).has('ventana');
let lastBounds = '';
const loadedAt = Date.now();
function saveBounds() {
  // Mientras la ventana se está abriendo su tamaño todavía no es el final: no se guarda.
  if (!IS_MAIN_WINDOW || document.fullscreenElement || Date.now() - loadedAt < 5000) return;
  const b = { x: window.screenX, y: window.screenY, w: window.outerWidth, h: window.outerHeight };
  // Minimizada, Windows la manda a -32000: no se guarda
  if (b.w < 360 || b.h < 400 || Math.abs(b.x) > 20000 || Math.abs(b.y) > 20000) return;
  const key = JSON.stringify(b);
  if (key === lastBounds) return;
  lastBounds = key;
  api('/api/window', b).catch(() => { lastBounds = ''; });
}
// Mover la ventana no dispara ningún evento: se revisa cada 3 segundos y al cerrarla.
setInterval(saveBounds, 3000);
window.addEventListener('pagehide', () => {
  if (!IS_MAIN_WINDOW || document.fullscreenElement) return;
  const b = { x: window.screenX, y: window.screenY, w: window.outerWidth, h: window.outerHeight };
  if (b.w < 360 || b.h < 400 || Math.abs(b.x) > 20000 || JSON.stringify(b) === lastBounds) return;
  fetch('/api/window', {
    method: 'POST', keepalive: true,
    headers: { 'Content-Type': 'application/json', 'X-Calendario': '1' },
    body: JSON.stringify(b),
  }).catch(() => {});
});

// ================= Reloj =================

// Cada minuto en punto: reloj, línea de "ahora" y, si cambió el día, se pasan las pendientes.
function tick() {
  if (state.lastRun !== todayKey()) {
    const wasToday = ui.cursor === state.lastRun;
    rollover();
    if (wasToday) ui.cursor = todayKey();
  }
  if (!document.querySelector('.completing') && !drag.active) render();
}
function scheduleTick() {
  setTimeout(() => { tick(); scheduleTick(); }, 60000 - (Date.now() % 60000) + 50);
}

// Si la PC estuvo suspendida, al volver se actualiza enseguida.
document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });

rollover();
render();
scheduleTick();
