Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Windows.Forms
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class Win32 {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
}
"@
$exe = "$env:LOCALAPPDATA\Temp\mapgen-target\release\mapgen.exe"
$p = Start-Process -FilePath $exe -PassThru
Start-Sleep -Seconds 12
$alive = -not $p.HasExited
Write-Output "alive: $alive pid=$($p.Id) title: $($p.MainWindowTitle)"
if ($alive) {
  $hnd = $p.MainWindowHandle
  [Win32]::ShowWindow($hnd, 9) | Out-Null  # SW_RESTORE
  [Win32]::SetForegroundWindow($hnd) | Out-Null
  Start-Sleep -Seconds 2
  $screen = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $bmp = New-Object System.Drawing.Bitmap $screen.Width, $screen.Height
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.CopyFromScreen(0, 0, 0, 0, $bmp.Size)
  $out = "C:\Users\WinBug\MapGen\target\mapgen-screenshot.png"
  $bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
  Write-Output "saved: $out"
  $p | Stop-Process -Force
  Write-Output "stopped"
}
