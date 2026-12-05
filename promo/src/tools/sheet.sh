#!/bin/sh
# 用法：tools/sheet.sh <输出.jpg> <列x行> t1 t2 …   先导出静帧，再拼成一张图检查
out=$1; tile=$2; shift 2
cd "$(dirname "$0")/.."
node tools/render.mjs promo --frames "$(echo "$@" | tr ' ' ',')" 2>&1 | grep -v 404
args=""; n=0
for t in "$@"; do args="$args -i videos/promo/build/frames/t$(printf '%06.2f' "$t").jpg"; n=$((n+1)); done
ffmpeg -y -loglevel error $args -filter_complex "concat=n=$n:v=1:a=0,scale=432:-1,tile=$tile" -frames:v 1 "$out"
