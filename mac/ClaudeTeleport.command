#!/bin/zsh -f
cd -- "$HOME" || exit 1
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
if ! command -v claude >/dev/null; then
  print '未找到 Claude Code，请先安装官方 CLI。'
  exit 1
fi
repo=$(/usr/bin/osascript -e 'POSIX path of (choose folder with prompt "选择云端会话对应的本地 Git 仓库。Claude 可能切换分支并保存对话副本，请先保存修改。")') || exit 0
[[ -n "$repo" ]] && cd -- "$repo" || exit 1
if [[ "$(/usr/bin/git rev-parse --is-inside-work-tree 2>/dev/null)" != true ]]; then
  print '所选文件夹不是 Git 工作区，已取消。'
  exit 1
fi
print '请在 Claude 官方会话列表选择要接回的会话。Argus AI Usage 仅核对落盘的用量。'
exec claude --teleport
