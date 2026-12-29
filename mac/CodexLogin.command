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
argus_label '在 Codex 官方页面完成登录，回到 QuotaWink 后自动刷新' \
  'Sign in with Codex. Then return to QuotaWink to verify the limits.' \
  'Codex でログイン後、QuotaWink に戻り使用枠を確認してください。' \
  'Codex로 로그인한 후 QuotaWink로 돌아가 한도를 확인하세요.'
if [[ -n "$ARGUS_PROFILE_DIR" ]]; then
  argus_check_profile codex || exit 1
  export CODEX_HOME="$ARGUS_PROFILE_DIR"
  exec codex -c 'cli_auth_credentials_store="file"' login
fi
exec codex login
