@echo off
setlocal EnableExtensions
title Cham cong khuon mat
cd /d "%~dp0"

set "API_PORT=8000"
set "WEB_PORT=3200"
set "WEB_URL=http://localhost:%WEB_PORT%"
set "CURL=%SystemRoot%\System32\curl.exe"

echo.
echo  ==========================================
echo    HE THONG CHAM CONG KHUON MAT
echo  ==========================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo  [LOI] May chua cai Node.js. Tai tai https://nodejs.org
  goto :fail
)

rem --- Backend -------------------------------------------------
call :listening %API_PORT%
if not errorlevel 1 (
  echo  [1/3] Backend da chay san.
  goto :web
)
call :find_python
if defined PY goto :start_api
echo  [1/3] Dang cai thu vien Python, chi lan dau...
set "PY="
for /f "delims=" %%P in ('where python 2^>nul') do if not defined PY set "PY=%%P"
if not defined PY (
  echo  [LOI] May chua cai Python. Tai tai https://python.org
  goto :fail
)
"%PY%" -m pip install -r backend\requirements.txt
if errorlevel 1 (
  echo  [LOI] Cai thu vien Python that bai.
  goto :fail
)

:start_api
echo  [1/3] Dang bat backend...
start "Cham cong - Backend" /min "%PY%" -m uvicorn main:app --app-dir backend --host 127.0.0.1 --port %API_PORT%

rem --- Giao dien -----------------------------------------------
:web
call :listening %WEB_PORT%
if not errorlevel 1 (
  echo  [2/3] Giao dien da chay san.
  goto :wait
)
if not exist "node_modules\next\package.json" (
  echo  [2/3] Dang cai thu vien giao dien, chi lan dau...
  call npm install
  if errorlevel 1 (
    echo  [LOI] npm install that bai. Kiem tra mang roi chay lai.
    goto :fail
  )
)
call :need_build
if errorlevel 1 (
  echo  [2/3] Code co thay doi, dang build lai...
  call npm run build
  if errorlevel 1 (
    echo  [LOI] Build giao dien that bai.
    goto :fail
  )
)
echo  [2/3] Dang bat giao dien...
start "Cham cong - Giao dien" /min node node_modules\next\dist\bin\next start -p %WEB_PORT%

rem --- Cho san sang --------------------------------------------
:wait
echo  [3/3] Dang cho he thong san sang...
set /a TRIES=0
:wait_loop
"%CURL%" -s -f -o nul --max-time 3 http://127.0.0.1:%API_PORT%/docs
if errorlevel 1 goto :wait_more
"%CURL%" -s -f -o nul --max-time 5 http://127.0.0.1:%WEB_PORT%/dang-nhap
if errorlevel 1 goto :wait_more
goto :ready
:wait_more
set /a TRIES+=1
if %TRIES% GEQ 90 (
  echo  [LOI] Cho qua lau. Mo hai cua so "Cham cong" duoi thanh tac vu de xem loi.
  goto :fail
)
ping -n 2 127.0.0.1 >nul
goto :wait_loop

:ready
rem deploy.bat goi file nay voi tham so nay de tu lo phan con lai
if /i "%~1"=="khong-mo-web" exit /b 0
echo.
echo  XONG!
echo    Trang quan tri : %WEB_URL%
echo    Kiosk cham cong: %WEB_URL%/kiosk
echo.
echo  De tat: dong hai cua so "Cham cong" dang thu nho duoi thanh tac vu.
start "" "%WEB_URL%"
ping -n 9 127.0.0.1 >nul
exit /b 0

:fail
echo.
pause
exit /b 1

rem Tra ve 0 neu cong %1 dang duoc su dung
:listening
netstat -ano | findstr /c:"LISTENING" | findstr /c:":%1 " >nul
exit /b %errorlevel%

rem Tim ban Python da co du thu vien
:find_python
set "PY="
for /f "delims=" %%P in ('where python 2^>nul') do if not defined PY (
  "%%P" -c "import fastapi, uvicorn, multipart, cv2, numpy, onnxruntime, openpyxl" >nul 2>nul && set "PY=%%P"
)
exit /b 0

rem Tra ve 1 neu chua build hoac code moi hon ban build
:need_build
if not exist ".next\BUILD_ID" exit /b 1
powershell -NoProfile -Command "$b=(Get-Item '.next\BUILD_ID').LastWriteTime; $n=Get-ChildItem app,components,lib,public,next.config.ts,package.json -Recurse -File | Where-Object { $_.LastWriteTime -gt $b } | Select-Object -First 1; if ($n) { exit 1 } else { exit 0 }"
exit /b %errorlevel%
