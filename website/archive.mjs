// Zip only the static allowlisted result, with the site entry point at the root.
import { readdir,readFile,writeFile,stat } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join,relative } from 'node:path'
import { createHash } from 'node:crypto'
import { zipSync,unzipSync } from 'fflate'
const base=fileURLToPath(new URL('../.build/qw-site/',import.meta.url))
const dir=join(base,'dist')
const files={}
async function collect(path){
  for(const row of await readdir(path,{withFileTypes:true})){
    const file=join(path,row.name)
    if(row.isDirectory())await collect(file)
    else{
      const key=relative(dir,file).replaceAll('\\','/')
      if(!row.isFile()||!/^(assets\/[A-Za-z0-9._/-]+|[A-Za-z0-9._-]+)$/.test(key)||/\.mjs$|\.map$|\.log$|package\.json/.test(key))throw Error(key)
      files[key]=new Uint8Array(await readFile(file))
    }
  }
}
await collect(dir)
for (const file of ['index.html','en.html','ja.html','ko.html','assets/orbit.webp','wink.js','LICENSE.txt','CREDITS.txt','_headers']) {
  if(!files[file]) throw Error('Missing '+file)
}
const zip=zipSync(files,{level:6})
const recovered=unzipSync(zip)
for (const file of Object.keys(files)){
  if(Buffer.compare(files[file],recovered[file]))throw Error(file)
}
const archive='QuotaWink-site.zip'
const digest=createHash('sha256').update(zip).digest('hex')
await writeFile(join(base,archive),zip)
await writeFile(join(base,archive+'.sha256'),digest+'  '+archive+'\n')
console.log(archive,Object.keys(files).length,'files,', (await stat(join(base,archive))).size,'bytes, verified')
