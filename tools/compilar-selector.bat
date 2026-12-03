@echo off
rem Compila selector.exe con el compilador de C# que viene con Windows (.NET Framework 4).
cd /d "%~dp0"
"%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /optimize+ ^
  /r:System.Windows.Forms.dll /r:System.Drawing.dll /out:selector.exe selector.cs
