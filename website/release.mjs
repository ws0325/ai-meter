// Checked against the public project release, never against a local ledger.
export const origin = new URL(process.env.SITE_URL || 'https://ws0325.github.io/quotawink/')
if(origin.protocol!=='https:' || origin.username || origin.password || origin.search || origin.hash || !origin.pathname.endsWith('/')) {
  throw Error('SITE_URL must be an HTTPS site root or subdirectory ending in /')
}
export const release = Object.freeze({
  mac:'2.0.1',
  sha256:'70a96c63a7247cd088356cd0db755871adfa0bdd33ffd651d86590a5a7cc424d',
  windows:'1.8.3',
})
export const repo = 'https://github.com/ws0325/quotawink'
export const download=repo+'/releases/download/v'+release.mac+'/QuotaWink-'+release.mac+'-macOS-arm64.dmg'
export const checksums=repo+'/releases/download/v'+release.mac+'/SHA256SUMS-'+release.mac+'.txt'
export const legacy=repo+'/releases/download/v'+release.windows+'/Argus-AI-Usage-'+release.windows+'-Windows-x64.exe'
export const languages=['zh-CN','en','ja','ko']
export const names=['简体中文','English','日本語','한국어']
export const filename=(key,lang)=>key==='home'?(lang==='zh-CN'?'index':lang)+'.html':key+(lang==='zh-CN'?'':'.'+lang)+'.html'
export const absolute=(key,lang)=>new URL(key==='home'&&lang==='zh-CN'?'':filename(key,lang),origin).href
