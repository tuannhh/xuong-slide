# Viec can quyen quan tri cua Xuong slide tren Windows - tools/autostart.mjs goi qua UAC (Start-Process -Verb RunAs).
#   boot-on  : tac vu Task Scheduler "Xuong slide" chay xuong khi BAT MAY, chua can dang nhap Windows
#              (chay bang tai khoan cua nguoi dung, kieu S4U = khong luu mat khau; chi dung tai nguyen tren may nay)
#              hanh dong = node.exe tools\boot.mjs <thu muc cau hinh> (khong qua cmd.exe de dung/chay lai dung tien trinh)
#   boot-off : go tac vu
# Loi ghi vao $Log de tien trinh goi (khong co quyen quan tri) doc lai.
param(
  [Parameter(Mandatory = $true)][ValidateSet('boot-on', 'boot-off')][string]$Action,
  [string]$User = '',
  [string]$Node = '',
  [string]$Script = '',
  [string]$Conf = '',
  [string]$Root = '',
  [string]$Log = ''
)
$ErrorActionPreference = 'Stop'
$Task = 'Xuong slide'
# dung tac vu dang chay + tat may chu nen con sot (tien trinh S4U: tai khoan thuong khong tat duoc)
function Stop-Boot {
  Stop-ScheduledTask -TaskName $Task -ErrorAction SilentlyContinue
  Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.SessionId -eq 0 -and $_.CommandLine -match 'tools[\\/](boot|web[\\/]server)\.mjs' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}
try {
  switch ($Action) {
    'boot-on' {
      if (-not $User -or -not $Node -or -not $Script -or -not $Conf -or -not $Root) { throw 'Thieu -User / -Node / -Script / -Conf / -Root' }
      Stop-Boot
      $a = New-ScheduledTaskAction -Execute $Node -Argument ('"' + $Script + '" "' + $Conf + '"') -WorkingDirectory $Root
      $t = New-ScheduledTaskTrigger -AtStartup
      $t.Delay = 'PT20S'
      $p = New-ScheduledTaskPrincipal -UserId $User -LogonType S4U -RunLevel Limited
      $s = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 5 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew
      Register-ScheduledTask -TaskName $Task -Action $a -Trigger $t -Principal $p -Settings $s -Description 'Xuong slide: mo may chu http://localhost:4720 khi bat may (tao boi tools/autostart.mjs)' -Force | Out-Null
    }
    'boot-off' { Stop-Boot; Unregister-ScheduledTask -TaskName $Task -Confirm:$false -ErrorAction SilentlyContinue }
  }
  if ($Log) { 'ok' | Set-Content -Path $Log -Encoding UTF8 }
  exit 0
} catch {
  if ($Log) { ($_ | Out-String) | Set-Content -Path $Log -Encoding UTF8 }
  exit 1
}
