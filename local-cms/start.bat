@echo off
cd /d "%~dp0"
echo Starting PostCMS Local AI Newsroom...
start "" http://localhost:3000
npm start
