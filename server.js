'use strict';
/*
 Servidor local del calendario (solo escucha en esta PC, 127.0.0.1).
 - Sirve la app (index.html, css/, js/).
 - /api/open   abre una carpeta o archivo adjunto en Windows.
 - /api/pick   muestra el selector nativo de carpeta/archivo y devuelve la ruta.
 - /api/check  dice si las rutas adjuntas siguen existiendo.
 - /api/resolve, /api/clipboard  encuentran la ruta de lo arrastrado o copiado desde el Explorador.
 Con "--abrir" además abre la ventana del calendario en el monitor vertical.
 Una página web común no puede hacer nada de esto por seguridad; por eso existe este servidor.
*/
const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn, execFile } = require('child_process');

const ROOT = __dirname;
const PORT = +process.env.PORT || 47821;
const HOST = '127.0.0.1';
const APP_URL = `http://${HOST}:${PORT}/`;

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
// Ventana: la primera vez ocupa el monitor vertical (X=1920, Y=-450, 1080x1920).
// Después la podés mover y achicar; la app guarda dónde la dejaste en ventana.json.
const WINDOW_FILE = path.join(ROOT, 'ventana.json');
const DEFAULT_BOUNDS = { x: 1920, y: -450, w: 1080, h: 1920 };

function validBounds(b) {
  if (!b || typeof b !== 'object') return null;
  const n = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  if (!n(b.x, -20000, 20000) || !n(b.y, -20000, 20000) || !n(b.w, 360, 10000) || !n(b.h, 400, 10000)) return null;
  return { x: b.x, y: b.y, w: b.w, h: b.h };
}
function readBounds() {
  try { return validBounds(JSON.parse(fs.readFileSync(WINDOW_FILE, 'utf8'))) || DEFAULT_BOUNDS; } catch { return DEFAULT_BOUNDS; }
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

// Archivos que, en vez de ejecutarse, se muestran seleccionados en su carpeta.
const RUNNABLE = new Set(['.exe', '.com', '.bat', '.cmd', '.ps1', '.psm1', '.vbs', '.vbe', '.js', '.jse',
  '.wsf', '.wsh', '.msi', '.msp', '.scr', '.hta', '.cpl', '.lnk', '.url', '.reg', '.jar', '.pif',
  '.application', '.appref-ms', '.msc', '.inf', '.scf', '.settingcontent-ms', '.psc1', '.ps1xml']);

// ---------- Utilidades ----------

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => {
      data += c;
      if (data.length > 100000) { reject(new Error('demasiado grande')); req.destroy(); }
    });
    req.on('end', () => {
      try { resolve(data ? JSON.parse(data) : {}); } catch (e) { reject(e); }
    });
  });
}

// Solo rutas locales absolutas (C:\...). Nada de rutas de red.
function cleanPath(p) {
  if (typeof p !== 'string') return null;
  p = p.trim().replace(/^"(.*)"$/, '$1');
  if (p.length > 1000 || !/^[a-zA-Z]:[\\/]/.test(p) || /["\0]/.test(p)) return null;
  return path.win32.normalize(p);
}

function stat(p) {
  try {
    const s = fs.statSync(p);
    return s.isDirectory() ? 'folder' : s.isFile() ? 'file' : null;
  } catch {
    return null;
  }
}

function explorer(arg) {
  spawn('explorer.exe', [arg], { detached: true, stdio: 'ignore', windowsVerbatimArguments: true }).unref();
}

// Solo la propia app puede usar la API: mismo host, mismo origen y un encabezado propio
// (otra página web no puede mandar ese encabezado sin permiso del servidor).
function apiAllowed(req) {
  const hostOk = req.headers.host === `${HOST}:${PORT}` || req.headers.host === `localhost:${PORT}`;
  const origin = req.headers.origin;
  const originOk = !origin || origin === `http://${HOST}:${PORT}` || origin === `http://localhost:${PORT}`;
  return req.method === 'POST' && hostOk && originOk && req.headers['x-calendario'] === '1';
}

// ---------- API ----------

let picking = false;

async function api(req, res, route) {
  if (!apiAllowed(req)) return send(res, 403, { ok: false, error: 'No permitido' });
  let body;
  try { body = await readJson(req); } catch { return send(res, 400, { ok: false, error: 'Pedido inválido' }); }

  if (route === '/api/open') {
    const p = cleanPath(body.path);
    if (!p) return send(res, 400, { ok: false, error: 'Ruta inválida' });
    const kind = stat(p);
    if (!kind) return send(res, 200, { ok: false, error: `No existe: ${p}` });
    if (kind === 'file' && RUNNABLE.has(path.extname(p).toLowerCase())) {
      explorer(`/select,"${p}"`);
      return send(res, 200, { ok: true, kind, revealed: true });
    }
    explorer(`"${p}"`);
    return send(res, 200, { ok: true, kind });
  }

  if (route === '/api/pick') {
    if (picking) return send(res, 200, { ok: false, error: 'Ya hay un selector abierto' });
    picking = true;
    const mode = body.kind === 'file' ? 'file' : 'folder';
    execFile(path.join(ROOT, 'tools', 'selector.exe'), [mode], { encoding: 'utf8', windowsHide: true }, (err, stdout) => {
      picking = false;
      if (err) return send(res, 200, { ok: false, error: 'No se pudo abrir el selector' });
      const p = stdout.trim();
      send(res, 200, { ok: true, path: p || null, kind: p ? stat(p) : null });
    });
    return;
  }

  // Arrastrar desde el Explorador (/api/resolve) o pegar lo copiado con Ctrl+C (/api/clipboard).
  // El navegador solo entrega el nombre de lo soltado; tools/resolver.ps1 encuentra la ruta.
  if (route === '/api/resolve' || route === '/api/clipboard') {
    let args;
    if (route === '/api/resolve') {
      const names = Array.isArray(body.names) ? body.names : [];
      if (!names.length || names.length > 50 ||
          !names.every((n) => typeof n === 'string' && n && n.length <= 255 && !/[\\/:*?"<>|\0]/.test(n))) {
        return send(res, 400, { ok: false, error: 'Nombres inválidos' });
      }
      args = ['-Modo', 'nombres', '-Datos', Buffer.from(JSON.stringify(names), 'utf8').toString('base64')];
    } else {
      args = ['-Modo', 'portapapeles'];
    }
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-STA',
      '-File', path.join(ROOT, 'tools', 'resolver.ps1'), ...args],
    { encoding: 'utf8', windowsHide: true, timeout: 15000 }, (err, stdout) => {
      if (err) return send(res, 200, { ok: false, error: 'No se pudo buscar la ruta' });
      let list;
      try { list = JSON.parse(stdout.trim() || '[]'); } catch { list = []; }
      if (!Array.isArray(list)) list = [list];
      const items = list.map((raw) => {
        const p = cleanPath(raw);
        return { path: p, kind: p ? stat(p) : null };
      });
      send(res, 200, { ok: true, items });
    });
    return;
  }

  if (route === '/api/window') {
    const b = validBounds(body);
    if (!b) return send(res, 400, { ok: false, error: 'Tamaño inválido' });
    fs.writeFile(WINDOW_FILE, JSON.stringify(b), () => send(res, 200, { ok: true }));
    return;
  }

  if (route === '/api/check') {
    const list = Array.isArray(body.paths) ? body.paths.slice(0, 200) : [];
    const result = {};
    for (const raw of list) {
      const p = cleanPath(raw);
      result[raw] = p ? stat(p) : null;
    }
    return send(res, 200, { ok: true, result });
  }

  send(res, 404, { ok: false, error: 'No existe' });
}

// ---------- Archivos de la app ----------

function serveStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Método no permitido', 'text/plain');
  let rel = url === '/' ? 'index.html' : url.slice(1);
  // Solo index.html y las carpetas de la app; nunca el perfil del navegador ni tools/.
  if (!(rel === 'index.html' || /^(css|js|img)\/[\w.-]+$/.test(rel))) return send(res, 404, '404', 'text/plain');
  const file = path.join(ROOT, rel);
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, '404', 'text/plain');
    send(res, 200, data, TYPES[path.extname(file)] || 'application/octet-stream');
  });
}

// ---------- Ventana del calendario ----------

function openWindow() {
  if (!fs.existsSync(EDGE)) { console.error('No encontré Microsoft Edge en', EDGE); return; }
  const b = readBounds();
  spawn(EDGE, [
    // ?ventana=1 le indica a la app que es la ventana principal y que guarde su tamaño
    `--app=${APP_URL}?ventana=1`,
    `--user-data-dir=${path.join(ROOT, '.navegador')}`,
    '--no-first-run', '--no-default-browser-check',
    `--window-position=${b.x},${b.y}`, `--window-size=${b.w},${b.h}`,
    // Para gastar menos: sin aceleración gráfica (medido: ~250 MB → ~155 MB de RAM, sin más CPU)
    // y sin las tareas de fondo del navegador (actualizaciones, sincronización, extensiones).
    '--disable-gpu', '--disable-background-networking', '--disable-component-update',
    '--disable-sync', '--disable-extensions', '--disable-default-apps', '--no-pings',
  ], { detached: true, stdio: 'ignore' }).unref();
  // La ventana la dibuja Edge: sin esto, al anclarla a la barra de tareas Windows anclaría Edge.
  // Calendario.exe le pone identidad propia (comando, ícono y nombre del calendario).
  const lanzador = path.join(ROOT, 'Calendario.exe');
  if (fs.existsSync(lanzador)) {
    spawn(lanzador, ['--marcar'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  }
}

const server = http.createServer((req, res) => {
  let url;
  try { url = decodeURIComponent(new URL(req.url, APP_URL).pathname); } catch { return send(res, 400, 'Pedido inválido', 'text/plain'); }
  if (url.startsWith('/api/')) {
    api(req, res, url).catch((e) => send(res, 500, { ok: false, error: e.message }));
  } else {
    serveStatic(req, res, url);
  }
});

server.on('error', (e) => {
  // Si ya hay uno corriendo, se usa ese.
  if (e.code === 'EADDRINUSE') {
    if (process.argv.includes('--abrir')) openWindow();
    process.exit(0);
  }
  console.error(e);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log(`Calendario en ${APP_URL}`);
  if (process.argv.includes('--abrir')) openWindow();
});
