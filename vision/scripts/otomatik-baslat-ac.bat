@echo off
rem AeroClass kisi sayim servisini Windows'ta oturum acilinca otomatik baslatir.
rem Baslangic klasorune baslat-windows.bat icin simge durumunda bir kisayol koyar. Yonetici izni gerekmez.
rem Geri almak icin: otomatik-baslat-kapat.bat
chcp 65001 >nul
setlocal
set "AEROCLASS_HEDEF=%~dp0baslat-windows.bat"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$k = Join-Path ([Environment]::GetFolderPath('Startup')) 'AeroClass kisi sayimi.lnk'; $s = (New-Object -ComObject WScript.Shell).CreateShortcut($k); $s.TargetPath = $env:AEROCLASS_HEDEF; $s.WorkingDirectory = Split-Path $env:AEROCLASS_HEDEF; $s.WindowStyle = 7; $s.Description = 'AeroClass kisi sayim servisi'; $s.Save(); Write-Host ('Kisayol olusturuldu: ' + $k)"
if errorlevel 1 (
  echo Kisayol olusturulamadi.
  pause
  exit /b 1
)
echo.
echo Tamam. Bilgisayar acilip oturum acildiginda servis simge durumunda kendiliginden baslar.
echo Onemli: Bilgisayar uyku moduna gecerse sayim durur. Ayarlar ^> Sistem ^> Guc ^> Uyku: "Hicbir zaman" (fis takiliyken).
pause
