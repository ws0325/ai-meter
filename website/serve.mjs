/** Loopback-only preview of the actual upload directory, including its security policy. */
import {createServer} from 'node:http'
import {createReadStream} from 'node:fs'
import {readFile,realpath,stat} from 'node:fs/promises'
import {extname,resolve,sep} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
const dist=fileURLToPath(new URL('../.build/qw-site/dist',import.meta.url))
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.svg':'image/svg+xml','.jpg':'image/jpeg','.png':'image/png','.webp':'image/webp','.txt':'text/plain; charset=utf-8','.xml':'application/xml; charset=utf-8'}
export async function preview(port=0,dir=dist){
  const root=await realpath(dir)
  const headers=Object.fromEntries((await readFile(resolve(root,'_headers'),'utf8')).split('/assets/*')[0].split('\n').filter(s=>s.includes(': ')).map(s=>{const split=s.indexOf(': ');return [s.slice(0,split).trim(),s.slice(split+2)]}))
  const server=createServer(async(req,res)=>{
    const empty=status=>{res.writeHead(status);res.end()}
    try {
      if(!['GET','HEAD'].includes(req.method))return empty(405)
      const url=new URL(req.url,'http://127.0.0.1')
      const path=decodeURIComponent(url.pathname)
      if(path.includes('/.')||path.includes('\\')||path.includes('\0'))return empty(400)
      const relative=(path==='/'||path==='/night.html')?'/index.html':path
      const [file,code]=await realpath(resolve(root,'.'+relative)).then(f=>[f,200],()=>[resolve(root,'404.html'),404])
      const mime=types[extname(file)]
      const info=await stat(file)
      if(!file.startsWith(root+sep)||!mime||!info.isFile())return empty(404)
      const etag='"'+Math.floor(info.mtimeMs)+'-'+info.size+'"'
      if(req.headers['if-none-match']===etag)return empty(304)
      res.writeHead(code,{...headers,'Cache-Control':'no-cache','Content-Type':mime,'Content-Length':info.size,ETag:etag})
      if(req.method==='HEAD')res.end()
      else createReadStream(file).on('error',()=>res.destroy()).pipe(res)
    }catch{empty(400)}
  })
  await new Promise((ok,fail)=>server.once('error',fail).listen(port,'127.0.0.1',ok))
  return {url:'http://127.0.0.1:'+server.address().port+'/',stop:()=>server.close()}
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  const site=await preview(Number(process.env.PORT||4188))
  console.log(site.url)
}
