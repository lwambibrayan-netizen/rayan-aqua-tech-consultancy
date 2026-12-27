param(
  [Parameter(Mandatory = $true)]
  [int]$ProcessId
)

$ErrorActionPreference = "Stop"

$nativeSource = @'
using System;
using System.Runtime.InteropServices;

namespace RayanAquaWindowProbe {
  [StructLayout(LayoutKind.Sequential)]
  public struct RECT {
    public int Left;
    public int Top;
    public int Right;
    public int Bottom;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct MONITORINFO {
    public int cbSize;
    public RECT rcMonitor;
    public RECT rcWork;
    public uint dwFlags;
  }

  public static class Native {
    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);

    [DllImport("user32.dll", SetLastError = true)]
    public static extern IntPtr MonitorFromWindow(IntPtr hWnd, uint flags);

    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool GetMonitorInfo(IntPtr monitor, ref MONITORINFO info);

    [DllImport("dwmapi.dll")]
    public static extern int DwmGetWindowAttribute(IntPtr hwnd, uint attribute, out RECT value, uint size);

    public static RECT GetVisibleBounds(IntPtr hwnd) {
      RECT visible;
      int result = DwmGetWindowAttribute(hwnd, 9, out visible, (uint)Marshal.SizeOf(typeof(RECT)));
      if (result == 0) return visible;
      RECT outer;
      if (!GetWindowRect(hwnd, out outer)) throw new System.ComponentModel.Win32Exception();
      return outer;
    }
  }
}
'@

Add-Type -TypeDefinition $nativeSource

$process = Get-Process -Id $ProcessId -ErrorAction Stop
$windowHandle = [IntPtr]::Zero
$deadline = (Get-Date).AddSeconds(20)
while ((Get-Date) -lt $deadline) {
  $process.Refresh()
  $windowHandle = $process.MainWindowHandle
  if ($windowHandle -ne [IntPtr]::Zero) { break }
  Start-Sleep -Milliseconds 250
}
if ($windowHandle -eq [IntPtr]::Zero) {
  throw "The installed desktop process has no discoverable native main-window handle."
}

$monitorHandle = [RayanAquaWindowProbe.Native]::MonitorFromWindow($windowHandle, 2)
if ($monitorHandle -eq [IntPtr]::Zero) {
  throw "Windows could not identify the monitor containing the RayanAqua desktop window."
}

$monitorInfo = New-Object RayanAquaWindowProbe.MONITORINFO
$monitorInfo.cbSize = [Runtime.InteropServices.Marshal]::SizeOf([type][RayanAquaWindowProbe.MONITORINFO])
if (-not [RayanAquaWindowProbe.Native]::GetMonitorInfo($monitorHandle, [ref]$monitorInfo)) {
  throw "Windows could not read the monitor's usable work area."
}

$visible = [RayanAquaWindowProbe.Native]::GetVisibleBounds($windowHandle)
$work = $monitorInfo.rcWork
Write-Host ("Desktop visible bounds: L={0} T={1} R={2} B={3}; monitor work area: L={4} T={5} R={6} B={7}" -f $visible.Left,$visible.Top,$visible.Right,$visible.Bottom,$work.Left,$work.Top,$work.Right,$work.Bottom)

if ($visible.Left -lt $work.Left -or $visible.Top -lt $work.Top -or
    $visible.Right -gt $work.Right -or $visible.Bottom -gt $work.Bottom) {
  throw "The installed desktop window extends beyond the usable monitor work area."
}
if ($visible.Right -le $visible.Left -or $visible.Bottom -le $visible.Top) {
  throw "The installed desktop window has invalid visible dimensions."
}

Write-Host "PASS: installed desktop window fits entirely inside the monitor's usable work area."
