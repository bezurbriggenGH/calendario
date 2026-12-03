# Ayudante del servidor para adjuntar arrastrando o pegando desde el Explorador.
# El navegador, por seguridad, no dice la ruta de lo que se suelta: solo el nombre.
#   -Modo nombres -Datos <JSON en base64 con la lista de nombres>
#       busca cada nombre entre lo seleccionado en las ventanas del Explorador abiertas
#       (lo que se arrastra siempre está seleccionado), después dentro de esas carpetas
#       y por último en el Escritorio.
#   -Modo portapapeles
#       devuelve las rutas de las carpetas/archivos copiados con Ctrl+C en el Explorador.
# Responde JSON en UTF-8: una lista de rutas (null si no encontró un nombre).
param([string]$Modo, [string]$Datos = '')

function Out-Json($obj) {
  $txt = ConvertTo-Json -InputObject @($obj) -Compress
  $bytes = [Text.Encoding]::UTF8.GetBytes($txt)
  $o = [Console]::OpenStandardOutput(); $o.Write($bytes, 0, $bytes.Length); $o.Flush()
}

if ($Modo -eq 'portapapeles') {
  Add-Type -AssemblyName System.Windows.Forms
  $list = [System.Windows.Forms.Clipboard]::GetFileDropList()
  Out-Json @($list | ForEach-Object { $_ })
  exit
}

$names = ConvertFrom-Json ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($Datos)))
$norm = { param($s) $s.Normalize([Text.NormalizationForm]::FormC).ToLowerInvariant() }

$selected = New-Object System.Collections.Generic.List[string]
$folders = New-Object System.Collections.Generic.List[string]
try {
  $shell = New-Object -ComObject Shell.Application
  foreach ($w in @($shell.Windows())) {
    try {
      $doc = $w.Document
      if (-not $doc -or -not $doc.Folder) { continue }
      foreach ($it in @($doc.SelectedItems())) { if ($it.Path) { $selected.Add($it.Path) } }
      $p = $doc.Folder.Self.Path
      if ($p -and $p -match '^[a-zA-Z]:\\') { $folders.Add($p) }
    } catch {}
  }
} catch {}
$folders.Add([Environment]::GetFolderPath('Desktop'))
$folders.Add([Environment]::GetFolderPath('CommonDesktopDirectory'))

$result = foreach ($n in $names) {
  $key = & $norm ([string]$n)
  $hit = $selected | Where-Object { (& $norm (Split-Path $_ -Leaf)) -eq $key } | Select-Object -First 1
  if (-not $hit) {
    foreach ($f in $folders) {
      $c = Join-Path $f ([string]$n)
      if (Test-Path -LiteralPath $c) { $hit = $c; break }
    }
  }
  if ($hit) { $hit } else { $null }
}
Out-Json $result
