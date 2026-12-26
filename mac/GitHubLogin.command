#!/bin/zsh -f
cd -- "$HOME" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:$HOME/.local/bin"
if ! command -v gh >/dev/null; then
  print 'Install GitHub CLI first. https://cli.github.com/'
  exit 1
fi
exec gh auth login --web --hostname github.com --git-protocol https --skip-ssh-key
