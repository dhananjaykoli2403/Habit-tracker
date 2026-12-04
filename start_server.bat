@echo off
title Habit Tracker - Express Application
echo ====================================================
echo   Habit Tracker - Unified Express Application
echo   Build better habits. Become a better you.
echo ====================================================
echo.

cd /d "%~dp0"

REM Check if Node is available
where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [ERROR] Node.js is not installed or not in PATH!
    echo Please install Node.js from https://nodejs.org
    echo.
    pause
    exit /b 1
)

REM Install root dependencies if they are missing
if not exist node_modules (
    echo [INFO] Installing required dependencies...
    npm install
)

echo [INFO] Starting frontend and API together through Express...
echo.
npm start
pause
