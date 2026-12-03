'use strict';

const ui = { view: state.settings.view || 'week', cursor: todayKey() };

function render() {
  renderHeader();
  renderBanner();
  renderView();
}

// ================= Encabezado =================

function renderHeader() {
  const n = new Date();
  $('#clock').textContent = `${pad(n.getHours())}:${pad(n.getMinutes())}`;
  $('#dateLine').textContent = longDate(todayKey());
  let label;
  if (ui.view === 'month') {
    const d = parseKey(ui.cursor);
    label = `${cap(MONTHS[d.getMonth()])} ${d.getFullYear()}`;
  } else if (ui.view === 'week') {
    const ws = weekStart();
    label = `${shortDate(ws)} – ${shortDate(addDays(ws, 6))}`;
  } else {
    label = ui.cursor === todayKey() ? 'Hoy' : cap(dayLabel(ui.cursor));
  }
  $('#viewLabel').textContent = label;
  document.querySelectorAll('#viewSeg button').forEach((b) => b.classList.toggle('on', b.dataset.view === ui.view));
  $('#todayBtn').classList.toggle('dim', (ui.view === 'week' ? weekStart() : ui.cursor) === todayKey() || (ui.view === 'month' && sameMonth(ui.cursor, todayKey())));
}

const sameMonth = (a, b) => a.slice(0, 7) === b.slice(0, 7);

// ================= Aviso: tareas que hay que decidir =================

function renderBanner() {
  const list = state.tasks.filter((t) => !t.done && t.postpones >= 3);
  const b = $('#banner');
  if (!list.length) { b.innerHTML = ''; return; }
  b.innerHTML = `
    <div class="decide">
      <div class="decide-head">
        <span class="decide-title">Hay que decidir</span>
        <span class="hint">pospuestas 3 veces o más</span>
      </div>
      ${list.map((t) => `
        <div class="decide-row">
          <span class="emo">${PRIO[t.prio].emoji}</span>
          <span class="decide-name">${esc(t.title)}</span>
          <span class="hint tab">pospuesta ${t.postpones}×</span>
          <span class="spacer"></span>
          <button class="btn sm" data-decide="split" data-tid="${t.id}">Dividir</button>
          <button class="btn sm" data-decide="resched" data-tid="${t.id}">Reprogramar</button>
          <button class="btn sm danger" data-decide="delete" data-tid="${t.id}">Borrar</button>
        </div>`).join('')}
    </div>`;
}

// ================= Vistas =================

function renderView() {
  const v = $('#view');
  v.className = 'v-' + ui.view;
  if (ui.view === 'week') v.innerHTML = weekHTML();
  else if (ui.view === 'day') v.innerHTML = dayHTML(ui.cursor);
  else v.innerHTML = monthHTML();
  requestAnimationFrame(sizeCards);
}

// Semana: 7 días en columnas que siempre arrancan en el día de hoy; ← → avanzan de a 7 desde hoy.
// El detalle por horas está en "Día".
function weekStart() {
  const today = todayKey();
  return addDays(today, 7 * Math.floor(diffDays(today, ui.cursor) / 7));
}
function weekHTML() {
  const ws = weekStart();
  let cols = '';
  for (let i = 0; i < 7; i++) cols += colHTML(addDays(ws, i));
  return `
    <section class="panel next"><div class="cols">${cols}</div></section>
    ${inboxHTML()}`;
}

function dayHTML(k) {
  return `<section class="panel">${panelHead(k)}${timelineHTML(k)}</section>${inboxHTML()}`;
}

function panelHead(k) {
  const isToday = k === todayKey();
  const n = tasksOn(k).length;
  const title = isToday ? 'Hoy' : cap(dayLabel(k));
  const sub = `${isToday ? '' : longDate(k) + ' · '}${n ? `${n} tarea${n > 1 ? 's' : ''}` : 'sin tareas'}`;
  return `
    <div class="panel-head">
      <div><span class="ph-title">${title}</span><span class="ph-sub">${sub}</span></div>
      ${loadHTML(k)}
    </div>`;
}

function loadHTML(k, compact = false) {
  const l = dayLoad(k);
  const pct = l.avail ? Math.min(100, (l.used / l.avail) * 100) : l.used ? 100 : 0;
  const cls = l.ratio > 1 ? 'over' : l.ratio > 0.85 ? 'warn' : '';
  const title = l.ratio > 1
    ? `Sobrecargado: ${fmtDur(l.used)} de tareas y ${fmtDur(l.avail)} disponibles`
    : `${fmtDur(l.used)} ocupado de ${fmtDur(l.avail)} disponibles`;
  const txt = compact ? (l.used ? fmtDur(l.used) : '') : `${fmtDur(l.used)} de ${fmtDur(l.avail)}`;
  return `<div class="load ${cls} ${compact ? 'compact' : ''}" title="${title}">
      <div class="load-bar"><i style="width:${pct}%"></i></div><span class="load-txt tab">${txt}</span></div>`;
}

// ---------- Línea de tiempo ----------

function layoutLanes(items) {
  const clusters = [];
  let cur = [], curEnd = -1;
  for (const it of items) {
    if (cur.length && it.start >= curEnd) { clusters.push(cur); cur = []; }
    cur.push(it);
    curEnd = Math.max(curEnd, it.end);
  }
  if (cur.length) clusters.push(cur);
  for (const c of clusters) {
    const lanes = [];
    for (const it of c) {
      let i = lanes.findIndex((end) => end <= it.start);
      if (i < 0) { i = lanes.length; lanes.push(0); }
      lanes[i] = it.end;
      it.lane = i;
    }
    c.forEach((it) => { it.lanes = lanes.length; });
  }
}

function timelineHTML(k) {
  const s = state.settings;
  const tasks = tasksOn(k).filter((t) => t.start != null);
  let from = s.dayStart, to = s.dayEnd;
  for (const t of tasks) { from = Math.min(from, t.start); to = Math.max(to, t.start + t.duration); }
  from = Math.floor(from / 60) * 60;
  to = Math.min(1440, Math.ceil(to / 60) * 60);
  const span = to - from;
  const pct = (m) => (((m - from) / span) * 100).toFixed(3);

  let hours = '';
  // En ventanas bajas se rotula cada 2 horas para que los números no se amontonen
  const hourPx = (window.innerHeight * (ui.view === 'day' ? 0.75 : 0.45)) / (span / 60);
  const every = hourPx < 22 ? 2 : 1;
  for (let h = from; h <= to; h += 60) {
    const label = (h / 60) % every === 0 ? `<span>${pad(h / 60)}</span>` : '';
    hours += `<div class="tl-hour" style="top:${pct(h)}%">${label}</div>`;
  }

  // Para ubicar en columnas, las tareas cortas ocupan al menos lo que mide una tarjeta legible
  // (si no, una de 10 minutos quedaría tapada por la siguiente).
  const pxPerMin = window.innerHeight * (ui.view === 'day' ? 0.75 : 0.45) / span;
  const minVis = Math.ceil(26 / pxPerMin);
  const items = tasks.map((t) => ({ t, start: t.start, end: t.start + Math.max(t.duration, minVis), realEnd: t.start + t.duration }));
  layoutLanes(items);
  const today = todayKey(), isToday = k === today, now = nowMin();
  const cards = items.map((it) => `
    <div class="tl-card" style="top:${pct(it.start)}%;height:${(((Math.min(it.end, to) - it.start) / span) * 100).toFixed(3)}%;left:${(it.lane / it.lanes) * 100}%;width:${100 / it.lanes}%">
      ${cardHTML(it.t, { isToday, now })}
    </div>`).join('');

  let past = '', nowLine = '';
  if (isToday && now > from) {
    const p = Math.min(100, +pct(now));
    past = `<div class="tl-past" style="height:${p}%"></div>`;
    if (now <= to) nowLine = `<div class="tl-now" style="top:${p}%"><span class="tab">${fmtTime(now)}</span></div>`;
  } else if (k < today) {
    past = '<div class="tl-past" style="height:100%"></div>';
  }
  // data-*: lo que necesita el arrastre para convertir la altura del mouse en una hora
  return `<div class="tl" data-drop-tl="${k}" data-from="${from}" data-span="${span}">${hours}${past}<div class="tl-items">${cards}</div>${nowLine}</div>`;
}

// Ajusta cuánto muestra cada tarjeta según el alto que le tocó.
function sizeCards() {
  document.querySelectorAll('.tl-card').forEach((el) => {
    const h = el.clientHeight;
    const c = el.firstElementChild;
    if (!c) return;
    c.classList.toggle('size-xs', h < 36);
    c.classList.toggle('size-sm', h >= 36 && h < 66);
    const body = c.querySelector('.card-body');
    c.classList.toggle('overflow', !!body && body.scrollHeight > body.clientHeight + 1);
  });
}

// ---------- Tarjetas ----------

function metaParts(t, { withTime = true } = {}) {
  const p = [];
  const today = todayKey();
  if (withTime && t.start != null) p.push(`<span class="tab">${fmtRange(t.start, t.duration)}</span>`);
  p.push(`<span class="tab">${fmtDur(t.duration)}</span>`);
  if (t.kind === 'fixed') p.push('<span>fija</span>');
  if (t.seriesId) p.push('<span>se repite</span>');
  if (t.outsideWindow) p.push('<span class="m-warn">fuera de franja</span>');
  if (t.postpones) p.push(`<span class="${t.postpones >= 2 ? 'm-warn' : ''} tab">pospuesta ${t.postpones}×</span>`);
  if (t.deadline) {
    if (today > t.deadline) p.push(`<span class="m-danger">venció ${dayLabel(t.deadline)}</span>`);
    else if (t.date && t.date > t.deadline) p.push(`<span class="m-danger">pasa el límite (${dayLabel(t.deadline)})</span>`);
    else p.push(`<span class="${t.deadline === today ? 'm-warn' : ''}">límite ${dayLabel(t.deadline)}</span>`);
  }
  if (t.subtasks.length) {
    const d = t.subtasks.filter((x) => x.done).length;
    p.push(`<span class="tab">${d}/${t.subtasks.length} pasos</span>`);
  }
  return p.join('');
}

function cardHTML(t, { isToday, now }) {
  const end = t.start + t.duration;
  let cls = '', tag = '';
  if (isToday) {
    if (now >= t.start && now < end) {
      cls = ' current';
      tag = `<span class="now-tag">Ahora · quedan ${fmtDur(end - now)}</span>`;
    } else if (now >= end) cls = ' late';
  }
  const notes = t.notes ? `<div class="card-notes">${esc(t.notes)}</div>` : '';
  const steps = t.subtasks.length
    ? `<ul class="card-steps">${t.subtasks.map((x) => `<li class="${x.done ? 'ok' : ''}">${esc(x.text)}</li>`).join('')}</ul>`
    : '';
  const n = t.attachments.length;
  return `
    <div class="card prio-${t.prio}${cls}${n ? ' has-atts' : ''}" data-id="${t.id}" draggable="true" style="--atts:${Math.min(n, 4)}">
      <button class="check" data-check="${t.id}" title="Marcar como hecha">${ICON.check}</button>
      <div class="card-body">
        <div class="card-title"><span class="emo">${PRIO[t.prio].emoji}</span>${esc(t.title)}</div>
        <div class="card-meta">${tag}${metaParts(t)}</div>
        ${n ? `<div class="card-atts">${attsHTML(t, true)}</div>` : ''}
        ${notes}${steps}
      </div>
    </div>`;
}

// Botones de adjuntos: un clic abre la carpeta, el archivo o el link.
function attsHTML(t, withNames, max = 4) {
  return t.attachments.slice(0, max).map((a) => `
    <button class="att" data-open-task="${t.id}" data-open-att="${a.id}" title="Abrir ${esc(a.path)}">
      ${ATT_ICON[a.kind] || ATT_ICON.file}${withNames ? `<span class="att-name">${esc(a.name)}</span>` : ''}
    </button>`).join('');
}

function miniHTML(t) {
  const flags = [];
  if (t.postpones) flags.push(`<span class="${t.postpones >= 2 ? 'm-warn' : ''}">↻${t.postpones}</span>`);
  if (t.deadline && (todayKey() > t.deadline || t.date > t.deadline)) flags.push('<span class="m-danger">límite</span>');
  if (t.kind === 'fixed') flags.push('<span>fija</span>');
  const atts = t.attachments.length ? `<span class="mini-atts">${attsHTML(t, false, 2)}</span>` : '';
  // Hoy: la que está en curso se resalta y las que ya pasaron se atenúan
  let st = '';
  if (t.date === todayKey() && t.start != null) {
    const now = nowMin();
    if (now >= t.start && now < t.start + t.duration) st = ' current';
    else if (now >= t.start + t.duration) st = ' late';
  }
  return `
    <div class="mini prio-${t.prio}${t.attachments.length ? ' has-atts' : ''}${st}" data-id="${t.id}" draggable="true">
      <button class="check" data-check="${t.id}" title="Marcar como hecha">${ICON.check}</button>
      ${atts}
      <span class="mini-time tab">${t.start != null ? fmtTime(t.start) : ''} · ${fmtDur(t.duration)} ${flags.join(' ')}</span>
      <span class="mini-title"><span class="emo">${PRIO[t.prio].emoji}</span>${esc(t.title)}</span>
    </div>`;
}

function colHTML(k) {
  const d = parseKey(k);
  const list = tasksOn(k);
  const wk = d.getDay() === 0 || d.getDay() === 6;
  const today = todayKey();
  const cls = [wk && 'weekend', k === today && 'today', k < today && 'past'].filter(Boolean).join(' ');
  return `
    <div class="col ${cls}" data-drop-day="${k}">
      <div class="col-head" data-goto="${k}" title="Ver el día por horas">
        <div class="col-day">${k === today ? 'hoy' : DAYS_SHORT[d.getDay()]}</div>
        <div class="col-num">${d.getDate()}</div>
        ${loadHTML(k, true)}
      </div>
      <div class="col-list">${list.map(miniHTML).join('')}</div>
    </div>`;
}

// ---------- Bandeja ----------

function inboxHTML() {
  const list = inboxTasks();
  const sub = list.length ? `${list.length} sin fecha` : 'vacía';
  const body = list.length ? `<div class="inbox-list">${list.map(inboxItemHTML).join('')}</div>` : '';
  return `
    <section class="panel inbox ${list.length ? '' : 'empty'}" data-drop-inbox="1">
      <div class="panel-head"><div><span class="ph-title">Bandeja</span><span class="ph-sub">${sub}</span></div></div>
      ${body}
    </section>`;
}

function inboxItemHTML(t) {
  const meta = [];
  if (t.missedFixed) meta.push('<span class="m-warn">turno pasado sin marcar</span>');
  meta.push(`<span class="tab">${fmtDur(t.duration)}</span>`);
  if (t.deadline) meta.push(`<span class="${todayKey() > t.deadline ? 'm-danger' : ''}">límite ${dayLabel(t.deadline)}</span>`);
  return `
    <div class="ib prio-${t.prio}" data-id="${t.id}" draggable="true">
      <button class="check" data-check="${t.id}" title="Marcar como hecha">${ICON.check}</button>
      <div class="ib-main">
        <div class="ib-title"><span class="emo">${PRIO[t.prio].emoji}</span>${esc(t.title)}</div>
        <div class="ib-meta">${meta.join('<span class="dot">·</span>')}</div>
      </div>
      ${t.attachments.length ? `<span class="ib-atts">${attsHTML(t, false, 2)}</span>` : ''}
      <button class="btn sm" data-schedule="${t.id}">Agendar</button>
    </div>`;
}

// ---------- Mes ----------

function monthHTML() {
  const c = parseKey(ui.cursor);
  const first = new Date(c.getFullYear(), c.getMonth(), 1);
  const offset = (first.getDay() + 6) % 7; // semana arranca el lunes
  const start = addDays(dateKey(first), -offset);
  const lastDay = new Date(c.getFullYear(), c.getMonth() + 1, 0).getDate();
  const weeks = Math.ceil((offset + lastDay) / 7);
  const end = addDays(start, weeks * 7 - 1);
  const limit = addDays(todayKey(), 366);
  if (ensureGenerated(end < limit ? end : limit)) save();

  const today = todayKey();
  const head = [1, 2, 3, 4, 5, 6, 0].map((d) => `<div class="m-wd">${DAYS_SHORT[d]}</div>`).join('');
  let cells = '';
  for (let i = 0; i < weeks * 7; i++) {
    const k = addDays(start, i);
    const list = tasksOn(k);
    const max = 9;
    const items = list.slice(0, max).map((t) =>
      `<div class="m-item prio-${t.prio}" data-id="${t.id}" draggable="true" title="${t.start != null ? fmtTime(t.start) + ' · ' : ''}${esc(t.title)}">${PRIO[t.prio].emoji} ${esc(t.title)}</div>`).join('');
    const more = list.length > max ? `<div class="m-more">+${list.length - max} más</div>` : '';
    const l = dayLoad(k);
    const cls = [!sameMonth(k, ui.cursor) && 'out', k === today && 'today', k < today && 'past'].filter(Boolean).join(' ');
    const loadCls = l.ratio > 1 ? 'over' : l.ratio > 0.85 ? 'warn' : '';
    const pct = l.avail ? Math.min(100, (l.used / l.avail) * 100) : l.used ? 100 : 0;
    cells += `
      <div class="m-cell ${cls}" data-goto="${k}" data-drop-day="${k}">
        <div class="m-num tab">${parseKey(k).getDate()}</div>
        <div class="m-items">${items}${more}</div>
        ${list.length ? `<div class="m-load ${loadCls}"><i style="width:${pct}%"></i></div>` : ''}
      </div>`;
  }
  return `<section class="panel month"><div class="mo-head">${head}</div><div class="m-grid" style="--weeks:${weeks}">${cells}</div></section>`;
}
