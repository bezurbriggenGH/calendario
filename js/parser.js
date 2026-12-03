'use strict';

/*
 Carga rápida en una línea. Ejemplos:
   gimnasio mañana 18-21 1h !
   turno dentista jueves a las 10:30 45m
   informe hasta viernes 2h a la tarde
   regar plantas cada 3 días 15m
   ordenar placard sin fecha
*/

const B1 = '(?<![\\p{L}\\d])';
const B2 = '(?![\\p{L}\\d])';
const WD_ALT = 'lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bados?|domingos?';
const DATE_CORE = `hoy|pasado\\s+ma[ñn]ana|ma[ñn]ana|${WD_ALT}|\\d{1,2}\\/\\d{1,2}(?:\\/\\d{2,4})?`;
const HOUR = '(\\d{1,2})(?::(\\d{2}))?(?:\\s*h(?:s|rs)?)?';
const rx = (src) => new RegExp(src, 'iu');

function wdOf(w) {
  w = w.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const map = [['domingo', 0], ['lunes', 1], ['martes', 2], ['miercoles', 3], ['jueves', 4], ['viernes', 5], ['sabado', 6]];
  for (const [n, i] of map) if (w.startsWith(n)) return i;
  return null;
}

function resolveDate(expr) {
  const e = expr.toLowerCase().replace(/\s+/g, ' ').trim();
  const today = todayKey();
  if (e === 'hoy') return today;
  if (/^pasado/.test(e)) return addDays(today, 2);
  if (/^ma[ñn]ana$/.test(e)) return addDays(today, 1);
  const m = e.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/);
  if (m) {
    const d = +m[1], mo = +m[2];
    let y = m[3] ? +m[3] : new Date().getFullYear();
    if (y < 100) y += 2000;
    const dt = new Date(y, mo - 1, d);
    if (dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
    let k = dateKey(dt);
    if (!m[3] && k < today) k = dateKey(new Date(y + 1, mo - 1, d));
    return k;
  }
  const wd = wdOf(e);
  if (wd != null) {
    let diff = (wd - weekday(today) + 7) % 7;
    if (diff === 0) diff = 7; // "lunes" dicho un lunes = el que viene
    return addDays(today, diff);
  }
  return null;
}

function parseQuick(input) {
  let s = ` ${input} `;
  const out = {
    title: '', notes: '', prio: 'med', kind: 'flex', duration: 30, durationDefault: true,
    date: undefined, start: null, window: null, deadline: null, subtasks: [], recur: null, inbox: false,
  };
  // Saca del texto lo que reconoce; si fn devuelve false, lo deja.
  const take = (re, fn) => {
    s = s.replace(re, (...m) => (fn(...m) === false ? m[0] : ' '));
  };

  take(rx(`${B1}(?:sin\\s+fecha|alg[uú]n\\s+d[ií]a|a\\s+la\\s+bandeja)${B2}`), () => { out.inbox = true; });

  // Repetición
  take(rx(`${B1}(?:todos\\s+los\\s+d[ií]as|cada\\s+d[ií]a|a\\s+diario|diariamente)${B2}`), () => {
    out.recur = { type: 'daily' };
  });
  take(rx(`${B1}(?:(?:los\\s+)?d[ií]as\\s+(?:de\\s+semana|h[aá]biles)|de\\s+lunes\\s+a\\s+viernes)${B2}`), () => {
    out.recur = { type: 'weekly', days: [1, 2, 3, 4, 5] };
  });
  take(rx(`${B1}cada\\s+(\\d{1,2})\\s+d[ií]as${B2}`), (_, n) => {
    out.recur = { type: 'interval', every: Math.max(2, +n) };
  });
  take(rx(`${B1}(?:cada|todos\\s+los|todas\\s+las)\\s+((?:${WD_ALT})(?:\\s*(?:,|y)\\s*(?:${WD_ALT}))*)${B2}`), (_, list) => {
    const days = list.split(/\s*,\s*|\s+y\s+/i).map(wdOf).filter((x) => x != null);
    out.recur = { type: 'weekly', days: [...new Set(days)].sort() };
  });
  take(rx(`${B1}(?:cada\\s+semana|semanal(?:mente)?|todas\\s+las\\s+semanas)${B2}`), () => {
    out.recur = { type: 'weekly', days: null };
  });

  // Fecha límite
  take(rx(`${B1}(?:hasta(?:\\s+el)?|vence(?:\\s+el)?|antes\\s+del?|l[ií]mite)\\s+(${DATE_CORE})${B2}`), (_, d) => {
    const k = resolveDate(d);
    if (!k) return false;
    out.deadline = k;
  });

  // Franja con palabras ("a la tarde") — antes que la fecha para no confundir "mañana"
  take(rx(`${B1}(?:a|por|de|en)\\s+la\\s+(ma[ñn]ana|tarde|noche)${B2}`), (_, w) => {
    const key = /^ma/i.test(w) ? 'morning' : /tarde/i.test(w) ? 'afternoon' : 'night';
    out.window = { from: WINDOWS[key].from, to: WINDOWS[key].to };
  });

  // Día
  take(rx(`${B1}(?:(?:el|este|esta|pr[oó]ximo|el\\s+pr[oó]ximo)\\s+)?(${DATE_CORE})${B2}`), (_, d) => {
    const k = resolveDate(d);
    if (!k) return false;
    out.date = k;
  });

  // Franja con horas ("18-21", "de 9 a 12")
  const range = (_, h1, m1, h2, m2) => {
    const a = +h1 * 60 + (+m1 || 0), b = +h2 * 60 + (+m2 || 0);
    if (+h1 > 24 || +h2 > 24 || b <= a) return false;
    out.window = { from: a, to: b };
  };
  take(rx(`${B1}(?:de|entre)\\s+${HOUR}\\s+(?:a|y)\\s+${HOUR}${B2}`), range);
  take(rx(`${B1}${HOUR}\\s*-\\s*${HOUR}${B2}`), range);

  // Hora exacta → tarea fija
  take(rx(`${B1}(?:a\\s+las|a\\s+la|@)\\s*${HOUR}${B2}`), (_, h, m) => {
    if (+h > 23 || +m > 59) return false;
    out.start = +h * 60 + (+m || 0);
    out.kind = 'fixed';
  });
  take(rx(`${B1}(\\d{1,2}):(\\d{2})(?:\\s*h(?:s|rs)?)?${B2}`), (_, h, m) => {
    if (+h > 23 || +m > 59) return false;
    out.start = +h * 60 + +m;
    out.kind = 'fixed';
  });

  // Duración
  take(rx(`${B1}(\\d+(?:[.,]\\d+)?)\\s*(?:h|hs|hrs?|horas?)(?:\\s*(\\d{1,2})\\s*(?:m|min)?)?${B2}`), (_, h, m) => {
    const v = Math.round(parseFloat(h.replace(',', '.')) * 60) + (+m || 0);
    if (!v || v > 24 * 60) return false;
    out.duration = v; out.durationDefault = false;
  });
  take(rx(`${B1}(\\d+)\\s*(?:m|min|mins|minutos?)${B2}`), (_, m) => {
    if (!+m || +m > 24 * 60) return false;
    out.duration = +m; out.durationDefault = false;
  });

  // Importancia
  take(/(^|\s)(!{1,3}|🔥|⭐|💤|~)(?=\s|$)/u, (_, pre, p) => {
    out.prio = p === '⭐' ? 'med' : p === '💤' || p === '~' ? 'low' : 'high';
  });

  // Título: lo que queda, sin conectores sueltos al final ("comprar torta para el")
  let title = s.replace(/\s+/g, ' ').trim();
  let prev;
  do {
    prev = title;
    title = title.replace(/\s+(?:el|la|los|las|de|del|a|para|por|en|y|que|hasta)$/iu, '').trim();
  } while (title !== prev);
  out.title = title ? cap(title) : '';

  if (out.recur) out.inbox = false;
  if (out.inbox) out.date = null;
  else if (out.date === undefined) out.date = todayKey();
  if (out.recur && out.recur.type === 'weekly' && !out.recur.days) out.recur.days = [weekday(out.date)];
  if (out.kind === 'fixed') out.window = null;
  return out;
}
