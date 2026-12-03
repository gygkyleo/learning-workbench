#!/bin/sh
# 生成 FC 上传用 code.zip：代码 + 依赖 + 前端 + linux-x64 Node22（.env 不入包）
set -e
cd "$(dirname "$0")/.."
rm -f code.zip
zip -r -q code.zip server.js start.sh bin/node-linux seed public node_modules package.json \
  -x "*.DS_Store" "*/.DS_Store"
echo "code.zip 生成完成: $(du -h code.zip | cut -f1)"
