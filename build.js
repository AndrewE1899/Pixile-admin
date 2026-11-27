import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {schema} from './src/core.js'
const read=p=>readFileSync(p,'utf8')
const assets=Object.fromEntries(['index.html','app.js','style.css'].map(n=>[n==='index.html'?'/':'/'+n,read('public/'+n)]))
mkdirSync('dist/server',{recursive:true})
writeFileSync('dist/server/index.js',read('src/core.js')+'\n'+read('src/http.js').replace("import {api} from './core.js'",'')+'\nconst assets='+JSON.stringify(assets)+';export default {fetch:(req,env)=>route(req,env,assets)}')
mkdirSync('migrations',{recursive:true});writeFileSync('migrations/0001.sql',schema.join(';\n')+';\n')
