@echo off
rem NK15068 in BMX Streets: copy the kit into the community SDK V2, build the map with Unity in the
rem background, and install it in Documents\BMX Streets\Maps\NK15068. Double-click, or run:
rem   build-nk15068.bat "C:\path\to\SDK-MapCreateV2"
rem Needs Unity 2022.3.0f1 from Unity Hub, signed in with a (free) Personal licence.
setlocal
set "KIT=%~dp0"
set "PROJECT=%~1"
if "%PROJECT%"=="" set "PROJECT=C:\BMX\SDK-MapCreateV2"
set "UNITY=C:\Program Files\Unity\Hub\Editor\2022.3.0f1\Editor\Unity.exe"
if not exist "%UNITY%" (
  echo Unity 2022.3.0f1 was not found at "%UNITY%".
  echo Install exactly that version from Unity Hub ^(Installs ^> Install Editor ^> Archive^), then run this again.
  pause & exit /b 1
)
if not exist "%PROJECT%\Assets\SDK.unity" (
  echo The SDK V2 project was not found at "%PROJECT%".
  echo Unzip SDK-MapCreateV2.zip to C:\BMX, or run: build-nk15068.bat "C:\where\it\is\SDK-MapCreateV2"
  pause & exit /b 1
)
echo Copying the New Kensington files into the SDK...
xcopy /E /I /Y "%KIT%Assets" "%PROJECT%\Assets" >nul || (echo Copy failed. & pause & exit /b 1)
echo Building with Unity. The first run imports the whole project and can take 10 to 30 minutes...
"%UNITY%" -batchmode -quit -projectPath "%PROJECT%" -executeMethod NK15068MapSetup.BatchSetupAndBuild -logFile "%KIT%nk15068-build.log"
set "RESULT=%ERRORLEVEL%"
findstr /C:"NK15068:" "%KIT%nk15068-build.log"
if not "%RESULT%"=="0" (
  echo Unity stopped with an error ^(%RESULT%^). Send nk15068-build.log from this folder to Claude.
  pause & exit /b %RESULT%
)
echo.
echo Done. Start BMX Streets, pause, open the map list and pick nk15068.
echo If it is not listed, send nk15068-build.log from this folder to Claude.
pause
