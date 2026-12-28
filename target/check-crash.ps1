Get-WinEvent -FilterHashtable @{LogName='Application'; Level=2; StartTime=(Get-Date).AddHours(-3)} -MaxEvents 50 |
  Where-Object { $_.Message -match 'mapgen' } |
  Select-Object TimeCreated, Id, ProviderName, @{N='Msg';E={ $m = $_.Message; if ($m.Length -gt 500) { $m.Substring(0,500) } else { $m } }} |
  Format-List
