#!/bin/sh
# 사용: send.sh <js파일> <토큰>   — srv.js 에 그 파일의 본문을 보내 실행하고 결과(JSON 글자)를 찍는다
# 토큰은 주소가 아니라 X-Token 머리로 보낸다(srv.js 가 주소 "/" 와 POST 만 받는다)
curl -s --max-time 170 -X POST -H "X-Token: ${2:?토큰이 필요합니다}" --data-binary "@$1" "http://127.0.0.1:18731/"
