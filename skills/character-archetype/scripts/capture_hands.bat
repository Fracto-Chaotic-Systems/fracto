@echo off
rem Starts capture_hands.py with a Python of its own beside the films (captures\python, not in git).
setlocal
set "ROOT=%~dp0..\..\.."
set "OWN=%ROOT%\captures\python"
if not exist "%OWN%\Scripts\python.exe" (
  py -3.11 -m venv "%OWN%" || goto :nopython
)
"%OWN%\Scripts\python.exe" -c "import pyrealsense2, cv2, numpy" 2>nul || (
  echo Installing pyrealsense2, opencv-python and numpy from pypi.org, once.
  "%OWN%\Scripts\python.exe" -m pip install pyrealsense2 opencv-python numpy || goto :failed
)
if not exist "%ROOT%\captures\.gitignore" echo *>"%ROOT%\captures\.gitignore"
"%OWN%\Scripts\python.exe" "%~dp0capture_hands.py" %*
if errorlevel 1 goto :failed
exit /b 0
:nopython
echo Python 3.11 was not found. It is on python.org; the camera's library has to exist for the version used.
:failed
echo.
echo That did not work. Is the camera plugged in, and no other program using it?
pause
exit /b 1
