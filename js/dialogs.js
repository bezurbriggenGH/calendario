'use strict';

// ================= Aviso inferior =================

let toastTimer;
function toast(msg, action) {
  const r = $('#toastRoot');
  clearTimeout(toastTimer);
  r.innerHTML = `<div class="toast"><span>${esc(msg)}</span>${action ? `<button>${esc(action.label)}</button>` : ''}</div>`;
  if (action) r.querySelector('button').onclick = () => { r.innerHTML = ''; action.fn(); };
  toastTimer = setTimeout(() => { r.innerHTML = ''; }, action ? 8000 : 4000);
}

// ================= Ventanas =================

function openModal(html, onMount, cls = '') {
  const root = $('#modalRoot');
  root.innerHTML = `<div class="modal"><div class="modal-card ${cls}">${html}</div></div>`;
  const m = root.firstElementChild;
  m.addEventListener('mousedown', (e) => { if (e.target === m) closeModal(); });
  onMount && onMount(m.querySelector('.modal-card'));
}
function closeModal() {
  $('#modalRoot').innerHTML = '';
}
const modalOpen = () => !!$('#modalRoot').firstElementChild;

// ================= Acciones sobre tareas =================

function completeTask(id, el) {
  const t = getTask(id);
  if (!t || t.done) return;
  if (el) el.classList.add('completing');
  setTimeout(() => {
    t.done = true;
    t.doneAt = Date.now();
    save();
    render();
    toast(`Hecha: ${t.title}`, { label: 'Deshacer', fn: () => restoreTask(t.id) });
  }, el ? 280 : 0);
}

// Vuelve a dejar pendiente una tarea completada. Si su día ya pasó, se reubica.
function restoreTask(id) {
  const t = getTask(id);
  if (!t) return;
  t.done = false;
  t.doneAt = null;
  const today = todayKey();
  if (t.date && t.date < today) {
    if (t.kind === 'fixed') { t.date = null; t.start = null; t.missedFixed = true; }
    else { t.start = null; placeFlex(t, today); }
  }
  save();
  render();
}

function deleteTaskWithUndo(t) {
  const backup = JSON.parse(JSON.stringify(t));
  removeTask(t.id);
  save();
  render();
  toast(`Borrada: ${t.title}`, {
    label: 'Deshacer',
    fn: () => { state.tasks.push(backup); save(); render(); },
  });
}

function deleteSeries(s) {
  const backup = JSON.stringify({ series: s, tasks: state.tasks.filter((t) => t.seriesId === s.id && !t.done) });
  state.series = state.series.filter((x) => x.id !== s.id);
  state.tasks = state.tasks.filter((t) => !(t.seriesId === s.id && !t.done));
  save();
  render();
  toast(`Borrada la serie: ${s.title}`, {
    label: 'Deshacer',
    fn: () => {
      const b = JSON.parse(backup);
      state.series.push(b.series);
      state.tasks.push(...b.tasks);
      save(); render();
    },
  });
}

async function openAttachment(taskId, attId) {
  const t = getTask(taskId);
  const a = t && t.attachments.find((x) => x.id === attId);
  if (!a) return;
  if (a.kind === 'link') {
    if (isLink(a.path)) window.open(a.path, '_blank', 'noopener');
    return;
  }
  if (!HAS_SERVER) { toast('Para abrir carpetas, abrí el calendario con “Abrir calendario.bat”'); return; }
  try {
    const r = await api('/api/open', { path: a.path });
    if (!r.ok) toast(r.error || 'No se pudo abrir');
    else if (r.revealed) toast('Es un programa o acceso directo: te lo muestro en su carpeta');
  } catch {
    toast('El servidor local no responde. Cerrá el calendario y abrilo con “Abrir calendario.bat”.');
  }
}

// ---- Adjuntar arrastrando desde el Explorador o pegando con Ctrl+V ----
// El navegador solo da el nombre de lo que soltás; el servidor busca la ruta real
// entre lo seleccionado en las ventanas del Explorador abiertas y en el Escritorio.

const hasFiles = (dt) => !!dt && [...dt.types].includes('Files');

// Devuelve { found: [{path, kind}], missing: [nombres], error }
async function resolveDropped(names) {
  if (!HAS_SERVER) return { found: [], missing: names, error: 'Abrí el calendario con el acceso directo para poder adjuntar.' };
  try {
    const r = await api('/api/resolve', { names });
    if (!r.ok) return { found: [], missing: names, error: r.error };
    const found = [], missing = [];
    names.forEach((n, i) => {
      const it = r.items[i];
      if (it && it.path && it.kind) found.push(it); else missing.push(n);
    });
    return { found, missing };
  } catch {
    return { found: [], missing: names, error: 'El servidor local no responde.' };
  }
}

async function resolveClipboard() {
  if (!HAS_SERVER) return { found: [], error: 'Abrí el calendario con el acceso directo para poder adjuntar.' };
  try {
    const r = await api('/api/clipboard', {});
    if (!r.ok) return { found: [], error: r.error };
    return { found: r.items.filter((it) => it.path && it.kind) };
  } catch {
    return { found: [], error: 'El servidor local no responde.' };
  }
}

function missingMsg(missing) {
  if (!missing.length) return '';
  const list = missing.slice(0, 3).map((n) => `“${n}”`).join(', ');
  return `No encontré dónde está ${list}. Arrastralo desde una ventana del Explorador o usá el botón Carpeta.`;
}

// Soltar carpetas/archivos sobre una tarjeta del calendario
async function attachToTask(t, names) {
  const { found, missing, error } = await resolveDropped(names);
  const before = t.attachments.map((a) => ({ ...a }));
  let added = 0;
  for (const it of found) {
    if (t.attachments.some((a) => a.path.toLowerCase() === it.path.toLowerCase())) continue;
    t.attachments.push({ id: uid(), kind: it.kind, path: it.path, name: attName(it.path, it.kind) });
    added++;
  }
  if (added) {
    save(); render();
    toast(`${added === 1 ? 'Adjuntado' : `${added} adjuntos agregados`} a “${t.title}”`, {
      label: 'Deshacer', fn: () => { t.attachments = before; save(); render(); },
    });
  } else if (error || missing.length) {
    toast(error || missingMsg(missing));
  } else if (found.length) {
    toast('Ya estaba adjunto.');
  }
}

function scheduleFromInbox(id) {
  const t = getTask(id);
  if (!t) return;
  if (t.kind === 'fixed') { openEditor(t); return; } // una fija necesita que elijas día y hora
  t.missedFixed = false;
  placeFlex(t, todayKey());
  save();
  render();
  toast(`Agendada ${dayLabel(t.date)} ${fmtTime(t.start)}`);
}

// ================= Guardado =================

// v: valores del formulario (o de la carga rápida)
function saveTask(task, v, { resched = false } = {}) {
  const isNew = !task;
  const t = task || newTask();
  const prev = { date: t.date, duration: t.duration, kind: t.kind, window: JSON.stringify(t.window) };
  Object.assign(t, {
    title: v.title, notes: v.notes, prio: v.prio, kind: v.kind, duration: v.duration,
    window: v.kind === 'flex' ? v.window : null, deadline: v.deadline, subtasks: v.subtasks, missedFixed: false,
    attachments: v.attachments || t.attachments || [],
  });
  if (resched) t.postpones = 0;
  if (isNew) state.tasks.push(t);

  let msg = isNew ? 'Tarea creada' : 'Guardado';
  if (!v.date) {
    t.date = null; t.start = null; t.outsideWindow = false;
    msg = 'Guardada en la bandeja';
  } else if (v.kind === 'fixed') {
    t.date = v.date; t.start = v.start; t.outsideWindow = false;
    const moved = bumpForFixed(t);
    msg = `${isNew ? 'Agendada' : 'Guardada'} ${dayLabel(t.date)} ${fmtTime(t.start)}`;
    if (moved.length) msg += ` · moví ${moved.length} flexible${moved.length > 1 ? 's' : ''} que chocaba${moved.length > 1 ? 'n' : ''}`;
  } else {
    const changed = isNew || resched || prev.date !== v.date || prev.duration !== v.duration ||
      prev.kind !== 'flex' || prev.window !== JSON.stringify(t.window);
    t.date = v.date;
    if (changed || !slotValid(t)) {
      const want = v.date < todayKey() ? todayKey() : v.date;
      t.start = null;
      placeFlex(t, want);
      msg = t.date !== want
        ? `${cap(dayLabel(want))} no había lugar → quedó ${dayLabel(t.date)} ${fmtTime(t.start)}`
        : `Agendada ${dayLabel(t.date)} ${fmtTime(t.start)}`;
      if (t.outsideWindow) msg += ' (fuera de su franja, para llegar al límite)';
    }
  }
  save();
  render();
  toast(msg);
}

function seriesFields(v) {
  return {
    title: v.title, notes: v.notes, prio: v.prio, kind: v.kind, duration: v.duration,
    window: v.kind === 'flex' ? v.window : null, start: v.kind === 'fixed' ? v.start : null,
    subtasks: v.subtasks.map((x) => ({ text: x.text })),
    attachments: (v.attachments || []).map((a) => ({ ...a })),
  };
}

function createSeries(v) {
  const s = { id: uid(), ...seriesFields(v), recur: v.recur, startDate: v.date || todayKey(), until: null, genUntil: null };
  state.series.push(s);
  generateSeries(s, addDays(todayKey(), 42));
  save();
  render();
  toast(`Se repite ${recurLabel(s.recur)}`);
}

function updateSeries(s, v, fromDate) {
  const today = todayKey();
  const ruleChanged = JSON.stringify(s.recur) !== JSON.stringify(v.recur);
  Object.assign(s, seriesFields(v));
  if (ruleChanged) {
    // Se rehacen las ocurrencias pendientes desde hoy con la regla nueva
    state.tasks = state.tasks.filter((t) => !(t.seriesId === s.id && !t.done && t.date && t.date >= today));
    s.recur = v.recur;
    const anchor = fromDate && fromDate > today ? fromDate : today;
    if (s.recur.type === 'interval' || anchor > s.startDate) s.startDate = anchor;
    s.genUntil = addDays(today, -1);
    generateSeries(s, addDays(today, 42));
  } else {
    for (const t of state.tasks.filter((x) => x.seriesId === s.id && !x.done && x.date && x.date >= today)) {
      Object.assign(t, {
        title: s.title, notes: s.notes, prio: s.prio, kind: s.kind, duration: s.duration,
        window: s.window ? { ...s.window } : null,
        attachments: s.attachments.map((a) => ({ ...a })),
      });
      t.subtasks = s.subtasks.map((x) => {
        const old = t.subtasks.find((o) => o.text === x.text);
        return { id: old ? old.id : uid(), text: x.text, done: old ? old.done : false };
      });
      if (s.kind === 'fixed') { t.start = s.start; bumpForFixed(t); }
      else if (!slotValid(t)) t.start = findSlot(t.date, t.duration, windowOf(t), t.id) ?? ceilStep(windowOf(t).from);
    }
  }
  save();
  render();
  toast('Serie actualizada');
}

// Una tarea normal pasa a repetirse
function convertToSeries(t, v) {
  removeTask(t.id);
  createSeries(v);
}

// Una ocurrencia deja de repetirse: termina la serie y esta queda como tarea suelta
function stopSeries(t, s, v) {
  s.until = addDays(t.date || todayKey(), -1);
  state.tasks = state.tasks.filter((x) => !(x.seriesId === s.id && !x.done && x.id !== t.id && x.date && x.date >= (t.date || todayKey())));
  t.seriesId = null;
  saveTask(t, v);
}

// ================= Editor =================

const DUR_PRESETS = [15, 30, 45, 60, 90, 120, 180];

function openEditor(task, opts = {}) {
  const isNew = !task;
  const series = task && task.seriesId ? getSeries(task.seriesId) : null;
  const d = opts.draft || {};
  const src = task || newTask({
    title: d.title || '', prio: d.prio || 'med', kind: d.kind || 'flex', duration: d.duration || 30,
    window: d.window || null, deadline: d.deadline || null, start: d.start ?? null,
  });
  const date = isNew ? ('date' in d ? d.date : todayKey()) : src.date;
  const recur = series ? series.recur : d.recur || null;
  let subtasks = src.subtasks.map((x) => ({ ...x }));
  let attachments = (src.attachments || []).map((x) => ({ ...x }));
  const fixedStart = src.start ?? ceilStep(Math.min(nowMin() + 60, state.settings.dayEnd - 60));

  const chip = (v, label, on, extra = '') => `<button type="button" class="chipbtn ${on ? 'on' : ''}" data-v="${v}" ${extra}>${label}</button>`;
  const winKey = src.window
    ? Object.keys(WINDOWS).find((k) => WINDOWS[k].from === src.window.from && WINDOWS[k].to === src.window.to) || 'custom'
    : 'any';

  let infoLine = '';
  if (!isNew && src.date && src.start != null) {
    infoLine = `<div class="hint">Ahora: ${longDate(src.date)}, ${fmtRange(src.start, src.duration)}${src.postpones ? ` · pospuesta ${src.postpones}×` : ''}</div>`;
  }

  const html = `
    <div class="m-head">
      <input id="e-title" class="m-title" placeholder="Título" value="${esc(src.title)}" autocomplete="off" />
      <button class="icon-btn" id="e-close" title="Cerrar (Esc)">${ICON.x}</button>
    </div>
    <div class="m-body">
      ${opts.resched ? '<div class="note">Al guardar, el contador de postergaciones vuelve a cero.</div>' : ''}
      ${infoLine}
      <div class="grid2">
        <div class="field">
          <label class="lbl">Importancia</label>
          <div class="chips" id="e-prio">${['high', 'med', 'low'].map((p) => chip(p, `${PRIO[p].emoji} ${PRIO[p].label}`, src.prio === p)).join('')}</div>
        </div>
        <div class="field">
          <label class="lbl">Tipo</label>
          <div class="chips" id="e-kind">
            ${chip('flex', 'Flexible', src.kind === 'flex', 'title="Se acomoda sola en su franja y se pasa si no la hacés"')}
            ${chip('fixed', 'Horario fijo', src.kind === 'fixed', 'title="Un turno o reunión: no se mueve"')}
          </div>
        </div>
      </div>

      <div class="field">
        <label class="lbl">Cuánto dura</label>
        <div class="row">
          <div class="chips" id="e-durchips">${DUR_PRESETS.map((m) => chip(m, fmtDur(m), src.duration === m)).join('')}</div>
          <input id="e-dur" class="inp num" type="number" min="5" step="5" value="${src.duration}" /><span class="hint">min</span>
        </div>
      </div>

      <div class="grid2">
        <div class="field">
          <label class="lbl" id="e-datelbl">${recur ? 'Desde' : 'Día'}</label>
          <div class="row">
            <input id="e-date" class="inp" type="date" value="${date || todayKey()}" ${date ? '' : 'disabled'} />
            <label class="chk" id="e-nodatewrap"><input type="checkbox" id="e-nodate" ${date ? '' : 'checked'} /> Sin fecha (bandeja)</label>
          </div>
        </div>
        <div class="field only-fixed">
          <label class="lbl">Hora</label>
          <input id="e-time" class="inp" type="time" step="300" value="${fmtTime(fixedStart)}" />
        </div>
        <div class="field only-flex">
          <label class="lbl">Fecha límite <span class="lbl-opt">opcional</span></label>
          <div class="row">
            <input id="e-deadline" class="inp" type="date" value="${src.deadline || ''}" />
            <button type="button" class="btn sm ghost" id="e-deadclear">Quitar</button>
          </div>
        </div>
      </div>

      <div class="field only-flex">
        <label class="lbl">Franja ideal</label>
        <div class="row">
          <div class="chips" id="e-win">
            ${chip('any', 'Cualquier hora', winKey === 'any')}
            ${Object.entries(WINDOWS).map(([k, w]) => chip(k, `${w.label} ${fmtTime(w.from).slice(0, 2)}–${fmtTime(w.to).slice(0, 2)}`, winKey === k)).join('')}
          </div>
          <input id="e-wfrom" class="inp" type="time" step="900" value="${src.window ? fmtTime(src.window.from) : ''}" />
          <span class="hint">a</span>
          <input id="e-wto" class="inp" type="time" step="900" value="${src.window ? fmtTime(src.window.to) : ''}" />
        </div>
      </div>

      <div class="field">
        <label class="lbl">Repetir</label>
        <div class="row">
          <select id="e-recur" class="inp">
            <option value="">No se repite</option>
            <option value="daily" ${recur?.type === 'daily' ? 'selected' : ''}>Todos los días</option>
            <option value="weekly" ${recur?.type === 'weekly' ? 'selected' : ''}>Ciertos días de la semana</option>
            <option value="interval" ${recur?.type === 'interval' ? 'selected' : ''}>Cada tantos días</option>
          </select>
          <div class="chips" id="e-days">${[1, 2, 3, 4, 5, 6, 0].map((wd) => chip(wd, DAYS_SHORT[wd], recur?.type === 'weekly' ? recur.days.includes(wd) : wd === weekday(date || todayKey()))).join('')}</div>
          <span id="e-everywrap" class="row tight"><span class="hint">cada</span><input id="e-every" class="inp num" type="number" min="2" value="${recur?.every || 2}" /><span class="hint">días</span></span>
        </div>
      </div>

      <div class="field">
        <label class="lbl">Qué hay que hacer</label>
        <textarea id="e-notes" class="inp" rows="4">${esc(src.notes)}</textarea>
      </div>

      <div class="field">
        <label class="lbl">Adjuntos</label>
        <ul class="atts-list" id="e-atts"></ul>
        <div class="row">
          <button type="button" class="btn sm" id="e-addfolder">${ATT_ICON.folder} Carpeta</button>
          <button type="button" class="btn sm" id="e-addfile">${ATT_ICON.file} Archivo</button>
          <input id="e-attpaste" class="inp grow" placeholder="Pegar ruta o link" autocomplete="off" spellcheck="false" />
        </div>
        <span class="error" id="e-atterr"></span>
      </div>

      <div class="field">
        <label class="lbl">Pasos</label>
        <ul class="steps" id="e-steps"></ul>
        <input id="e-stepnew" class="inp wide" placeholder="Agregar paso" autocomplete="off" />
      </div>
    </div>
    <div class="m-foot" id="e-foot">
      ${isNew ? '' : '<button class="btn danger" id="e-del">Borrar</button>'}
      <span class="error" id="e-err"></span>
      <span class="spacer"></span>
      <button class="btn" id="e-cancel">Cancelar</button>
      <button class="btn primary" id="e-save">${isNew ? 'Crear' : 'Guardar'}</button>
    </div>`;

  openModal(html, (card) => {
    const q = (s) => card.querySelector(s);
    const qa = (s) => [...card.querySelectorAll(s)];
    const single = (box, onPick) => box.addEventListener('click', (e) => {
      const b = e.target.closest('.chipbtn');
      if (!b) return;
      box.querySelectorAll('.chipbtn').forEach((x) => x.classList.toggle('on', x === b));
      onPick && onPick(b.dataset.v);
    });

    single(q('#e-prio'));
    single(q('#e-kind'), () => sync());
    single(q('#e-durchips'), (v) => { q('#e-dur').value = v; });
    q('#e-dur').addEventListener('input', () => {
      qa('#e-durchips .chipbtn').forEach((b) => b.classList.toggle('on', +b.dataset.v === +q('#e-dur').value));
    });
    single(q('#e-win'), (v) => {
      if (v === 'any') { q('#e-wfrom').value = ''; q('#e-wto').value = ''; }
      else { q('#e-wfrom').value = fmtTime(WINDOWS[v].from); q('#e-wto').value = fmtTime(WINDOWS[v].to); }
    });
    ['#e-wfrom', '#e-wto'].forEach((s) => q(s).addEventListener('input', () => {
      const f = parseTime(q('#e-wfrom').value), t = parseTime(q('#e-wto').value);
      const k = f == null && t == null ? 'any' : Object.keys(WINDOWS).find((w) => WINDOWS[w].from === f && WINDOWS[w].to === t) || '';
      qa('#e-win .chipbtn').forEach((b) => b.classList.toggle('on', b.dataset.v === k));
    }));
    q('#e-nodate').addEventListener('change', () => { q('#e-date').disabled = q('#e-nodate').checked; });
    q('#e-deadclear').addEventListener('click', () => { q('#e-deadline').value = ''; });
    q('#e-days').addEventListener('click', (e) => {
      const b = e.target.closest('.chipbtn');
      if (b) b.classList.toggle('on');
    });
    q('#e-recur').addEventListener('change', () => sync());

    function sync() {
      const kind = q('#e-kind .on').dataset.v;
      qa('.only-fixed').forEach((el) => { el.style.display = kind === 'fixed' ? '' : 'none'; });
      qa('.only-flex').forEach((el) => { el.style.display = kind === 'flex' ? '' : 'none'; });
      const r = q('#e-recur').value;
      q('#e-days').style.display = r === 'weekly' ? '' : 'none';
      q('#e-everywrap').style.display = r === 'interval' ? '' : 'none';
      q('#e-nodatewrap').style.display = r ? 'none' : '';
      if (r && q('#e-nodate').checked) { q('#e-nodate').checked = false; q('#e-date').disabled = false; }
      q('#e-datelbl').textContent = r ? 'Desde' : 'Día';
    }
    sync();

    // Pasos (subtareas)
    function drawSteps() {
      q('#e-steps').innerHTML = subtasks.map((s, i) => `
        <li>
          <input type="checkbox" data-i="${i}" ${s.done ? 'checked' : ''} />
          <input class="step-text" data-i="${i}" value="${esc(s.text)}" />
          <button type="button" class="icon-btn sm" data-rm="${i}" title="Quitar">${ICON.x}</button>
        </li>`).join('');
    }
    drawSteps();
    q('#e-steps').addEventListener('change', (e) => {
      if (e.target.type === 'checkbox') subtasks[+e.target.dataset.i].done = e.target.checked;
    });
    q('#e-steps').addEventListener('input', (e) => {
      if (e.target.classList.contains('step-text')) subtasks[+e.target.dataset.i].text = e.target.value;
    });
    q('#e-steps').addEventListener('click', (e) => {
      const b = e.target.closest('[data-rm]');
      if (b) { subtasks.splice(+b.dataset.rm, 1); drawSteps(); }
    });
    q('#e-stepnew').addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const v = e.target.value.trim();
      if (!v) return;
      subtasks.push({ id: uid(), text: v, done: false });
      e.target.value = '';
      drawSteps();
    });

    // Adjuntos
    const attErr = (m) => { q('#e-atterr').textContent = m || ''; };
    function drawAtts(missing = {}) {
      q('#e-atts').innerHTML = attachments.map((a, i) => `
        <li class="${missing[a.path] ? 'missing' : ''}">
          <span class="att-ico">${ATT_ICON[a.kind] || ATT_ICON.file}</span>
          <input class="att-label" data-i="${i}" value="${esc(a.name)}" title="Nombre que se ve en la tarjeta" />
          <span class="att-path" title="${esc(a.path)}">${missing[a.path] ? 'no se encuentra · ' : ''}${esc(a.path)}</span>
          <button type="button" class="btn sm ghost" data-openi="${i}">Abrir</button>
          <button type="button" class="icon-btn sm" data-rmatt="${i}" title="Quitar">${ICON.x}</button>
        </li>`).join('');
    }
    async function checkAtts() {
      const paths = attachments.filter((a) => a.kind !== 'link').map((a) => a.path);
      if (!paths.length || !HAS_SERVER) return;
      try {
        const r = await api('/api/check', { paths });
        const missing = {};
        for (const p of paths) if (!r.result[p]) missing[p] = true;
        if (Object.keys(missing).length) drawAtts(missing);
      } catch { /* sin servidor: no se puede verificar */ }
    }
    function addAtt(path, kind) {
      if (attachments.some((a) => a.path.toLowerCase() === path.toLowerCase())) { attErr('Ya está adjunto.'); return; }
      attachments.push({ id: uid(), kind, path, name: attName(path, kind) });
      attErr('');
      drawAtts();
    }
    async function pick(kind) {
      if (!HAS_SERVER) { attErr('Abrí el calendario con “Abrir calendario.bat” para poder elegir carpetas.'); return; }
      attErr('');
      try {
        const r = await api('/api/pick', { kind });
        if (!r.ok) attErr(r.error);
        else if (r.path) addAtt(r.path, r.kind || kind);
      } catch {
        attErr('El servidor local no responde.');
      }
    }
    drawAtts();
    checkAtts();
    q('#e-addfolder').addEventListener('click', () => pick('folder'));
    q('#e-addfile').addEventListener('click', () => pick('file'));
    q('#e-attpaste').addEventListener('keydown', async (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      // "Copiar como ruta" del Explorador la copia entre comillas
      const v = e.target.value.trim().replace(/^"(.*)"$/, '$1');
      if (!v) return;
      if (isLink(v)) { addAtt(v, 'link'); e.target.value = ''; return; }
      if (!/^[a-zA-Z]:[\\/]/.test(v)) { attErr('Pegá una ruta completa (ej. C:\\Users\\…\\Matemática) o un link que empiece con http.'); return; }
      if (!HAS_SERVER) { attErr('Abrí el calendario con “Abrir calendario.bat” para adjuntar rutas.'); return; }
      try {
        const r = await api('/api/check', { paths: [v] });
        const kind = r.result[v];
        if (!kind) { attErr('No encuentro esa carpeta o archivo.'); return; }
        addAtt(v, kind);
        e.target.value = '';
      } catch {
        attErr('El servidor local no responde.');
      }
    });
    // Soltar carpetas/archivos del Explorador en cualquier parte del editor
    let dragDepth = 0;
    const setOver = (on) => card.classList.toggle('file-over', on);
    card.addEventListener('dragenter', (e) => { if (hasFiles(e.dataTransfer)) { dragDepth++; setOver(true); } });
    card.addEventListener('dragleave', (e) => { if (hasFiles(e.dataTransfer) && --dragDepth <= 0) { dragDepth = 0; setOver(false); } });
    card.addEventListener('dragover', (e) => {
      if (!hasFiles(e.dataTransfer)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    });
    card.addEventListener('drop', async (e) => {
      if (!hasFiles(e.dataTransfer)) return;
      e.preventDefault();
      dragDepth = 0; setOver(false);
      const names = [...e.dataTransfer.files].map((f) => f.name);
      if (!names.length) return;
      attErr('Buscando…');
      const { found, missing, error } = await resolveDropped(names);
      attErr('');
      found.forEach((it) => addAtt(it.path, it.kind));
      if (error || missing.length) attErr(error || missingMsg(missing));
    });
    // Ctrl+V de carpetas/archivos copiados en el Explorador
    card.addEventListener('paste', async (e) => {
      const dt = e.clipboardData;
      if (!hasFiles(dt) || dt.getData('text/plain')) return;
      e.preventDefault();
      attErr('Buscando…');
      const { found, error } = await resolveClipboard();
      attErr('');
      found.forEach((it) => addAtt(it.path, it.kind));
      if (error) attErr(error);
      else if (!found.length) attErr('Solo se pueden pegar carpetas o archivos copiados del Explorador.');
    });

    q('#e-atts').addEventListener('input', (e) => {
      if (e.target.classList.contains('att-label')) attachments[+e.target.dataset.i].name = e.target.value;
    });
    q('#e-atts').addEventListener('click', (e) => {
      const rm = e.target.closest('[data-rmatt]');
      if (rm) { attachments.splice(+rm.dataset.rmatt, 1); drawAtts(); return; }
      const op = e.target.closest('[data-openi]');
      if (op) {
        const a = attachments[+op.dataset.openi];
        if (a.kind === 'link') window.open(a.path, '_blank', 'noopener');
        else if (HAS_SERVER) api('/api/open', { path: a.path }).then((r) => { if (!r.ok) attErr(r.error); }).catch(() => attErr('El servidor local no responde.'));
      }
    });

    function read() {
      const kind = q('#e-kind .on').dataset.v;
      const noDate = q('#e-nodate').checked && !q('#e-recur').value;
      const wf = parseTime(q('#e-wfrom').value), wt = parseTime(q('#e-wto').value);
      const r = q('#e-recur').value;
      let rec = null;
      if (r === 'daily') rec = { type: 'daily' };
      else if (r === 'weekly') rec = { type: 'weekly', days: qa('#e-days .on').map((b) => +b.dataset.v).sort() };
      else if (r === 'interval') rec = { type: 'interval', every: Math.max(2, Math.round(+q('#e-every').value || 2)) };
      return {
        title: q('#e-title').value.trim(),
        notes: q('#e-notes').value.trim(),
        prio: q('#e-prio .on').dataset.v,
        kind,
        duration: Math.max(5, Math.round(+q('#e-dur').value || 30)),
        date: noDate ? null : q('#e-date').value || todayKey(),
        start: kind === 'fixed' ? parseTime(q('#e-time').value) : null,
        window: kind === 'flex' && (wf != null || wt != null)
          ? { from: wf ?? state.settings.dayStart, to: wt ?? state.settings.dayEnd } : null,
        deadline: kind === 'flex' ? q('#e-deadline').value || null : null,
        subtasks: subtasks.filter((s) => s.text.trim()).map((s) => ({ ...s, text: s.text.trim() })),
        attachments: attachments.map((a) => ({ ...a, name: a.name.trim() || attName(a.path, a.kind) })),
        recur: rec,
      };
    }

    function validate(v) {
      if (!v.title) return 'Falta el título.';
      if (v.kind === 'fixed' && v.date && v.start == null) return 'Poné la hora.';
      if (v.window && v.window.to <= v.window.from) return 'La franja termina antes de empezar.';
      if (v.recur && v.recur.type === 'weekly' && !v.recur.days.length) return 'Elegí al menos un día.';
      if (v.deadline && v.date && v.deadline < v.date) return 'La fecha límite es anterior al día elegido.';
      return '';
    }

    const err = (m) => { q('#e-err').textContent = m; };

    // Pregunta "solo esta / toda la serie" en el pie del editor
    function askScope(text, onlyThis, all) {
      q('#e-foot').innerHTML = `
        <span class="hint">${text}</span><span class="spacer"></span>
        <button class="btn" id="sc-back">Volver</button>
        ${onlyThis ? '<button class="btn" id="sc-one">Solo esta</button>' : ''}
        <button class="btn primary" id="sc-all">Toda la serie</button>`;
      q('#sc-back').onclick = () => openEditor(task, opts);
      if (onlyThis) q('#sc-one').onclick = () => { closeModal(); onlyThis(); };
      q('#sc-all').onclick = () => { closeModal(); all(); };
    }

    q('#e-save').addEventListener('click', () => {
      const v = read();
      const m = validate(v);
      if (m) { err(m); return; }
      if (isNew) {
        closeModal();
        v.recur ? createSeries(v) : saveTask(null, v);
      } else if (series) {
        if (!v.recur) { closeModal(); stopSeries(task, series, v); return; }
        const ruleChanged = JSON.stringify(series.recur) !== JSON.stringify(v.recur);
        if (ruleChanged) { closeModal(); updateSeries(series, v, task.date); return; }
        askScope('¿Aplicar los cambios a…?', () => saveTask(task, v, opts), () => updateSeries(series, v, task.date));
      } else if (v.recur) {
        closeModal();
        convertToSeries(task, v);
      } else {
        closeModal();
        saveTask(task, v, opts);
      }
    });
    q('#e-cancel').addEventListener('click', closeModal);
    q('#e-close').addEventListener('click', closeModal);
    if (!isNew) {
      q('#e-del').addEventListener('click', () => {
        if (series) askScope('¿Borrar…?', () => deleteTaskWithUndo(task), () => deleteSeries(series));
        else { closeModal(); deleteTaskWithUndo(task); }
      });
    }
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) q('#e-save')?.click();
    });
    if (opts.resched) q('#e-date').focus();
    else if (isNew && !src.title) q('#e-title').focus();
  }, 'editor');
}

// ================= Dividir =================

function openSplit(t) {
  let parts = t.subtasks.filter((s) => !s.done).map((s) => s.text);
  if (parts.length < 2) parts = [`${t.title} (parte 1)`, `${t.title} (parte 2)`];
  const each = Math.max(15, ceilStep(t.duration / parts.length));
  const row = (title, dur) => `
    <div class="split-row">
      <input class="inp sp-title" value="${esc(title)}" />
      <input class="inp num sp-dur" type="number" min="5" step="5" value="${dur}" /><span class="hint">min</span>
      <button type="button" class="icon-btn sm sp-rm" title="Quitar">${ICON.x}</button>
    </div>`;
  openModal(`
    <div class="m-head"><div class="m-title static">Dividir “${esc(t.title)}”</div>
      <button class="icon-btn" id="s-close">${ICON.x}</button></div>
    <div class="m-body">
      <div id="s-rows">${parts.map((p) => row(p, each)).join('')}</div>
      <button class="btn sm ghost" id="s-add">+ Agregar parte</button>
    </div>
    <div class="m-foot"><span class="error" id="s-err"></span><span class="spacer"></span>
      <button class="btn" id="s-cancel">Cancelar</button><button class="btn primary" id="s-ok">Dividir</button></div>`,
  (card) => {
    const q = (s) => card.querySelector(s);
    q('#s-close').onclick = q('#s-cancel').onclick = closeModal;
    q('#s-add').onclick = () => q('#s-rows').insertAdjacentHTML('beforeend', row('', each));
    q('#s-rows').addEventListener('click', (e) => { if (e.target.closest('.sp-rm')) e.target.closest('.split-row').remove(); });
    q('#s-ok').onclick = () => {
      const rows = [...card.querySelectorAll('.split-row')]
        .map((r) => ({ title: r.querySelector('.sp-title').value.trim(), duration: Math.max(5, +r.querySelector('.sp-dur').value || 30) }))
        .filter((r) => r.title);
      if (rows.length < 1) { q('#s-err').textContent = 'Poné al menos una parte.'; return; }
      removeTask(t.id);
      for (const r of rows) {
        const n = newTask({
          title: r.title, duration: r.duration, prio: t.prio, kind: 'flex', window: t.window, deadline: t.deadline,
          attachments: t.attachments.map((a) => ({ ...a })),
        });
        state.tasks.push(n);
        placeFlex(n, todayKey());
      }
      closeModal();
      save();
      render();
      toast(`Dividida en ${rows.length} tarea${rows.length > 1 ? 's' : ''}`);
    };
  });
}

// ================= Completadas =================

function openDone() {
  const list = state.tasks.filter((t) => t.done).sort((a, b) => b.doneAt - a.doneAt);
  const groups = [];
  for (const t of list) {
    const k = dateKey(new Date(t.doneAt));
    let g = groups.find((x) => x.k === k);
    if (!g) groups.push((g = { k, items: [] }));
    g.items.push(t);
  }
  const body = groups.length
    ? groups.map((g) => `
        <div class="done-group">
          <div class="lbl">${cap(dayLabel(g.k))} · ${g.items.length}</div>
          ${g.items.map((t) => `
            <div class="done-row">
              <span class="emo">${PRIO[t.prio].emoji}</span>
              <span class="done-title">${esc(t.title)}</span>
              <span class="hint tab">${fmtTime(new Date(t.doneAt).getHours() * 60 + new Date(t.doneAt).getMinutes())}</span>
              <button class="btn sm" data-restore="${t.id}">Restaurar</button>
            </div>`).join('')}
        </div>`).join('')
    : '<div class="hint">Sin tareas completadas.</div>';
  openModal(`
    <div class="m-head"><div class="m-title static">Completadas</div><button class="icon-btn" id="d-close">${ICON.x}</button></div>
    <div class="m-body">${body}</div>`,
  (card) => {
    card.querySelector('#d-close').onclick = closeModal;
    card.addEventListener('click', (e) => {
      const b = e.target.closest('[data-restore]');
      if (!b) return;
      restoreTask(b.dataset.restore);
      b.closest('.done-row').remove();
      toast('Restaurada');
    });
  });
}

// ================= Ajustes y ayuda =================

function openSettings() {
  const s = state.settings;
  openModal(`
    <div class="m-head"><div class="m-title static">Ajustes</div><button class="icon-btn" id="o-close">${ICON.x}</button></div>
    <div class="m-body">
      <div class="field">
        <label class="lbl">Tu día</label>
        <div class="row">
          <span class="hint">de</span><input id="o-start" class="inp" type="time" step="900" value="${fmtTime(s.dayStart)}" />
          <span class="hint">a</span><input id="o-end" class="inp" type="time" step="900" value="${fmtTime(s.dayEnd)}" />
          <button class="btn sm" id="o-save">Guardar</button>
        </div>
        <div class="hint">Las tareas flexibles sin franja se ubican dentro de este horario, y es lo que cuenta como “disponible” en la barra de carga.</div>
      </div>

      <div class="field">
        <label class="lbl">Respaldo</label>
        <div class="row">
          <button class="btn sm" id="o-export">Exportar copia (.json)</button>
          <button class="btn sm" id="o-import">Importar copia</button>
          <input type="file" id="o-file" accept="application/json,.json" hidden />
        </div>
        <div class="hint">Tus tareas viven en este navegador. Exportá una copia de vez en cuando.</div>
      </div>

      <div class="field">
        <label class="lbl">Carga rápida</label>
        <table class="help">
          <tr><td><code>mañana</code> <code>viernes</code> <code>15/12</code></td><td>día (sin día = hoy)</td></tr>
          <tr><td><code>sin fecha</code></td><td>a la bandeja</td></tr>
          <tr><td><code>18-21</code> <code>de 9 a 12</code> <code>a la tarde</code></td><td>franja ideal (flexible)</td></tr>
          <tr><td><code>a las 10</code> <code>10:30</code></td><td>horario fijo</td></tr>
          <tr><td><code>1h</code> <code>45m</code> <code>1h30</code></td><td>duración (sin nada = 30m)</td></tr>
          <tr><td><code>!</code> &nbsp;<code>~</code></td><td>🔥 alta · 💤 baja (sin nada = ⭐ media)</td></tr>
          <tr><td><code>hasta viernes</code></td><td>fecha límite</td></tr>
          <tr><td><code>cada lunes</code> <code>todos los días</code> <code>cada 3 días</code> <code>días de semana</code></td><td>se repite</td></tr>
        </table>
      </div>

      <div class="field">
        <label class="lbl">Teclas</label>
        <div class="hint"><code>N</code> nueva tarea · <code>←</code> <code>→</code> moverse · <code>T</code> hoy · <code>D</code> <code>S</code> <code>M</code> día/semana/mes · <code>Ctrl+Enter</code> guardar · <code>Esc</code> cerrar</div>
      </div>
    </div>`,
  (card) => {
    const q = (x) => card.querySelector(x);
    q('#o-close').onclick = closeModal;
    q('#o-save').onclick = () => {
      const a = parseTime(q('#o-start').value), b = parseTime(q('#o-end').value);
      if (a == null || b == null || b - a < 60) { toast('El día tiene que durar al menos 1 hora'); return; }
      s.dayStart = a; s.dayEnd = b;
      save(); render(); toast('Horario guardado');
    };
    q('#o-export').onclick = () => {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `calendario-${todayKey()}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
    q('#o-import').onclick = () => q('#o-file').click();
    q('#o-file').onchange = async () => {
      const f = q('#o-file').files[0];
      if (!f) return;
      try {
        const data = JSON.parse(await f.text());
        if (!data || !Array.isArray(data.tasks) || !Array.isArray(data.series)) throw new Error('no es una copia del calendario');
        if (!confirm('Esto reemplaza todas tus tareas actuales por las de la copia. ¿Seguir?')) return;
        state = { ...freshState(), ...data, settings: { ...DEFAULT_SETTINGS, ...data.settings } };
        rollover();
        closeModal(); render(); toast('Copia importada');
      } catch (e) {
        toast('No se pudo importar: ' + e.message);
      }
    };
  });
}
