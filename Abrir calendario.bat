@echo off
rem Arranca el servidor local del calendario (oculto) y abre la ventana en el monitor vertical.
rem Si el servidor ya estaba corriendo, solo abre la ventana.
rem La posicion del monitor se configura en server.js (WINDOW_POS).
rem La primera vez compila los ejecutables con el compilador de C# que viene con Windows.
if not exist "%~dp0tools\selector.exe" call "%~dp0tools\compilar-selector.bat"
if not exist "%~dp0Calendario.exe" call "%~dp0tools\compilar-lanzador.bat"
powershell -NoProfile -WindowStyle Hidden -Command "Start-Process -WindowStyle Hidden -WorkingDirectory '%~dp0' node -ArgumentList 'server.js','--abrir'"
