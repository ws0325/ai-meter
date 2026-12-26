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
