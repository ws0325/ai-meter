#!/bin/zsh -f
cd -- "$HOME" || exit 1
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
if ! command -v codex >/dev/null; then
  print '请先安装 Codex 官方 CLI。'
  exit 1
fi
print '由 Codex 官方客户端完成登录。回到 Argus AI Usage 后点击「核实额度」。'
exec codex login
