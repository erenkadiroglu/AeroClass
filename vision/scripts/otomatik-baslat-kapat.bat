@echo off
rem AeroClass kisi sayim servisinin otomatik baslatmasini kapatir (Baslangic klasorundeki kisayolu siler).
rem Calisan servisi durdurmaz; onu penceresini kapatarak durdurun.
chcp 65001 >nul
powershell -NoProfile -ExecutionPolicy Bypass -Command "$k = Join-Path ([Environment]::GetFolderPath('Startup')) 'AeroClass kisi sayimi.lnk'; if (Test-Path $k) { Remove-Item $k; Write-Host 'Otomatik baslatma kapatildi.' } else { Write-Host 'Otomatik baslatma zaten kapali.' }"
pause
