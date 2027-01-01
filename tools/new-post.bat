@echo off
chcp 65001 >nul
set "PYTHONUTF8=1"
cd /d "%~dp0.."
where py >nul 2>nul
if errorlevel 1 goto use_python
py -3 "%~dp0new-post.py" --interactive
goto done
:use_python
python "%~dp0new-post.py" --interactive
:done
echo.
pause
