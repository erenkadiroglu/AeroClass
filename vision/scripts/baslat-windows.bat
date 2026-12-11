@echo off
rem AeroClass kişi sayım servisi - Windows başlatıcı
rem Çökerse 5 sn sonra kendiliğinden yeniden başlar. Kapatmak için pencereyi kapatın.
rem Bilgisayar açılınca otomatik başlatmak için: otomatik-baslat-ac.bat (kapatmak için otomatik-baslat-kapat.bat).
chcp 65001 >nul
cd /d "%~dp0.."
if not exist ".venv\Scripts\python.exe" (
  echo .venv bulunamadi. Once kurulum: python -m venv .venv ^&^& .venv\Scripts\pip install -r requirements.txt
  pause
  exit /b 1
)
if not exist ".env" (
  echo .env bulunamadi. .env.example dosyasini .env olarak kopyalayip duzenleyin.
  pause
  exit /b 1
)
:dongu
".venv\Scripts\python.exe" person_counter.py
echo Servis durdu (cikis kodu %ERRORLEVEL%). 5 sn sonra yeniden baslatiliyor... Durdurmak icin bu pencereyi kapatin.
timeout /t 5 /nobreak >nul
goto dongu
