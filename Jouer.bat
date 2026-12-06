@echo off
title Proto Avion
cd /d "%~dp0"

echo ==========================================
echo           PROTO AVION - lancement
echo ==========================================
echo.

rem --- Verifie que Node.js est installe
where node >nul 2>nul
if errorlevel 1 (
  echo [ERREUR] Node.js n'est pas installe.
  echo Telechargez la version "LTS" sur https://nodejs.org puis relancez ce fichier.
  start "" "https://nodejs.org/fr/download"
  echo.
  pause
  exit /b 1
)

rem --- Installe les dependances au premier lancement
if not exist "node_modules\three" (
  echo Premier lancement : installation des dependances, patientez...
  call npm install
  if errorlevel 1 (
    echo.
    echo [ERREUR] L'installation a echoue. Verifiez votre connexion internet.
    pause
    exit /b 1
  )
)

echo.
echo Le jeu va s'ouvrir dans votre navigateur.
echo Laissez cette fenetre ouverte pendant que vous jouez ; fermez-la pour arreter le jeu.
echo.
call npx vite --open --port 5173
if errorlevel 1 (
  echo.
  echo [ERREUR] Le serveur du jeu n'a pas pu demarrer.
  pause
)
