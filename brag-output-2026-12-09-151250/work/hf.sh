#!/bin/bash
W=/c/app_sipra_2/sipra-practicas-main/brag-output-2026-12-09-151250/work
export PATH="$W/venv/Lib/site-packages/static_ffmpeg/bin/win32:$W/venv/Scripts:$PATH"
export HYPERFRAMES_FFMPEG_PATH="C:/app_sipra_2/sipra-practicas-main/brag-output-2026-12-09-151250/work/venv/Lib/site-packages/static_ffmpeg/bin/win32/ffmpeg.EXE"
export HYPERFRAMES_FFPROBE_PATH="C:/app_sipra_2/sipra-practicas-main/brag-output-2026-12-09-151250/work/venv/Lib/site-packages/static_ffmpeg/bin/win32/ffprobe.EXE"
export HYPERFRAMES_PYTHON="C:/app_sipra_2/sipra-practicas-main/brag-output-2026-12-09-151250/work/venv/Scripts/python.exe"
exec node /c/Users/haider_bello/AppData/Local/npm-cache/_npx/702923228c2ce1e6/node_modules/hyperframes/dist/skills/hyperframes/scripts/plugin-cli.mjs "$@"
