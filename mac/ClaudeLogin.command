#!/bin/zsh -f
source "${0:A:h}/CommandLabels.zsh" || exit 1
cd -- "$HOME" || exit 1
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
if ! command -v claude >/dev/null; then
  argus_label '未找到 Claude Code，请先安装官方 CLI。' \
  'Install the official Claude Code CLI first.' \
  '先に公式の Claude Code CLI をインストールしてください。' \
  '먼저 공식 Claude Code CLI를 설치하세요.'
  exit 1
fi
argus_label '由 Claude Code 官方程序完成登录。完成后回到 Argus AI Usage 检查登录状态。' \
  'Sign in with Claude Code. Then return to Argus AI Usage to check the connection.' \
  'Claude Code でログイン後、Argus AI Usage に戻り接続を確認してください。' \
  'Claude Code로 로그인한 후 Argus AI Usage로 돌아가 연결을 확인하세요.'
exec claude auth login --claudeai
