import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {schema} from './src/core.js'
const read=p=>readFileSync(p,'utf8')
const assets=Object.fromEntries(['index.html','app.js','gate.js','style.css'].map(n=>[n==='index.html'?'/':'/'+n,read('public/'+n)]))
mkdirSync('dist/server',{recursive:true})
const {build}=await import('esbuild')
await build({stdin:{contents:"import {route} from './src/http.js';import {runDueChecks} from './src/monitor.js';import {checkProvider} from './src/provider-check.js';const assets="+JSON.stringify(assets)+";export default {fetch(req,env,ctx){if(env.DB && new URL(req.url).pathname==='/' && req.method==='GET')ctx.waitUntil(runDueChecks(env));if(env.PIXILE_OIDC_CHECK && new URL(req.url).pathname==='/')ctx.waitUntil(checkProvider(env));return route(req,env,assets)}}",resolveDir:process.cwd()},bundle:true,format:'esm',platform:'browser',target:'es2022',outfile:'dist/server/index.js'})
mkdirSync('migrations',{recursive:true});writeFileSync('migrations/0001.sql',schema.join(';\n')+';\n');mkdirSync('drizzle',{recursive:true});writeFileSync('drizzle/0001_control.sql',schema.join(';\n')+';\n')
