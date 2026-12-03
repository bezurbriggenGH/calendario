'use strict';

/*
 Arrastrar tarjetas:
 - a la línea de tiempo (vista Día): la tarea queda a la hora donde la soltás (de a 15 minutos);
 - a una columna de la Semana o a un día del Mes: cambia de día y conserva la hora si puede;
 - a la Bandeja: queda sin fecha.
 Moverla a mano no corre a las demás tareas ni cuenta como postergación.
*/

const drag = { id: null, grabMin: 0, active: false };

function dropTimeFor(tl, clientY) {
  const t = getTask(drag.id);
  const items = tl.querySelector('.tl-items');
  const r = items.getBoundingClientRect();
  const from = +tl.dataset.from, span = +tl.dataset.span;
  let m = from + ((clientY - r.top) / r.height) * span - drag.grabMin;
  m = Math.round(m / STEP) * STEP;
  return Math.max(0, Math.min(m, 1440 - Math.min(t.duration, 1440)));
}

function clearDropMarks() {
  document.querySelectorAll('.drop-over').forEach((el) => el.classList.remove('drop-over'));
  document.querySelectorAll('.tl-ghost').forEach((el) => el.remove());
}

document.addEventListener('dragstart', (e) => {
  const el = e.target.closest && e.target.closest('[data-id][draggable="true"]');
  if (!el) return;
  const t = getTask(el.dataset.id);
  if (!t) return;
  drag.id = t.id;
  drag.active = true;
  // Dónde agarraste la tarjeta (para que no "salte" al soltarla en la línea de tiempo)
  drag.grabMin = 0;
  const tl = el.closest('.tl');
  if (tl) {
    const r = el.getBoundingClientRect();
    const items = tl.querySelector('.tl-items').getBoundingClientRect();
    drag.grabMin = ((e.clientY - r.top) / items.height) * +tl.dataset.span;
  }
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', t.title);
  requestAnimationFrame(() => el.classList.add('dragging'));
});

document.addEventListener('dragend', (e) => {
  drag.active = false;
  drag.id = null;
  clearDropMarks();
  document.querySelectorAll('.dragging').forEach((el) => el.classList.remove('dragging'));
});

function dropTarget(e) {
  if (!drag.id) return null;
  const tl = e.target.closest('[data-drop-tl]');
  if (tl && tl.dataset.dropTl >= todayKey()) return { el: tl, kind: 'tl', day: tl.dataset.dropTl };
  const day = e.target.closest('[data-drop-day]');
  if (day && day.dataset.dropDay >= todayKey()) return { el: day, kind: 'day', day: day.dataset.dropDay };
  const inbox = e.target.closest('[data-drop-inbox]');
  if (inbox) return { el: inbox, kind: 'inbox' };
  return null;
}

document.addEventListener('dragover', (e) => {
  const tgt = dropTarget(e);
  if (!tgt) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  if (!tgt.el.classList.contains('drop-over')) { clearDropMarks(); tgt.el.classList.add('drop-over'); }
  if (tgt.kind === 'tl') {
    // Muestra dónde va a quedar, con la hora
    const t = getTask(drag.id);
    const start = dropTimeFor(tgt.el, e.clientY);
    const from = +tgt.el.dataset.from, span = +tgt.el.dataset.span;
    let g = tgt.el.querySelector('.tl-ghost');
    if (!g) {
      g = document.createElement('div');
      g.className = 'tl-ghost';
      tgt.el.querySelector('.tl-items').appendChild(g);
    }
    g.style.top = `${((start - from) / span) * 100}%`;
    g.style.height = `${((Math.min(start + t.duration, from + span) - start) / span) * 100}%`;
    g.textContent = fmtRange(start, t.duration);
  }
});

document.addEventListener('drop', (e) => {
  const tgt = dropTarget(e);
  if (!tgt) return;
  e.preventDefault();
  const t = getTask(drag.id);
  const start = tgt.kind === 'tl' ? dropTimeFor(tgt.el, e.clientY) : null;
  clearDropMarks();
  if (!t) return;
  moveTask(t, tgt.kind === 'inbox' ? null : tgt.day, start);
});

// Carpetas o archivos arrastrados desde el Explorador: soltarlos sobre una tarjeta la adjunta.
// En cualquier otro lugar no pasa nada (si no, el navegador abriría el archivo y saldría del calendario).
function fileDropCard(e) {
  if (drag.id || modalOpen() || !hasFiles(e.dataTransfer)) return null;
  const el = e.target.closest('[data-id]');
  return el && getTask(el.dataset.id) ? el : null;
}
document.addEventListener('dragover', (e) => {
  if (drag.id || !hasFiles(e.dataTransfer) || e.defaultPrevented) return;
  e.preventDefault();
  const el = fileDropCard(e);
  e.dataTransfer.dropEffect = el ? 'copy' : 'none';
  if (el && !el.classList.contains('drop-over')) { clearDropMarks(); el.classList.add('drop-over'); }
  if (!el) clearDropMarks();
});
document.addEventListener('dragleave', (e) => {
  if (!drag.id && hasFiles(e.dataTransfer) && !e.relatedTarget) clearDropMarks();
});
document.addEventListener('drop', (e) => {
  if (drag.id || !hasFiles(e.dataTransfer) || e.defaultPrevented) return;
  e.preventDefault();
  const el = fileDropCard(e);
  clearDropMarks();
  if (!el) return;
  const names = [...e.dataTransfer.files].map((f) => f.name);
  if (names.length) attachToTask(getTask(el.dataset.id), names);
});

function moveTask(t, day, start) {
  const before = JSON.stringify(t);
  if (!day) {
    if (!t.date) return;
    t.date = null; t.start = null; t.outsideWindow = false;
  } else if (start != null) {
    // Hora elegida a mano
    if (t.date === day && t.start === start) return;
    t.date = day; t.start = start;
  } else {
    // Solo cambió el día: se mantiene la hora si se puede
    if (t.date === day) return;
    const keep = t.start;
    t.date = day;
    if (t.kind === 'fixed') {
      t.start = keep ?? ceilStep(state.settings.dayStart);
    } else {
      const fits = keep != null && keep + t.duration <= 1440 &&
        !busyOn(day, t.id).some((b) => overlaps(keep, keep + t.duration, b.start, b.end)) &&
        !(day === todayKey() && keep < nowMin());
      t.start = fits ? keep
        : findSlot(day, t.duration, windowOf(t), t.id) ??
          findSlot(day, t.duration, { from: state.settings.dayStart, to: Math.max(state.settings.dayEnd, state.settings.dayStart + t.duration) }, t.id) ??
          keep ?? ceilStep(windowOf(t).from);
    }
  }
  if (t.date && t.kind === 'flex' && t.start != null) {
    const w = windowOf(t);
    t.outsideWindow = !!t.window && (t.start < w.from || t.start + t.duration > w.to);
  }
  t.missedFixed = false;
  save();
  render();
  const where = t.date ? `${dayLabel(t.date)} ${fmtTime(t.start)}` : 'la bandeja';
  toast(`Movida a ${where}`, {
    label: 'Deshacer',
    fn: () => { Object.assign(t, JSON.parse(before)); save(); render(); },
  });
}
