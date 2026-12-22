const {chromium}=require(require.resolve('playwright-core',{paths:[__dirname,process.cwd()+'/.turbo/jury-check']})),assert=require('node:assert/strict')
// Run with local web (3910), API (3911), Chrome and playwright-core on a disposable database.
const live=process.argv.includes('--live')
const roles=['Admin','Host','Juez','Juez','Juez','Juez','Juez','MC','MC','Público']
const aliases=['Arena','Voz','Uno','Dos','Tres','Cuatro','Cinco','Norte','Sur','Grada']
const states=[],pages=[],errors=[],btn=(p,name)=>p.getByRole('button',{name,exact:typeof name==='string'}), click=(p,n)=>btn(p,n).click()
async function wait(fn){for(let i=0;i<200;i++){if(fn())return;await new Promise(r=>setTimeout(r,100))}throw Error(String(fn))}
async function check(stage){
 for(const [i,p] of pages.entries()){
 if(p.isClosed())continue
 const diff=await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth)
 if(diff>0)errors.push([stage,i,diff])
 }
 console.log(stage,errors)
}
;(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true})
 try{
 let id
 for(let i=0;i<10;i++){
 const mobile=[1,2,4,6,7,9].includes(i)
 const p=await browser.newPage(mobile?{viewport:{width:390,height:844},isMobile:true,hasTouch:true}:{viewport:{width:1366,height:840}})
 pages.push(p);p.setDefaultTimeout(12000)
 p.on('pageerror',e=>errors.push(e.message.slice(0,80)))
 p.on('websocket',w=>w.on('framereceived',({payload:t})=>{
 if(typeof t!=='string'||!t.startsWith('42['))return
 const [event,b]=JSON.parse(t.slice(2))
 if(event==='battle:error')console.log(i,b.message)
 if(event!=='battle:state')return
 states[i]=b
 if(b.jury&&!(live&&(i===9||b.jury.sheets[b.members.find(m=>m.alias===aliases[i])?.userId]?.vote))&&Object.keys(b.jury.sheets).some(k=>k!==b.members.find(m=>m.alias===aliases[i])?.userId)) errors.push('foreign sheet '+i)
 if(b.preview&&i!==1&&!(live&&i===0&&pages[1]?.isClosed())) errors.push('preview '+i)
 }))
 if(!i){
 const r={exchange:8,entries:1,content:'libre'}
 const res=await p.request.post('http://127.0.0.1:3911/api/battles',{data:{mode:{individual:true,plan:{rounds:[r],tie:r,limit:1,criterion:'majority',margin:0}}}})
 assert(res.ok());id=(await res.json()).id
 }
 await p.addInitScript(({id,alias})=>sessionStorage.setItem('battle_pending_'+id,JSON.stringify({alias})),{id,alias:aliases[i]})
 await p.goto('http://127.0.0.1:3910/battle/'+id,{timeout:45000})
 await wait(()=>states[i]?.members.some(m=>m.alias===aliases[i]))
 if(i){
 const a=pages[0]
 await a.locator('.lobby-person-tile').filter({hasText:aliases[i]}).click()
 await click(a.getByRole('dialog'),roles[i])
 await wait(()=>states[i].members.find(m=>m.alias===aliases[i]).roles.length)
 await a.keyboard.press('Escape')
 }
 }
 const [a,h,j,k,l,m,n,x,y,v]=pages
 await a.getByLabel(/Anuncio manual/).click()
 await wait(()=>states.every(b=>b.mode.manualAnnouncement))
 if(live){
 await a.getByLabel(/Mostrar notas/).click()
 await wait(()=>states.every(b=>b.mode.liveVotes))
 }
 assert(await btn(a,'Iniciar batalla').isDisabled())
 for(const [i,method] of ['Clásica FMS','Rondas ganadas','Puntaje acumulado','Voto libre','Clásica FMS'].entries()){
 await click(pages[i+2],method);await click(pages[i+2],'Estoy listo')
 }
 await wait(()=>states.every(b=>b.progress.every(p=>p.ready)))
 await check('lobby')
 await click(a,'Iniciar batalla')
 await click(h,'Lanzar moneda')
 await wait(()=>states[7].mode.coin?.winner)
 await click(states[7].mode.coin.winner===states[7].members.find(t=>t.alias==='Norte').userId?x:y,'Empezar')
 await btn(h,'Entrada completada').waitFor()
 await check('battle')
 for(const p of [j,k,l,n]){
 const fields=p.locator('fieldset select'),len=await fields.count()
 assert.equal(len,p===j||p===n?8:2)
 for(let i=0;i<len;i++){
 const value=(i<len/2)!==(p===n)?'3':'2'
 await fields.nth(i).selectOption(value)
 await wait(()=>Object.keys(Object.values(states[pages.indexOf(p)].jury.sheets)[0].notes).length===i+1)
 }
 }
 if(live)await wait(()=>Object.values(states[9].jury.sheets).filter(s=>Object.keys(s.notes).length).length===4)
 await j.reload()
 await j.locator('fieldset select').first().waitFor()
 assert.equal(await j.locator('fieldset select').first().inputValue(),'3')
 await click(h,'Entrada completada')
 await wait(()=>states[1].roundPhase==='pause')
 await click(h,'Entrada completada')
 await wait(()=>states.every(b=>b.roundPhase==='voting'))
 await click(m,'Sur')
 for(const p of [j,k,l,m,n])await click(p,/Confirmar (planilla|voto)/)
 await wait(()=>states[1].preview)
 await check('pending')
 for(const b of states){assert.equal(b.roundResults.length,0);assert.deepEqual(b.totalScores,{})}
 if(live){
 await h.close()
 await wait(()=>states[0].preview)
 delete states[1]
 }
 await click(live?a:h,'Veredicto anunciado')
 await wait(()=>states.every(b=>b.roundResults.length))
 for(const b of states.filter(Boolean)){
 const result=b.roundResults[0]
 assert.equal(result.judgeVotes.length,5)
 assert.equal(result.scores[result.winnerId],3)
 assert.equal(b.participants.find(t=>t.userId===result.winnerId).alias,'Norte')
 }
 await click(a,'Continuar al resultado')
 await wait(()=>states.every(b=>b.status==='finished'))
 for(const p of pages.filter(p=>!p.isClosed()))await p.getByText('Batalla finalizada',{exact:true}).waitFor()
 await check('finished')
 assert.deepEqual(errors,[])
 console.log('PASS')
 }catch(e){console.log('sessions',pages.length,states[0]?.roundPhase,errors, (await pages.at(-1).locator('body').innerText()).slice(0,320));throw e}finally{await browser.close()}
})()
