'use strict';

// ---------- Constantes ----------
const STEP = 15; // granularidad del calendario, en minutos

const PRIO = {
  high: { emoji: '🔥', label: 'Alta', rank: 0 },
  med: { emoji: '⭐', label: 'Media', rank: 1 },
  low: { emoji: '💤', label: 'Baja', rank: 2 },
};
// En las tarjetas el emoji marca solo lo que se sale de lo normal (alta o baja):
// la importancia media es la mayoría y no necesita marca. La barra de color la indica siempre.
const emoHTML = (p) => (p === 'med' ? '' : `<span class="emo">${PRIO[p].emoji}</span>`);

const DAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const DAYS_SHORT = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
  'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

// Franjas predefinidas (minutos desde las 00:00)
const WINDOWS = {
  morning: { from: 480, to: 720, label: 'Mañana' },
  afternoon: { from: 780, to: 1140, label: 'Tarde' },
  night: { from: 1140, to: 1380, label: 'Noche' },
};

// ---------- Fechas (claves 'YYYY-MM-DD' en hora local) ----------
const pad = (n) => String(n).padStart(2, '0');
const dateKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
function parseKey(k) {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d);
}
function addDays(k, n) {
  const d = parseKey(k);
  d.setDate(d.getDate() + n);
  return dateKey(d);
}
const todayKey = () => dateKey(new Date());
function nowMin() {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
}
const diffDays = (a, b) => Math.round((parseKey(b) - parseKey(a)) / 86400000);
const weekday = (k) => parseKey(k).getDay();
const ceilStep = (m) => Math.ceil(m / STEP) * STEP;
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function fmtTime(m) {
  return `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;
}
// Rango horario; si termina pasada la medianoche lo indica con (+1)
function fmtRange(start, dur) {
  const end = start + dur;
  return `${fmtTime(start)}–${fmtTime(end)}${end > 1440 ? ' (+1)' : ''}`;
}
function fmtDur(m) {
  const h = Math.floor(m / 60), r = m % 60;
  if (!h) return `${r}m`;
  return r ? `${h}h ${r}m` : `${h}h`;
}
function parseTime(s) {
  if (!s) return null;
  const [h, m] = s.split(':').map(Number);
  return h * 60 + (m || 0);
}
function dayLabel(k) {
  const d = diffDays(todayKey(), k);
  if (d === 0) return 'hoy';
  if (d === 1) return 'mañana';
  if (d === -1) return 'ayer';
  const dt = parseKey(k);
  const base = `${DAYS_SHORT[dt.getDay()]} ${dt.getDate()}`;
  return Math.abs(d) > 6 ? `${base}/${dt.getMonth() + 1}` : base;
}
function longDate(k) {
  const d = parseKey(k);
  return `${cap(DAYS[d.getDay()])} ${d.getDate()} de ${MONTHS[d.getMonth()]}`;
}
function shortDate(k) {
  const d = parseKey(k);
  return `${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}`;
}

// ---------- Varios ----------
const overlaps = (a1, a2, b1, b2) => a1 < b2 && b1 < a2;
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const $ = (sel, root = document) => root.querySelector(sel);

function recurLabel(r) {
  if (!r) return '';
  if (r.type === 'daily') return 'todos los días';
  if (r.type === 'interval') return `cada ${r.every} días`;
  const days = [...r.days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
  if (days.join() === '1,2,3,4,5') return 'días de semana';
  if (days.length === 7) return 'todos los días';
  return 'cada ' + days.map((d) => DAYS_SHORT[d]).join(', ');
}

const svg = (d, size = 16) =>
  `<svg viewBox="0 0 16 16" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const ICON = {
  check: svg('<path d="M3.5 8.5l3 3 6-7"/>', 12),
  left: svg('<path d="M10 3.5L5.5 8 10 12.5"/>'),
  right: svg('<path d="M6 3.5L10.5 8 6 12.5"/>'),
  done: svg('<circle cx="8" cy="8" r="6"/><path d="M5.5 8.2l1.8 1.8 3.4-4"/>'),
  gear: svg('<circle cx="8" cy="8" r="2"/><path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4"/>'),
  x: svg('<path d="M4 4l8 8M12 4l-8 8"/>', 14),
  expand: svg('<path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10"/>'),
  shrink: svg('<path d="M6 2.5V6H2.5M13.5 6H10V2.5M10 13.5V10h3.5M2.5 10H6v3.5"/>'),
};

const ATT_ICON = {
  folder: svg('<path d="M1.8 4.2c0-.6.5-1.1 1.1-1.1h3l1.4 1.6h5.8c.6 0 1.1.5 1.1 1.1v6.1c0 .6-.5 1.1-1.1 1.1H2.9c-.6 0-1.1-.5-1.1-1.1z"/>', 14),
  file: svg('<path d="M4 1.8h5l3 3v9.4H4z"/><path d="M9 1.8v3h3"/>', 14),
  link: svg('<path d="M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2.2-2.2a2.6 2.6 0 0 0-3.7-3.7l-.8.8"/><path d="M9.2 6.8a2.6 2.6 0 0 0-3.7 0L3.3 9a2.6 2.6 0 0 0 3.7 3.7l.8-.8"/>', 14),
};

// ---------- Servidor local (abrir carpetas, selector de Windows) ----------

const HAS_SERVER = location.protocol === 'http:';

async function api(route, body) {
  const r = await fetch(route, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Calendario': '1' },
    body: JSON.stringify(body || {}),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

// Nombre que se muestra: la última parte de la ruta, o el dominio de un link.
function attName(p, kind) {
  if (kind === 'link') {
    try { const u = new URL(p); return u.hostname.replace(/^www\./, '') + (u.pathname.length > 1 ? u.pathname : ''); } catch { return p; }
  }
  const parts = p.replace(/[\\/]+$/, '').split(/[\\/]/);
  return parts[parts.length - 1] || p;
}

const isLink = (s) => /^https?:\/\/\S+$/i.test(s);
