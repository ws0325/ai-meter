export const languages = ['auto', 'zh-Hans', 'en', 'ja', 'ko'] as const
export type Language = (typeof languages)[number]
export type DisplayLanguage = Exclude<Language, 'auto'>
export function displayLanguage(choice: Language = 'auto', preferred = 'en'): DisplayLanguage {
  if (choice !== 'auto') return choice
  switch (preferred.toLowerCase().split(/[-_]/)[0]) {
    case 'zh':
      return 'zh-Hans'
    case 'ja':
      return 'ja'
    case 'ko':
      return 'ko'
    default:
      return 'en'
  }
}
export const languageNames = { 'zh-Hans': '简体中文', en: 'English', ja: '日本語', ko: '한국어' }
