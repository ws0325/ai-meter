// Only a manual choice is saved. A first visit follows the browser, not an IP address.
(() => {
  'use strict'
  const key = 'quotawink.language'
  const fallback = 'zh-CN'
  const supported = {zh: fallback, en: 'en', ja: 'ja', ko: 'ko'}
  function match(tag) {
    const base = tag?.toLowerCase().split(/[-_]/, 1)[0]
    return Object.hasOwn(supported, base) ? supported[base] : undefined
  }
  function remember(lang) {
    try { localStorage.setItem(key, lang); return true }
    catch { return false }
  }
  const url = new URL(location.href)
  const page = document.documentElement.lang
  function choose() {
    const requested = match(url.searchParams.get('lang'))
    if (requested) return requested
    if (page !== fallback) return page
    try {
      const saved = match(localStorage.getItem(key))
      if (saved) return saved
    } catch { /* Storage can be blocked even when reading. */ }
    const list = navigator.languages?.length ? navigator.languages : [navigator.language]
    for (const tag of list) {
      const lang = match(tag)
      if (lang) return lang
    }
    return fallback
  }
  const lang = choose()
  window.QWLocale = {lang, remember}

  // The homepage switches in place. Guides are separate static documents.
  const topic = document.currentScript.dataset.topic
  if (!topic) return
  if (page !== lang) {
    const target = new URL('./' + topic + (lang === fallback ? '' : '.' + lang) + '.html', url)
    location.replace(target.pathname + url.search + url.hash)
    return
  }
  document.addEventListener('click', event => {
    const link = event.target.closest('footer a[hreflang]')
    if (link) remember(link.hreflang)
  })
})()
