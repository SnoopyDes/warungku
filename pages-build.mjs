// Cloudflare Pages Advanced Mode. Only dist/ is deployed.
import { isBuiltin } from 'node:module'
import { build } from 'esbuild'
import { mkdir, copyFile, writeFile } from 'node:fs/promises'

const dir = 'dist'
await mkdir(dir, { recursive:true })
await copyFile('public/sw.js', dir+'/sw.js')
const common = {bundle:true, minify:true, target:'es2022', format:'esm', logLevel:'info'}
await build({
  ...common, platform:'browser', jsx:'automatic',
  stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
    import '@fontsource-variable/inter'
    import './app/globals.css'
    import {createRoot} from 'react-dom/client'
    import Page from './app/page'
    createRoot(document.getElementById('app')).render(<Page/>)
  `},
  define:{'process.env.NODE_ENV':'"production"'},
  loader:{'.woff2':'file','.woff':'file'}, outfile:dir+'/warung.js'
})
await writeFile(dir+'/index.html', `<!doctype html>
<html lang="id"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>WarungKu · Inventaris</title>
<link rel="stylesheet" href="/warung.css"></head>
<body><div id="app">Memuat WarungKu…</div><script type="module" src="/warung.js"></script></body></html>`)
await writeFile(dir+'/_routes.json', JSON.stringify({version:1,include:['/api','/api/*'],exclude:[]}))
await writeFile(dir+'/_headers','/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: same-origin\n  X-Frame-Options: DENY\n')
await build({
  ...common, platform:'node', outfile:dir+'/_worker.js',
  banner:{js:'import {createRequire} from "node:module";const require=createRequire("/worker.js");'},
  stdin:{resolveDir:process.cwd(),contents:`
    import { GET, POST } from './app/api/route.ts'
    export default {
      async fetch(request, env){
        const nextUrl=new URL(request.url)
        if(nextUrl.pathname!=='/api'&&nextUrl.pathname!=='/api/')return env.ASSETS.fetch(request)
        if(!['POST','GET'].includes(request.method))return new Response(null,{status:405})
        const cookies={get(name){
          const entry=(request.headers.get('cookie')||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(name+'='))
          return entry ? {value:entry.slice(name.length+1)} : undefined
        }}
        const headers=new Headers(request.headers)
        headers.set('host',nextUrl.host)
        const run=request.method==='POST'?POST:GET
        return run({method:request.method,headers,nextUrl,cookies,text:()=>request.text()})
      }
    }
  `},
  plugins:[{name:'pages-response',setup(b){
    b.onResolve({filter:/^[a-z]/},({path})=>isBuiltin(path)&&!path.startsWith('node:')?{path:'node:'+path,external:true}:undefined)
    b.onResolve({filter:/^next\/server$/},()=>({path:'response',namespace:'pages'}))
    b.onLoad({filter:/.*/,namespace:'pages'},()=>({contents:`
      export const NextResponse={json(data,init){
        const res=Response.json(data,init)
        res.cookies={set(name,value,options){
          res.headers.append('Set-Cookie',name+'='+value+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+options.maxAge)
        }}
        return res
      }}
    `}))
  }}]
})


