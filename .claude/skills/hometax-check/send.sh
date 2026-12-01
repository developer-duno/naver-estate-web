#!/bin/sh
# 사용: send.sh <js파일> <토큰>   — srv.js 에 그 파일의 본문을 보내 실행하고 결과(JSON 글자)를 찍는다
curl -s --max-time 170 -X POST --data-binary "@$1" "http://127.0.0.1:18731/${2:?토큰이 필요합니다}"
