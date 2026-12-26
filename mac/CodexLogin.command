#!/bin/zsh -f
source "${0:A:h}/CommandLabels.zsh" || exit 1
cd -- "$HOME" || exit 1
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
if ! command -v codex >/dev/null; then
  argus_label '请先安装 Codex 官方 CLI。' \
  'Install the official Codex CLI first.' \
  '先に公式の Codex CLI をインストールしてください。' \
  '먼저 공식 Codex CLI를 설치하세요.'
  exit 1
fi
argus_label '由 Codex 官方客户端完成登录。回到 Argus AI Usage 后点击「核实额度」。' \
  'Sign in with Codex. Then return to Argus AI Usage to verify the limits.' \
  'Codex でログイン後、Argus AI Usage に戻り使用枠を確認してください。' \
  'Codex로 로그인한 후 Argus AI Usage로 돌아가 한도를 확인하세요.'
exec codex login
