// Checked against the public project release, never against a local ledger.
export const origin = new URL(process.env.SITE_URL || 'https://ws0325.github.io/quotawink/')
if(origin.protocol!=='https:' || origin.username || origin.password || origin.search || origin.hash || !origin.pathname.endsWith('/')) {
  throw Error('SITE_URL must be an HTTPS site root or subdirectory ending in /')
}
export const release = Object.freeze({
  mac:'2.0.2',
  sha256:'aec2012fbe8835acd6c4a75c45ab38e43bf852c139a5b19b0f7a1d28fc05131f',
  windows:'2.0.2',
})
export const repo = 'https://github.com/ws0325/quotawink'
export const download=repo+'/releases/download/v'+release.mac+'/QuotaWink-'+release.mac+'-macOS-arm64.dmg'
const manifest=version=>repo+'/releases/download/v'+version+'/SHA256SUMS-'+version+'.txt'
export const checksums=manifest(release.mac)
export const windowsChecksums=manifest(release.windows)
// Existing Windows updaters use this exact installer name.
export const windowsDownload=repo+'/releases/download/v'+release.windows+'/Argus-AI-Usage-'+release.windows+'-Windows-x64.exe'
export const languages=['zh-CN','en','ja','ko']
export const names=['简体中文','English','日本語','한국어']
export const filename=(key,lang)=>key==='home'?(lang==='zh-CN'?'index':lang)+'.html':key+(lang==='zh-CN'?'':'.'+lang)+'.html'
export const absolute=(key,lang)=>new URL(key==='home'&&lang==='zh-CN'?'':filename(key,lang),origin).href
