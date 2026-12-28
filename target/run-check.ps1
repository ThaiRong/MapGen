$exe = "$env:LOCALAPPDATA\Temp\mapgen-target\release\mapgen.exe"
$p = Start-Process -FilePath $exe -PassThru
Start-Sleep -Seconds 3
$alive = -not $p.HasExited
Write-Output "alive after 3s: $alive"
if ($p.HasExited) {
  Write-Output "exit code: $($p.ExitCode)"
} else {
  $p | Stop-Process -Force
  Write-Output "stopped"
}
