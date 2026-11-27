import {DatabaseSync} from 'node:sqlite'
import {schema} from './core.js'
export function database(file){
 const sql=new DatabaseSync(file)
 sql.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000')
 for(const ddl of schema)sql.exec(ddl)
 function statement(query,args=[]){
  const st=sql.prepare(query)
  return {bind:(...values)=>statement(query,values),first:()=>st.get(...args),all:()=>({results:st.all(...args)}),run:()=>st.run(...args)}
 }
 return {sql,prepare:query=>statement(query),batch:commands=>{sql.exec('BEGIN IMMEDIATE');try{commands.forEach(c=>c.run());sql.exec('COMMIT')}catch(e){sql.exec('ROLLBACK');throw e}}}
}
