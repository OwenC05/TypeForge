import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { createServer } from 'vite';
import { installSyntheticDatabase, launchBrowser } from './browser-engine.mjs';

const port = Number(process.env.BROWSER_PORT ?? 5491), base = 'http://127.0.0.1:' + port;
const shots = process.env.U9_SCREENS;
const widths = [[320,640],[390,844],[1280,900],[1440,900]];
const saved = new Map();
let browser, server, executable;
before(async () => {
  server = await createServer({logLevel:'error',server:{host:'127.0.0.1',port,strictPort:true,hmr:false},
    plugins:[{name:'experiment-fixtures',configureServer(s) { s.middlewares.use('/u9-fixture',(_,res) => {
      res.setHeader('Content-Type','text/html');res.end('<!doctype html><title>Synthetic experiment fixture</title>');
    }); }}]});
  await server.listen(); ({browser,executable} = await launchBrowser());
  if (shots) mkdirSync(shots,{recursive:true});
});
after(async () => {
  if (shots) writeFileSync(path.join(shots,'manifest.md'), '# U9 experiment screens\n\nReal TypeForge screens in isolated Chromium. The browser clock and local evidence are synthetic.\n\n' +
    [...saved].map(([name,files]) => '- **' + name + '** · ' + files.map(f => '['+f+']('+f+')').join(' · ')).join('\n') + '\n');
  await browser?.close(); await server?.close();
});
async function capture(page,name) {
  if (!shots || saved.has(name)) return;
  const initial = page.viewportSize(), initialScroll = await page.evaluate(()=>scrollY), files = [];
  for (const [width,height] of widths) {
    await page.setViewportSize({width,height});
    await page.evaluate(() => { window.scrollTo(0,0);return new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))); });
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth), 'overflow: '+name+' '+width);
    if(name==='sessions-check' && width<400) {
      const readable=await page.locator('.exp-check-row').first().evaluate(row=>{
        const text=document.createRange();text.selectNodeContents(row.cells[1]);
        const edge=row.closest('.table-scroll').getBoundingClientRect().right;
        return [...text.getClientRects()].every(line=>line.right<=edge+1);
      });
      assert.ok(readable,'The complete check label is visible before scrolling the other columns');
    }
    const filename=name+'-'+width+'.png';
    await page.screenshot({path:path.join(shots,filename),fullPage:true,animations:'disabled'}); files.push(filename);
  }
  // A 1440px window at 200% provides 720 CSS pixels for layout.
  await page.setViewportSize({width:720,height:450});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),'200% reflow: '+name);
  saved.set(name,files);await page.setViewportSize(initial);await page.evaluate(y=>scrollTo(0,y),initialScroll);
}
async function saveReaderExample(page,selector,file) {
  if(!shots)return;
  const content=await page.locator(selector).evaluate(node=>{
    const css=[...document.styleSheets].flatMap(sheet=>[...sheet.cssRules].map(rule=>rule.cssText)).join('\n');
    return '<!doctype html><html lang="en"><meta charset="utf-8"><title>TypeForge screen reader check</title><style>'+css+'</style><main>'+node.outerHTML+'</main></html>';
  });
  writeFileSync(path.join(shots,file),content);
}
async function setup(seed = 1) {
  const ctx = await browser.newContext({timezoneId:'Europe/London',viewport:{width:1280,height:900},reducedMotion:'reduce'});
  await ctx.addInitScript(installSyntheticDatabase,'typeforge-u9-'+randomUUID());
  await ctx.addInitScript(lastByte => {
    const original = Crypto.prototype.getRandomValues;
    Crypto.prototype.getRandomValues = function(bytes) {
      if (bytes instanceof Uint8Array && bytes.length === 8) { bytes.fill(0); bytes[7] = lastByte; return bytes; }
      return original.call(this, bytes);
    };
  },seed);
  const page = await ctx.newPage(); page.setDefaultTimeout(15000);
  await page.clock.install({time:new Date('2026-12-01T12:00:00Z')});
  await page.goto(base+'/u9-fixture');
  return {ctx,page};
}
async function seedCoach(page,slow=['ou','ed']) {
  await page.evaluate(async slow=>{
    const {timedResult}=await import('/tests/fixtures/experiment.ts');
    const {loadCoachModel}=await import('/src/coach-model.ts');
    const {saveResult}=await import('/src/storage.ts');
    const model=await loadCoachModel();
    const text='you could read the red book and find the other words in this small quiet room';
    for (let i=0;i<7;i++) {
      const result=timedResult({id:'u9-'+i,text},new Date(Date.UTC(2026,10,29,10,i)).toISOString());
      for (const [pair,row] of Object.entries(result.sentences[0].pairs)) {
        const index=(pair.charCodeAt(0)-97)*26+pair.charCodeAt(1)-97;
        row.logSum=row.count*(model.a[index]+(slow.includes(pair)?1.65:0));
      }
      await saveResult(result);
    }
  },slow);
}
async function state(page) { return page.evaluate(async()=>(await (await import('/src/experiment-context.ts')).readExperiment()).state); }
async function go(page,file='experiment.html') { await page.goto(base+'/'+file); }
async function card(page) {await page.locator('#experiment-progress a').waitFor();}
async function primary(page,text) {
  const button=page.locator('#exp-primary');
  const e=text ? button.filter({hasText:text}) : button;
  await e.waitFor();
  await activate(page,e);
}
// All primary actions use real Tab and Enter, including the in-place next-run key.
async function activate(page,locator,key='Tab') {
  await locator.waitFor();
  for(let i=0;i<85;i++) {
    if(await locator.evaluate(e=>e===document.activeElement)) {await page.keyboard.press('Enter');return;}
    await page.keyboard.press(key);
  }
  throw Error('Keyboard did not reach '+await locator.textContent());
}
// A link's navigation can start after the key press returns (WebKit), so wait for its page before the next step navigates.
async function follow(page,locator) { const loaded=page.waitForEvent('load'); await activate(page,locator); await loaded; }
async function typeCheck(page,{pause=false,mid=false}={}) {
  const input=page.locator('#typing-input');
  for(let i=0;i<80;i++){
    if(!await input.count())return;
    await page.waitForFunction(()=>!document.querySelector('#typing-input') || !document.querySelector('#typing-input').readOnly || !document.querySelector('#check-recovery')?.hidden);
    if(!await input.count())return;
    if(await page.locator('#check-recovery').isVisible())throw Error('Check save failed: '+await page.locator('#check-message').innerText());
    const passage=(await page.locator('#target-description').textContent()).slice('Passage to copy: '.length);
    assert.equal(await page.locator('#stage .practice-target,#rail,#remaining,#why').count(),0);
    const current=await input.inputValue();
    await page.keyboard.type(passage.slice(current.length)+' ',{delay:3});
    await page.waitForFunction(last=>!document.querySelector('#check-progress') || !document.querySelector('#check-recovery')?.hidden ||
      document.querySelector('#target-description').textContent!=='Passage to copy: '+last,passage);
    if(!await input.count())return;
    if(mid && Number(await page.locator('progress').getAttribute('value'))>=16) {
      const next=(await page.locator('#target-description').textContent()).slice('Passage to copy: '.length);
      await page.keyboard.type(next.slice(0,3),{delay:10});
      await capture(page,'check-typing');const tree=await page.locator('.exp-meter').ariaSnapshot();assert.match(tree,/progressbar "Check progress"/i);
      if(shots)writeFileSync(path.join(shots,'check-accessibility.txt'),tree);
      await saveReaderExample(page,'.exp-meter','check-reader.html');
      mid=false;
    }
    if(pause && !mid) return;
  }
  throw Error('Check did not end');
}
async function block(page) {
  const input=page.locator('#typing-input');await input.waitFor();
  await page.waitForFunction(()=>document.querySelector('#block-identity').textContent.includes('Experiment practice'));
  for(let i=0;i<85 && !await input.evaluate(e=>e===document.activeElement);i++) await page.keyboard.press('Tab');
  assert.ok(await input.evaluate(e=>e===document.activeElement),'The typing surface is keyboard reachable');
  const first=(await page.locator('#target-description').textContent()).slice('Passage to copy: '.length)[0];
  await page.keyboard.type(first,{delay:20});
  await page.waitForFunction(()=>document.body.dataset.run==='running');
  assert.equal(await page.locator('#experiment-notice').isVisible(),false);
  await page.clock.fastForward(30100);
  await page.locator('#save-state').filter({hasText:'Saved in this browser.'}).waitFor();
  await page.locator('.exp-result-note').waitFor();
}
test('keyboard round: opt in, fresh checks, resume, stable flip, protected drills, five days, results and data controls',async()=>{
  const {ctx,page}=await setup();
  try{
    await go(page);await page.locator('#exp-primary').waitFor();await capture(page,'unavailable-keyboard');
    await go(page,'progress.html');assert.equal(await page.locator('#experiment-progress a').count(),0);
    await seedCoach(page,['ou']);await go(page);await page.getByText(/Right now it has 1/).waitFor();await capture(page,'unavailable-one-pair');
    await page.evaluate(async()=>{const db=await import('/src/storage.ts');for(const r of await db.listResults())await db.deleteResult(r.id);});
    await seedCoach(page);await go(page,'progress.html');await card(page);await capture(page,'progress-ready');
    await activate(page,page.locator('#experiment-progress a'));await page.getByRole('heading',{name:'Does practising a slow pair help you?'}).waitFor();
    assert.match(await page.locator('.exp-note').first().innerText(),/enough for 1 round\. A firm answer needs 6\./);
    assert.equal(await page.locator('nav [aria-current]').count(),0);await capture(page,'ready');
    const other=await ctx.newPage();await go(other);await other.locator('#exp-primary').waitFor();
    await primary(page,/Start the experiment/i);await page.getByRole('heading',{name:'Check 1 of 2'}).waitFor();
    await other.getByRole('heading',{name:'Check 1 of 2'}).waitFor();await other.close();
    await capture(page,'check-intro');await primary(page,/Start the check/i);
    await typeCheck(page,{pause:true,mid:true});
    const previous=await page.locator('#target-description').textContent();
    await page.keyboard.type(previous.slice('Passage to copy: '.length)[0],{delay:5});
    await page.waitForFunction(async text=>{
      const {experiment,readExperiment}=await import('/src/experiment-context.ts');
      const plan=await experiment.planCheck((await readExperiment()).state.roundId,'baseline');
      return plan.kind==='ready' && plan.progress.next?.text!==text;
    },previous.slice('Passage to copy: '.length));
    await page.reload();await primary(page,/Resume the check/i);
    assert.notEqual(await page.locator('#target-description').textContent(),previous);
    await typeCheck(page);await page.getByRole('button',{name:'Flip the coin'}).waitFor();await capture(page,'coin-before');
    await primary(page,/flip/i);await page.getByRole('link',{name:'Start today’s first block'}).waitFor();await capture(page,'coin-after');
    const initial=await state(page), {practised,heldBack}=initial.allocation;
    await page.reload();await page.getByRole('heading',{name:'Today’s pair is '+practised+'.'}).waitFor();await capture(page,'practice-zero');
    assert.deepEqual((await state(page)).allocation,initial.allocation);
    await go(page,'index.html?practice=manual&pair='+heldBack);await page.locator('#experiment-warning:not([hidden])').waitFor();
    assert.equal(await page.evaluate(()=>document.activeElement.hasAttribute('data-choose')),true);
    await capture(page,'held-back-warning');await activate(page,page.getByRole('button',{name:'Practise anyway'}));
    await page.keyboard.type((await page.locator('#target-description').textContent()).slice(17,18) || 'a');
    await page.clock.fastForward(30100);await page.locator('#save-state').filter({hasText:'Saved'}).waitFor();
    await go(page,'index.html?practice=recommended');await page.locator('#experiment-why').filter({hasText:'set aside'}).waitFor({state:'attached'});
    await activate(page,page.locator('#why button').first(),'Shift+Tab');
    await page.locator('#experiment-why:not([hidden])').waitFor();
    assert.match(await page.locator('#experiment-why').innerText(),/until the second check, by Thu 10 Dec\./);
    const watching=await page.locator('#coach-why, #exercise-warning').allTextContents();
    for(const pair of [practised,heldBack])assert.doesNotMatch(watching.join(' '),new RegExp('\\b'+pair+'\\b'));
    await capture(page,'suggested-why');
    await go(page,'index.html?practice=general');await page.locator('#experiment-notice:not([hidden])').waitFor();await capture(page,'practice-notice');
    await go(page,'progress.html');await card(page);await capture(page,'progress-practice');
    for (const [i,day] of [1,2,4,5,7].entries()){
      await page.clock.setSystemTime(new Date(Date.UTC(2026,11,day,14)));
      await go(page);await primary(page,/Practise/);
      if(!i){await page.locator('#block-identity').filter({hasText:'Experiment practice'}).waitFor();await capture(page,'practice-block-stage');}
      await block(page);
      assert.match(await page.locator('.exp-result-note').innerText(),/block 1 of 2/);
      if(i===0){await capture(page,'block-result-first');const extra=await ctx.newPage();await go(extra);await extra.locator('#exp-primary').waitFor();await capture(extra,'practice-one');await extra.close();}
      await follow(page,page.locator('#result-actions .key-primary'));await block(page);
      assert.match(await page.locator('.exp-result-note').innerText(),/Today’s practice is done/);
      if(!i)await capture(page,'block-result-done');
      await follow(page,page.locator('#result-actions .key-primary'));
      if(!i){await page.getByRole('heading',{name:'Today’s practice is done.'}).waitFor();await capture(page,'practice-two');}
    }
    await page.getByRole('heading',{name:'Practice done.'}).waitFor();await capture(page,'waiting');
    const waiting=await state(page);assert.equal(waiting.daysDone,5);
    await go(page,'progress.html');await card(page);
    await page.locator('#experiment-progress').getByText(/^Second check opens /).waitFor();
    await capture(page,'progress-waiting');
    await page.clock.setSystemTime(new Date(Date.parse(waiting.opensAt)+60000));await go(page);await page.getByText(/Open until/).waitFor();await capture(page,'follow-up-open');
    await primary(page,/Start the check/);await typeCheck(page);
    await page.locator('.exp-verdict').waitFor();const result=await state(page);assert.equal(result.kind,'result');assert.notEqual(result.outcome.verdict,'incomplete');
    assert.ok(result.outcome.deviations.includes('held-back-drill'));assert.equal(result.pooled.k,1);
    await go(page,'progress.html');await card(page);await capture(page,'progress-result');
    const row=page.locator('#history-rows tr').filter({hasText:'Experiment check · after · Round 1'});await row.waitFor();await row.scrollIntoViewIfNeeded();await capture(page,'sessions-check');
    await activate(page,row.locator('a'));await page.getByRole('heading',{name:/Experiment check · after/}).waitFor();assert.equal(await page.locator('#model-title').isVisible(),false);
    assert.equal(await page.locator('main a[href="./experiment.html"]').count(),1);
    await capture(page,'session-check-result');
    await activate(page,page.getByRole('link',{name:/View experiment/}));
    await activate(page,page.locator('.exp-data summary'));
    const downloading=page.waitForEvent('download');await activate(page,page.locator('#exp-export'));assert.match((await downloading).suggestedFilename(),/experiment.json/);
    page.once('dialog',d=>d.accept());await activate(page,page.locator('#exp-delete'));
    await page.waitForFunction(async()=>!(await (await import('/src/experiment-context.ts')).experiment.exportExperiment()).rounds.length);
    const blocks=await page.evaluate(async()=>(await (await import('/src/storage.ts')).listResults()).filter(r=>r.manualDrill));
    assert.equal(blocks.length,11);assert.ok(blocks.every(r=>!r.experiment));
    await go(page);await primary(page,/Start the experiment/);
    await page.getByRole('heading',{name:'Check 1 of 2'}).waitFor();
    await activate(page,page.locator('.exp-data summary'));
    page.once('dialog',d=>d.accept());await activate(page,page.locator('#exp-cancel'));await page.getByText(/You cancelled this round/).waitFor();
  }finally{await ctx.close();}
});

async function fixtureRound(page,index,shape,stop='result') {
  return page.evaluate(async ({index,shape,stop})=>{
    const fx=await import('/tests/fixtures/experiment.ts');
    const {createExperiment}=await import('/src/experiment.ts');
    const api=createExperiment(fx.fixtureBanks), coach=fx.fixtureCoach();
    const names=[['he','st'],['ou','ed'],['in','at'],['an','er'],['th','on'],['re','it']][index];
    coach.readout.observedPairs=names.map(pair=>({pair,count:20,gap:.8}));
    const start=Date.UTC(2026,5,1+index*12,12);
    const at=(days,mins=0)=>new Date(start+days*86400000+mins*60000).toISOString();
    const {roundId:id}=await api.startRound(coach,{optIn:true,now:at(0)});
    if(shape==='withdrawn'){await api.cancelRound(id,at(0));return {at:at(0),id};}
    async function visit(role,when,allocation) {
      const {plan,progress}=await api.planCheck(id,role,when);let cursor=progress;
      while(!cursor.done){
        const cp=fx.checkpoint(cursor.next);
        if(role==='follow-up'){
          if(shape==='partial' && cursor.typed===1)cp.activeMs=900000-cursor.activeMs;
          const row=cp.sentence.pairs[allocation.practised];
          if(row)row.logSum+=row.count*(shape==='helped'?-.18:shape==='slower'?.075:0);
          for(const [pair,row] of Object.entries(cp.sentence.pairs))if(names.includes(pair))row.logSum+=row.count*((plan.passages.findIndex(p=>p.id===cursor.next.id)%3)-1)*.018;
        }
        cursor=await api.savePassage(id,role,cp,when);
      }
      await api.recordCheck(id,role,when);
    }
    await visit('baseline',at(0));const allocation=await api.revealAllocation(id,at(0));
    if(stop==='start-practice')return {at:at(0,5),id};
    const days=stop==='missed'?[0,2]:[0,1,2,3,4];
    for(const day of days)for(const min of [2,3]){
      await api.recordPractice(id,fx.pairBlock(allocation.practised,at(day,min)));
    }
    if(stop==='missed')return {at:at(8),late:at(11),id};
    await visit('follow-up',at(5,10),allocation);
    return {at:at(5,11),id};
  },{index,shape,stop});
}
test('missed days and late checks remain available with the actual local window',async()=>{
  const {ctx,page}=await setup();
  try{
    const round=await fixtureRound(page,0,'unclear','missed');
    await page.clock.setSystemTime(new Date(round.at));await go(page);
    await page.getByText(/2 of 5 practice days done/).waitFor();await capture(page,'missed-days');
    await page.clock.setSystemTime(new Date(round.late));await go(page);await page.getByText(/This check is late/).waitFor();await capture(page,'follow-up-late');
  }finally{await ctx.close();}
});
test('failed checkpoint retains typing, unsupported input speaks immediately, incomplete results stay blind',async()=>{
  const {ctx,page}=await setup();
  try{
    await seedCoach(page);await go(page);await primary(page,/start the experiment/i);await primary(page,/start the check/i);
    await page.evaluate(()=>{
      const original=IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put=function(...args){if(this.name==='experiments'){
        IDBObjectStore.prototype.put=original;throw new DOMException('Synthetic quota failure','QuotaExceededError');
      }return original.apply(this,args);};
    });
    const letter=(await page.locator('#target-description').textContent()).slice('Passage to copy: '.length)[0];
    await page.keyboard.type(letter,{delay:5});await page.locator('#retry-check').waitFor();
    assert.equal(await page.locator('#typing-input').inputValue(),letter);
    assert.equal(await page.locator('#continue-typing').isVisible(),false);assert.equal(await page.locator('#pause-check').isVisible(),false);
    await capture(page,'check-retry');await activate(page,page.locator('#retry-check'));
    await page.keyboard.insertText('x');await page.getByText(/These timings cannot count/).waitFor();await capture(page,'check-cannot-count');
    await page.keyboard.press('Escape');await primary(page,/Resume the check/i);
    await page.getByText(/These timings cannot count/).waitFor();
    await activate(page,page.getByRole('button',{name:'finish check'}));
    await page.getByRole('heading',{name:'This round is incomplete.'}).waitFor();await capture(page,'result-incomplete');
    const s=await state(page);assert.equal(s.allocation,null);assert.equal(s.pooled.k,0);
    assert.doesNotMatch(await page.locator('main').innerText(),/one round is a hint/i);
    assert.match(await page.locator('main').innerText(),/6 completed rounds \(6 more\)/);
  }finally{await ctx.close();}
});
test('an incomplete second check keeps its counts and omits partial estimates',async()=>{
  const {ctx,page}=await setup();
  try{
    const r=await fixtureRound(page,0,'partial');
    await page.clock.setSystemTime(new Date(r.at));await go(page);
    await page.getByRole('heading',{name:'This round is incomplete.'}).waitFor();
    const s=await state(page);
    assert.equal(s.outcome.verdict,'incomplete');assert.notEqual(s.outcome.shortening,null);
    assert.equal(await page.locator('.exp-range, .exp-rounds').count(),0);
    assert.doesNotMatch(await page.locator('main').textContent(),/likely range|one round is a hint|available timings/i);
    assert.match(await page.locator('.exp-verdict').innerText(),/second check ended before both pairs/);
    await activate(page,page.getByText('Round details',{exact:true}));
    assert.match(await page.getByRole('table',{name:'Clean timings used'}).innerText(),/10 timings/);
  }finally{await ctx.close();}
});
test('the next-round note distinguishes one unused pair from a ready new match',async()=>{
  const {ctx,page}=await setup();
  try{
    await fixtureRound(page,0,'helped');
    await seedCoach(page,['ou']);await go(page);
    const note=page.locator('.exp-note');
    await note.filter({hasText:'One slow pair is ready for a new round.'}).waitFor();
    assert.equal(await note.count(),1);
    await seedCoach(page);await go(page);
    await page.getByRole('button',{name:'Start round 2'}).waitFor();
    assert.match(await note.innerText(),/enough for 1 more round\. A firm answer needs 5 more/);
    assert.equal(await note.count(),1);
  }finally{await ctx.close();}
});
for(const expected of ['helped','slower','unclear','pooled'])test('result pictures and accessible values: '+expected,async()=>{
  const {ctx,page}=await setup(2);
  try{
    let round;
    const shapes=expected==='pooled'?['helped','slower','helped','slower','helped','unclear']:[expected];
    for(const [i,shape] of shapes.entries()){
      if(i===2)await fixtureRound(page,i,'withdrawn');
      round=await fixtureRound(page,i,shape);
      if(i===1){
        await page.clock.setSystemTime(new Date(round.at));await go(page);
        await page.getByRole('heading',{name:'Across 2 completed rounds'}).waitFor();
        assert.equal(await page.locator('.exp-round-dot').count(),2);
      }
    }
    await page.clock.setSystemTime(new Date(round.at));await go(page);await page.locator('.exp-verdict').waitFor();
    const s=await state(page);assert.equal(s.outcome.verdict,shapes.at(-1));
    const {practised,heldBack}=s.allocation;
    const lead=await page.getByRole('heading',{level:1}).innerText();
    const action={helped:'sped up',slower:'slowed',unclear:'No clear difference'};
    assert.ok(lead.includes('“'+practised+'”') && lead.includes('“'+heldBack+'”') && lead.includes(action[s.outcome.verdict]));
    assert.doesNotMatch(await page.locator('main').innerText(),/Right now it has|too few unused slow pairs/);
    assert.equal(await page.getByText(/A new round needs two more slow pairs/).count(),1);
    if(s.outcome.verdict==='unclear'){
      assert.match(await page.locator('.exp-range + .exp-verdict').innerText(),/changed .*The range includes no change/);
    }
    if(expected==='pooled'){
      assert.equal(s.pooled.k,6);assert.equal(s.pooled.verdict,'unclear');
      assert.equal(await page.locator('.exp-range').count(),1);
      assert.equal(await page.locator('.exp-round-dot').count(),6);
      await page.getByText('The combined answer is still unclear.').waitFor();
    }
    await capture(page,'result-'+(expected==='pooled'?'six-rounds':expected));
    assert.match(await page.locator('main').ariaSnapshot(),/One round is a hint, not proof/);
    if(expected==='pooled'){
      const strip=page.locator('.exp-rounds');
      await activate(page,strip.getByText('Round estimates',{exact:true}));
      const table=strip.getByRole('table',{name:'Practice effect by round'});
      const exported=await page.evaluate(async()=>(await import('/src/experiment-context.ts')).experiment.exportExperiment());
      const complete=exported.outcomes.rounds.flatMap((r,i)=>r.verdict==='incomplete'?[]:[{number:exported.rounds[i].number,value:r.shortening}]);
      assert.deepEqual(complete.map(r=>r.number),[1,2,4,5,6,7]);
      const label=v=>v===0?'no difference':(Math.abs(v)<.5?'less than 1%':Math.round(Math.abs(v))+'%')+(v>0?' quicker':' slower');
      for(const r of complete){
        const row=table.getByRole('row',{name:'Round '+r.number+' '+label(r.value),exact:true});
        assert.equal(await row.count(),1);
      }
      assert.equal(await strip.locator('figcaption strong').innerText(),label(s.pooled.shortening));
      const accessible=await strip.ariaSnapshot();
      assert.match(accessible,/table "Practice effect by round"/);
      assert.match(accessible,/Round 1, .*Round 7,/);
      if(shots)writeFileSync(path.join(shots,'pooled-accessibility.txt'),accessible);
      await capture(page,'result-round-estimates');
      await saveReaderExample(page,'.exp-rounds','pooled-reader.html');
      await activate(page,strip.getByText('Round estimates',{exact:true}));
    }
    await activate(page,page.locator('.exp-slope summary'));
    const tree=await page.locator('.exp-slope table').ariaSnapshot();
    assert.match(tree,/table "Typical time between letters"/);assert.match(tree,/rowheader ".*held back"/);assert.match(tree,/cell "\d+ ms"/);
    if(shots && expected==='pooled')writeFileSync(path.join(shots,'result-accessibility.txt'),tree);
    if(expected==='pooled')await saveReaderExample(page,'.exp-slope','result-reader.html');
    if(expected==='helped'){
      await activate(page,page.getByText('Round details',{exact:true}));
      await page.getByText(/The likely range is/).waitFor();
      assert.match(await page.getByRole('table',{name:'Clean timings used'}).innerText(),/\d+ ms · \d+ timings/);
      await capture(page,'result-details');
    }
  }finally{await ctx.close();}
});

test('Pair and word choices protect the control, other lengths and extra blocks get accurate receipts',async()=>{
  const {ctx,page}=await setup();
  try{
    const r=await fixtureRound(page,0,'unclear','start-practice');
    await page.clock.setSystemTime(new Date(r.at));await go(page);
    const {allocation:{practised,heldBack}, roundId}=await state(page);
    const word=await page.evaluate(async held=>{
      const {assessmentPrompts,wordPassages}=await import('/src/corpus-v2.ts');
      return assessmentPrompts.flatMap(p=>p.text.split(' ')).find(w=>w.includes(held)&&wordPassages(w).length);
    },heldBack);
    assert.ok(word);await go(page,'index.html?practice=word&word='+word);
    await page.getByRole('button',{name:'Choose another pair'}).waitFor();
    await activate(page,page.getByRole('button',{name:'Choose another pair'}));
    await page.waitForFunction(()=>document.querySelector('#manual-pair').open===true);
    await go(page,'index.html?practice=manual&pair='+practised+'&duration=15');
    await page.locator('#typing-input').waitFor();await page.keyboard.type('a');await page.clock.fastForward(15200);
    await page.getByText(/Only 30-second blocks count/).waitFor();
    const short=(await page.locator('#full-result').getAttribute('href'));
    await go(page,short.replace('./',''));await page.getByText(/Only 30-second blocks count/).waitFor();
    assert.equal((await state(page)).todayBlocks,0);
    for(let i=0;i<3;i++){
      await go(page,'index.html?practice=manual&duration=30&pair='+practised+'&experiment='+roundId);
      await block(page);
    }
    assert.match(await page.locator('.exp-result-note').innerText(),/Extra practice on experiment day 1/);
    await capture(page,'block-result-extra');
    const s=await state(page);assert.equal(s.todayBlocks,3);assert.equal(s.daysDone,1);
  }finally{await ctx.close();}
});
test('a check reaches the active cap on its unfinished passage and never reveals a short first check',async()=>{
  const {ctx,page}=await setup();
  try{
    await seedCoach(page);await go(page);await primary(page,/Start the experiment/);
    await page.evaluate(async()=>{
      const {experiment,readExperiment}=await import('/src/experiment-context.ts'),fx=await import('/tests/fixtures/experiment.ts');
      const {state:s}=await readExperiment();
      const {progress}=await experiment.planCheck(s.roundId,'baseline');
      await experiment.savePassage(s.roundId,'baseline',fx.checkpoint(progress.next,5,899600));
    });
    await go(page);await primary(page,/Resume the check/);await page.keyboard.type('a');await page.clock.fastForward(500);
    await page.getByRole('heading',{name:'This round is incomplete.'}).waitFor();
    const file=await page.evaluate(async()=>(await import('/src/experiment-context.ts')).experiment.exportExperiment());
    assert.equal(file.rounds[0].baseline.activeMs,900000);assert.equal(file.rounds[0].baseline.stopReason,'time');assert.equal(file.rounds[0].seed,null);
  }finally{await ctx.close();}
});

test('the experiment fits a 1440px Chrome window at actual 200% browser zoom',{skip:(process.env.BROWSER_ENGINE ?? 'chromium')!=='chromium'},async()=>{
  const ctx=await browser.browserType().launchPersistentContext('',{headless:true,executablePath:executable,viewport:null,
    args:['--window-size=1440,900'],timezoneId:'Europe/London'});
  try{
    await ctx.pages()[0].goto('chrome://settings/appearance');
    await ctx.pages()[0].evaluate(()=>chrome.settingsPrivate.setDefaultZoom(2));
    await ctx.addInitScript(installSyntheticDatabase,'typeforge-u9-zoom-'+randomUUID());
    const page=await ctx.newPage();await page.clock.install({time:new Date('2026-12-01T12:00:00Z')});
    await page.goto(base+'/u9-fixture');await seedCoach(page);await go(page);await page.locator('#exp-primary').waitFor();
    const geometry=()=>page.evaluate(()=>[outerWidth,innerWidth,devicePixelRatio,document.documentElement.scrollWidth]);
    const ready=await geometry();assert.equal(ready[0],1440);assert.equal(ready[2],2);assert.ok(ready[1]<=720 && ready[3]<=ready[1]);
    await fixtureRound(page,0,'unclear');await go(page);await page.locator('.exp-verdict').waitFor();
    await activate(page,page.getByText('Round details',{exact:true}));
    const result=await geometry();assert.ok(result[3]<=result[1]);
  }finally{await ctx.close();}
});

test('the due notice leaves the mobile rail in place and adds at most one line to the stage',async()=>{
  const {ctx,page}=await setup();
  try{
    const round=await fixtureRound(page,0,'unclear','start-practice');
    await page.clock.setSystemTime(new Date(round.at));await go(page,'index.html?practice=general');
    const notice=page.locator('#experiment-notice');await notice.waitFor();
    for(const [width,height] of widths.slice(0,2)){
      await page.setViewportSize({width,height});
      const layout=await notice.evaluate(n=>{
        const rail=document.querySelector('#rail'),stage=document.querySelector('#stage');
        const top=stage.getBoundingClientRect().top,railBottom=rail.getBoundingClientRect().bottom;
        const line=parseFloat(getComputedStyle(n).lineHeight), block=n.getBoundingClientRect().height;
        const hit=parseFloat(getComputedStyle(n.querySelector('a'),'::after').height);
        n.hidden=true;
        const offset=top-stage.getBoundingClientRect().top,railOffset=railBottom-rail.getBoundingClientRect().bottom;
        n.hidden=false;return {line,block,hit,offset,railOffset};
      });
      assert.equal(layout.railOffset,0);assert.ok(layout.hit>=44);
      assert.ok(layout.block<=layout.line+1 && layout.offset<=layout.line+1,JSON.stringify(layout));
    }
  }finally{await ctx.close();}
});
