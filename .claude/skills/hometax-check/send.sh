#!/bin/sh
# 사용: send.sh <js파일> <토큰 파일>   — srv.js 에 그 파일의 본문을 보내 실행하고 결과(JSON 글자)를 찍는다
# 토큰은 주소가 아니라 X-Token 머리로 보낸다(srv.js 가 주소 "/" 와 POST 만 받는다)
# 토큰 값은 명령줄에 두지 않는다(프로세스 목록에 보이므로) — 셸 내장 read 로 파일에서 읽어 머리 파일에 적고 curl -H @파일 로 넘긴다
f="${2:?토큰 파일이 필요합니다(srv.js 가 만든 <저장 폴더>/token.txt)}"
IFS= read -r T < "$f" || [ -n "$T" ] || { echo "토큰 파일을 못 읽었습니다: $f" >&2; exit 2; }
h="$f.hdr"
trap 'rm -f "$h"' EXIT
(umask 077 && printf 'X-Token: %s\n' "$T" > "$h")
curl -s --max-time 170 -X POST -H "@$h" --data-binary "@$1" "http://127.0.0.1:18731/"
