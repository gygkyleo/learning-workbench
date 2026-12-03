#!/bin/sh
# 优先使用包内 Node 22（linux-x64）；沙箱内置 Node 过老不支持 ESM
case "$(uname -s)" in
  Linux*)  NODE=bin/node-linux ;;
  Darwin*) NODE=node ;;
  *) NODE=node ;;
esac
# 运行时解压内嵌压缩版二进制（FC 代码包解出后无 xz/j2 工具链，故放明文）
exec "$NODE" server.js
