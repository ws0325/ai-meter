#!/bin/zsh -f
source "${0:A:h}/CommandLabels.zsh" || exit 1
cd -- "$HOME" || exit 1
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
if ! command -v agy >/dev/null; then
  argus_label '请先安装 Antigravity CLI。' \
  'Install the Antigravity CLI first.' \
  '先に Antigravity CLI をインストールしてください。' \
  '먼저 Antigravity CLI를 설치하세요.'
  exit 1
fi
if [[ -n "$ARGUS_PROFILE_DIR" ]]; then
  argus_check_profile gemini || exit 1
  export HOME="$ARGUS_PROFILE_DIR"
  exec agy --no-server login
fi
exec agy login
