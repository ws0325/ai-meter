# These helpers are used only after the user requests an official login or handoff.
argus_language=$(/usr/bin/defaults read local.aimeter.desktop displayLanguage 2>/dev/null)
if [[ -z "$argus_language" || "$argus_language" == auto ]]; then
  argus_language=$(/usr/bin/defaults read -g AppleLocale 2>/dev/null)
fi
argus_label() {
  case "$argus_language" in
    zh*) print -r -- "$1";;
    ja*) print -r -- "$3";;
    ko*) print -r -- "$4";;
    *) print -r -- "$2";;
  esac
}

# Recheck after Terminal opens. A profile may have been removed in the meantime.
argus_check_profile() {
  local dir="$ARGUS_PROFILE_DIR" prefix="$HOME/Library/Application Support"
  local id="${dir:t}" store="${dir:h:h:h}"
  [[ "$id" =~ '^[0-9a-f]{12}$' && "$dir" == "$store/profiles/$1/$id" ]] || return 1
  [[ "$store" == "$prefix/Argus AI Usage" || "$store" == "$prefix/AI Meter" ]] || return 1
  [[ "$dir" == "${dir:A}" ]] || return 1
  for part in "$dir" "${dir:h}" "${dir:h:h}"; do
    [[ -d "$part" && ! -L "$part" && -O "$part" && $(/usr/bin/stat -f '%Lp' "$part") == 700 ]] || return 1
  done
  unset OPENAI_API_KEY CODEX_API_KEY ANTHROPIC_API_KEY ANTHROPIC_AUTH_TOKEN CLAUDE_CODE_OAUTH_TOKEN GEMINI_API_KEY GOOGLE_API_KEY GOOGLE_APPLICATION_CREDENTIALS
  cd -- "$dir" || return 1
}
