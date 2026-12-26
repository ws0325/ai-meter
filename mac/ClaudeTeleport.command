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
prompt_text=$(argus_label '选择对应的本地 Git 仓库。Claude 可能切换分支并保存对话副本，请先保存修改。' 'Choose the local Git repository. Save your work first. Claude may switch branches and copy the conversation.' 'ローカルの Git リポジトリを選択してください。Claude がブランチを切り替えて会話を複製する場合があります。先に変更を保存してください。' '로컬 Git 저장소를 선택하세요. Claude가 브랜치를 전환하고 대화 사본을 저장할 수 있으니 먼저 변경 사항을 저장하세요.')
repo=$(/usr/bin/osascript -e 'on run args' -e 'return POSIX path of (choose folder with prompt (item 1 of args))' -e 'end run' "$prompt_text") || exit 0
[[ -n "$repo" ]] && cd -- "$repo" || exit 1
if [[ "$(/usr/bin/git rev-parse --is-inside-work-tree 2>/dev/null)" != true ]]; then
  argus_label '所选文件夹不是 Git 工作区，已取消。' \
  'The selected folder is not a Git working tree. Cancelled.' \
  '選択したフォルダは Git 作業ツリーではないため中止しました。' \
  '선택한 폴더가 Git 작업 트리가 아니므로 취소했습니다.'
  exit 1
fi
argus_label '请在 Claude 官方会话列表选择要接回的会话。Argus AI Usage 仅核对落盘的用量。' \
  'Select a session in Claude. Argus AI Usage reads the usage saved locally.' \
  'Claude でセッションを選択してください。Argus AI Usage はローカルに記録された使用量を確認します。' \
  'Claude에서 세션을 선택하세요. Argus AI Usage는 로컬에 저장된 사용량을 확인합니다.'
exec claude --teleport
