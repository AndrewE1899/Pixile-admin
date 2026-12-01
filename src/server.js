import http from 'node:http'
import {mkdirSync,readFileSync} from 'node:fs'
import {database} from './sqlite.js'
import {route} from './http.js'
process.umask(0o077)
mkdirSync('data',{recursive:true})
const DB=database(process.env.DATABASE_PATH||'data/control.sqlite')
const assets=Object.fromEntries(['index.html','app.js','gate.js','style.css'].map(n=>[n==='index.html'?'/':'/'+n,readFileSync('public/'+n,'utf8')]))
http.createServer(async(req,res)=>{
 try{
 const origin=process.env.ORIGIN||'http://localhost:3000'
 let size=0,body=[];for await(const chunk of req){size+=chunk.length;if(size>16384){res.writeHead(413).end();return}body.push(chunk)}
 const url=new URL(req.url,origin);if(url.origin!==origin){res.writeHead(400).end();return}
 const h=new Headers(req.headers);h.set('cf-connecting-ip',req.socket.remoteAddress)
 const r=await route(new Request(url,{method:req.method,headers:h,...(body.length?{body:Buffer.concat(body)}:{})}),{...process.env,ORIGIN:origin,DB},assets)
 const responseHeaders=Object.fromEntries(r.headers);if(r.headers.has('set-cookie'))responseHeaders['set-cookie']=r.headers.getSetCookie();res.writeHead(r.status,responseHeaders);res.end(await r.text())
 }catch{res.writeHead(400).end('Request rejected')}
}).listen(Number(process.env.PORT||(process.argv.includes('--port')?process.argv[process.argv.indexOf('--port')+1]:3000)),process.env.BIND_ADDRESS||'127.0.0.1')
