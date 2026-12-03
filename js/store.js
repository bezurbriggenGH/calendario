'use strict';

// Todo se guarda en el navegador (localStorage). Exportar/Importar en Ajustes sirve de respaldo.
const STORAGE_KEY = 'calendario.v1';
const DEFAULT_SETTINGS = { dayStart: 420, dayEnd: 1380, view: 'week' };

function freshState() {
  return { version: 1, tasks: [], series: [], settings: { ...DEFAULT_SETTINGS }, lastRun: null };
}

// Completa campos que agregaron versiones nuevas (ej. adjuntos) en datos viejos o importados.
function normalizeState(s) {
  const st = { ...freshState(), ...s, settings: { ...DEFAULT_SETTINGS, ...s.settings } };
  st.series = Array.isArray(st.series) ? st.series : [];
  for (const x of [...st.tasks, ...st.series]) {
    if (!Array.isArray(x.attachments)) x.attachments = [];
    if (!Array.isArray(x.subtasks)) x.subtasks = [];
  }
  return st;
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const s = JSON.parse(raw);
      if (s && Array.isArray(s.tasks)) {
        return normalizeState(s);
      }
    }
  } catch (e) {
    console.error('No se pudo leer lo guardado', e);
  }
  return freshState();
}

let state = loadState();

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (e) {
    toast('No se pudo guardar: ' + e.message);
  }
}

/*
 Tarea:
  kind      'flex' (se reubica sola dentro de su franja) | 'fixed' (horario exacto)
  date      'YYYY-MM-DD' o null (bandeja)
  start     minutos desde 00:00, o null
  window    {from,to} franja ideal (solo flex); null = cualquier hora del día
  deadline  fecha límite opcional
  postpones cuántas veces se pasó sola al día siguiente
  seriesId  si viene de una tarea que se repite
*/
function newTask(p = {}) {
  return {
    id: uid(), title: '', notes: '', prio: 'med', kind: 'flex', duration: 30,
    date: null, start: null, window: null, deadline: null, subtasks: [],
    attachments: [], postpones: 0, seriesId: null, done: false, doneAt: null, createdAt: Date.now(),
    missedFixed: false, outsideWindow: false,
    ...p,
  };
}

const getTask = (id) => state.tasks.find((t) => t.id === id);
const getSeries = (id) => state.series.find((s) => s.id === id);

function byStart(a, b) {
  return (a.start ?? 9999) - (b.start ?? 9999) || PRIO[a.prio].rank - PRIO[b.prio].rank;
}
function tasksOn(k) {
  return state.tasks.filter((t) => !t.done && t.date === k).sort(byStart);
}
function inboxTasks() {
  return state.tasks
    .filter((t) => !t.done && !t.date)
    .sort((a, b) => PRIO[a.prio].rank - PRIO[b.prio].rank || a.createdAt - b.createdAt);
}
function removeTask(id) {
  state.tasks = state.tasks.filter((t) => t.id !== id);
}
// Las completadas se guardan 60 días (para poder restaurarlas) y después se borran.
function pruneDone() {
  const cutoff = Date.now() - 60 * 86400000;
  state.tasks = state.tasks.filter((t) => !t.done || t.doneAt > cutoff);
}
