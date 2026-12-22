const {chromium}=require(require.resolve('playwright-core',{paths:[__dirname,process.cwd()+'/.turbo/jury-check']})),assert=require('node:assert/strict')
// Run with local web (3910), API (3911), Chrome and playwright-core on a disposable database.
const live=process.argv.includes('--live')
const roles=['Admin','Host','Juez','Juez','Juez','Juez','Juez','MC','MC','Público']
const aliases=['Arena','Voz','Uno','Dos','Tres','Cuatro','Cinco','Norte','Sur','Grada']
const solo=process.argv.includes('--solo'), mixed=process.argv.includes('--mixed')
const edge=solo||mixed
if(edge) for(const list of [aliases,roles]) list.splice(solo?3:5,solo?4:2)
const states=[],pages=[],errors=[],btn=(p,name)=>p.getByRole('button',{name,exact:typeof name==='string'}), click=(p,n)=>btn(p,n).click()
async function wait(fn){for(let i=0;i<200;i++){if(fn())return;await new Promise(r=>setTimeout(r,100))}throw Error(String(fn))}
async function score(p,field,value){
 if(await field.getAttribute('data-cell')){
   await field.click()
   await p.locator('[data-note="'+value+'"]').click()
 }else await field.selectOption(value)
}
async function restoredSheet(p,value){
 await p.locator('[data-cell]').first().waitFor()
 assert.equal(await btn(p,'Compacta').getAttribute('aria-pressed'),'true')
 assert((await p.locator('[data-cell]').first().innerText()).endsWith(value))
}
async function chooseLayout(p){
 await btn(p,'Táctil').waitFor()
 for(const [width,name] of [[390,'Táctil'],[900,'Compacta'],[1366,'Profesional']]){
   await p.setViewportSize({width,height:844})
   await p.getByRole('button',{name,pressed:true}).waitFor()
 }
 await click(p,'Compacta')
 await p.setViewportSize({width:390,height:844})
}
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
 for(let i=0;i<roles.length;i++){
 const mobile=[1,2,4,6,7,9].includes(i)
 const p=await browser.newPage(mobile?{viewport:{width:390,height:844},isMobile:true,hasTouch:true}:{viewport:{width:1366,height:840}})
 if(edge && i===1) await p.addInitScript(()=>{
   // Accelerate timed turns using the host's authorized phase control.
   window.WebSocket=class extends WebSocket{
     constructor(...args){super(...args);if(String(args[0]).includes('/socket.io/'))window.hostSocket=this}
   }
 })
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
 const res=await p.request.post('http://127.0.0.1:3911/api/battles',{data:{mode:{individual:true,plan:{rounds:mixed?[r,{exchange:4,entries:3,content:'concepto'},{exchange:12,entries:1,content:'easy'},{exchange:16,entries:1,content:'libre'},{exchange:4,entries:3,content:'deluxe'}]:[r],tie:r,limit:solo?0:mixed?2:1,criterion:'majority',margin:0}}}})
 assert(res.ok());id=(await res.json()).id
 }
 await p.addInitScript(({id,alias})=>location.protocol==="http:"&&sessionStorage.setItem('battle_pending_'+id,JSON.stringify({alias})),{id,alias:aliases[i]})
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
 if(edge){
   const judges=pages.slice(2,-3)
   const current=()=>states[1]
   const phase=async()=>{const token=current().phaseToken
     await h.evaluate(phaseToken=>window.hostSocket.send('42'+JSON.stringify(['battle:next_phase',{phaseToken}])),token)
     await wait(()=>current().phaseToken!==token)
   }
   for(const [i,p] of judges.entries()){
     await click(p,['Clásica FMS','Rondas ganadas','Voto libre'][i])
     await click(p,'Estoy listo')
   }
   await chooseLayout(j)
   await click(a,'Iniciar batalla')
   for(let rep=0;rep<=(mixed?2:0);rep++){
     await click(h,'Lanzar moneda')
     await wait(()=>current().mode.coin?.winner)
     const winner=current().members.find(t=>t.userId===current().mode.coin.winner)
     await click(pages[aliases.indexOf(winner.alias)],'Empezar')
     await wait(()=>current().mode.coin?.opener)
     const rounds=rep||solo?1:5
     for(let round=0;round<rounds;round++){
       await wait(()=>current().currentRound===round+1)
       if(current().roundPhase==='countdown')await phase()
       if(!rep){
         for(const [i,p] of judges.slice(0,2).entries()){
           const fields=p.locator('fieldset select:visible, [data-cell]:visible')
           await wait(()=>states[2+i].currentRound===round+1)
           await fields.first().waitFor()
           const count=i?2:[8,10,10,28,10][round]
           assert.equal(await fields.count(),count)
           for(let q=0;q<count;q++){
             const value=i?(q?'8':'7'):'2.5'
             await score(p,fields.nth(q),value)
             await wait(()=>Object.values(states[2+i].jury.sheets)[0].notes[[round,Number(q>=count/2),q%(count/2)].join('-')]===Number(value))
           }
           if(i===0 && round===0){
             await click(p,'Táctil')
             await click(p,'Norte')
             await p.locator('[data-cell="0-0-0"]').click()
             await p.locator('[data-note="0"]').click()
             await wait(()=>Object.values(states[2].jury.sheets)[0].notes['0-0-0']===0)
             await click(p,'Profesional')
             await click(p,'Deshacer')
             await wait(()=>Object.values(states[2].jury.sheets)[0].notes['0-0-0']===2.5)
             await click(p,'Compacta')
           }
           assert((await fields.first().boundingBox()).height>=44,'Las casillas deben tener al menos 44 px')
           if(round===0||round===3)await p.screenshot({path:'.turbo/jury-check/sheet-'+round+'-'+i+'.png',fullPage:true})
         }
         if(mixed&&round===0){
           await Promise.all([j,k].map(p=>p.context().setOffline(true)))
           await Promise.all([j,k].map(p=>p.goto('about:blank')))
           await wait(()=>current().members.filter(t=>t.roles.includes('judge')&&!t.connected).length===2)
           for(const p of [j,k]){
             await p.context().setOffline(false)
             await p.goto('http://127.0.0.1:3910/battle/'+id)
             if(p===j)await restoredSheet(p,'2.5');else assert.equal(await p.locator('fieldset select').first().inputValue(),'7')
           }
         }
       }
       await check('round '+round+' replica '+rep)
       while(!['voting','round_result'].includes(current().roundPhase)){
         if(current().roundPhase==='pause'&&current().mode.turnStructure==='round_trip'&&current().turnSequenceIndex===1){
           await click(h,'Iniciar vuelta')
           await wait(()=>current().roundPhase!=='pause')
         }else await phase()
       }
       if(round+1<rounds)await click(a,'Siguiente ronda')
     }
     await wait(()=>states.every(b=>b.roundPhase==='voting'))
     for(const [i,p] of judges.entries()){
       if(solo||rep||i===2){
         if(solo||rep===2)assert.equal(await btn(p,'Réplica').count(),0)
         await click(p,rep===1?'Réplica':'Norte')
       }
       await click(p,/Confirmar (planilla|voto)/)
     }
     await wait(()=>states.every(b=>b.roundPhase==='round_result'))
     const last=current().roundResults.at(-1)
     assert.equal(last.judgeVotes.length,judges.length)
     if(mixed&&rep<2){
       assert(!last.winnerId)
       await click(a,'Preparar réplica')
       await wait(()=>current().replicaCount===rep+1)
     }else{
       assert.equal(current().participants.find(t=>t.userId===last.winnerId).alias,'Norte')
       await click(a,'Continuar al resultado')
     }
   }
   await wait(()=>states.every(b=>b.status==='finished'))
   await check('finished')
   assert.deepEqual(errors,[])
   console.log('PASS')
   return
 }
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
 await chooseLayout(j)
 assert.equal(await btn(n,'Táctil').getAttribute('aria-pressed'),'true')
 await click(n,'Profesional')
 await check('lobby')
 await click(a,'Iniciar batalla')
 await click(h,'Lanzar moneda')
 await wait(()=>states[7].mode.coin?.winner)
 await click(states[7].mode.coin.winner===states[7].members.find(t=>t.alias==='Norte').userId?x:y,'Empezar')
 await btn(h,'Entrada completada').waitFor()
 await check('battle')
 for(const p of [j,k,l,n]){
 const fields=p.locator('fieldset select:visible, [data-cell]:visible'),len=await fields.count()
 assert.equal(len,p===j||p===n?8:2)
 for(let i=0;i<len;i++){
 const value=(i<len/2)!==(p===n)?'3':'2'
 await score(p,fields.nth(i),value)
 await wait(()=>Object.keys(Object.values(states[pages.indexOf(p)].jury.sheets)[0].notes).length===i+1)
 }
 }
 if(live)await wait(()=>Object.values(states[9].jury.sheets).filter(s=>Object.keys(s.notes).length).length===4)
 await j.reload()
 await restoredSheet(j,'3')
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
