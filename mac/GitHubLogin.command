#!/bin/zsh -f
source "${0:A:h}/CommandLabels.zsh" || exit 1
cd -- "$HOME" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:$HOME/.local/bin"
if ! command -v gh >/dev/null; then
  argus_label '请先安装 GitHub CLI。https://cli.github.com/' \
  'Install GitHub CLI first. https://cli.github.com/' \
  '先に GitHub CLI をインストールしてください。https://cli.github.com/' \
  '먼저 GitHub CLI를 설치하세요. https://cli.github.com/'
  exit 1
fi
exec gh auth login --web --hostname github.com --git-protocol https --skip-ssh-key
