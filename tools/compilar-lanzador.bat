@echo off
rem Compila Calendario.exe (el lanzador, con su icono) con el compilador de C# que viene con Windows.
cd /d "%~dp0"
"%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /optimize+ ^
  /win32icon:..\img\icono.ico /out:..\Calendario.exe lanzador.cs
