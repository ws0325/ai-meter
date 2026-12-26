#!/bin/zsh -f
cd -- "$HOME" || exit 1
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
if ! command -v claude >/dev/null; then
  print '未找到 Claude Code，请先安装官方 CLI。'
  exit 1
fi
print '由 Claude Code 官方程序完成登录。完成后回到 Argus AI Usage 检查登录状态。'
exec claude auth login --claudeai
