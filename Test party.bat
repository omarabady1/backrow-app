@echo off
rem Opens two copies of BackRow (you and a friend) against a local room server. See scripts/test-party.mjs.
cd /d "%~dp0"
call npm run test:party
if errorlevel 1 pause
