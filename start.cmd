@echo off
rem Mo Xuong slide: chay may chu (neu chua co) va mo trang http://localhost:4760
chcp 65001 >nul
cd /d "%~dp0"
start "" http://localhost:4760
node tools\web\server.mjs
