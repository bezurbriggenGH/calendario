'use strict';

// ================= Búsqueda de huecos =================

// Franja en la que puede ir una tarea flexible. Si la tarea dura más que la franja,
// se estira el final para que al menos entre.
function windowOf(t) {
  const s = state.settings;
  const w = t.window || { from: s.dayStart, to: s.dayEnd };
  return { from: w.from, to: Math.max(w.to, w.from + t.duration) };
}

function busyOn(k, excludeId) {
  return state.tasks
    .filter((t) => !t.done && t.date === k && t.start != null && t.id !== excludeId)
    .map((t) => ({ start: t.start, end: t.start + t.duration }));
}

// Primer horario libre del día k dentro de la franja (hoy: nunca antes de ahora).
function findSlot(k, dur, win, excludeId) {
  const today = todayKey();
  if (k < today) return null;
  let from = win.from;
  if (k === today) from = Math.max(from, nowMin());
  from = ceilStep(from);
  const busy = busyOn(k, excludeId);
  for (let s = from; s + dur <= win.to; s += STEP) {
    if (!busy.some((b) => overlaps(s, s + dur, b.start, b.end))) return s;
  }
  return null;
}

const HORIZON = 90; // días hacia adelante que se buscan

/*
 Ubica una tarea flexible desde el día fromKey en adelante:
 1) primer hueco dentro de su franja ideal;
 2) si eso cae después de la fecha límite, busca cualquier hueco del día antes del límite
    (queda marcada "fuera de franja");
 3) si tampoco hay, la deja en el primer hueco igual y se ve en rojo que pasa el límite.
*/
function placeFlex(t, fromKey) {
  const today = todayKey();
  if (!fromKey || fromKey < today) fromKey = today;
  const win = windowOf(t);
  t.outsideWindow = false;
  let found = null;
  for (let i = 0; i < HORIZON && !found; i++) {
    const k = addDays(fromKey, i);
    const s = findSlot(k, t.duration, win, t.id);
    if (s != null) found = { date: k, start: s };
  }
  if (t.deadline && t.window && (!found || found.date > t.deadline)) {
    const st = state.settings;
    const full = { from: st.dayStart, to: Math.max(st.dayEnd, st.dayStart + t.duration) };
    for (let k = fromKey; k <= t.deadline; k = addDays(k, 1)) {
      const s = findSlot(k, t.duration, full, t.id);
      if (s != null) { found = { date: k, start: s }; t.outsideWindow = true; break; }
    }
  }
  if (!found) found = { date: fromKey, start: ceilStep(win.from) }; // sin lugar: queda encimada
  t.date = found.date;
  t.start = found.start;
  return found;
}

// ¿El horario actual de la tarea sigue siendo válido (en su franja y sin choques)?
function slotValid(t) {
  if (!t.date || t.start == null) return false;
  const w = windowOf(t);
  if (!t.outsideWindow && (t.start < w.from || t.start + t.duration > w.to)) return false;
  return !busyOn(t.date, t.id).some((b) => overlaps(t.start, t.start + t.duration, b.start, b.end));
}

// Una tarea fija desplaza a las flexibles que se le encimen (sin contar como postergación).
function bumpForFixed(f) {
  if (!f.date || f.start == null) return [];
  const moved = state.tasks.filter((t) =>
    !t.done && t.kind === 'flex' && t.id !== f.id && t.date === f.date && t.start != null &&
    overlaps(t.start, t.start + t.duration, f.start, f.start + f.duration));
  moved.forEach((t) => { t.start = null; });
  moved.sort((a, b) => PRIO[a.prio].rank - PRIO[b.prio].rank).forEach((t) => placeFlex(t, f.date));
  return moved;
}

// ================= Tareas que se repiten =================

function occursOn(s, k) {
  if (k < s.startDate || (s.until && k > s.until)) return false;
  const r = s.recur;
  if (r.type === 'daily') return true;
  if (r.type === 'weekly') return r.days.includes(weekday(k));
  if (r.type === 'interval') return diffDays(s.startDate, k) % r.every === 0;
  return false;
}

function instanceFrom(s, k) {
  const t = newTask({
    title: s.title, notes: s.notes, prio: s.prio, kind: s.kind, duration: s.duration,
    window: s.window ? { ...s.window } : null, seriesId: s.id, date: k,
    subtasks: s.subtasks.map((x) => ({ id: uid(), text: x.text, done: false })),
    attachments: (s.attachments || []).map((a) => ({ ...a })),
  });
  if (t.kind === 'fixed') t.start = s.start;
  else t.start = findSlot(k, t.duration, windowOf(t), t.id) ?? ceilStep(windowOf(t).from);
  return t;
}

// Crea las ocurrencias desde la última generada hasta untilKey (nunca en el pasado).
function generateSeries(s, untilKey) {
  const today = todayKey();
  let k = s.genUntil ? addDays(s.genUntil, 1) : s.startDate;
  if (k < today) k = today;
  for (; k <= untilKey; k = addDays(k, 1)) {
    if (!occursOn(s, k)) continue;
    const t = instanceFrom(s, k);
    state.tasks.push(t);
    if (t.kind === 'fixed') bumpForFixed(t);
  }
  if (!s.genUntil || untilKey > s.genUntil) s.genUntil = untilKey;
}

function ensureGenerated(untilKey) {
  let changed = false;
  for (const s of state.series) {
    if (!s.genUntil || s.genUntil < untilKey) { generateSeries(s, untilKey); changed = true; }
  }
  return changed;
}

function seriesOccursBetween(s, a, b) {
  for (let k = a; k <= b; k = addDays(k, 1)) if (occursOn(s, k)) return true;
  return false;
}

// ================= Cambio de día =================

function rollOrder(a, b) {
  const da = a.deadline || '9999', db = b.deadline || '9999';
  if (da !== db) return da < db ? -1 : 1;
  return PRIO[a.prio].rank - PRIO[b.prio].rank || a.date.localeCompare(b.date) || (a.start ?? 0) - (b.start ?? 0);
}

/*
 Se corre al abrir la app y cada vez que cambia el día:
 - flexibles no hechas de días anteriores → al primer hueco libre (desde hoy), +1 postergación;
 - fijas no marcadas (un turno que ya pasó) → a la bandeja, para que decidas;
 - una repetición vencida se descarta si la serie ya tiene otra ocurrencia hasta hoy
   (evita que se acumulen, ej. "tomar agua" de 3 días atrás).
*/
function rollover() {
  const today = todayKey();
  ensureGenerated(addDays(today, 42));
  const missed = state.tasks.filter((t) => !t.done && t.date && t.date < today).sort(rollOrder);
  for (const t of missed) {
    if (t.seriesId) {
      const s = getSeries(t.seriesId);
      if (!s || seriesOccursBetween(s, addDays(t.date, 1), today)) { removeTask(t.id); continue; }
    }
    if (t.kind === 'fixed') {
      t.date = null; t.start = null; t.missedFixed = true;
      continue;
    }
    t.postpones++;
    t.start = null;
    placeFlex(t, today);
  }
  state.lastRun = today;
  pruneDone();
  save();
}

// ================= Carga del día =================

// Minutos de tareas pendientes vs. minutos disponibles (hoy: desde ahora).
function dayLoad(k) {
  const s = state.settings, today = todayKey();
  const list = tasksOn(k);
  let avail = s.dayEnd - s.dayStart;
  let used = list.reduce((a, t) => a + t.duration, 0);
  if (k === today) {
    const n = nowMin();
    avail = Math.max(0, s.dayEnd - Math.max(s.dayStart, n));
    // De la tarea en curso cuenta lo que falta; las atrasadas cuentan completas.
    used = list.reduce((a, t) => {
      if (t.start != null && t.start < n && t.start + t.duration > n) return a + (t.start + t.duration - n);
      return a + t.duration;
    }, 0);
  }
  const ratio = avail ? used / avail : used ? Infinity : 0;
  return { used, avail, ratio };
}
