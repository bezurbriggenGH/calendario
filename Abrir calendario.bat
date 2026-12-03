@echo off
rem Arranca el servidor local del calendario (oculto) y abre la ventana en el monitor vertical.
rem Si el servidor ya estaba corriendo, solo abre la ventana.
rem La posicion del monitor se configura en server.js (WINDOW_POS).
powershell -NoProfile -WindowStyle Hidden -Command "Start-Process -WindowStyle Hidden -WorkingDirectory '%~dp0' node -ArgumentList 'server.js','--abrir'"
