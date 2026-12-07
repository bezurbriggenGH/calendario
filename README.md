# Calendario

Calendario de tareas para Windows, pensado para un monitor vertical. Diseño oscuro y minimalista.

Cada tarea es una tarjeta con título, detalle, importancia (🔥 ⭐ 💤) y duración. Las tareas flexibles se acomodan solas en el primer hueco libre de su franja ideal; si no las tildás, pasan solas al siguiente hueco disponible.

| Vista semana | Vista día |
|---|---|
| <img src="docs/capturas/semana.png" alt="Vista semanal con tareas que se acomodan solas"> | <img src="docs/capturas/dia.png" alt="Vista diaria con línea de tiempo por horas"> |

<sub>Capturas con tareas de ejemplo.</sub>

## Funciones

- Vistas **Día** (línea de tiempo por horas), **Semana** (7 días desde hoy) y **Mes**.
- Tareas **flexibles** (se acomodan solas) o de **horario fijo** (turnos, reuniones).
- Franja ideal (mañana, tarde, noche o a medida) y fecha límite.
- Contador de postergaciones: a la tercera, pide dividirla, reprogramarla o borrarla.
- Pasos dentro de cada tarea, tareas que se repiten y barra de carga del día.
- Carga rápida en una línea: `examen matemática jueves 10:00 2h !`
- **Adjuntos**: carpetas, archivos o links que se abren con un clic desde la tarjeta. Se agregan con el selector, pegando la ruta, arrastrando desde el Explorador o con Ctrl+C / Ctrl+V.
- Arrastrar tarjetas entre días, horas y la bandeja.
- Deshacer, exportar e importar los datos.

## Uso

Requiere [Node.js](https://nodejs.org) y Microsoft Edge.

Abrir `Abrir calendario.bat`. La primera vez compila `Calendario.exe` y `tools/selector.exe` con el compilador de C# que trae Windows; después se puede abrir directamente `Calendario.exe`. También están ya compilados en [Releases](https://github.com/bezurbriggenGH/calendario/releases). Levanta un servidor local (solo en `127.0.0.1`) y abre la ventana del calendario. La ventana recuerda su posición y tamaño, y se puede anclar a la barra de tareas con su propio ícono.

El servidor existe porque una página web no puede abrir carpetas ni conocer rutas de la PC. Solo acepta pedidos de la propia app.

Los datos se guardan en el navegador de la ventana (carpeta `.navegador`, que no se sube al repositorio). Para respaldarlos: Ajustes → Exportar.

## Estructura

| Ruta | Qué es |
| --- | --- |
| `index.html`, `css/`, `js/` | La app (HTML, CSS y JavaScript sin dependencias) |
| `server.js` | Servidor local: abrir adjuntos, selector de carpetas, ventana |
| `tools/lanzador.cs` | `Calendario.exe`: abre el calendario y le da identidad propia en la barra de tareas (`compilar-lanzador.bat` lo genera) |
| `tools/selector.cs` | Selector nativo de carpetas/archivos (`compilar-selector.bat` genera `selector.exe`) |
| `tools/resolver.ps1` | Encuentra la ruta de lo arrastrado o copiado desde el Explorador |
| `tools/generar-icono.ps1` | Dibuja el ícono (`img/icono.ico`) |
