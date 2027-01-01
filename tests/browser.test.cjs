'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright');
const {readLegacyBackup, readLegacyState} = require('./legacy-fixture.cjs');

const ROOT = path.resolve(__dirname, '..');
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const MIME = Object.freeze({
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8', '.png': 'image/png'
});

function startStaticServer() {
  const server = http.createServer((request, response) => {
    const requested = new URL(request.url, 'http://127.0.0.1').pathname;
    const relative = requested === '/' ? 'index.html' : decodeURIComponent(requested.slice(1));
    const absolute = path.resolve(ROOT, relative);
    if (!absolute.startsWith(`${ROOT}${path.sep}`) && absolute !== path.join(ROOT, 'index.html')) {
      response.writeHead(403).end('Forbidden');
      return;
    }
    fs.readFile(absolute, (error, bytes) => {
      if (error) {
        response.writeHead(error.code === 'ENOENT' ? 404 : 500, {'Content-Type': 'text/plain; charset=utf-8'}).end(error.message);
        return;
      }
      response.writeHead(200, {'Content-Type': MIME[path.extname(absolute)] || 'application/octet-stream', 'Cache-Control': 'no-store'}).end(bytes);
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

// Feche primeiro o navegador: service workers e conexões keep-alive podem
// manter o servidor ocupado. Um único callback também evita depender da ordem
// de execução de múltiplos `t.after` do runner.
function registerBrowserCleanup(t, browser, server) {
  t.after(async () => {
    try {
      await browser.close();
    } finally {
      await new Promise(resolve => server.close(resolve));
    }
  });
}

// Segunda-feira usada nos cenários que dependem de existir treino no dia.
const SEGUNDA_FIXA = new Date(2026, 7, 10, 8, 0, 0);

test('Atividades locais: lote inválido, repetição e treino sem crédito de caminhada', async t => {
  const {page,errors} = await openApp(t,{fixedTime:SEGUNDA_FIXA});
  await page.getByRole('button',{name:'+ Registrar caminhada',exact:true}).click();
  const file = page.locator('[data-action=activities]');
  const send = text=>file.setInputFiles({name:'atividades.csv',mimeType:'text/csv',buffer:Buffer.from(text)});
  const csv='data;tipo;duração;distância;FC média\n2026-08-10T17:00;caminhada;22;2;104\n2026-08-10T18:00;treino;40;0;122';
  await send(csv+'\nlinha incorreta');
  await page.getByText(/Formato inválido\. Use data/).first().waitFor();
  assert.equal((await readStoredDocument(page)).cardio.length,0);
  await send(csv);
  await page.getByText(/Importado · Treino/).first().waitFor();
  await send(csv);
  await page.getByText(/Horários já registrados/).first().waitFor();
  await reloadApp(page);
  assert.equal((await readStoredDocument(page)).cardio.length,2);
  await openTab(page,'Evolução');
  assert.match(await page.locator('#fordo').innerText(),/22 min/);
  await openTab(page,'Ajustes');
  const exported=await downloadToDisk(page,scratchDir(t),()=>page.getByRole('button',{name:'Exportar CSV',exact:true}).click());
  assert.match(exported.text,/treino_importado.*FC média 122 bpm/);
  assert.deepEqual(errors,[]);
});

test('Lembrete depende de registros novos e só baixa por clique', async t => {
  const {page,errors} = await openApp(t,{fixedTime:SEGUNDA_FIXA});
  await page.evaluate(()=>localStorage.setItem('treino-hard:export:v1',String(Date.now()-15*86400000)));
  await reloadApp(page);
  assert.equal(await page.locator('.backup-reminder').count(),0);
  const data = await readStoredDocument(page);
  data.cardio = await page.evaluate(()=>[THFCore.normalizeCardio({date:'2026-08-10',durationMinutes:20,savedAt:new Date().toISOString()},0)]);
  await writeStoredDocument(page,data);
  await reloadApp(page);
  await openTab(page,'Hoje');
  const download=page.waitForEvent('download');
  await page.getByRole('button',{name:'Exportar backup agora'}).click();
  await download;
  await reloadApp(page);
  assert.equal(await page.locator('.backup-reminder').count(),0);
  assert.deepEqual(errors,[]);
});

test('Limpeza local: confirmação, falha e semana 1 sem registros', async t=>{
  const {page,errors}=await openApp(t,{fixedTime:SEGUNDA_FIXA});
  const data=await readStoredDocument(page);
  data.settings.vacuumDuration=45;
  data.cardio=await page.evaluate(()=>[THFCore.normalizeCardio({date:'2026-08-10',durationMinutes:20,savedAt:new Date().toISOString()},0)]);
  await writeStoredDocument(page,data);
  await reloadApp(page);
  await openTab(page,'Ajustes');
  const click=action=>page.locator('[data-action="'+action+'"]').first().click();
  await click('erase-request');
  await click('erase-confirm');
  await page.locator('#erase-error').getByText(/Digite APAGAR/).waitFor();
  await page.getByRole('button',{name:'Cancelar',exact:true}).click();
  assert.equal((await readStoredDocument(page)).cardio.length,1);
  await click('erase-request');
  await page.fill('#erase-word','APAGAR');
  await page.evaluate(()=>{
    const original=IDBObjectStore.prototype.clear;
    IDBObjectStore.prototype.clear=function(){
      IDBObjectStore.prototype.clear=original;
      const request=original.call(this);
      queueMicrotask(()=>this.transaction.abort());
      return request;
    };
  });
  await click('erase-confirm');
  await page.locator('#erase-error').getByText(/Limpeza não confirmada/).waitFor();
  assert.equal((await readStoredDocument(page)).cardio.length,1);
  await Promise.all([page.waitForEvent('load'),click('erase-confirm')]);
  await openTab(page,'Ajustes');
  const clean=await readStoredDocument(page);
  assert.notEqual(clean.cycle.id,data.cycle.id);
  assert.equal(clean.cycle.currentWeek,1);
  assert.equal(clean.settings.vacuumDuration,45);
  assert.equal(clean.cardio.length,0);
  assert.ok(clean.sessions.every(s=>s.status==='planned'));
  assert.deepEqual(errors,[]);
});

test('Oito semanas: 48 sessões, progressão, deload, exportação, limpeza e restauração', {timeout:240000}, async t=>{
  const {page,errors}=await openApp(t,{fixedTime:SEGUNDA_FIXA,viewport:{width:390,height:844}});
  for(let week=1;week<=8;week++){
    await page.clock.setFixedTime(new Date(2026,7,10+7*(week-1),8));
    await reloadApp(page);
    await page.locator('[data-action=cycle-week-set][data-week="'+week+'"]').click();
    await page.waitForFunction(w=>document.querySelector('[data-action=cycle-week-set][data-week="'+w+'"]').getAttribute('aria-pressed')==='true',week);
    const data=await readStoredDocument(page);
    assert.equal(data.sessions.length,week*6);
    const result=await page.evaluate(data=>{
      const codes={}, totals=[];
      const date=data.sessions.at(-1).plannedDate;
      data.measurements.push(THFCore.normalizeMeasurement({date,weight:'90',thighLeft:'57',thighRight:'58'},data.measurements.length));
      data.cardio.push(THFCore.normalizeCardio({date,durationMinutes:25},data.cardio.length));
      data.homeRoutines.push(THFCore.normalizeHomeRoutine({date,durationSeconds:15},data.homeRoutines.length));
      for(const s of data.sessions.slice(-6)){
        if(s.status!=='planned'||s.week!==data.cycle.currentWeek)throw Error('Semana incorreta');
        const at=s.plannedDate+'T11:00:00.000Z';
        Object.assign(s,{actualDate:s.plannedDate,startedAt:at,status:'completed',completedAt:s.plannedDate+'T12:00:00.000Z',durationSeconds:3600,updatedAt:at});
        let total=0;
        for(const log of s.exercises){
          log.completed=true;
          if(!log.sets.length)continue;
          const ex=THFCore.sessionExercise(s,log.exerciseId);
          const p=THFData.prescriptionFor(ex,s.week,false);
          const work=log.sets.filter(x=>x.type==='work');
          if(work.length!==p.sets || p.label!==log.prescriptionSnapshot.label)throw Error(log.exerciseId);
          total+=p.sets*(log.side==='bilateral'?1:0.5);
          for(const set of log.sets)Object.assign(set,{status:'completed',completedAt:at,load:set.type==='warmup'?'5':String((log.side==='left'?15:25)+s.week),reps:String(p.max),rir:String(p.rirMin)});
          const rec=()=>THFCore.sessionProgressionRecommendation(ex,log,s,data.settings,data.sessions,[]);
          const code=rec().code;
          codes[code]=(codes[code]||0)+1;
          const saved={...work[0]};
          for(const override of [{load:''},{status:'pain'},{rir:''},{reps:String(p.min-1)}]){
            Object.assign(work[0],override);
            if(rec().code==='increase')throw Error('Aumento indevido: '+log.exerciseId);
            Object.assign(work[0],saved);
          }
        }
        totals.push(total);
      }
      return {data:THFCore.normalizeState(data),codes,totals};
    },data);
    assert.equal(result.data.cycle.currentWeek,week);
    assert.deepEqual(Object.keys(result.codes),[week===8?'none':'increase']);
    if(week<8)assert.deepEqual(result.totals,[20,16,15,20,16,15]);
    else assert.ok(result.totals.every((v,i)=>v<[20,16,15][i%3]));
    t.diagnostic('Semana '+week+': '+result.totals.join('/')+' '+JSON.stringify(result.codes));
    await writeStoredDocument(page,result.data);
    await page.clock.setFixedTime(new Date(2026,7,16+7*(week-1),8));
    await reloadApp(page);
    await openTab(page,'Evolução');
    assert.match(await page.locator('#fordo').innerText(),/6 de 6 planejados/);
    if(week===8)assert.equal(await page.locator('#fordo li').count(),0);
  }
  const before=await readStoredDocument(page);
  await openTab(page,'Ajustes');
  const file=await downloadToDisk(page,scratchDir(t),()=>page.locator('[data-action=export-json]').last().click());
  await page.locator('[data-action=erase-request]').click();
  await page.fill('#erase-word','APAGAR');
  await Promise.all([page.waitForEvent('load'),page.locator('[data-action=erase-confirm]').click()]);
  await openTab(page,'Ajustes');
  const empty=await readStoredDocument(page);
  for(const key of ['sessions','cardio','measurements','homeRoutines'])assert.equal(empty[key].length,0);
  await page.locator('#import-file').setInputFiles(file.target);
  await page.locator('[data-action=import-confirm]').click();
  await page.waitForFunction(()=>document.getElementById('save-state').textContent.includes('Importação concluída'));
  const restored=await readStoredDocument(page);
  assert.deepEqual(restored.sessions,before.sessions);
  assert.deepEqual(restored.settings,before.settings);
  for(const key of ['cardio','measurements','homeRoutines']){
    assert.equal(before[key].length,8);
    assert.deepEqual(restored[key],before[key]);
  }
  await openTab(page,'Ciclos');
  await page.locator('[data-action=cycle-reset-request]').click();
  await page.locator('[data-action=cycle-reset-confirm]').click();
  await page.locator('#app-modal').waitFor({state:'hidden'});
  const next=await readStoredDocument(page);
  assert.equal(next.cycle.currentWeek,1);
  assert.equal(next.archives[0].sessions.length,48);
  assert.deepEqual(errors,[]);
});

test('Auditoria: zero reps não confirma e desfazer não apaga correção posterior', async t=>{
  const {page,errors}=await openApp(t,{fixedTime:SEGUNDA_FIXA});
  await openTab(page,'Empurrar A');
  const card=page.locator('#exercicio-chest_press_machine');
  const row=card.locator('.set-row:not(.is-warmup)').first();
  const reps=row.locator('[data-field=reps]');
  const confirm=row.locator('[data-action=set-complete]');
  await reps.fill('0');
  await confirm.click();
  await page.getByText(/Informe as repetições/).first().waitFor({timeout:3000});
  assert.equal(await confirm.getAttribute('aria-pressed'),'false');
  await reps.fill('12');
  await confirm.click();
  const undo=card.locator('[data-action=timer-undo]');
  await undo.waitFor();
  await reps.fill('13');
  assert.equal(await undo.isVisible(),false);
  assert.equal(await reps.inputValue(),'13');
  assert.deepEqual(errors,[]);
});

test('Check-in opcional persiste após encerrar parcial e fica somente leitura', async t=>{
  const {page,errors}=await openApp(t,{fixedTime:SEGUNDA_FIXA});
  await openTab(page,'Empurrar A');
  await page.getByRole('button',{name:'Iniciar treino',exact:true}).first().click();
  await page.locator('[name=check-energy]').nth(2).check();
  await page.locator('[name=check-pain]').nth(1).check();
  await page.locator('[data-action=quick-check][data-field=note]').fill('Check teste');
  await page.getByRole('button',{name:'Encerrar como parcial',exact:true}).click();
  await page.locator('#app-modal').getByRole('button',{name:'Encerrar como parcial',exact:true}).click();
  await page.locator('#app-modal').getByText('Dor ou desconforto no check-in').waitFor();
  assert.match(await page.locator('#app-modal').innerText(),/Dor ou desconforto no check-in\s+leve/);
  await page.getByText(/Check-in · Energia: alta/).first().waitFor({state:'attached'});
  await reloadApp(page);
  await openTab(page,'Empurrar A');
  assert.equal(await page.locator('[data-action=quick-check]').count(),0);
  assert.match(await page.locator('body').innerText(),/Energia: alta · Desconforto: leve · Check teste/);
  await openTab(page,'Ajustes');
  const csv=await downloadToDisk(page,scratchDir(t),()=>page.getByRole('button',{name:'Exportar CSV',exact:true}).click());
  assert.match(csv.text,/Energia: alta; Desconforto: leve; Check teste/);
  assert.deepEqual(errors,[]);
});

test('Domingo livre com a Luna persiste', async t => {
  const {page,errors} = await openApp(t,{fixedTime:SEGUNDA_FIXA});
  await page.getByRole('button',{name:'+ Registrar caminhada',exact:true}).click();
  const form = page.locator('form[data-form=cardio]');
  await form.locator('[name=date]').fill('2026-08-09');
  await form.locator('[name=durationMinutes]').fill('25');
  await form.locator('[name=distanceKm]').fill('2');
  await form.locator('[name=withLuna]').check();
  await form.locator('button[type=submit]').click();
  await page.locator('.timeline-item').filter({hasText:'Com a Luna'}).first().waitFor();
  await reloadApp(page);
  assert.equal((await readStoredDocument(page)).cardio[0].withLuna,true);
  await openTab(page,'Ajustes');
  const csv=await downloadToDisk(page,scratchDir(t),()=>page.getByRole('button',{name:'Exportar CSV',exact:true}).click());
  assert.match(csv.text,/Com a Luna/);
  assert.deepEqual(errors,[]);
});

test('FORDO: semana local, sem inventar avanço nem contar tentativa não realizada', async t => {
  const {page,errors} = await openApp(t,{fixedTime:SEGUNDA_FIXA});
  const data = await readStoredDocument(page);
  const current = data.sessions.find(s=>s.workoutId==='push_a');
  const stamp = '2026-08-10T11:00:00.000Z';
  Object.assign(current,{status:'partial',startedAt:stamp,completedAt:stamp,actualDate:current.plannedDate});
  const set = current.exercises[0].sets.find(s=>s.type==='work');
  Object.assign(set,{load:'40',reps:'12',status:'completed',completedAt:stamp});
  const earlier = await page.evaluate(() => {
    const session = THFCore.createSession('push_a','2026-08-03',1,THFCore.defaultState().settings);
    const stamp = '2026-08-03T11:00:00.000Z';
    Object.assign(session,{status:'partial',startedAt:stamp,completedAt:stamp,actualDate:session.plannedDate});
    Object.assign(session.exercises[0].sets.find(s=>s.type==='work'),{load:'35',reps:'12',status:'completed',completedAt:stamp});
    return session;
  });
  data.sessions.push(earlier);
  for (const [index,gain] of [[1,4],[2,3],[3,2]]) {
    for (const s of [current,earlier]) {
      Object.assign(s.exercises[index].sets.find(x=>x.type==='work'), {
        load:String(15+(s===current?gain:0)),reps:'12',status:'completed',completedAt:s.completedAt
      });
    }
  }
  data.cardio = await page.evaluate(()=>['normal','not_pain'].map((status,i)=>THFCore.normalizeCardio({date:'2026-08-10',status,durationMinutes:30,legDayFlags:{}},i)));
  await page.evaluate(d => THFCore.assertCurrentStateStructure(d), data);
  await writeStoredDocument(page,data);
  await reloadApp(page);
  await openTab(page,'Evolução');
  const text = await page.locator('#fordo').innerText();
  assert.match(text,/0 de 6 planejados/);
  assert.match(text,/30 min/);
  assert.match(text,/\+5 kg/);
  assert.deepEqual(await page.locator('#fordo li').evaluateAll(nodes=>nodes.map(n=>n.textContent.split(' · ')[0])),['+5 kg','+4 kg','+3 kg']);
  assert.doesNotMatch(text,/Contexto/);
  const picker = page.locator('select[data-action="evolution-key"]');
  await picker.selectOption(await picker.locator('option[value*="chest_press_machine"]').first().getAttribute("value"));
  const records = await page.locator('#personal-records').innerText();
  assert.match(records,/40 kg · 10\/08\/2026/);
  assert.match(records,/480 kg × rep/);
  await openTab(page,'Empurrar A');
  assert.match(await page.locator('#exercicio-chest_press_machine .badges').innerText(),/PR · carga e volume/i);
  assert.deepEqual(errors,[]);
});

test('autosave: carga digitada permanece após reload sem sair do campo ou confirmar série', async t => {
  const {page, errors} = await openApp(t, {fixedTime: SEGUNDA_FIXA});
  await openTab(page, 'Empurrar A');
  const load = page.locator('#exercicio-chest_press_machine .set-row:not(.is-warmup) .set-field-load input').first();
  await load.fill('37');
  assert.match(await page.locator('#save-state').innerText(), /não salvas|Salvando/);
  await page.waitForFunction(() => document.querySelector('#save-state').textContent === 'Salvo neste aparelho');
  assert.equal(await load.evaluate(el => document.activeElement === el), true, 'não depender de blur');
  const stored = await readStoredDocument(page);
  const set = stored.sessions.find(s => s.workoutId === 'push_a').exercises.find(e => e.exerciseId === 'chest_press_machine').sets.find(s => s.type === 'work');
  assert.equal(set.load, '37');
  assert.equal(set.completedAt, '', 'gravar não significa concluir uma série');
  await reloadApp(page);
  await openTab(page, 'Empurrar A');
  assert.equal(await load.inputValue(), '37');
  assert.deepEqual(errors, []);
});

test('autosave: uma gravação lenta não confirma nem apaga uma digitação mais recente', async t => {
  const {page, errors} = await openApp(t, {fixedTime: SEGUNDA_FIXA});
  await openTab(page, 'Empurrar A');
  await page.evaluate(() => {
    window.auditWrites = [];
    window.auditFinished = 0;
    const write = THFStorage.AppStorage.prototype.writeDocument;
    THFStorage.AppStorage.prototype.writeDocument = async function (...args) {
      await new Promise(resolve => window.auditWrites.push(resolve));
      const result = await write.apply(this, args);
      window.auditFinished++;
      return result;
    };
  });
  const load = page.locator('#exercicio-chest_press_machine .set-row:not(.is-warmup) .set-field-load input').first();
  await load.fill('3');
  await page.waitForFunction(() => window.auditWrites.length === 1);
  await load.fill('37');
  await page.evaluate(() => window.auditWrites[0]());
  await page.waitForFunction(() => window.auditFinished === 1);
  assert.doesNotMatch(await page.locator('#save-state').innerText(), /^Salvo neste aparelho$/);
  assert.equal(await load.inputValue(), '37');
  await page.waitForFunction(() => window.auditWrites.length === 2);
  await page.evaluate(() => window.auditWrites[1]());
  await page.waitForFunction(() => document.querySelector('#save-state').textContent === 'Salvo neste aparelho');
  const stored = await readStoredDocument(page);
  assert.equal(stored.sessions.find(s => s.workoutId === 'push_a').exercises.find(e => e.exerciseId === 'chest_press_machine').sets.find(s => s.type === 'work').load, '37');
  assert.equal(await load.evaluate(el => document.activeElement === el), true);
  assert.deepEqual(errors, []);
});

test('autosave: falha conserva o campo e permite nova tentativa sem falso sucesso', async t => {
  const {page, errors} = await openApp(t, {fixedTime: SEGUNDA_FIXA});
  await openTab(page, 'Empurrar A');
  await page.evaluate(() => {
    window.auditRejectWrite = true;
    const write = THFStorage.AppStorage.prototype.writeDocument;
    THFStorage.AppStorage.prototype.writeDocument = function (...args) {
      if (window.auditRejectWrite) return Promise.reject(new Error('Sem espaço no teste de autosave.'));
      return write.apply(this, args);
    };
  });
  const load = page.locator('#exercicio-chest_press_machine .set-row:not(.is-warmup) .set-field-load input').first();
  await load.fill('37');
  await page.waitForFunction(() => document.querySelector('#save-state').textContent === 'Falha ao salvar');
  assert.equal(await load.inputValue(), '37');
  const saved = await readStoredDocument(page);
  assert.equal(saved.sessions.find(s => s.workoutId === 'push_a').exercises.find(e => e.exerciseId === 'chest_press_machine').sets.find(s => s.type === 'work').load, '');
  assert.equal(await page.evaluate(() => {
    const event = new Event('beforeunload', {cancelable: true});
    window.dispatchEvent(event);
    return event.defaultPrevented;
  }), true, 'proteger saída com edição não salva');
  await page.evaluate(() => { window.auditRejectWrite = false; });
  await page.getByRole('button', {name: 'Tentar salvar novamente', exact: true}).click();
  await page.waitForFunction(() => document.querySelector('#save-state').textContent === 'Salvo neste aparelho');
  await reloadApp(page);
  await openTab(page, 'Empurrar A');
  assert.equal(await load.inputValue(), '37');
  assert.deepEqual(errors, []);
});

test('autosave: ocultar a página antecipa gravação de observação e saída salva não é bloqueada', async t => {
  const {page, errors} = await openApp(t, {fixedTime: SEGUNDA_FIXA});
  await openTab(page, 'Empurrar A');
  const card = page.locator('#exercicio-chest_press_machine');
  await card.getByText('Como me senti', {exact: true}).click();
  const note = card.locator('textarea[data-field="feedback"]');
  await note.fill('Ajustar banco na próxima sessão');
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', {configurable: true, get: () => 'hidden'});
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForFunction(() => document.querySelector('#save-state').textContent === 'Salvo neste aparelho');
  assert.equal(await note.evaluate(el => document.activeElement === el), true);
  assert.equal(await page.evaluate(() => {
    const event = new Event('beforeunload', {cancelable: true});
    window.dispatchEvent(event);
    return event.defaultPrevented;
  }), false);
  await reloadApp(page);
  await openTab(page, 'Empurrar A');
  assert.equal(await note.inputValue(), 'Ajustar banco na próxima sessão');
  assert.deepEqual(errors, []);
});

async function waitAppReady(page) {
  await page.locator('#save-state').waitFor({state: 'visible'});
  await page.waitForFunction(() => /Salvo|Somente leitura|Importação concluída|Snapshot restaurado|Dados recarregados|Falha/
    .test(document.getElementById('save-state')?.textContent || ''));
}

// Abre o app num servidor efêmero próprio e devolve tudo o que os cenários usam.
// `fixedTime` só congela Date/new Date(); os temporizadores continuam reais.
async function openApp(t, options) {
  const settings = options || {};
  const server = await startStaticServer();
  const baseUrl = `http://127.0.0.1:${server.address().port}/`;
  let browser;
  try {
    browser = await chromium.launch({headless: true, executablePath: CHROME});
  } catch (error) {
    await new Promise(resolve => server.close(resolve));
    throw error;
  }
  registerBrowserCleanup(t, browser, server);
  const context = await browser.newContext({
    viewport: settings.viewport || {width: 1280, height: 800},
    // A maioria dos cenários testa a aplicação, não a PWA. Criar um worker e
    // cache novos em dezenas de contextos esgota sockets/buffers no Windows.
    // Casos offline/PWA habilitam `allow` explicitamente.
    serviceWorkers: settings.serviceWorkers || 'block',
    reducedMotion: settings.reducedMotion,
    acceptDownloads: true
  });
  if ((settings.serviceWorkers || 'block') === 'block') {
    // Nos testes comuns, entrega os bytes reais do HTML por um transporte
    // determinístico. O antivírus deste computador reescreve HTML e injeta
    // consultas/long-polling externos, que geravam erros alheios ao app.
    // Não filtramos console, não mudamos a CSP e não desativamos o antivírus.
    // PWA/offline deixam a rede real intacta para validar worker e cache.
    const origin = new URL(baseUrl).origin;
    await context.route(url => url.origin === origin && ['/', '/index.html'].includes(url.pathname), route => route.fulfill({
      status: 200, contentType: 'text/html; charset=utf-8',
      body: fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')
    }));
  }
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(`pageerror: ${error.message}`));
  page.on('console', message => {
    if (message.type() === 'error') {
      const source = message.location().url;
      errors.push(`console: ${message.text()}${source ? ` [${source}]` : ''}`);
    }
  });
  await page.clock.setFixedTime(settings.fixedTime || new Date(2026, 7, 10, 8, 0, 0));
  if (!settings.skipGoto) {
    await page.goto(baseUrl, {waitUntil: 'domcontentloaded'});
    await waitAppReady(page);
  }
  return {server, baseUrl, browser, context, page, errors};
}

async function reloadApp(page) {
  await page.reload({waitUntil: 'domcontentloaded'});
  await waitAppReady(page);
}

// Lê o documento persistido diretamente do IndexedDB, sem passar pela interface.
function readStoredDocument(page) {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('treino-hard-v3');
    request.onerror = () => reject(request.error || new Error('IndexedDB indisponível.'));
    request.onsuccess = () => {
      const database = request.result;
      const transaction = database.transaction('documents', 'readonly');
      const get = transaction.objectStore('documents').get('current');
      get.onsuccess = () => {
        const result = get.result || null;
        database.close();
        resolve(result);
      };
      get.onerror = () => {
        database.close();
        reject(get.error);
      };
    };
  }));
}

function writeStoredDocument(page, document) {
  return page.evaluate(value => new Promise((resolve, reject) => {
    const request = indexedDB.open('treino-hard-v3');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const database = request.result;
      const transaction = database.transaction('documents', 'readwrite');
      transaction.objectStore('documents').put(value, 'current');
      transaction.oncomplete = () => { database.close(); resolve(); };
      transaction.onerror = () => { database.close(); reject(transaction.error); };
    };
  }), document);
}

function readStoredRows(page, storeName) {
  return page.evaluate(name => new Promise((resolve, reject) => {
    const request = indexedDB.open('treino-hard-v3');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const database = request.result;
      const transaction = database.transaction(name, 'readonly');
      const get = transaction.objectStore(name).getAll();
      get.onsuccess = () => { database.close(); resolve(get.result); };
      get.onerror = () => { database.close(); reject(get.error); };
    };
  }), storeName);
}

async function fillSideWorkSets(page, card, load, reps, rir) {
  const rows = card.locator('.set-row:not(.is-warmup)');
  const count = await rows.count();
  for (let index = 0; index < count; index += 1) {
    const row = rows.nth(index);
    await row.locator('.set-field-load input').fill(String(load));
    await row.locator('.set-field-reps input').fill(String(reps));
    await row.locator('.set-field-rir select').selectOption(String(rir));
    const before = await readStoredDocument(page);
    await row.getByRole('button', {name: /^(Concluir|Atualizar) série \d+$/}).click();
    await waitForStoredRevision(page, before.revision);
  }
}

// Espera uma gravação nova chegar ao IndexedDB. Evita depender de pausas
// arbitrárias nos cenários em que o conteúdo persistido é a própria evidência.
async function waitForStoredRevision(page, previousRevision, timeout) {
  await page.waitForFunction(expected => new Promise((resolve, reject) => {
    const request = indexedDB.open('treino-hard-v3');
    request.onerror = () => reject(request.error || new Error('IndexedDB indisponível.'));
    request.onsuccess = () => {
      const database = request.result;
      const transaction = database.transaction('documents', 'readonly');
      const get = transaction.objectStore('documents').get('current');
      get.onsuccess = () => {
        const revision = Number(get.result && get.result.revision) || 0;
        database.close();
        resolve(revision > expected);
      };
      get.onerror = () => {
        database.close();
        reject(get.error);
      };
    };
  }), Number(previousRevision) || 0, {timeout: timeout || 15000});
  return readStoredDocument(page);
}

function openTab(page, label) {
  return page.getByRole('tab', {name: label, exact: true}).click();
}

// Leg press 45° possui vídeo pt-BR de canal brasileiro, origem documentada e
// incorporação disponível. Usá-lo evita que estes testes dependam de candidatos
// estrangeiros que a política de curadoria deve manter bloqueados.
async function legPressVideoButton(page) {
  const bilateral = page.locator('#exercicio-leg_press_45 button[data-action="variation-pick"][data-variation-id="machine_unspecified"]');
  if (await bilateral.getAttribute('aria-pressed') !== 'true') {
    const before = await readStoredDocument(page);
    await bilateral.click();
    await waitForStoredRevision(page, before.revision);
  }
  return page.locator('#panel-legs_a article.section-card')
    .filter({hasText: 'Leg press 45°'})
    .first()
    .locator('button[data-action="open-video"]');
}

function statusPill(page) {
  return page.locator('.status-pill').first();
}

async function waitStatus(page, expected) {
  await page.waitForFunction(
    value => document.querySelector('.status-pill')?.textContent.trim() === value,
    expected,
    {timeout: 15000}
  );
}

// Abre o bloco "Mais" de uma série, onde ficam status, descanso e observação.
async function openSetMore(row) {
  const details = row.locator('details.setmore');
  if (!(await details.evaluate(node => node.open))) await details.locator('summary').click();
  await details.locator('.details-body').waitFor({state: 'visible'});
}

// Preenche repetições e status de todas as séries de trabalho visíveis.
async function fillWorkSets(page, reps, options) {
  const settings = options || {};
  const rows = (settings.scope || page).locator('.set-row:not(.is-warmup)');
  const total = await rows.count();
  for (let index = 0; index < total; index += 1) {
    const row = rows.nth(index);
    await row.locator('input').nth(1).fill(String(reps == null ? 12 : reps));
    // Status fica no bloco recolhido "Mais" de cada série.
    await openSetMore(row);
    await row.locator('select[data-field="status"]').selectOption('completed');
    // Uma sessão reaberta pode já conter uma confirmação anterior. Em ambos os
    // casos o clique explícito é obrigatório para renovar/manter completedAt.
    const before = settings.waitForPersistence ? await readStoredDocument(page) : null;
    await row.getByRole('button', {name: /^(Concluir|Atualizar) série \d+$/}).click();
    if (before) await waitForStoredRevision(page, before.revision);
  }
  return total;
}

async function completeMobilityItems(page) {
  for (let guard = 0; guard < 12; guard += 1) {
    const locator = page.getByRole('button', {name: 'Marcar mobilidade concluída', exact: true});
    if (await locator.count() === 0) return guard;
    await locator.first().click();
    await page.waitForTimeout(120);
  }
  return 12;
}

// Encerrar um treino agora abre um resumo. Ele precisa ser fechado antes de
// continuar interagindo com o painel atrás dele.
async function fecharResumo(page) {
  // Escape fecha sem navegar: "Voltar para Hoje" trocaria a aba e esconderia
  // os controles da sessão que o cenário ainda precisa exercitar.
  const resumo = page.locator('#app-modal').getByRole('button', {name: 'Voltar para Hoje', exact: true});
  try {
    await resumo.waitFor({state: 'visible', timeout: 15000});
  } catch (error) {
    return;
  }
  await page.keyboard.press('Escape');
  await page.locator('#app-modal').waitFor({state: 'hidden'});
}

async function finishSessionCompletely(page, workoutLabel) {
  await openTab(page, workoutLabel);
  const start = page.getByRole('button', {name: 'Iniciar treino', exact: true});
  if (await start.count()) await start.click();
  await waitStatus(page, 'Iniciado');
  await completeMobilityItems(page);
  // Capture a identidade de cada cartão. Alternar o primeiro chip disponível
  // repetidamente reencontrava o mesmo exercício e deixava os demais por fazer.
  const cardIds = await page.locator('#panels article.section-card').filter({has: page.locator('.set-row')}).evaluateAll(cards => cards.map(card => card.id));
  for (const cardId of cardIds) {
    const card = page.locator(`[id="${cardId}"]`);
    const sides = await card.locator('button[data-action="side-pick"][aria-pressed]').evaluateAll(chips => chips.map(chip => chip.dataset.side));
    if (!sides.length) await fillWorkSets(page, 12, {scope: card, waitForPersistence: true});
    for (const side of sides) {
      const chip = card.locator(`button[data-action="side-pick"][aria-pressed][data-side="${side}"]`);
      if (await chip.getAttribute('aria-pressed') !== 'true') await chip.click();
      await fillWorkSets(page, 12, {scope: card, waitForPersistence: true});
    }
  }
  await page.getByRole('button', {name: 'Finalizar treino', exact: true}).click();
  await page.waitForTimeout(500);
  await fecharResumo(page);
  await waitStatus(page, 'Concluído');
}

test('fluxos essenciais funcionam em Chrome, responsivo e offline', {timeout: 90000}, async t => {
  assert.equal(fs.existsSync(CHROME), true, `Chrome não encontrado em ${CHROME}`);
  const server = await startStaticServer();
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}/`;
  const browser = await chromium.launch({headless: true, executablePath: CHROME});
  registerBrowserCleanup(t, browser, server);
  const context = await browser.newContext({viewport: {width: 1280, height: 800}, serviceWorkers: 'allow'});
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(`pageerror: ${error.message}`));
  page.on('console', message => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });

  await page.clock.setFixedTime(new Date(2026, 7, 10, 8, 0, 0));

  await page.goto(baseUrl, {waitUntil: 'domcontentloaded'});
  await page.locator('#save-state').waitFor({state: 'visible'});
  await page.waitForFunction(() => /Salvo|Somente leitura/.test(document.getElementById('save-state')?.textContent || ''));
  assert.match(await page.locator('#save-state').innerText(), /Salvo|Somente leitura/);
  assert.deepEqual(await page.getByRole('tab').allTextContents(), [
    'Hoje', 'Empurrar A', 'Puxar A', 'Pernas A', 'Empurrar B', 'Puxar B', 'Pernas B',
    'Caminhada', 'Rotina em casa', 'Evolução', 'Medidas', 'Ciclos', 'Ajustes'
  ]);
  assert.equal(await page.locator('[role="tab"][aria-selected="true"]').count(), 1);
  assert.equal(await page.locator('[role="tab"][tabindex="0"]').count(), 1);

  await page.getByRole('tab', {name: 'Empurrar A', exact: true}).click();
  await page.locator('[role="tab"][aria-selected="true"]').focus();
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(50);
  assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), 'Puxar A');
  assert.equal(await page.locator('[role="tab"][aria-selected="true"]').innerText(), 'Empurrar A');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(50);
  assert.equal(await page.locator('[role="tab"][aria-selected="true"]').innerText(), 'Puxar A');

  const reschedule = page.getByRole('button', {name: 'Remarcar', exact: true});
  await reschedule.click();
  assert.equal(await page.locator('#app-modal').isVisible(), true);
  await page.locator('#reschedule-date').press('Escape');
  assert.equal(await page.locator('#app-modal').isHidden(), true);
  assert.equal(await reschedule.evaluate(element => document.activeElement === element), true);

  await page.getByRole('tab', {name: 'Empurrar A', exact: true}).click();
  await page.getByRole('button', {name: 'Iniciar treino', exact: true}).click();
  const firstExercise = page.locator('article.section-card').filter({hasText: '1. Supino reto'}).first();
  const firstWorkSet = firstExercise.locator('.set-row').nth(3);
  await firstWorkSet.locator('input').nth(0).fill('52');
  await firstWorkSet.locator('input').nth(1).fill('13');
  await firstWorkSet.locator('select').nth(0).selectOption('3');
  await firstWorkSet.getByRole('button', {name: /^Concluir série \d+$/}).click();
  await assert.doesNotReject(() => firstWorkSet.waitFor({state: 'visible'}));
  assert.match(await firstWorkSet.getAttribute('class'), /is-complete/);
  assert.equal(await page.locator('#timer-bar').isHidden(), true, 'cronômetro não deve iniciar com a configuração padrão');
  await openSetMore(firstWorkSet);
  await firstWorkSet.getByRole('button', {name: 'Iniciar descanso desta série', exact: true}).click();
  assert.equal(await page.locator('#timer-bar').isVisible(), true);
  await page.locator('#timer-bar').getByRole('button', {name: 'Desfazer série', exact: true}).click();
  await page.waitForTimeout(400);
  assert.doesNotMatch(await firstWorkSet.getAttribute('class'), /is-complete/);
  assert.equal(await firstWorkSet.locator('select').nth(1).inputValue(), '');
  assert.equal(await page.locator('#timer-bar').isHidden(), true);

  await page.getByRole('button', {name: 'Encerrar como parcial', exact: true}).click();
  await page.locator('#app-modal').getByRole('button', {name: 'Encerrar como parcial', exact: true}).click();
  await page.waitForTimeout(500);
  await fecharResumo(page);
  await page.waitForFunction(() => document.querySelector('.status-pill')?.textContent.trim() === 'Parcial');
  assert.equal(await page.getByRole('button', {name: 'Reabrir sessão', exact: true}).isVisible(), true);
  await page.getByRole('button', {name: 'Reabrir sessão', exact: true}).click();
  await page.waitForFunction(() => document.querySelector('.status-pill')?.textContent.trim() === 'Pausado');

  await page.getByRole('tab', {name: 'Puxar A', exact: true}).click();
  await page.getByRole('button', {name: 'Pular', exact: true}).click();
  await page.locator('#app-modal').getByRole('button', {name: 'Registrar como pulada', exact: true}).click();
  await page.waitForFunction(() => document.querySelector('.status-pill')?.textContent.trim() === 'Pulado');
  await page.getByRole('button', {name: 'Reabrir sessão', exact: true}).click();
  await page.waitForFunction(() => document.querySelector('.status-pill')?.textContent.trim() === 'Planejado');

  await page.getByRole('tab', {name: 'Hoje', exact: true}).click();
  for (const width of [320, 360, 430, 1280]) {
    await page.setViewportSize({width, height: 800});
    const responsive = await page.evaluate(() => ({client: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth}));
    assert.equal(responsive.scroll, responsive.client, `overflow horizontal global em ${width}px`);
  }

  await page.evaluate(() => navigator.serviceWorker.ready);
  if (!await page.evaluate(() => Boolean(navigator.serviceWorker.controller))) {
    await page.reload({waitUntil: 'domcontentloaded'});
    await page.locator('#save-state').waitFor({state: 'visible'});
    await page.waitForFunction(() => /Salvo|Somente leitura/.test(document.getElementById('save-state')?.textContent || ''));
  }
  assert.equal(await page.evaluate(() => Boolean(navigator.serviceWorker.controller)), true, 'service worker não controlou a página');
  await context.setOffline(true);
  await page.reload({waitUntil: 'domcontentloaded'});
  assert.equal(await page.getByRole('heading', {name: 'Treino Hard (Fofo)', exact: true}).isVisible(), true);
  await page.locator('#app-notice').waitFor({state: 'visible', timeout: 5000});
  assert.match(await page.locator('#app-notice').innerText(), /offline/i);
  await context.setOffline(false);

  assert.deepEqual(errors, []);
});

test('Auditoria móvel: aquecimento, 20 séries, correção, descanso, pausa e FORDO', {timeout:180000}, async t=>{
  const {page,errors}=await openApp(t,{fixedTime:SEGUNDA_FIXA,viewport:{width:390,height:844}});
  await openTab(page,'Empurrar A');
  const button=name=>page.getByRole('button',{name,exact:true});
  await button('Iniciar treino').click();
  await waitStatus(page,'Iniciado');
  const warmups=page.locator('.set-row.is-warmup');
  assert.equal(await warmups.count(),3);
  for(let i=0;i<3;i++){
    await warmups.nth(i).locator('[data-field=load]').fill(String(10+i*5));
    await warmups.nth(i).locator('[data-field=reps]').fill('8');
  }
  const rows=page.locator('.set-row:not(.is-warmup)');
  assert.equal(await rows.count(),20);
  for(let i=0;i<20;i++){
    const row=rows.nth(i);
    await row.locator('[data-field=load]').fill(i<3?'32,5':'15');
    await row.locator('[data-field=reps]').fill('12');
    await row.locator('[data-field=rir]').selectOption('3');
    const confirm=row.locator('[data-action=set-complete]');
    await confirm.click();
    await row.locator('[data-action=set-complete][aria-pressed=true]').waitFor();
    if(i===0){
      await row.locator('[data-field=reps]').fill('13');
      await confirm.click();
      await row.locator('[data-action=set-complete][aria-pressed=true]').waitFor();
      await openSetMore(row);
      await row.getByRole('button',{name:'Iniciar descanso desta série'}).click();
      await page.locator('#timer-bar [data-action=timer-add]').click();
      await page.locator('#timer-bar [data-action=timer-stop]').click();
    }
    if(i===2){
      await button('Pausar').click();
      await waitStatus(page,'Pausado');
      await reloadApp(page);
      await openTab(page,'Empurrar A');
      await button('Retomar').click();
      await waitStatus(page,'Iniciado');
      assert.equal(await rows.first().locator('[data-field=reps]').inputValue(),'13');
      assert.equal(await warmups.last().locator('[data-field=load]').inputValue(),'20');
    }
  }
  await page.locator('[name=check-energy]').nth(1).check();
  await button('Finalizar treino').click();
  await fecharResumo(page);
  await waitStatus(page,'Concluído');
  const session=(await readStoredDocument(page)).sessions.find(s=>s.workoutId==='push_a');
  assert.equal(session.checkIn.energy,'ok');
  assert.equal(session.exercises.flatMap(e=>e.sets).filter(s=>s.type==='work' && s.completedAt).length,20);
  await openTab(page,'Evolução');
  assert.match(await page.locator('#fordo').innerText(),/1 de 6 planejados/);
  assert.deepEqual(errors,[]);
});

test('ciclo de vida da sessão persiste status, horários e séries após recarregar', {timeout: 120000}, async t => {
  const {page, errors} = await openApp(t);

  await openTab(page, 'Empurrar A');
  await page.getByRole('button', {name: 'Iniciar treino', exact: true}).click();
  await waitStatus(page, 'Iniciado');

  await reloadApp(page);
  await openTab(page, 'Empurrar A');
  assert.equal(await statusPill(page).innerText(), 'Iniciado', 'o início não sobreviveu ao reload');
  const afterStart = await readStoredDocument(page);
  const trackedId = afterStart.sessions.find(session => session.workoutId === 'push_a' && session.status === 'started').id;
  assert.ok(afterStart.sessions.find(session => session.id === trackedId).startedAt, 'startedAt não foi persistido');

  const firstExercise = page.locator('article.section-card').filter({hasText: '1. Supino reto'}).first();
  const workSet = firstExercise.locator('.set-row').nth(3);
  await workSet.locator('input').nth(0).fill('52,5');
  await workSet.locator('input').nth(1).fill('13');
  await workSet.locator('select').nth(0).selectOption('3');
  await workSet.getByRole('button', {name: /^Concluir série \d+$/}).click();
  await page.waitForTimeout(300);

  await reloadApp(page);
  await openTab(page, 'Empurrar A');
  const reloadedSet = page.locator('article.section-card').filter({hasText: '1. Supino reto'}).first().locator('.set-row').nth(3);
  assert.equal(await reloadedSet.locator('input').nth(0).inputValue(), '52.5');
  assert.equal(await reloadedSet.locator('input').nth(1).inputValue(), '13');
  assert.equal(await reloadedSet.locator('select').nth(0).inputValue(), '3');
  assert.equal(await reloadedSet.locator('select').nth(1).inputValue(), 'completed');
  assert.match(await reloadedSet.getAttribute('class'), /is-complete/);

  await page.getByRole('button', {name: 'Pausar', exact: true}).click();
  await waitStatus(page, 'Pausado');
  await reloadApp(page);
  await openTab(page, 'Empurrar A');
  assert.equal(await statusPill(page).innerText(), 'Pausado');
  const paused = await readStoredDocument(page);
  assert.ok(paused.sessions.find(session => session.id === trackedId).pausedAt, 'pausedAt não foi persistido');

  await page.getByRole('button', {name: 'Retomar', exact: true}).click();
  await waitStatus(page, 'Iniciado');

  await page.getByRole('button', {name: 'Finalizar treino', exact: true}).click();
  await page.locator('#app-modal').waitFor({state: 'visible'});
  assert.match(await page.locator('#app-modal').innerText(), /incompleto|sem confirmação/i);
  await page.locator('#app-modal').getByRole('button', {name: 'Voltar ao treino', exact: true}).click();
  await page.locator('#app-modal').waitFor({state: 'hidden'});
  assert.equal(await statusPill(page).innerText(), 'Iniciado', 'sessão incompleta não pode virar concluída');

  await page.getByRole('button', {name: 'Pausar', exact: true}).click();
  await waitStatus(page, 'Pausado');
  // O harness congela Date para tornar a agenda determinística; avance esse
  // relógio explicitamente para comprovar a acumulação da pausa aberta.
  await page.clock.setFixedTime(new Date(SEGUNDA_FIXA.getTime() + 2000));
  await page.getByRole('button', {name: 'Encerrar como parcial', exact: true}).click();
  await page.locator('#app-modal').getByRole('button', {name: 'Encerrar como parcial', exact: true}).click();
  await page.waitForTimeout(500);
  await fecharResumo(page);
  await waitStatus(page, 'Parcial');
  await reloadApp(page);
  await openTab(page, 'Empurrar A');
  assert.equal(await statusPill(page).innerText(), 'Parcial');
  const partial = await readStoredDocument(page);
  const partialSession = partial.sessions.find(session => session.id === trackedId);
  assert.equal(partialSession.status, 'partial');
  assert.ok(partialSession.completedAt, 'completedAt não foi persistido');
  assert.equal(partialSession.pausedAt, '', 'encerrar precisa fechar o intervalo de pausa');
  assert.ok(partialSession.pausedSeconds >= 1, 'o tempo pausado até o encerramento precisa ser acumulado');
  assert.equal(
    partialSession.exercises.flatMap(exercise => exercise.sets).filter(set => set.status === 'completed').length,
    1,
    'a série registrada foi perdida ao encerrar como parcial'
  );

  await page.getByRole('button', {name: 'Reabrir sessão', exact: true}).click();
  await waitStatus(page, 'Pausado');
  await page.getByRole('button', {name: 'Cancelar', exact: true}).click();
  await page.locator('#app-modal').getByRole('button', {name: 'Cancelar sessão', exact: true}).click();
  await waitStatus(page, 'Cancelado');
  await reloadApp(page);
  await openTab(page, 'Empurrar A');
  assert.equal(await statusPill(page).innerText(), 'Cancelado');

  await page.getByRole('button', {name: 'Reabrir sessão', exact: true}).click();
  await waitStatus(page, 'Pausado');
  await completeMobilityItems(page);
  const filled = await fillWorkSets(page, 14, {waitForPersistence: true});
  assert.equal(filled, 20, 'Empurrar A deve expor 20 séries de trabalho');
  await page.getByRole('button', {name: 'Finalizar treino', exact: true}).click();
  await page.waitForTimeout(500);
  await fecharResumo(page);
  await waitStatus(page, 'Concluído');

  await reloadApp(page);
  await openTab(page, 'Empurrar A');
  assert.equal(await statusPill(page).innerText(), 'Concluído');
  const finished = await readStoredDocument(page);
  const finishedSession = finished.sessions.find(session => session.id === trackedId);
  assert.equal(finishedSession.status, 'completed');
  assert.ok(Number.isFinite(finishedSession.durationSeconds));
  assert.equal(finishedSession.exercises.flatMap(exercise => exercise.sets).filter(set => set.type === 'work' && set.status).length, 20);
  assert.equal(finished.sessions.length, 6, 'nenhuma sessão pode ser criada ou removida pelo ciclo de vida');

  assert.deepEqual(errors, []);
});

test('Auditoria semanal: recarregar correção de outra aba invalida desfazer e descanso antigos',async t=>{
  const {page,context,baseUrl,errors}=await openApp(t,{fixedTime:SEGUNDA_FIXA});
  await openTab(page,'Empurrar A');
  const first=p=>p.locator('#exercicio-chest_press_machine .set-row:not(.is-warmup)').first();
  await first(page).locator('[data-field=reps]').fill('12');
  await first(page).locator('[data-action=set-complete]').click();
  const undo=page.locator('.quickrow [data-action=timer-undo]');
  await undo.waitFor();
  await openSetMore(first(page));
  await first(page).getByRole('button',{name:'Iniciar descanso desta série'}).click();
  const other=await context.newPage();
  other.on('pageerror',e=>errors.push(e.message));
  other.on('console',m=>{if(m.type()==='error') errors.push(m.text());});
  await other.clock.setFixedTime(SEGUNDA_FIXA);
  await other.goto(baseUrl);
  await waitAppReady(other);
  await openTab(other,'Empurrar A');
  await first(other).locator('[data-field=reps]').fill('14');
  await first(other).locator('[data-action=set-complete]').click();
  await first(other).locator('[data-action=set-complete][aria-pressed=true]').waitFor();
  await page.locator('[data-action=reload-external]').click();
  await page.locator('#save-state').filter({hasText:'Dados recarregados'}).waitFor();
  assert.equal(await first(page).locator('[data-field=reps]').inputValue(),'14');
  assert.equal(await undo.count(),0);
  assert.equal(await page.locator('#timer-bar').isHidden(),true);
  assert.deepEqual(errors,[]);
});

test('Aviso de semana: manter, avançar, deload e fim do ciclo', {timeout:90000},async t=>{
  const {page,errors}=await openApp(t,{fixedTime:SEGUNDA_FIXA,viewport:{width:390,height:844}});
  const seed=await readStoredDocument(page);
  for(const week of [1,2,7,8]){
    const data=await page.evaluate(({seed,week})=>{
      seed.cycle.currentWeek=week;
      for(const [i,s] of seed.sessions.entries()){
        THFCore.replaceSessionPrescription(s,week,seed.settings);
        const at='2026-08-10T10:00:00.000Z';
        Object.assign(s,{status:i===0?'started':'completed',actualDate:'2026-08-10',startedAt:at,completedAt:i===0?'':at});
        for(const log of s.exercises){
          log.completed=true;
          for(const set of log.sets)Object.assign(set,{load:'20',reps:'12',rir:'3',status:'completed',completedAt:at});
        }
      }
      return seed;
    },{seed,week});
    await writeStoredDocument(page,data);
    await reloadApp(page);
    await openTab(page,'Empurrar A');
    await page.locator('[data-action=session-complete].success-button').click();
    const prompt=page.locator('#week-prompt');
    await prompt.waitFor({timeout:6000});
    const before=await readStoredDocument(page);
    assert.equal(before.cycle.currentWeek,week);
    if(week===8){
      assert.match(await prompt.innerText(),/concluiu o deload/);
      assert.equal(await prompt.locator('button').count(),0);
    }else if(week===2){
      await prompt.locator('[data-action=week-stay]').click();
      assert.equal(await prompt.count(),0);
    }else{
      const advance=prompt.locator('[data-action=week-advance]');
      if(week===7)assert.match(await advance.innerText(),/Deload/);
      await advance.click();
      await prompt.getByText(/selecionada/).waitFor({timeout:6000});
    }
    await fecharResumo(page);
    await reloadApp(page);
    const after=await readStoredDocument(page);
    assert.equal(after.cycle.currentWeek,[1,7].includes(week)?week+1:week);
    assert.deepEqual(after.sessions,before.sessions);
  }
  assert.deepEqual(errors,[]);
});

test('Histórico no mesmo dia: anterior mais recente sem antecipar a sessão seguinte',async t=>{
  const {page,errors}=await openApp(t,{fixedTime:SEGUNDA_FIXA});
  const data=await readStoredDocument(page);
  const current=data.sessions[3];
  const date=current.plannedDate;
  Object.assign(current,{status:'started',startedAt:date+'T14:00:00.000Z',actualDate:date});
  for(const hour of [10,12,16]){
    const s=await page.evaluate(({date})=>THFCore.createSession('push_a',date,1),{date});
    const stamp=date+'T'+hour+':00:00.000Z';
    Object.assign(s,{status:'partial',actualDate:date,startedAt:stamp,completedAt:stamp});
    Object.assign(s.exercises[0].sets.find(x=>x.type==='work'),{load:String(hour*2),reps:'12',status:'completed',completedAt:stamp});
    data.sessions.push(s);
  }
  await writeStoredDocument(page,data);
  await reloadApp(page);
  await openTab(page,'Empurrar B');
  const input=page.locator('#exercicio-chest_press_machine .set-row:not(.is-warmup) [data-field=load]').first();
  assert.equal(await input.getAttribute('placeholder'),'24');
  assert.deepEqual(errors,[]);
});

test('Auditoria semanal: cópia por posição, sem compactar lacunas e confirmações', async t=>{
  const {page,errors}=await openApp(t,{fixedTime:SEGUNDA_FIXA});
  const data=await readStoredDocument(page);
  const old=data.sessions[0];
  const now=data.sessions[3];
  const stamp='2026-08-10T11:00:00.000Z';
  Object.assign(old,{status:'partial',actualDate:old.plannedDate,startedAt:stamp,completedAt:stamp});
  const work=(s,i)=>s.exercises[i].sets.filter(x=>x.type==='work');
  for(const i of [0,1]){
    work(old,i).forEach((s,j)=>{
      if(i===1 && j===1) return;
      Object.assign(s,{load:String(40+j*5),reps:'12',status:'completed',completedAt:stamp});
    });
  }
  Object.assign(now,{status:'started',startedAt:'2026-08-13T11:00:00.000Z',actualDate:now.plannedDate});
  Object.assign(work(now,0)[0],{load:'42',reps:'12',status:'completed',completedAt:now.startedAt});
  await writeStoredDocument(page,data);
  await reloadApp(page);
  await openTab(page,'Empurrar B');
  for(const id of ['chest_press_machine','incline_press_machine']){
    const loads=page.locator('#exercicio-'+id+' .set-row:not(.is-warmup) [data-field=load]');
    assert.equal(await loads.nth(1).getAttribute('placeholder'),id==='chest_press_machine'?'45':'kg');
    assert.equal(await loads.nth(2).getAttribute('placeholder'),'50');
    const before=await readStoredDocument(page);
    await page.locator('#exercicio-'+id+' [data-action=copy-previous-loads]').click();
    await waitForStoredRevision(page,before.revision);
  }
  const saved=(await readStoredDocument(page)).sessions[3];
  assert.deepEqual(work(saved,0).slice(0,3).map(s=>s.load),['42','45','50']);
  assert.deepEqual(work(saved,1).slice(0,3).map(s=>s.load),['40','','50']);
  assert.deepEqual(errors,[]);
});

test('Auditoria semanal: carga ausente não é zero e pendência executada conta na semana real',async t=>{
  const {page,errors}=await openApp(t,{fixedTime:SEGUNDA_FIXA});
  const data=await readStoredDocument(page);
  const previous=await page.evaluate(()=>THFCore.createSession('pull_a','2026-08-04',1,THFCore.defaultState().settings));
  const stamp='2026-08-10T11:00:00.000Z';
  Object.assign(previous,{status:'completed',startedAt:stamp,completedAt:stamp,actualDate:'2026-08-10'});
  for(const log of previous.exercises){
    log.machineId='Ap. 1';
    log.completed=true;
    for(const set of log.sets.filter(s=>s.type==='work')){
      Object.assign(set,{status:'completed',load:log.side==='left'?'':'30',reps:'12',completedAt:stamp});
    }
  }
  data.sessions.push(previous);
  await writeStoredDocument(page,data);
  await reloadApp(page);
  await openTab(page,'Evolução');
  const picker=page.locator('[data-action=evolution-key]');
  await picker.selectOption(await picker.locator('option[value*="unilateral_row_machine"][value$="left"]').first().getAttribute('value'));
  assert.equal(await page.locator('.side-comparison-card tbody tr').count(),0);
  assert.match(await page.locator('#panel-evolution').innerText(),/Carga máxima \(kg\): não informado/);
  assert.match(await page.locator('#fordo').innerText(),/Treinos concluídos: 1/);
  assert.match(await page.locator('#fordo').innerText(),/0 de 6 planejados/);
  assert.deepEqual(errors,[]);
});

test('Auditoria semanal: remarcar rejeita ontem e não duplica em toque duplo', async t=>{
  const {page,errors}=await openApp(t,{fixedTime:SEGUNDA_FIXA});
  await openTab(page,'Empurrar A');
  await page.locator('[data-action=session-reschedule]').click();
  const date=page.locator('#reschedule-date');
  const submit=page.locator('[data-action=session-reschedule-confirm]');
  await date.fill('2026-08-09');
  await submit.click();
  await page.locator('#reschedule-error').waitFor({timeout:2000});
  assert.equal((await readStoredDocument(page)).sessions.length,6);
  await date.fill('2026-08-12');
  await submit.evaluate(b=>{ b.click(); b.click(); });
  await page.locator('#app-modal').waitFor({state:'hidden'});
  await reloadApp(page);
  assert.equal((await readStoredDocument(page)).sessions.length,7);
  assert.deepEqual(errors,[]);
});

test('Semana móvel: seis fichas consecutivas, lados separados, domingo e retorno na segunda', {timeout:420000}, async t=>{
  const {page,errors}=await openApp(t,{fixedTime:SEGUNDA_FIXA,viewport:{width:390,height:844}});
  const names=['Empurrar A','Puxar A','Pernas A','Empurrar B','Puxar B','Pernas B'];
  const advance=async day=>{
    await page.clock.setFixedTime(new Date(2026,7,10+day,8));
    await reloadApp(page);
    await openTab(page,'Hoje');
  };
  for (const [day,name] of names.entries()) {
    await advance(day);
    assert.equal(await page.locator('.today-card h3').innerText(),name);
    await page.locator('.today-card [data-action=open-workout]').click();
    await page.locator('[data-action=session-start]').click();
    await waitStatus(page,'Iniciado');
    await completeMobilityItems(page);
    const cards=page.locator('#panels article.section-card').filter({has:page.locator('.set-row')});
    if(day===0 || day===3){
      const chest=page.locator('#exercicio-chest_press_machine');
      await abrirDetalhes(chest);
      const machine=chest.locator('[data-field=machineId]');
      if(day===0){
        await machine.fill('Supino 7');
        const before=await readStoredDocument(page);
        await machine.blur();
        await waitForStoredRevision(page,before.revision);
      } else {
        assert.equal(await machine.inputValue(),'Supino 7');
        assert.equal(await chest.locator('[data-action=copy-previous-loads]').count(),1);
      }
    }
    const ids=await cards.evaluateAll(nodes=>nodes.map(n=>n.id));
    for(const id of ids){
      const card=page.locator('#'+id);
      const warmups=card.locator('.set-row.is-warmup');
      for(let i=0;i<await warmups.count();i++){
        await warmups.nth(i).locator('[data-field=load]').fill(String(5+i*5));
        await warmups.nth(i).locator('[data-field=reps]').fill('8');
      }
      const chips=card.locator('[data-action=side-pick][aria-pressed]');
      const sides=await chips.evaluateAll(nodes=>nodes.map(n=>n.dataset.side));
      if (!sides.length) await fillSideWorkSets(page,card,day<3?25:27.5,id==='exercicio-deadlift_barbell'?7:12,3);
      for(const side of sides){
        const chip=chips.and(card.locator('[data-side='+side+']'));
        if(await chip.getAttribute('aria-pressed')!=='true') await chip.click();
        await fillSideWorkSets(page,card,side==='right'?20:17.5,12,3);
      }
    }
    await page.locator('[name=check-energy]').nth(1).check();
    await page.locator('[data-action=session-complete].success-button').click();
    await page.locator('[data-action=summary-today]').waitFor();
    assert.equal(await page.locator('#week-prompt').count(),day===5?1:0);
    await fecharResumo(page);
    await waitStatus(page,'Concluído');
    const data=await readStoredDocument(page);
    assert.equal(data.sessions.length,6);
    const s=data.sessions[day];
    if(day===5) assert.match(await page.locator('#week-summary').innerText(),/6–8/);
    assert.equal(s.actualDate,s.plannedDate);
    assert.equal(s.checkIn.energy,'ok');
    let total=0;
    for(const log of s.exercises){
      if (!log.sets.length) { assert.ok(log.completed); continue; }
      for(const set of log.sets.filter(x=>x.type==='work')){
        assert.ok(set.completedAt);
        assert.equal(set.status,'completed');
        if(log.side==='right') assert.equal(set.load,'20');
        if(log.side==='left') assert.equal(set.load,'17.5');
        total+=log.side==='bilateral'?1:0.5;
      }
    }
    assert.equal(total,[20,16,15,20,16,15][day]);
    await openTab(page,'Evolução');
    assert.ok((await page.locator('#fordo').innerText()).includes((day+1)+' de 6 planejados'));
    t.diagnostic(name+': '+total+' séries equivalentes');
  }
  await advance(6);
  assert.equal(await page.locator('.rest-day-card').count(),1);
  await openTab(page,'Evolução');
  assert.match(await page.locator('#fordo').innerText(),/6 de 6 planejados/);
  assert.equal(await page.locator('#fordo li').count(),0,'sem semana anterior não há ganho semanal calculável');
  await advance(7);
  const next=await readStoredDocument(page);
  assert.equal(next.sessions.filter(s=>s.status==='completed').length,6);
  assert.equal(next.sessions.filter(s=>s.status==='planned').length,6);
  await openTab(page,'Evolução');
  assert.match(await page.locator('#fordo').innerText(),/0 de 6 planejados/);
  assert.deepEqual(errors,[]);
});

test('modo sequência não avança, não conclui nem reordena sessões sozinho', {timeout: 240000}, async t => {
  const monday = new Date(2026, 7, 10, 8, 0, 0);
  assert.equal(monday.getDay(), 1, 'a data escolhida precisa ser uma segunda-feira');
  const {page, errors} = await openApp(t, {fixedTime: monday});

  const initial = await readStoredDocument(page);
  assert.equal(initial.sessions.length, 6, 'a semana precisa nascer com seis sessões');
  assert.deepEqual(
    initial.sessions.map(session => `${session.workoutId}@${session.plannedDate}`),
    ['push_a@2026-08-10', 'pull_a@2026-08-11', 'legs_a@2026-08-12', 'push_b@2026-08-13', 'pull_b@2026-08-14', 'legs_b@2026-08-15']
  );

  await finishSessionCompletely(page, 'Empurrar A');
  await page.clock.setFixedTime(new Date(2026, 7, 11, 8, 0, 0));
  await reloadApp(page);
  await finishSessionCompletely(page, 'Puxar A');

  // Quarta-feira passa sem treino; o app é reaberto na quinta.
  await page.clock.setFixedTime(new Date(2026, 7, 13, 8, 0, 0));
  await reloadApp(page);

  const thursday = await readStoredDocument(page);
  assert.equal(thursday.sessions.length, 6, 'nenhuma sessão pode ser criada ou apagada ao reabrir o app');
  const byWorkout = Object.fromEntries(thursday.sessions.map(session => [session.workoutId, session]));
  assert.equal(byWorkout.push_a.status, 'completed');
  assert.equal(byWorkout.pull_a.status, 'completed');
  assert.equal(byWorkout.legs_a.status, 'planned', 'quarta não pode ser marcada como concluída');
  assert.equal(byWorkout.legs_a.startedAt, '', 'quarta não pode ganhar horário de início automático');
  assert.equal(byWorkout.push_b.status, 'planned');
  assert.deepEqual(
    thursday.sessions.map(session => session.workoutId),
    ['push_a', 'pull_a', 'legs_a', 'push_b', 'pull_b', 'legs_b'],
    'a ordem gravada das sessões não pode ser reorganizada'
  );

  // Calendário: hoje é quinta e a pendência de quarta continua explícita.
  await openTab(page, 'Hoje');
  assert.match(await page.locator('.today-card h3').innerText(), /Empurrar B/);
  assert.match(await page.locator('#panel-today').innerText(), /Pernas A/, 'a pendência de quarta deve aparecer como próxima');

  await openTab(page, 'Ajustes');
  await page.locator('select[data-action="setting-mode"]').selectOption('sequence');
  await page.waitForTimeout(300);
  await openTab(page, 'Hoje');
  assert.match(await page.locator('.today-card h3').innerText(), /Pernas A/, 'no modo sequência a pendência mais antiga vem primeiro');
  assert.match(await page.locator('.today-card').innerText(), /Pendente desde/);
  assert.equal(await page.locator('.today-card .status-pill').innerText(), 'Planejado');

  const afterModeSwitch = await readStoredDocument(page);
  assert.deepEqual(
    afterModeSwitch.sessions.map(session => `${session.workoutId}:${session.status}`),
    thursday.sessions.map(session => `${session.workoutId}:${session.status}`),
    'trocar o modo não pode alterar nenhum status'
  );

  await openTab(page, 'Pernas A');
  assert.equal(await statusPill(page).innerText(), 'Planejado');
  const squat = page.locator('article.section-card').filter({hasText: 'Agachamento'}).first();
  const alternateSquat = squat.locator('button[data-action="variation-pick"]:not(.on)').first();
  const squatVariation = await alternateSquat.getAttribute('data-variation-id');
  await alternateSquat.click();
  const legPress = page.locator('article.section-card').filter({hasText: 'Leg press 45°'}).first();
  await abrirDetalhes(legPress);
  await legPress.locator('input[data-field="machineId"]').fill('leg press da janela');
  await legPress.locator('input[data-field="machineId"]').blur();
  const calf = page.locator('article.section-card').filter({hasText: 'Panturrilha em pé ou no leg press'}).first();
  await abrirDetalhes(calf);
  await calf.locator('input[data-action="high-rep-toggle"]').check();
  await page.getByRole('button', {name: 'Iniciar treino', exact: true}).click();
  await waitStatus(page, 'Iniciado');
  await page.clock.setFixedTime(new Date(2026, 7, 13, 8, 30, 0));
  await page.getByRole('button', {name: 'Pausar', exact: true}).click();
  await waitStatus(page, 'Pausado');
  await page.clock.setFixedTime(new Date(2026, 7, 13, 9, 0, 0));
  await page.getByRole('button', {name: 'Remarcar', exact: true}).click();
  await page.locator('#reschedule-date').fill('2026-08-14');
  await page.locator('#app-modal').getByRole('button', {name: 'Confirmar remarcação', exact: true}).click();
  await page.waitForTimeout(500);

  const rescheduled = await readStoredDocument(page);
  assert.equal(rescheduled.sessions.length, 7, 'a remarcação precisa preservar a sessão original e criar outra');
  const original = rescheduled.sessions.find(session => session.workoutId === 'legs_a' && session.plannedDate === '2026-08-12');
  const replacement = rescheduled.sessions.find(session => session.workoutId === 'legs_a' && session.plannedDate === '2026-08-14');
  assert.equal(original.status, 'rescheduled');
  assert.equal(original.durationSeconds, 1800, 'o intervalo pausado não pode contar como treino');
  assert.equal(original.pausedSeconds, 1800);
  assert.equal(original.pausedAt, '', 'uma sessão remarcada não pode permanecer tecnicamente pausada');
  assert.equal(replacement.status, 'planned');
  assert.equal(replacement.rescheduledFrom, '2026-08-12');
  assert.equal(replacement.exercises.find(log => log.exerciseId === 'squat').variationId, squatVariation);
  assert.equal(replacement.exercises.find(log => log.exerciseId === 'leg_press_45').machineId, 'leg press da janela');
  assert.equal(replacement.exercises.find(log => log.exerciseId === 'calf_standing_or_leg_press').highRepPreference, true);
  assert.equal(replacement.exercises.find(log => log.exerciseId === 'calf_standing_or_leg_press').prescriptionSnapshot.label, '12–20');

  await openTab(page, 'Hoje');
  assert.match(await page.locator('.today-card h3').innerText(), /Empurrar B/, 'com quarta remarcada a pendência mais antiga passa a ser quinta');

  assert.deepEqual(errors, []);
});

test('status escolhido só conta depois da confirmação explícita da série', {timeout: 120000}, async t => {
  const {page, errors} = await openApp(t);

  await openTab(page, 'Empurrar A');
  await page.getByRole('button', {name: 'Iniciar treino', exact: true}).click();
  await waitStatus(page, 'Iniciado');

  let stored = await readStoredDocument(page);
  const sessionId = stored.sessions.find(session => session.workoutId === 'push_a').id;
  let row = page.locator('.set-row:not(.is-warmup)').first();
  await row.locator('input').nth(1).fill('12');
  await openSetMore(row);
  const beforeStatusRevision = stored.revision;
  await row.locator('select').nth(1).selectOption('completed');
  stored = await waitForStoredRevision(page, beforeStatusRevision);

  let session = stored.sessions.find(item => item.id === sessionId);
  let exercise = session.exercises.find(item => item.exerciseId === 'chest_press_machine');
  let set = exercise.sets.find(item => item.type === 'work');
  assert.equal(set.status, 'completed', 'a escolha pode ser preservada como rascunho');
  assert.equal(set.completedAt, '', 'sem o botão, a série não pode ganhar confirmação temporal');
  assert.equal(exercise.completed, false);

  // Força uma nova renderização para conferir o progresso calculado do estado
  // persistido, e não apenas as classes antigas da linha no DOM.
  await openTab(page, 'Hoje');
  await openTab(page, 'Empurrar A');
  row = page.locator('.set-row:not(.is-warmup)').first();
  assert.doesNotMatch(await row.getAttribute('class'), /is-complete/);
  assert.match(await page.locator('#panel-push_a .progtxt').first().innerText(), /^0 de 20 itens · 0%$/);

  await page.getByRole('button', {name: 'Finalizar treino', exact: true}).click();
  await page.locator('#app-modal').waitFor({state: 'visible'});
  assert.match(await page.locator('#app-modal').innerText(), /incompleto|sem confirmação/i);
  await page.locator('#app-modal').getByRole('button', {name: 'Voltar ao treino', exact: true}).click();
  await page.locator('#app-modal').waitFor({state: 'hidden'});
  assert.equal(await statusPill(page).innerText(), 'Iniciado');

  const beforeConfirmationRevision = stored.revision;
  await row.getByRole('button', {name: /^Concluir série \d+$/}).click();
  stored = await waitForStoredRevision(page, beforeConfirmationRevision);
  session = stored.sessions.find(item => item.id === sessionId);
  exercise = session.exercises.find(item => item.exerciseId === 'chest_press_machine');
  set = exercise.sets.find(item => item.type === 'work');
  assert.match(set.completedAt, /^2026-08-10T/);
  assert.match(await page.locator('.set-row:not(.is-warmup)').first().getAttribute('class'), /is-complete/);
  assert.match(await page.locator('#panel-push_a .progtxt').first().innerText(), /^1 de 20 itens · 5%$/);

  assert.deepEqual(errors, []);
});

test('instalação e reinício na sexta não inventam pendências retroativas', {timeout: 120000}, async t => {
  const friday = new Date(2026, 7, 14, 8, 0, 0);
  assert.equal(friday.getDay(), 5, 'a data escolhida precisa ser uma sexta-feira');
  const {page, errors} = await openApp(t, {fixedTime: friday});

  let stored = await readStoredDocument(page);
  assert.deepEqual(
    stored.sessions.map(session => `${session.workoutId}@${session.plannedDate}`),
    ['pull_b@2026-08-14', 'legs_b@2026-08-15'],
    'o primeiro uso na sexta só pode planejar sexta e sábado'
  );
  assert.equal(stored.sessions.some(session => session.plannedDate < '2026-08-14'), false);
  await openTab(page, 'Hoje');
  assert.match(await page.locator('.today-card h3').innerText(), /Puxar B/);

  const beforeResetRevision = stored.revision;
  await openTab(page, 'Ciclos');
  await page.getByRole('button', {name: 'Zerar e iniciar novo ciclo', exact: true}).click();
  await page.locator('#app-modal').getByRole('button', {name: 'Arquivar e começar na semana 1', exact: true}).click();
  await page.locator('#live-region').filter({hasText: 'Periodização zerada'}).waitFor({state: 'attached', timeout: 15000});
  stored = await waitForStoredRevision(page, beforeResetRevision);

  assert.equal(stored.archives.length, 1);
  assert.deepEqual(
    stored.archives[0].sessions.map(session => `${session.workoutId}@${session.plannedDate}`),
    ['pull_b@2026-08-14', 'legs_b@2026-08-15'],
    'o arquivo deve refletir somente o que realmente existia antes do reinício'
  );
  assert.deepEqual(
    stored.sessions.map(session => `${session.workoutId}@${session.plannedDate}`),
    ['pull_b@2026-08-14', 'legs_b@2026-08-15'],
    'reiniciar na sexta também só pode criar sexta e sábado'
  );
  assert.equal(stored.sessions.some(session => session.plannedDate < '2026-08-14'), false);

  await openTab(page, 'Ajustes');
  await page.locator('select[data-action="setting-mode"]').selectOption('sequence');
  await openTab(page, 'Hoje');
  assert.equal(
    await page.getByRole('button', {name: 'Iniciar treino', exact: true}).getAttribute('data-session-id'),
    stored.sessions.find(session => session.workoutId === 'pull_b').id,
    'o modo sequência deve usar apenas a agenda ativa, nunca uma pendência do arquivo'
  );

  assert.deepEqual(errors, []);
});

test('Hoje em modo sequência abre a sessão antiga exata quando há outra ficha igual na semana nova', {timeout: 120000}, async t => {
  const {page, errors} = await openApp(t, {fixedTime: new Date(2026, 7, 10, 8, 0, 0)});
  const firstWeek = await readStoredDocument(page);
  const overdue = firstWeek.sessions.find(session => session.workoutId === 'push_a' && session.plannedDate === '2026-08-10');
  assert.ok(overdue);

  await page.clock.setFixedTime(new Date(2026, 7, 17, 8, 0, 0));
  await reloadApp(page);
  const secondWeek = await readStoredDocument(page);
  const newer = secondWeek.sessions.find(session => session.workoutId === 'push_a' && session.plannedDate === '2026-08-17');
  assert.ok(newer, 'a segunda semana precisa ter sua própria sessão de Empurrar A');
  assert.notEqual(newer.id, overdue.id);
  assert.equal(secondWeek.sessions.length, 12);

  await openTab(page, 'Ajustes');
  const beforeModeRevision = secondWeek.revision;
  await page.locator('select[data-action="setting-mode"]').selectOption('sequence');
  await waitForStoredRevision(page, beforeModeRevision);
  await openTab(page, 'Hoje');

  const todayCard = page.locator('.today-card');
  assert.match(await todayCard.locator('h3').innerText(), /Empurrar A/);
  assert.match(await todayCard.innerText(), /Pendente desde 10\/08\/2026/);
  const openButton = todayCard.locator('button[data-action="open-workout"]');
  assert.equal(await openButton.getAttribute('data-session-id'), overdue.id, 'o acionador deve carregar o ID da pendência mais antiga');
  assert.notEqual(await openButton.getAttribute('data-session-id'), newer.id);

  await openButton.click();
  assert.equal(await page.locator('#tab-push_a').getAttribute('aria-selected'), 'true');
  assert.match(await page.locator('#panel-push_a > article.card').first().locator('h3').innerText(), /10 de agosto de 2026/i);
  assert.equal(await page.getByRole('button', {name: 'Iniciar treino', exact: true}).getAttribute('data-session-id'), overdue.id);

  const untouched = await readStoredDocument(page);
  assert.equal(untouched.sessions.find(session => session.id === newer.id).status, 'planned', 'abrir a pendência antiga não pode tocar na sessão nova');
  assert.deepEqual(errors, []);
});

test('mudança manual de semana não reescreve pendências passadas', {timeout: 120000}, async t => {
  const {page, errors} = await openApp(t, {fixedTime: new Date(2026, 7, 10, 8, 0, 0)});
  await page.clock.setFixedTime(new Date(2026, 7, 13, 8, 0, 0));
  await reloadApp(page);
  const before = await readStoredDocument(page);
  assert.equal(before.sessions.length, 6);
  assert.equal(before.sessions.every(session => session.week === 1), true);

  await page.locator('button[data-action="cycle-week-set"][data-week="2"]').click();
  await page.locator('#live-region').filter({hasText: 'Semana alterada para 2'}).waitFor({state: 'attached', timeout: 15000});
  const changed = await readStoredDocument(page);
  assert.equal(changed.cycle.currentWeek, 2);

  const past = changed.sessions.filter(session => session.plannedDate < '2026-08-13');
  const currentAndFuture = changed.sessions.filter(session => session.plannedDate >= '2026-08-13');
  assert.deepEqual(past.map(session => session.plannedDate), ['2026-08-10', '2026-08-11', '2026-08-12']);
  assert.equal(past.every(session => session.status === 'planned' && session.week === 1), true, 'segunda a quarta precisam preservar a prescrição original');
  assert.deepEqual(currentAndFuture.map(session => session.plannedDate), ['2026-08-13', '2026-08-14', '2026-08-15']);
  assert.equal(currentAndFuture.every(session => session.status === 'planned' && session.week === 2), true, 'somente hoje e o futuro vazio acompanham a semana nova');

  assert.deepEqual(errors, []);
});

test('reabrir sessão não inclui o intervalo em que ela permaneceu fechada', {timeout: 120000}, async t => {
  const {page, errors} = await openApp(t, {fixedTime: new Date(2026, 7, 10, 8, 0, 0)});
  await openTab(page, 'Empurrar A');
  await page.getByRole('button', {name: 'Iniciar treino', exact: true}).click();
  await waitStatus(page, 'Iniciado');

  await page.clock.setFixedTime(new Date(2026, 7, 10, 9, 0, 0));
  let before = await readStoredDocument(page);
  await page.getByRole('button', {name: 'Encerrar como parcial', exact: true}).click();
  await page.locator('#app-modal').getByRole('button', {name: 'Encerrar como parcial', exact: true}).click();
  await page.waitForTimeout(500);
  await fecharResumo(page);
  let stored = await waitForStoredRevision(page, before.revision);
  const sessionId = stored.sessions.find(session => session.workoutId === 'push_a').id;
  assert.equal(stored.sessions.find(session => session.id === sessionId).durationSeconds, 3600);

  // O app fica fechado por mais de um dia. Ao reabrir, o registro deve voltar
  // pausado e ancorado somente na duração já contabilizada.
  await page.clock.setFixedTime(new Date(2026, 7, 11, 10, 0, 0));
  await reloadApp(page);
  await openTab(page, 'Empurrar A');
  before = await readStoredDocument(page);
  await page.getByRole('button', {name: 'Reabrir sessão', exact: true}).click();
  stored = await waitForStoredRevision(page, before.revision);
  let session = stored.sessions.find(item => item.id === sessionId);
  assert.equal(session.status, 'paused');
  assert.equal(session.durationSeconds, 3600);
  assert.equal(session.pausedAt, new Date(2026, 7, 11, 10, 0, 0).toISOString());
  assert.equal(session.startedAt,new Date(2026,7,10,8).toISOString(),'reabrir preserva o horário real');
  assert.equal(Date.parse(session.pausedAt) - Date.parse(session.startedAt) - session.pausedSeconds*1000, 3600 * 1000, 'a sessão reaberta deve representar apenas a hora já acumulada');

  before = stored;
  await page.getByRole('button', {name: 'Encerrar como parcial', exact: true}).click();
  await page.locator('#app-modal').getByRole('button', {name: 'Encerrar como parcial', exact: true}).click();
  await page.waitForTimeout(500);
  await fecharResumo(page);
  stored = await waitForStoredRevision(page, before.revision);
  session = stored.sessions.find(item => item.id === sessionId);
  assert.equal(session.durationSeconds, 3600, 'finalizar sem retomar deve manter exatamente a duração anterior');

  before = stored;
  await page.getByRole('button', {name: 'Reabrir sessão', exact: true}).click();
  stored = await waitForStoredRevision(page, before.revision);
  before = stored;
  await page.getByRole('button', {name: 'Retomar', exact: true}).click();
  await waitForStoredRevision(page, before.revision);
  await page.clock.setFixedTime(new Date(2026, 7, 11, 10, 30, 0));
  before = await readStoredDocument(page);
  await page.getByRole('button', {name: 'Encerrar como parcial', exact: true}).click();
  await page.locator('#app-modal').getByRole('button', {name: 'Encerrar como parcial', exact: true}).click();
  await page.waitForTimeout(500);
  await fecharResumo(page);
  stored = await waitForStoredRevision(page, before.revision);
  session = stored.sessions.find(item => item.id === sessionId);
  assert.equal(session.durationSeconds, 5400, 'apenas os 30 minutos retomados devem ser somados');

  await reloadApp(page);
  assert.equal((await readStoredDocument(page)).sessions.find(item => item.id === sessionId).durationSeconds, 5400);
  assert.deepEqual(errors, []);
});

// Regressão: em 2026-08-08 as abas Pernas A e Pernas B lançavam TypeError em
// renderVideoStatus e o app permanecia silenciosamente no painel anterior.
test('todas as treze abas montam o próprio painel sem erro de página', {timeout: 90000}, async t => {
  const {page, errors} = await openApp(t);
  const tabs = [
    ['Hoje', 'panel-today'], ['Empurrar A', 'panel-push_a'], ['Puxar A', 'panel-pull_a'],
    ['Pernas A', 'panel-legs_a'], ['Empurrar B', 'panel-push_b'], ['Puxar B', 'panel-pull_b'],
    ['Pernas B', 'panel-legs_b'], ['Caminhada', 'panel-cardio'], ['Rotina em casa', 'panel-home'],
    ['Evolução', 'panel-evolution'], ['Medidas', 'panel-measurements'], ['Ciclos', 'panel-cycles'],
    ['Ajustes', 'panel-settings']
  ];
  for (const [label, panelId] of tabs) {
    await openTab(page, label);
    await page.waitForTimeout(80);
    assert.equal(
      await page.evaluate(() => document.querySelector('#panels [role="tabpanel"]')?.id),
      panelId,
      `a aba ${label} não montou o próprio painel`
    );
    assert.equal(await page.locator(`#${panelId} .warning-box`).filter({hasText: 'não pôde ser montada'}).count(), 0);
  }
  // Os dois dias de pernas precisam expor a mobilidade completa e as séries.
  for (const label of ['Pernas A', 'Pernas B']) {
    await openTab(page, label);
    assert.equal(await page.getByRole('button', {name: 'Marcar mobilidade concluída', exact: true}).count(), 4, `${label} deve trazer as quatro mobilidades`);
    assert.equal(await page.locator('.set-row:not(.is-warmup)').count(), 15, `${label} deve trazer 15 séries de trabalho`);
  }
  assert.deepEqual(errors, []);
});

test('descanso padrão, personalizado, início manual e automático, +30 s e desfazer', {timeout: 120000}, async t => {
  const {page, errors} = await openApp(t);
  await openTab(page, 'Empurrar A');
  await page.getByRole('button', {name: 'Iniciar treino', exact: true}).click();
  await waitStatus(page, 'Iniciado');

  const exercise = page.locator('article.section-card').filter({hasText: '1. Supino reto'}).first();
  const firstWork = exercise.locator('.set-row').nth(3);
  assert.equal(await firstWork.locator('select').nth(2).inputValue(), '120', 'o descanso padrão do supino é 120 s');

  // Digitar e sair do campo nunca pode iniciar o cronômetro.
  await firstWork.locator('input').nth(1).fill('12');
  await page.keyboard.press('Tab');
  await page.waitForTimeout(250);
  assert.equal(await page.locator('#timer-bar').isHidden(), true, 'o cronômetro não pode iniciar por blur de campo');

  // Descanso personalizado de 45 s, no bloco "Mais".
  await openSetMore(firstWork);
  await firstWork.locator('select').nth(2).selectOption('custom');
  await firstWork.locator('input').nth(2).fill('45');
  await page.keyboard.press('Tab');
  await page.waitForTimeout(300);
  assert.equal(await page.locator('#timer-bar').isHidden(), true);

  await firstWork.getByRole('button', {name: /^Concluir série \d+$/}).click();
  await page.waitForTimeout(300);
  assert.equal(await page.locator('#timer-bar').isHidden(), true, 'sem início automático o cronômetro fica parado');

  await openSetMore(firstWork);
  await firstWork.getByRole('button', {name: 'Iniciar descanso desta série', exact: true}).click();
  assert.equal(await page.locator('#timer-bar').isVisible(), true);
  assert.match(await page.locator('#timer-number').innerText(), /^0:4[0-5]$/, 'o cronômetro deve respeitar os 45 s personalizados');
  await page.locator('#timer-bar').getByRole('button', {name: '+30 s', exact: true}).click();
  assert.match(await page.locator('#timer-number').innerText(), /^1:1[0-5]$/);
  await page.locator('#timer-bar').getByRole('button', {name: 'Parar', exact: true}).click();
  assert.equal(await page.locator('#timer-bar').isHidden(), true);

  await reloadApp(page);
  await openTab(page, 'Empurrar A');
  const persisted = page.locator('article.section-card').filter({hasText: '1. Supino reto'}).first().locator('.set-row').nth(3);
  await openSetMore(persisted);
  assert.equal(await persisted.locator('select').nth(2).inputValue(), 'custom', 'o descanso personalizado deve sobreviver ao reload');
  assert.equal(await persisted.locator('input').nth(2).inputValue(), '45');

  await openTab(page, 'Ajustes');
  await page.locator('input[data-action="setting-toggle"][data-setting="autoStartRest"]').check();
  await page.waitForTimeout(300);
  await openTab(page, 'Empurrar A');
  const secondWork = page.locator('article.section-card').filter({hasText: '1. Supino reto'}).first().locator('.set-row').nth(4);
  await secondWork.locator('input').nth(1).fill('12');
  await secondWork.getByRole('button', {name: /^Concluir série \d+$/}).click();
  await page.locator('#timer-bar').waitFor({state: 'visible', timeout: 5000});
  assert.match(await page.locator('#timer-number').innerText(), /^[12]:\d{2}$/);

  await page.locator('#timer-bar').getByRole('button', {name: 'Desfazer série', exact: true}).click();
  await page.waitForTimeout(400);
  assert.equal(await page.locator('#timer-bar').isHidden(), true);
  const undone = page.locator('article.section-card').filter({hasText: '1. Supino reto'}).first().locator('.set-row').nth(4);
  assert.doesNotMatch(await undone.getAttribute('class'), /is-complete/);
  await openSetMore(undone);
  assert.equal(await undone.locator('select').nth(1).inputValue(), '');

  const stored = await readStoredDocument(page);
  const chest = stored.sessions.find(session => session.workoutId === 'push_a').exercises.find(item => item.exerciseId === 'chest_press_machine');
  const work = chest.sets.filter(set => set.type === 'work');
  assert.equal(work[0].nextRestSeconds, 45);
  assert.equal(work[0].status, 'completed');
  assert.equal(work[1].status, '', 'desfazer precisa devolver a série ao estado anterior');

  assert.deepEqual(errors, []);
});

test('caminhada e vacuum salvam todos os campos e sobrevivem ao reload', {timeout: 120000}, async t => {
  const {page, errors} = await openApp(t);

  await openTab(page, 'Caminhada');
  await page.locator('input[name="date"]').fill('2026-08-12');
  await page.locator('input[name="startTime"]').fill('19:40');
  await page.locator('input[name="durationMinutes"]').fill('35');
  await page.locator('input[name="distanceKm"]').fill('3,2');
  await page.locator('input[name="pace"]').fill('10:56 min/km');
  await page.locator('input[name="effort"]').fill('4');
  await page.locator('select[name="status"]').selectOption('shorter');
  await page.locator('select[name="relatedSessionId"]').selectOption({index: 1});
  await page.locator('input[name="discomfort"]').fill('Panturrilha direita levemente tensa');
  await page.locator('textarea[name="note"]').fill('Caminhada leve várias horas depois do treino.');
  for (const name of ['fatigue', 'rightCalfPain', 'gaitChange', 'kneePain', 'anklePain', 'performanceDrop']) {
    await page.locator(`input[name="${name}"]`).check();
  }
  await page.getByRole('button', {name: 'Salvar caminhada', exact: true}).click();
  await page.waitForTimeout(400);

  // Segundo registro num domingo, sem meta obrigatória.
  await page.locator('input[name="date"]').fill('2026-08-16');
  await page.locator('input[name="durationMinutes"]').fill('20');
  await page.locator('select[name="status"]').selectOption('not_pain');
  await page.locator('input[name="discomfort"]').fill('Dor no joelho');
  await page.getByRole('button', {name: 'Salvar caminhada', exact: true}).click();
  await page.waitForTimeout(400);

  await openTab(page, 'Rotina em casa');
  await page.locator('input[name="date"]').fill('2026-08-12');
  await page.locator('input[name="time"]').fill('07:15');
  await page.locator('select[name="position"]').selectOption('all_fours');
  await page.locator('input[name="durationSeconds"]').fill('20');
  await page.locator('input[name="repetitions"]').fill('4');
  await page.locator('input[name="ease"]').fill('6');
  await page.locator('textarea[name="note"]').fill('Estômago vazio, sem desconforto.');
  await page.getByRole('button', {name: 'Salvar rotina', exact: true}).click();
  await page.waitForTimeout(400);

  await reloadApp(page);
  const stored = await readStoredDocument(page);
  assert.equal(stored.cardio.length, 2);
  const walk = stored.cardio[0];
  assert.equal(walk.date, '2026-08-12');
  assert.equal(walk.startTime, '19:40');
  assert.equal(walk.durationMinutes, 35);
  assert.equal(walk.distanceKm, '3.2');
  assert.equal(walk.pace, '10:56 min/km');
  assert.equal(walk.effort, 4);
  assert.equal(walk.status, 'shorter');
  assert.equal(walk.discomfort, 'Panturrilha direita levemente tensa');
  assert.equal(walk.note, 'Caminhada leve várias horas depois do treino.');
  assert.ok(walk.relatedSessionId, 'o treino relacionado precisa ser gravado');
  assert.deepEqual(walk.legDayFlags, {
    fatigue: true, rightCalfPain: true, gaitChange: true, kneePain: true, anklePain: true, performanceDrop: true
  });
  assert.equal(stored.cardio[1].status, 'not_pain');
  assert.equal(stored.cardio[1].discomfort, 'Dor no joelho');
  assert.equal(stored.sessions.find(session => session.id === walk.relatedSessionId).cardioId, walk.id);

  assert.equal(stored.homeRoutines.length, 1);
  const vacuum = stored.homeRoutines[0];
  assert.equal(vacuum.date, '2026-08-12');
  assert.equal(vacuum.time, '07:15');
  assert.equal(vacuum.position, 'all_fours');
  assert.equal(vacuum.durationSeconds, 20);
  assert.equal(vacuum.repetitions, 4);
  assert.equal(vacuum.ease, 6);
  assert.equal(vacuum.note, 'Estômago vazio, sem desconforto.');

  await openTab(page, 'Caminhada');
  assert.match(await page.locator('#panel-cardio .timeline').innerText(), /3\.2 km/);
  await openTab(page, 'Rotina em casa');
  assert.match(await page.locator('#panel-home .timeline').innerText(), /4 repetições de 20s/);

  // O vacuum nunca entra no volume nem nos gráficos de musculação.
  await openTab(page, 'Evolução');
  assert.match(await page.locator('#fordo').innerText(), /Caminhada: 35 min · Vacuum: 1 dia/);
  assert.doesNotMatch(await page.locator('#panel-evolution > :not(#fordo)').allTextContents().then(parts=>parts.join(' ')), /[Vv]acuum/);

  assert.deepEqual(errors, []);
});

test('semana, deload, arquivamento e snapshot preservam o ciclo anterior', {timeout: 150000}, async t => {
  const {page, errors} = await openApp(t);

  // Uma sessão com dado registrado não pode ser reescrita pela troca de semana.
  await openTab(page, 'Empurrar A');
  await page.getByRole('button', {name: 'Iniciar treino', exact: true}).click();
  await waitStatus(page, 'Iniciado');
  const marker = page.locator('article.section-card').filter({hasText: '1. Supino reto'}).first().locator('.set-row').nth(3);
  await marker.locator('input').nth(0).fill('60');
  await marker.locator('input').nth(1).fill('12');
  await marker.getByRole('button', {name: /^Concluir série \d+$/}).click();
  await page.waitForTimeout(300);

  await page.locator('button[data-action="cycle-week-set"][data-week="2"]').click();
  await page.waitForTimeout(500);
  let stored = await readStoredDocument(page);
  assert.equal(stored.cycle.currentWeek, 2);
  assert.equal(stored.sessions.find(session => session.workoutId === 'push_a').week, 1, 'sessão iniciada mantém a prescrição do dia');
  assert.equal(stored.sessions.find(session => session.workoutId === 'pull_a').week, 2, 'sessão vazia acompanha a semana nova');

  await page.locator('button[data-action="cycle-week-set"][data-week="8"]').click();
  await page.waitForTimeout(500);
  await openTab(page, 'Puxar A');
  // Deload: seis exercícios com no máximo 2 séries, e a remada unilateral
  // materializada nos dois lados (2 + 2 + 2×2 + 2 + 2 + 2 = 14 linhas).
  assert.equal(await page.locator('.set-row:not(.is-warmup)').count(), 12, 'no deload cada exercício cai para no máximo 2 séries e o unilateral mostra um lado');
  assert.equal(await page.locator('#week-summary .wcell').last().locator('.val').innerText(),'12');
  assert.match(await page.locator('.session-card').innerText(),/12 séries de trabalho/);
  await openTab(page,'Pernas B');
  assert.match(await page.locator('#week-summary').innerText(),/6–8/);
  assert.match(await page.locator('.session-card').innerText(),/9 séries de trabalho/);
  await openTab(page,'Empurrar A');
  assert.match(await page.locator('#week-summary').innerText(),/12–15/);
  await openTab(page,'Puxar A');
  assert.ok(await page.locator('.badge.is-deload').count() > 0, 'o deload precisa estar sinalizado');

  await page.locator('button[data-action="cycle-week-set"][data-week="1"]').click();
  await page.waitForTimeout(500);
  await openTab(page, 'Ciclos');

  const beforeReset = await readStoredDocument(page);
  const beforeSessions = beforeReset.sessions.length;
  await page.getByRole('button', {name: 'Zerar e iniciar novo ciclo', exact: true}).click();
  await page.locator('#app-modal').getByRole('button', {name: 'Arquivar e começar na semana 1', exact: true}).click();
  await page.waitForTimeout(700);

  const afterReset = await readStoredDocument(page);
  assert.equal(afterReset.archives.length, 1, 'o ciclo anterior precisa ser arquivado');
  assert.equal(afterReset.archives[0].sessions.length, beforeSessions, 'o arquivo precisa conter todas as sessões anteriores');
  assert.equal(
    afterReset.archives[0].sessions.find(session => session.workoutId === 'push_a').exercises
      .find(item => item.exerciseId === 'chest_press_machine').sets.filter(set => set.status === 'completed').length,
    1,
    'a série registrada precisa continuar no ciclo arquivado'
  );
  assert.equal(afterReset.cycle.currentWeek, 1);
  assert.equal(afterReset.sessions.length, 6, 'o ciclo novo recomeça com a semana completa');
  assert.equal(afterReset.sessions.every(session => session.status === 'planned'), true);

  await openTab(page, 'Ciclos');
  assert.match(await page.locator('#panel-cycles').innerText(), /Ciclos novos arquivados/i);
  await page.getByRole('button', {name: 'Desfazer última ação por snapshot', exact: true}).click();
  await page.locator('#app-modal').getByRole('button', {name: 'Restaurar snapshot', exact: true}).click();
  await page.waitForFunction(() => document.getElementById('save-state')?.textContent.includes('Snapshot restaurado'), null, {timeout: 15000});

  const restored = await readStoredDocument(page);
  assert.equal(restored.archives.length, 0, 'desfazer precisa remover o arquivamento');
  assert.equal(restored.sessions.length, beforeSessions);
  assert.equal(
    restored.sessions.find(session => session.workoutId === 'push_a').exercises
      .find(item => item.exerciseId === 'chest_press_machine').sets.filter(set => set.status === 'completed').length,
    1,
    'o registro anterior precisa voltar intacto'
  );

  await reloadApp(page);
  const afterReload = await readStoredDocument(page);
  assert.equal(afterReload.archives.length, 0);
  assert.equal(afterReload.sessions.find(session => session.workoutId === 'push_a').status, 'started');

  assert.deepEqual(errors, []);
});

const os = require('node:os');

const CSV_HEADERS = Object.freeze([
  'tipo_registro', 'sessao_id', 'data', 'horario', 'treino', 'semana', 'status_sessao', 'exercicio', 'variacao',
  'maquina', 'lado', 'serie', 'tipo_serie', 'carga_kg', 'repeticoes', 'rir', 'status_serie', 'descanso_segundos',
  'dor', 'feedback', 'cardio_minutos', 'cardio_distancia_km', 'cardio_esforco', 'medida', 'valor_medida', 'unidade', 'observacao'
]);

function scratchDir(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'treino-hard-test-'));
  t.after(() => fs.rmSync(directory, {recursive: true, force: true}));
  return directory;
}

async function downloadToDisk(page, directory, trigger) {
  const [download] = await Promise.all([page.waitForEvent('download', {timeout: 20000}), trigger()]);
  const target = path.join(directory, download.suggestedFilename());
  await download.saveAs(target);
  return {target, filename: download.suggestedFilename(), text: fs.readFileSync(target, 'utf8')};
}

function parseCsvRow(line) {
  const cells = [];
  let current = '';
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (quoted) {
      if (character === '"' && line[index + 1] === '"') { current += '"'; index += 1; }
      else if (character === '"') quoted = false;
      else current += character;
    } else if (character === '"') quoted = true;
    else if (character === ',') { cells.push(current); current = ''; }
    else current += character;
  }
  cells.push(current);
  return cells;
}

test('sessão arquivada continua em Ciclos, Evolução e no CSV', {timeout: 150000}, async t => {
  const {page, errors} = await openApp(t);
  const directory = scratchDir(t);

  await openTab(page, 'Empurrar A');
  await page.getByRole('button', {name: 'Iniciar treino', exact: true}).click();
  await waitStatus(page, 'Iniciado');
  const chestCard = () => page.locator('article.section-card').filter({hasText: '1. Supino reto'}).first();
  await abrirDetalhes(chestCard());
  await chestCard().locator('input[data-field="machineId"]').fill('supino convergente histórico');
  await chestCard().locator('input[data-field="machineId"]').blur();
  await chestCard().locator('details.feedback summary').click();
  await chestCard().getByRole('button', {name: /Desconfortável/}).click();
  const row = chestCard().locator('.set-row').nth(3);
  await row.locator('input').nth(0).fill('62');
  await row.locator('input').nth(1).fill('12');
  let before = await readStoredDocument(page);
  await row.getByRole('button', {name: /^Concluir série \d+$/}).click();
  await waitForStoredRevision(page, before.revision);

  before = await readStoredDocument(page);
  await page.getByRole('button', {name: 'Encerrar como parcial', exact: true}).click();
  await page.locator('#app-modal').getByRole('button', {name: 'Encerrar como parcial', exact: true}).click();
  await page.waitForTimeout(500);
  await fecharResumo(page);
  let stored = await waitForStoredRevision(page, before.revision);
  const archivedSessionId = stored.sessions.find(session => session.workoutId === 'push_a').id;
  assert.equal(stored.sessions.find(session => session.id === archivedSessionId).status, 'partial');

  await openTab(page, 'Ciclos');
  before = stored;
  await page.getByRole('button', {name: 'Zerar e iniciar novo ciclo', exact: true}).click();
  await page.locator('#app-modal').getByRole('button', {name: 'Arquivar e começar na semana 1', exact: true}).click();
  // O comando aguarda autosave e snapshot antes de arquivar. Uma revisão
  // intermediária não prova conclusão; o modal só fecha após persistir o reset.
  await page.locator('#app-modal').waitFor({state: 'hidden'});
  stored = await waitForStoredRevision(page, before.revision);
  assert.equal(stored.archives.length, 1);
  assert.ok(stored.archives[0].sessions.some(session => session.id === archivedSessionId));
  assert.equal(stored.sessions.some(session => session.id === archivedSessionId), false, 'a sessão antiga sai apenas da agenda ativa');

  await openTab(page, 'Empurrar A');
  await abrirDetalhes(chestCard());
  assert.equal(await chestCard().locator('input[data-field="machineId"]').inputValue(), 'supino convergente histórico', 'a máquina precisa atravessar o limite entre ciclos');
  assert.match(await chestCard().locator('.prevref').innerText(), /62×12/, 'a execução arquivada precisa continuar como referência');
  await openTab(page, 'Hoje');
  assert.match(await page.locator('.today-card').innerText(), /última sessão você registrou desconforto.*Supino reto/i, 'o lembrete de desconforto precisa consultar o ciclo arquivado');

  await openTab(page, 'Ciclos');
  const archivedDetails = page.locator('#panel-cycles details.timeline-item').first();
  await archivedDetails.locator('summary').click();
  const archivedRow = archivedDetails.locator('.split-row').filter({hasText: 'Empurrar A'}).first();
  assert.match(await archivedRow.innerText(), /10\/08\/2026/);
  assert.match(await archivedRow.innerText(), /Parcial/);

  await openTab(page, 'Evolução');
  const comparisonSelect = page.locator('select[data-action="evolution-key"]');
  const archivedOption = comparisonSelect.locator('option').filter({hasText: 'Supino reto'}).first();
  assert.equal(await archivedOption.count(), 1, 'o exercício arquivado precisa continuar disponível no filtro');
  const archivedKey = await archivedOption.getAttribute('value');
  await comparisonSelect.selectOption(archivedKey);
  await page.waitForTimeout(150);
  const comparisonRows = page.locator('#panel-evolution section.card').filter({hasText: 'Sessões desta comparação'}).first();
  assert.match(await comparisonRows.innerText(), /10\/08\/2026/);
  assert.match(await comparisonRows.innerText(), /melhor série 62 kg × 12/);
  assert.equal(await page.locator('#panel-evolution .chart-svg circle.chart-point').count(), 1, 'o ponto arquivado precisa alimentar o gráfico');

  await openTab(page, 'Ajustes');
  const csv = await downloadToDisk(page, directory, () => page.getByRole('button', {name: 'Exportar CSV', exact: true}).click());
  const csvRows = csv.text.replace(/^﻿/, '').split('\r\n').filter(Boolean).slice(1).map(parseCsvRow);
  const archivedSet = csvRows.find(cells => cells[1] === archivedSessionId && cells[7] === 'Supino reto' && cells[12] === 'work' && cells[13] === '62');
  assert.ok(archivedSet, 'o CSV precisa conter a série da sessão arquivada');
  assert.equal(archivedSet[14], '12');
  assert.equal(archivedSet[16], 'completed');

  assert.deepEqual(errors, []);
});

// Cria um estado com dados de todos os módulos para os testes de exportação.
async function seedSampleData(page) {
  await openTab(page, 'Empurrar A');
  await page.getByRole('button', {name: 'Iniciar treino', exact: true}).click();
  await waitStatus(page, 'Iniciado');
  const workSet = page.locator('article.section-card').filter({hasText: '1. Supino reto'}).first().locator('.set-row').nth(3);
  await workSet.locator('input').nth(0).fill('57,5');
  await workSet.locator('input').nth(1).fill('13');
  await workSet.locator('select').nth(0).selectOption('2');
  await openSetMore(workSet);
  await workSet.locator('input').nth(3).fill('=SOMA(1;2) sentou bem');
  await workSet.getByRole('button', {name: /^Concluir série \d+$/}).click();
  await page.waitForTimeout(300);

  await openTab(page, 'Caminhada');
  await page.locator('input[name="date"]').fill('2026-08-12');
  await page.locator('input[name="durationMinutes"]').fill('32');
  await page.locator('input[name="distanceKm"]').fill('2,8');
  await page.getByRole('button', {name: 'Salvar caminhada', exact: true}).click();
  await page.waitForTimeout(300);

  await openTab(page, 'Rotina em casa');
  await page.locator('input[name="date"]').fill('2026-08-12');
  await page.getByRole('button', {name: 'Salvar rotina', exact: true}).click();
  await page.waitForTimeout(300);

  await openTab(page, 'Medidas');
  await page.locator('input[name="weight"]').fill('110,4');
  await page.locator('input[name="height"]').fill('175');
  await page.locator('input[name="armLeft"]').fill('39');
  await page.locator('input[name="armRight"]').fill('40');
  await page.getByRole('button', {name: 'Salvar medidas', exact: true}).click();
  await page.waitForTimeout(300);
}

test('exportação JSON, reimportação, snapshot e CSV de 27 colunas pela interface', {timeout: 150000}, async t => {
  const {page, errors} = await openApp(t);
  const directory = scratchDir(t);
  await seedSampleData(page);

  const before = await readStoredDocument(page);
  assert.equal(before.cardio.length, 1);
  assert.equal(before.measurements.length, 1);
  assert.equal(before.homeRoutines.length, 1);

  await openTab(page, 'Ajustes');
  const json = await downloadToDisk(page, directory, () => page.getByRole('button', {name: 'Exportar JSON completo', exact: true}).click());
  assert.match(json.filename, /^treino-hard-backup-\d{8}\.json$/);
  const backup = JSON.parse(json.text);
  assert.equal(backup.app, 'treino-hard-fofo');
  assert.equal(backup.schemaVersion, 17);
  assert.equal(backup.format, 'treino-hard-backup');
  assert.equal(backup.state.sessions.length, before.sessions.length);
  assert.equal(backup.state.cardio.length, 1);
  assert.equal(backup.state.measurements.length, 1);

  const csv = await downloadToDisk(page, directory, () => page.getByRole('button', {name: 'Exportar CSV', exact: true}).click());
  assert.match(csv.filename, /^treino-hard-registros-\d{8}\.csv$/);
  assert.equal(csv.text.charCodeAt(0), 0xFEFF, 'o CSV precisa começar com BOM UTF-8');
  const lines = csv.text.replace(/^﻿/, '').split('\r\n').filter(Boolean);
  const header = parseCsvRow(lines[0]);
  assert.deepEqual(header, CSV_HEADERS.slice());
  assert.equal(header.length, 27);
  for (const line of lines) assert.equal(parseCsvRow(line).length, 27, 'toda linha do CSV precisa ter 27 colunas');
  const noteCell = lines.map(parseCsvRow).find(row => row[26].includes('SOMA'));
  assert.ok(noteCell, 'a observação com fórmula precisa aparecer no CSV');
  assert.equal(noteCell[26].startsWith("'="), true, 'a fórmula precisa ser neutralizada com apóstrofo');
  const types = new Set(lines.slice(1).map(line => parseCsvRow(line)[0]));
  assert.equal(types.has('musculacao'), true);
  assert.equal(types.has('cardio'), true);
  assert.equal(types.has('medida'), true);

  // Uma caminhada a mais depois da exportação distingue o estado atual do arquivo.
  await openTab(page, 'Caminhada');
  await page.locator('input[name="date"]').fill('2026-08-13');
  await page.locator('input[name="durationMinutes"]').fill('18');
  await page.getByRole('button', {name: 'Salvar caminhada', exact: true}).click();
  await page.waitForTimeout(300);
  assert.equal((await readStoredDocument(page)).cardio.length, 2);

  await openTab(page, 'Ajustes');
  await page.locator('#import-file').setInputFiles(json.target);
  await page.locator('#app-modal').waitFor({state: 'visible'});
  const previewText = await page.locator('#app-modal').innerText();
  assert.match(previewText, /Prévia da importação/);
  assert.match(previewText, /Versão de origem\s*17/);
  assert.match(previewText, new RegExp(`Sessões novas\\s*${before.sessions.length}`));
  assert.match(previewText, /Medições\s*1/);
  assert.equal((await readStoredDocument(page)).cardio.length, 2, 'a prévia não pode alterar nada');

  await page.locator('#app-modal').getByRole('button', {name: 'Confirmar importação', exact: true}).click();
  await page.waitForFunction(() => document.getElementById('save-state')?.textContent.includes('Importação concluída'), null, {timeout: 20000});
  const imported = await readStoredDocument(page);
  assert.equal(imported.cardio.length, 1, 'a importação precisa refletir o arquivo escolhido');
  assert.equal(imported.sessions.length, before.sessions.length);
  assert.equal(imported.measurements.length, 1);
  assert.equal(imported.homeRoutines.length, 1);
  const importedSet = imported.sessions.find(session => session.workoutId === 'push_a').exercises
    .find(item => item.exerciseId === 'chest_press_machine').sets.filter(set => set.type === 'work')[0];
  assert.equal(importedSet.load, '57.5');
  assert.equal(importedSet.reps, '13');
  assert.equal(importedSet.rir, '2');

  await openTab(page, 'Ciclos');
  await page.getByRole('button', {name: 'Desfazer última ação por snapshot', exact: true}).click();
  await page.locator('#app-modal').getByRole('button', {name: 'Restaurar snapshot', exact: true}).click();
  await page.waitForFunction(() => document.getElementById('save-state')?.textContent.includes('Snapshot restaurado'), null, {timeout: 20000});
  assert.equal((await readStoredDocument(page)).cardio.length, 2, 'o snapshot anterior à importação precisa voltar');

  assert.deepEqual(errors, []);
});

test('backup criptografado: ida e volta, senha errada e arquivo adulterado', {timeout: 180000}, async t => {
  const {page, errors} = await openApp(t);
  const directory = scratchDir(t);
  await seedSampleData(page);
  const before = await readStoredDocument(page);

  await openTab(page, 'Ajustes');
  await page.getByRole('button', {name: 'Exportar JSON criptografado', exact: true}).click();
  await page.locator('#backup-password').fill('curto');
  await page.locator('#backup-password-confirm').fill('curto');
  await page.locator('#app-modal').getByRole('button', {name: 'Criptografar e baixar', exact: true}).click();
  await page.locator('#app-notice').waitFor({state: 'visible'});
  assert.match(await page.locator('#app-notice').innerText(), /ao menos 8 caracteres/i);
  assert.equal(await page.locator('#app-modal').isVisible(), true, 'a janela precisa continuar aberta para corrigir a senha');

  // Senhas divergentes.
  await page.locator('#backup-password').fill('senha-muito-boa-2026');
  await page.locator('#backup-password-confirm').fill('senha-diferente-2026');
  await page.locator('#app-modal').getByRole('button', {name: 'Criptografar e baixar', exact: true}).click();
  await page.waitForTimeout(300);
  assert.match(await page.locator('#app-notice').innerText(), /não coincidem/i);
  assert.equal(await page.locator('#backup-password').inputValue(), '', 'os campos de senha precisam ser limpos após a tentativa');
  await page.locator('#app-modal').getByRole('button', {name: 'Cancelar', exact: true}).click();
  await page.locator('#app-modal').waitFor({state: 'hidden'});

  await page.getByRole('button', {name: 'Exportar JSON criptografado', exact: true}).click();
  await page.locator('#backup-password').fill('senha-muito-boa-2026');
  await page.locator('#backup-password-confirm').fill('senha-muito-boa-2026');
  const encrypted = await downloadToDisk(page, directory, () => page.locator('#app-modal').getByRole('button', {name: 'Criptografar e baixar', exact: true}).click());
  assert.match(encrypted.filename, /^treino-hard-backup-cifrado-\d{8}\.json$/);
  await page.locator('#app-modal').waitFor({state: 'hidden'});

  const envelope = JSON.parse(encrypted.text);
  assert.equal(envelope.app, 'treino-hard-fofo');
  assert.equal(envelope.format, 'treino-hard-encrypted-backup');
  assert.equal(envelope.formatVersion, 1);
  assert.equal(envelope.kdf.name, 'PBKDF2');
  assert.equal(envelope.kdf.hash, 'SHA-256');
  assert.equal(envelope.kdf.iterations, 600000, 'novos backups usam o fator de trabalho atual');
  assert.equal(envelope.cipher.name, 'AES-GCM');
  assert.equal(envelope.cipher.length, 256);
  assert.equal(Buffer.from(envelope.kdf.salt, 'base64').length, 16);
  assert.equal(Buffer.from(envelope.cipher.iv, 'base64').length, 12);
  assert.equal(encrypted.text.includes('senha-muito-boa-2026'), false, 'a senha não pode aparecer no arquivo');
  assert.equal(encrypted.text.includes('SOMA'), false, 'nenhum texto do usuário pode aparecer em claro');
  assert.equal(encrypted.text.includes('chest_press_machine'), false, 'nenhum identificador do estado pode vazar');

  // Dois arquivos seguidos precisam usar salt e IV diferentes.
  await page.getByRole('button', {name: 'Exportar JSON criptografado', exact: true}).click();
  await page.locator('#backup-password').fill('senha-muito-boa-2026');
  await page.locator('#backup-password-confirm').fill('senha-muito-boa-2026');
  const second = await downloadToDisk(page, directory, () => page.locator('#app-modal').getByRole('button', {name: 'Criptografar e baixar', exact: true}).click());
  await page.locator('#app-modal').waitFor({state: 'hidden'});
  const secondEnvelope = JSON.parse(second.text);
  assert.notEqual(secondEnvelope.kdf.salt, envelope.kdf.salt);
  assert.notEqual(secondEnvelope.cipher.iv, envelope.cipher.iv);
  assert.notEqual(secondEnvelope.ciphertext, envelope.ciphertext);

  const tampered = path.join(directory, 'adulterado.json');
  const brokenBytes = Buffer.from(envelope.ciphertext, 'base64');
  brokenBytes[7] ^= 0x01;
  fs.writeFileSync(tampered, JSON.stringify(Object.assign({}, envelope, {ciphertext: brokenBytes.toString('base64')})));

  const badIv = path.join(directory, 'iv-alterado.json');
  const ivBytes = Buffer.from(envelope.cipher.iv, 'base64');
  ivBytes[0] ^= 0x01;
  fs.writeFileSync(badIv, JSON.stringify(Object.assign({}, envelope, {cipher: Object.assign({}, envelope.cipher, {iv: ivBytes.toString('base64')})})));

  const badSalt = path.join(directory, 'salt-alterado.json');
  const saltBytes = Buffer.from(envelope.kdf.salt, 'base64');
  saltBytes[0] ^= 0x01;
  fs.writeFileSync(badSalt, JSON.stringify(Object.assign({}, envelope, {kdf: Object.assign({}, envelope.kdf, {salt: saltBytes.toString('base64')})})));

  const truncated = path.join(directory, 'truncado.json');
  fs.writeFileSync(truncated, JSON.stringify(Object.assign({}, envelope, {ciphertext: envelope.ciphertext.slice(0, 40)})));

  const cases = [
    ['senha incorreta', encrypted.target, 'senha-errada-2026'],
    ['ciphertext adulterado', tampered, 'senha-muito-boa-2026'],
    ['IV alterado', badIv, 'senha-muito-boa-2026'],
    ['salt alterado', badSalt, 'senha-muito-boa-2026'],
    ['ciphertext truncado', truncated, 'senha-muito-boa-2026']
  ];
  for (const [label, file, password] of cases) {
    await page.locator('#import-file').setInputFiles(file);
    await page.locator('#import-password').waitFor({state: 'visible', timeout: 10000});
    await page.locator('#import-password').fill(password);
    await page.locator('#app-modal').getByRole('button', {name: 'Descriptografar e ver prévia', exact: true}).click();
    await page.locator('#app-modal .warning-box').first().waitFor({state: 'visible', timeout: 20000});
    assert.match(await page.locator('#app-modal').innerText(), /Senha incorreta ou arquivo adulterado/, `${label} precisa ser recusado`);
    assert.equal(await page.locator('#app-modal').innerText().then(text => text.includes('Confirmar importação')), false, `${label} não pode chegar à prévia`);
    await page.locator('#app-modal').getByRole('button', {name: 'Cancelar', exact: true}).click();
    await page.waitForTimeout(150);
    const untouched = await readStoredDocument(page);
    assert.equal(untouched.cardio.length, before.cardio.length, `${label} não pode alterar o documento`);
  }

  // Estado modificado para provar que a importação correta realmente restaura.
  await openTab(page, 'Caminhada');
  await page.locator('input[name="date"]').fill('2026-08-14');
  await page.locator('input[name="durationMinutes"]').fill('12');
  await page.getByRole('button', {name: 'Salvar caminhada', exact: true}).click();
  await page.waitForTimeout(300);
  assert.equal((await readStoredDocument(page)).cardio.length, 2);

  await page.locator('#import-file').setInputFiles(encrypted.target);
  await page.locator('#import-password').waitFor({state: 'visible', timeout: 10000});
  await page.locator('#import-password').fill('senha-muito-boa-2026');
  await page.locator('#app-modal').getByRole('button', {name: 'Descriptografar e ver prévia', exact: true}).click();
  await page.locator('#app-modal').getByRole('button', {name: 'Confirmar importação', exact: true}).waitFor({state: 'visible', timeout: 30000});
  assert.match(await page.locator('#app-modal').innerText(), /criptografado, já autenticado/);
  await page.locator('#app-modal').getByRole('button', {name: 'Confirmar importação', exact: true}).click();
  await page.waitForFunction(() => document.getElementById('save-state')?.textContent.includes('Importação concluída'), null, {timeout: 20000});

  const restored = await readStoredDocument(page);
  assert.equal(restored.cardio.length, 1);
  assert.equal(restored.measurements.length, 1);
  assert.equal(restored.sessions.length, before.sessions.length);
  assert.equal(
    restored.sessions.find(session => session.workoutId === 'push_a').exercises
      .find(item => item.exerciseId === 'chest_press_machine').sets.filter(set => set.type === 'work')[0].load,
    '57.5'
  );

  // O material bruto preservado antes da importação continua cifrado.
  await openTab(page, 'Ajustes');
  await page.waitForTimeout(400);
  const rawExport = await downloadToDisk(page, directory, () => page.getByRole('button', {name: 'Exportar arquivo bruto', exact: true}).first().click());
  assert.equal(rawExport.text.includes('treino-hard-encrypted-backup'), true);
  assert.equal(rawExport.text.includes('senha-muito-boa-2026'), false);

  assert.deepEqual(errors, []);
});

function writeScratchFile(directory, name, content) {
  const target = path.join(directory, name);
  fs.writeFileSync(target, content);
  return target;
}

test('importações hostis e malformadas são recusadas sem tocar no documento', {timeout: 180000}, async t => {
  const {page, errors} = await openApp(t);
  const directory = scratchDir(t);
  await seedSampleData(page);
  const before = await readStoredDocument(page);
  const envelope = {app: 'treino-hard-fofo', schemaVersion: 17, format: 'treino-hard-backup', exportedAt: new Date().toISOString(), state: before};

  const withState = extra => JSON.stringify(Object.assign({}, envelope, {state: Object.assign({}, before, extra)}));
  let deep = {value: 1};
  for (let level = 0; level < 40; level += 1) deep = {nested: deep};
  const longClone = JSON.parse(JSON.stringify(before));
  longClone.cardio[0].note = 'á'.repeat(4000);
  const longFile = writeScratchFile(directory, 'texto-longo.json', JSON.stringify(Object.assign({}, envelope, {state: longClone})));

  const cases = [
    ['arquivo acima de 5 MiB', writeScratchFile(directory, 'grande.json', `{"app":"treino-hard-fofo","padding":"${'x'.repeat(6 * 1024 * 1024)}"}`), /excede o limite/i],
    ['JSON inválido', writeScratchFile(directory, 'invalido.json', '{isto não é json}'), /Importação rejeitada/i],
    ['documento truncado', writeScratchFile(directory, 'truncado.json', JSON.stringify(envelope).slice(0, 800)), /Importação rejeitada/i],
    ['array em vez de objeto', writeScratchFile(directory, 'array.json', '[1,2,3]'), /objeto JSON/i],
    ['chave __proto__', writeScratchFile(directory, 'proto.json', '{"app":"treino-hard-fofo","schemaVersion":13,"state":{"__proto__":{"poluido":true}}}'), /propriedades proibidas|profundidade/i],
    ['chave constructor', writeScratchFile(directory, 'ctor.json', '{"app":"treino-hard-fofo","schemaVersion":13,"state":{"sessions":[{"constructor":{"x":1}}]}}'), /propriedades proibidas|profundidade/i],
    ['profundidade excessiva', writeScratchFile(directory, 'fundo.json', JSON.stringify({app: 'treino-hard-fofo', schemaVersion: 17, state: deep})), /propriedades proibidas|profundidade/i],
    ['campo inesperado no estado', writeScratchFile(directory, 'extra.json', withState({campoDesconhecido: 1})), /Campos inesperados/i],
    ['texto acima do limite', longFile, /texto inválido|acima do limite/i],
    ['esquema futuro', writeScratchFile(directory, 'futuro.json', JSON.stringify(Object.assign({}, envelope, {schemaVersion: 18}))), /versão mais nova/i],
    ['outro aplicativo', writeScratchFile(directory, 'outro.json', JSON.stringify(Object.assign({}, envelope, {app: 'outro-app'}))), /não pertence ao Treino Hard/i]
  ];

  // Um aviso anterior ainda visível não prova que o arquivo seguinte terminou.
  await page.evaluate(() => {
    window.qaImportNoticeRevision = 0;
    const observer = new MutationObserver(() => { window.qaImportNoticeRevision += 1; });
    observer.observe(document.getElementById('app-notice'), {childList: true, subtree: true, characterData: true});
  });
  for (const [label, file, expected] of cases) {
    await openTab(page, 'Ajustes');
    const noticeRevision = await page.evaluate(() => window.qaImportNoticeRevision);
    await page.locator('#import-file').setInputFiles(file);
    await page.waitForFunction(revision => window.qaImportNoticeRevision > revision, noticeRevision, {timeout: 20000});
    assert.match(await page.locator('#app-notice').innerText(), expected, `mensagem inesperada para: ${label}`);
    assert.equal(await page.locator('#app-modal').isHidden(), true, `${label} não pode abrir prévia`);
    const after = await readStoredDocument(page);
    assert.equal(after.revision, before.revision, `${label} não pode gravar revisão nova`);
    assert.equal(after.cardio.length, before.cardio.length, `${label} não pode mudar os dados`);
    assert.equal(after.sessions.length, before.sessions.length, `${label} não pode mudar as sessões`);
  }

  assert.equal(await page.evaluate(() => ({}).poluido === undefined && Object.prototype.poluido === undefined), true, 'o prototype global não pode ser poluído');

  assert.deepEqual(errors, []);
});

test('cópias automáticas e recuperação bruta podem ser listadas, restauradas e exportadas', {timeout: 150000}, async t => {
  const {page, errors} = await openApp(t);
  const directory = scratchDir(t);
  await seedSampleData(page);

  await openTab(page, 'Ajustes');
  await page.getByRole('button', {name: 'Criar cópia automática agora', exact: true}).click();
  await page.waitForTimeout(600);
  const restoreButtons = page.getByRole('button', {name: 'Restaurar esta cópia', exact: true});
  assert.ok(await restoreButtons.count() >= 1, 'a cópia automática precisa aparecer na lista');

  await openTab(page, 'Caminhada');
  await page.locator('input[name="date"]').fill('2026-08-15');
  await page.locator('input[name="durationMinutes"]').fill('25');
  await page.getByRole('button', {name: 'Salvar caminhada', exact: true}).click();
  await page.waitForTimeout(300);
  assert.equal((await readStoredDocument(page)).cardio.length, 2);

  await openTab(page, 'Ajustes');
  await page.waitForTimeout(400);
  await page.getByRole('button', {name: 'Restaurar esta cópia', exact: true}).first().click();
  await page.locator('#app-modal').getByRole('button', {name: 'Restaurar cópia', exact: true}).click();
  await page.waitForFunction(() => document.getElementById('save-state')?.textContent.includes('Cópia automática restaurada'), null, {timeout: 20000});
  assert.equal((await readStoredDocument(page)).cardio.length, 1, 'a restauração precisa devolver o estado da cópia');

  // Restaurar precisa ter criado um snapshot de segurança do estado descartado.
  await openTab(page, 'Ciclos');
  await page.getByRole('button', {name: 'Desfazer última ação por snapshot', exact: true}).click();
  await page.locator('#app-modal').getByRole('button', {name: 'Restaurar snapshot', exact: true}).click();
  await page.waitForFunction(() => document.getElementById('save-state')?.textContent.includes('Snapshot restaurado'), null, {timeout: 20000});
  assert.equal((await readStoredDocument(page)).cardio.length, 2, 'o snapshot criado antes da restauração precisa desfazê-la');

  // Uma importação registra material bruto recuperável.
  const source = writeScratchFile(directory, 'origem.json', JSON.stringify({
    app: 'treino-hard-fofo', schemaVersion: 17, format: 'treino-hard-backup', state: await readStoredDocument(page)
  }));
  await openTab(page, 'Ajustes');
  await page.locator('#import-file').setInputFiles(source);
  await page.locator('#app-modal').getByRole('button', {name: 'Confirmar importação', exact: true}).click();
  await page.waitForFunction(() => document.getElementById('save-state')?.textContent.includes('Importação concluída'), null, {timeout: 20000});

  await openTab(page, 'Ajustes');
  await page.waitForTimeout(500);
  const rawButtons = page.getByRole('button', {name: 'Exportar arquivo bruto', exact: true});
  assert.ok(await rawButtons.count() >= 1, 'o material bruto da importação precisa ficar disponível');
  const raw = await downloadToDisk(page, directory, () => rawButtons.first().click());
  assert.match(raw.filename, /^treino-hard-recuperacao-\d{8}\.json$/);
  const rawItem = JSON.parse(raw.text);
  assert.match(String(rawItem.reason), /Arquivo bruto antes da importação/);
  assert.equal(typeof rawItem.raw, 'string');
  assert.equal(JSON.parse(rawItem.raw).app, 'treino-hard-fofo');

  assert.deepEqual(errors, []);
});

test('duas abas detectam conflito de revisão e não sobrescrevem em silêncio', {timeout: 150000}, async t => {
  const {page, context, baseUrl, errors} = await openApp(t);
  const second = await context.newPage();
  const secondErrors = [];
  second.on('pageerror', error => secondErrors.push(`pageerror: ${error.message}`));
  second.on('console', message => {
    if (message.type() === 'error') secondErrors.push(`console: ${message.text()}`);
  });
  await second.goto(baseUrl, {waitUntil: 'domcontentloaded'});
  await waitAppReady(second);

  await openTab(page, 'Caminhada');
  await page.locator('input[name="date"]').fill('2026-08-12');
  await page.locator('input[name="durationMinutes"]').fill('40');
  await page.locator('input[name="discomfort"]').fill('registro da aba um');
  await page.getByRole('button', {name: 'Salvar caminhada', exact: true}).click();
  await page.waitForTimeout(400);
  const afterFirst = await readStoredDocument(page);
  assert.equal(afterFirst.cardio.length, 1);

  await second.locator('#app-notice').waitFor({state: 'visible', timeout: 15000});
  assert.match(await second.locator('#app-notice').innerText(), /Outra aba alterou os registros/i);

  await openTab(second, 'Caminhada');
  await second.locator('input[name="date"]').fill('2026-08-13');
  await second.locator('input[name="durationMinutes"]').fill('10');
  await second.locator('input[name="discomfort"]').fill('registro da aba dois');
  await second.getByRole('button', {name: 'Salvar caminhada', exact: true}).click();
  await second.waitForFunction(() => document.getElementById('save-state')?.textContent.includes('Falha ao salvar'), null, {timeout: 15000});
  assert.match(await second.locator('#app-notice').innerText(), /Outra aba alterou os dados|Recarregue antes de salvar/i);

  const afterConflict = await readStoredDocument(page);
  assert.equal(afterConflict.cardio.length, 1, 'a aba atrasada não pode sobrescrever a revisão mais nova');
  assert.equal(afterConflict.cardio[0].discomfort, 'registro da aba um');
  assert.equal(afterConflict.revision, afterFirst.revision);

  await second.getByRole('button', {name: 'Recarregar dados', exact: true}).first().click();
  await second.waitForFunction(() => document.getElementById('save-state')?.textContent.includes('Dados recarregados'), null, {timeout: 15000});
  await openTab(second, 'Caminhada');
  await second.locator('input[name="date"]').fill('2026-08-13');
  await second.locator('input[name="durationMinutes"]').fill('10');
  await second.locator('input[name="discomfort"]').fill('registro da aba dois');
  await second.getByRole('button', {name: 'Salvar caminhada', exact: true}).click();
  await second.waitForTimeout(500);
  const merged = await readStoredDocument(page);
  assert.equal(merged.cardio.length, 2, 'depois de recarregar a segunda aba consegue gravar sem perder nada');
  assert.deepEqual(merged.cardio.map(item => item.discomfort).sort(), ['registro da aba dois', 'registro da aba um']);

  assert.deepEqual(errors, []);
  assert.deepEqual(secondErrors, []);
});

test('sem IndexedDB o app cai para localStorage e nunca mostra falha de gravação como sucesso', {timeout: 150000}, async t => {
  const {page, context, baseUrl, errors} = await openApp(t, {skipGoto: true});
  await context.addInitScript(() => {
    Object.defineProperty(window, 'indexedDB', {
      configurable: true,
      get() { throw new Error('IndexedDB indisponível neste teste.'); }
    });
  });
  await page.goto(baseUrl, {waitUntil: 'domcontentloaded'});
  await waitAppReady(page);

  await openTab(page, 'Ajustes');
  assert.match(await page.locator('#panel-settings').innerText(), /localStorage de fallback/);

  await openTab(page, 'Caminhada');
  await page.locator('input[name="date"]').fill('2026-08-12');
  await page.locator('input[name="durationMinutes"]').fill('27');
  await page.getByRole('button', {name: 'Salvar caminhada', exact: true}).click();
  await page.waitForTimeout(400);

  const stored = () => page.evaluate(() => {
    const text = localStorage.getItem('treinohard_document_v11');
    return text ? JSON.parse(text) : null;
  });
  assert.equal((await stored()).cardio.length, 1);
  assert.equal(await page.evaluate(() => localStorage.getItem('treinohard_document_v11_staging')), null, 'o staging precisa ser removido após a gravação');

  await reloadApp(page);
  assert.equal((await stored()).cardio.length, 1, 'o fallback precisa sobreviver ao reload');
  await openTab(page, 'Caminhada');
  assert.match(await page.locator('#panel-cardio .timeline').innerText(), /27 min/);

  // Quota esgotada: a falha precisa aparecer como falha.
  await context.setOffline(true);
  await page.waitForFunction(() => /offline/i.test(document.getElementById('app-notice')?.textContent || ''));
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function patched(key, value) {
      if (String(key).startsWith('treinohard_document_v11')) {
        const error = new Error('A cota do armazenamento local foi excedida.');
        error.name = 'QuotaExceededError';
        throw error;
      }
      return original.call(this, key, value);
    };
  });
  await page.locator('input[name="date"]').fill('2026-08-13');
  await page.locator('input[name="durationMinutes"]').fill('11');
  await page.getByRole('button', {name: 'Salvar caminhada', exact: true}).click();
  await page.waitForFunction(() => document.getElementById('save-state')?.textContent.includes('Falha ao salvar'), null, {timeout: 15000});
  assert.match(await page.locator('#app-notice').innerText(), /cota do armazenamento local/i);
  assert.doesNotMatch(await page.locator('#save-state').innerText(), /Salvo neste aparelho/);
  await context.setOffline(false);
  await page.waitForTimeout(250);
  assert.match(await page.locator('#app-notice').innerText(), /cota do armazenamento local/i, 'voltar à rede não pode esconder uma falha de integridade posterior ao aviso offline');
  assert.equal((await stored()).cardio.length, 1, 'a gravação que falhou não pode corromper o documento existente');
  assert.equal(await page.locator('input[name="date"]').inputValue(), '2026-08-13', 'a data digitada deve permanecer após falha');
  assert.equal(await page.locator('input[name="durationMinutes"]').inputValue(), '11', 'o formulário não pode ser limpo após falha');

  await openTab(page, 'Rotina em casa');
  await page.locator('input[name="date"]').fill('2026-08-13');
  await page.locator('textarea[name="note"]').fill('não apagar esta rotina');
  await page.getByRole('button', {name: 'Salvar rotina', exact: true}).click();
  await page.waitForFunction(() => document.getElementById('save-state')?.textContent.includes('Falha ao salvar'));
  assert.equal(await page.locator('textarea[name="note"]').inputValue(), 'não apagar esta rotina');

  await openTab(page, 'Medidas');
  await page.locator('input[name="weight"]').fill('109.5');
  await page.locator('textarea[name="note"]').fill('não apagar estas medidas');
  await page.getByRole('button', {name: 'Salvar medidas', exact: true}).click();
  await page.waitForFunction(() => document.getElementById('save-state')?.textContent.includes('Falha ao salvar'));
  assert.equal(await page.locator('input[name="weight"]').inputValue(), '109.5');
  assert.equal(await page.locator('textarea[name="note"]').inputValue(), 'não apagar estas medidas');

  assert.deepEqual(errors, []);
});

test('sem qualquer persistência o app fica somente leitura e não inventa sessões salvas', {timeout: 90000}, async t => {
  const {page, context, baseUrl, errors} = await openApp(t, {skipGoto: true});
  await context.addInitScript(() => {
    Object.defineProperty(window, 'indexedDB', {
      configurable: true,
      get() { throw new Error('IndexedDB indisponível neste teste.'); }
    });
    Storage.prototype.setItem = function blockedStorage() {
      throw new Error('localStorage indisponível neste teste.');
    };
  });
  await page.goto(baseUrl, {waitUntil: 'domcontentloaded'});
  await waitAppReady(page);
  assert.equal(await page.locator('#save-state').innerText(), 'Somente leitura');
  assert.match(await page.locator('#app-notice').innerText(), /nenhum armazenamento persistente.*somente leitura/i);
  await openTab(page, 'Hoje');
  assert.match(await page.locator('#panel-today').innerText(), /Nenhuma sessão planejada para hoje/);
  await openTab(page, 'Empurrar A');
  assert.match(await page.locator('#panel-push_a').innerText(), /Nenhuma sessão foi planejada/);
  assert.equal(await page.getByRole('button', {name: 'Planejar para hoje', exact: true}).isDisabled(), true);
  assert.doesNotMatch(await page.locator('#save-state').innerText(), /Salvo/);
  assert.deepEqual(errors, []);
});

test('medida inválida é apontada pelo nome e não produz registro parcial', {timeout: 90000}, async t => {
  const {page, errors} = await openApp(t);
  await openTab(page, 'Medidas');
  const before = await readStoredDocument(page);
  await page.locator('input[name="weight"]').fill('109,5');
  await page.locator('input[name="thighLeft"]').fill('valor inválido');
  await page.getByRole('button', {name: 'Salvar medidas', exact: true}).click();
  await page.waitForFunction(() => /Coxa esquerda/i.test(document.getElementById('app-notice')?.textContent || ''));
  const rejected = await readStoredDocument(page);
  assert.equal(rejected.revision, before.revision);
  assert.equal(rejected.measurements.length, 0, 'o peso válido não pode ser salvo sozinho quando outro campo preenchido é inválido');
  assert.equal(await page.locator('input[name="weight"]').inputValue(), '109,5');
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('name')), 'thighLeft');

  await page.locator('input[name="thighLeft"]').fill('61,2');
  await page.getByRole('button', {name: 'Salvar medidas', exact: true}).click();
  const saved = await waitForStoredRevision(page, before.revision);
  assert.equal(saved.measurements.length, 1);
  assert.equal(saved.measurements[0].weight, '109.5');
  assert.equal(saved.measurements[0].thighLeft, '61.2');
  assert.deepEqual(errors, []);
});

const XSS_PAYLOADS = Object.freeze([
  '<script>alert(1)</script>',
  '<img src=x onerror=alert(1)>',
  '"><svg onload=alert(1)>',
  "'><iframe src=javascript:alert(1)>",
  '<a href="javascript:alert(1)">clique</a>',
  '__proto__',
  'constructor prototype',
  'texto com emoji e acentos 🏋️ ção'
]);

function hasControlCharacters(text) {
  return [...String(text)].some(character => {
    const code = character.codePointAt(0);
    return code < 32 || code === 127;
  });
}

test('nenhuma entrada do usuário vira HTML executável', {timeout: 180000}, async t => {
  const {page, errors} = await openApp(t);
  await page.addInitScript(() => { window.__xssDisparado = false; window.alert = () => { window.__xssDisparado = true; }; });
  await page.evaluate(() => { window.__xssDisparado = false; window.alert = () => { window.__xssDisparado = true; }; });
  const scriptsBefore = await page.evaluate(() => document.querySelectorAll('script').length);
  const payload = XSS_PAYLOADS.join(' ');

  await openTab(page, 'Empurrar A');
  await page.getByRole('button', {name: 'Iniciar treino', exact: true}).click();
  await waitStatus(page, 'Iniciado');
  const card = page.locator('article.section-card').filter({hasText: '1. Supino reto'}).first();
  await card.getByText('Detalhes do exercício', {exact: true}).click();
  let revision = (await readStoredDocument(page)).revision;
  await card.locator('input[data-field="machineId"]').fill(payload);
  await card.locator('input[data-field="machineId"]').blur();
  await waitForStoredRevision(page, revision);
  await card.getByText('Detalhes do exercício', {exact: true}).click();
  const notaRow = card.locator('.set-row').nth(3);
  await openSetMore(notaRow);
  revision = (await readStoredDocument(page)).revision;
  await notaRow.locator('input[data-action="set-field"][data-field="note"]').fill(payload);
  await notaRow.locator('input[data-action="set-field"][data-field="note"]').blur();
  await waitForStoredRevision(page, revision);
  await card.getByText('Como me senti', {exact: true}).click();
  revision = (await readStoredDocument(page)).revision;
  await card.locator('textarea[data-field="feedback"]').fill(payload);
  await card.locator('textarea[data-field="feedback"]').blur();
  await waitForStoredRevision(page, revision);

  await openTab(page, 'Pernas A');
  const mobilityCard = page.locator('article.section-card').first();
  await mobilityCard.getByText('Como me senti', {exact: true}).click();
  revision = (await readStoredDocument(page)).revision;
  await mobilityCard.locator('textarea[data-action="mobility-note"]').fill(payload);
  await mobilityCard.locator('textarea[data-action="mobility-note"]').blur();
  await waitForStoredRevision(page, revision);

  await openTab(page, 'Caminhada');
  await page.locator('input[name="date"]').fill('2026-08-12');
  await page.locator('input[name="discomfort"]').fill(payload);
  await page.locator('textarea[name="note"]').fill(payload);
  await page.getByRole('button', {name: 'Salvar caminhada', exact: true}).click();
  await page.waitForTimeout(300);

  await openTab(page, 'Rotina em casa');
  await page.locator('input[name="date"]').fill('2026-08-12');
  await page.locator('textarea[name="note"]').fill(payload);
  await page.getByRole('button', {name: 'Salvar rotina', exact: true}).click();
  await page.waitForTimeout(300);

  await openTab(page, 'Medidas');
  await page.locator('input[name="weight"]').fill('110');
  await page.locator('input[name="height"]').fill('175');
  await page.locator('textarea[name="note"]').fill(payload);
  await page.getByRole('button', {name: 'Salvar medidas', exact: true}).click();
  await page.waitForTimeout(300);

  await reloadApp(page);
  for (const label of ['Hoje', 'Empurrar A', 'Pernas A', 'Caminhada', 'Rotina em casa', 'Medidas', 'Evolução', 'Ciclos', 'Ajustes']) {
    await openTab(page, label);
    await page.waitForTimeout(120);
    const audit = await page.evaluate(() => ({
      scripts: document.querySelectorAll('script').length,
      inlineHandlers: document.querySelectorAll('[onerror], [onload], [onclick], [onmouseover], [onfocus]').length,
      injected: document.querySelectorAll('#panels img[src="x"], #panels svg[onload], #panels iframe').length,
      javascriptLinks: [...document.querySelectorAll('a[href]')].filter(node => String(node.getAttribute('href')).toLowerCase().startsWith('javascript:')).length,
      triggered: window.__xssDisparado === true
    }));
    assert.equal(audit.scripts, scriptsBefore, `a aba ${label} não pode criar elementos script`);
    assert.equal(audit.inlineHandlers, 0, `a aba ${label} não pode conter manipuladores inline`);
    assert.equal(audit.injected, 0, `a aba ${label} não pode materializar a carga injetada`);
    assert.equal(audit.javascriptLinks, 0);
    assert.equal(audit.triggered, false, `alert foi disparado na aba ${label}`);
  }

  // O texto continua visível como texto, não como marcação.
  await openTab(page, 'Caminhada');
  const timeline = page.locator('#panel-cardio .timeline');
  assert.match(await timeline.innerText(), /<script>alert\(1\)<\/script>/);
  assert.equal(await timeline.evaluate(node => node.querySelectorAll('script, img, svg, iframe').length), 0);

  await openTab(page, 'Empurrar A');
  await page.locator('#panels article.section-card').first().getByText('Detalhes do exercício', {exact: true}).click();
  assert.match(await page.locator('input[data-field="machineId"]').first().inputValue(), /<script>alert\(1\)<\/script>/);

  // As chaves proibidas digitadas como texto não alcançam o protótipo.
  assert.equal(await page.evaluate(() => Object.prototype.poluido === undefined && ({}).constructor === Object), true);

  const stored = await readStoredDocument(page);
  assert.match(stored.cardio[0].discomfort, /<script>/);
  assert.equal(stored.cardio[0].note.length <= 500, true);
  assert.equal(stored.measurements[0].note.length <= 300, true);
  const machineStored = stored.sessions.find(session => session.workoutId === 'push_a').exercises
    .find(item => item.exerciseId === 'chest_press_machine').machineId;
  assert.equal(machineStored.length <= 80, true, 'a identificação da máquina precisa respeitar o limite');
  assert.equal(hasControlCharacters(machineStored), false, 'caracteres de controle precisam ser removidos');

  assert.deepEqual(errors, []);
});

test('a Content Security Policy declarada bloqueia script inline e origens externas', {timeout: 90000}, async t => {
  const {page, baseUrl} = await openApp(t, {skipGoto: true});
  await page.goto(baseUrl, {waitUntil: 'domcontentloaded'});
  await waitAppReady(page);
  const csp = await page.evaluate(() => document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content || '');
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /script-src 'self'/);
  assert.match(csp, /script-src-attr 'none'/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /base-uri 'none'/);
  assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval/, 'a CSP não pode ser enfraquecida');
  const sourceCsp = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  assert.match(sourceCsp, /upgrade-insecure-requests;$/, 'terminar a última diretiva evita concatenação inválida por intermediários');
  const frameSources = csp.split(';').map(part => part.trim()).find(part => part.startsWith('frame-src'));
  assert.equal(frameSources, 'frame-src https://www.youtube-nocookie.com', 'só o domínio sem cookies do YouTube pode ser permitido');

  const outcome = await page.evaluate(() => new Promise(resolve => {
    const script = document.createElement('script');
    script.textContent = 'window.__cspFurou = true;';
    document.body.appendChild(script);
    setTimeout(() => resolve(window.__cspFurou === true ? 'executou' : 'bloqueado'), 250);
  }));
  assert.equal(outcome, 'bloqueado', 'a CSP precisa bloquear script inline injetado');
});

test('navegação completa por teclado nas abas e retenção cíclica de foco no modal', {timeout: 120000}, async t => {
  const {page, errors} = await openApp(t);
  const activeText = () => page.evaluate(() => (document.activeElement?.textContent || '').trim());
  const selectedText = () => page.locator('[role="tab"][aria-selected="true"]').innerText();

  assert.equal(await page.locator('[role="tab"][tabindex="0"]').count(), 1);
  await page.locator('#tab-today').focus();

  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(60);
  assert.equal(await activeText(), 'Ajustes', 'ArrowLeft na primeira aba precisa dar a volta');
  assert.equal(await selectedText(), 'Hoje', 'mover o foco não pode selecionar sozinho');

  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(60);
  assert.equal(await activeText(), 'Hoje', 'ArrowRight na última aba precisa dar a volta');

  await page.keyboard.press('End');
  await page.waitForTimeout(60);
  assert.equal(await activeText(), 'Ajustes');
  await page.keyboard.press('Home');
  await page.waitForTimeout(60);
  assert.equal(await activeText(), 'Hoje');

  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(60);
  await page.keyboard.press('Space');
  await page.waitForTimeout(120);
  assert.equal(await selectedText(), 'Empurrar A', 'Espaço precisa ativar a aba com foco');
  assert.equal(await page.locator('[role="tab"][aria-selected="true"]').count(), 1);
  assert.equal(await page.locator('[role="tab"][tabindex="0"]').count(), 1);
  assert.equal(await page.evaluate(() => document.querySelector('[role="tab"][tabindex="0"]').getAttribute('id')), 'tab-push_a');

  // Tab sai da lista de abas: as demais abas não são tabuláveis.
  await page.locator('#tab-push_a').focus();
  await page.keyboard.press('Tab');
  await page.waitForTimeout(60);
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('role') === 'tab'), false, 'Tab não pode percorrer aba por aba');
  await page.keyboard.press('Shift+Tab');
  await page.waitForTimeout(60);
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'tab-push_a', 'Shift+Tab precisa voltar para a aba selecionada');

  // Modal: foco inicial, ciclo completo com Tab e Shift+Tab, Escape e retorno.
  const trigger = page.getByRole('button', {name: 'Remarcar', exact: true});
  await trigger.click();
  await page.locator('#app-modal').waitFor({state: 'visible'});
  const focusables = await page.evaluate(() => [...document.querySelectorAll('#app-modal button:not([disabled]), #app-modal input:not([disabled]), #app-modal select:not([disabled]), #app-modal textarea:not([disabled]), #app-modal a[href]')].filter(node => !node.hidden).map(node => node.id || node.textContent.trim()));
  assert.ok(focusables.length >= 3, 'o modal precisa ter controles focáveis');
  const currentFocus = () => page.evaluate(() => document.activeElement?.id || (document.activeElement?.textContent || '').trim());
  // Campos de data no Chromium consomem vários Tab entre os próprios segmentos,
  // então avançamos até o foco realmente mudar de controle.
  const advanceFocus = async key => {
    const before = await currentFocus();
    for (let attempt = 0; attempt < 6; attempt += 1) {
      await page.keyboard.press(key);
      await page.waitForTimeout(40);
      const now = await currentFocus();
      if (now !== before) return now;
    }
    return currentFocus();
  };
  assert.equal(await currentFocus(), focusables[0], 'o foco inicial precisa ir para o primeiro controle do modal');

  for (let index = 1; index < focusables.length; index += 1) {
    assert.equal(await advanceFocus('Tab'), focusables[index], `Tab precisa avançar para ${focusables[index]}`);
  }
  assert.equal(await advanceFocus('Tab'), focusables[0], 'a retenção cíclica precisa voltar ao primeiro controle');
  assert.equal(await advanceFocus('Shift+Tab'), focusables[focusables.length - 1], 'Shift+Tab no primeiro controle precisa ir ao último');
  for (let index = focusables.length - 2; index >= 0; index -= 1) {
    assert.equal(await advanceFocus('Shift+Tab'), focusables[index], `Shift+Tab precisa retroceder para ${focusables[index]}`);
  }

  assert.equal(await page.evaluate(() => document.querySelector('#app-modal').getAttribute('aria-modal')), 'true');
  assert.equal(await page.evaluate(() => document.querySelector('#app-modal').getAttribute('aria-hidden')), 'false');
  await page.keyboard.press('Escape');
  await page.locator('#app-modal').waitFor({state: 'hidden'});
  assert.equal(await trigger.evaluate(node => document.activeElement === node), true, 'o foco precisa voltar ao acionador');
  assert.equal(await page.evaluate(() => document.querySelector('#app-modal').getAttribute('aria-hidden')), 'true');

  assert.deepEqual(errors, []);
});

test('estrutura acessível: papéis, relações ARIA, regiões vivas e rótulos', {timeout: 120000}, async t => {
  const {page, errors} = await openApp(t);

  const audit = await page.evaluate(() => {
    const tabs = [...document.querySelectorAll('[role="tab"]')];
    return {
      tabCount: tabs.length,
      tablist: document.querySelector('[role="tablist"]')?.getAttribute('aria-label') || '',
      selected: tabs.filter(tab => tab.getAttribute('aria-selected') === 'true').length,
      roving: tabs.filter(tab => tab.getAttribute('tabindex') === '0').length,
      controlsOnSelected: tabs.filter(tab => tab.getAttribute('aria-selected') === 'true' && document.getElementById(tab.getAttribute('aria-controls') || '')).length,
      danglingControls: tabs.filter(tab => tab.hasAttribute('aria-controls') && !document.getElementById(tab.getAttribute('aria-controls'))).length,
      namesMissing: tabs.filter(tab => !(tab.textContent || '').trim()).length,
      liveRegions: [...document.querySelectorAll('[aria-live]')].map(node => `${node.id}:${node.getAttribute('aria-live')}`),
      timerRole: document.getElementById('timer-number')?.getAttribute('role'),
      timerLabel: document.getElementById('timer-number')?.getAttribute('aria-label'),
      noticeRole: document.getElementById('app-notice')?.getAttribute('role'),
      saveStateRole: document.getElementById('save-state')?.getAttribute('role'),
      lang: document.documentElement.lang
    };
  });
  assert.equal(audit.tabCount, 13);
  assert.equal(audit.selected, 1);
  assert.equal(audit.roving, 1);
  assert.equal(audit.controlsOnSelected, 1, 'a aba selecionada precisa apontar para o painel visível');
  assert.equal(audit.danglingControls, 0, 'nenhuma aba pode apontar para um painel ausente');
  assert.equal(audit.namesMissing, 0);
  assert.ok(audit.tablist.length > 0, 'a lista de abas precisa de rótulo acessível');
  assert.equal(audit.timerRole, 'timer');
  assert.ok(audit.timerLabel);
  assert.equal(audit.noticeRole, 'status');
  assert.equal(audit.saveStateRole, 'status');
  assert.equal(audit.lang, 'pt-BR');
  assert.ok(audit.liveRegions.includes('live-region:polite'));
  assert.ok(audit.liveRegions.includes('timer-announcement:assertive'));

  for (const label of ['Hoje', 'Empurrar A', 'Pernas A', 'Caminhada', 'Rotina em casa', 'Evolução', 'Medidas', 'Ciclos', 'Ajustes']) {
    await openTab(page, label);
    await page.waitForTimeout(120);
    const problems = await page.evaluate(() => {
      const report = {duplicateIds: [], unlabeled: [], danglingAria: [], inlineHandlers: 0};
      const seen = new Set();
      document.querySelectorAll('[id]').forEach(node => {
        if (seen.has(node.id)) report.duplicateIds.push(node.id);
        seen.add(node.id);
      });
      document.querySelectorAll('[aria-controls], [aria-labelledby]').forEach(node => {
        ['aria-controls', 'aria-labelledby'].forEach(attribute => {
          const value = node.getAttribute(attribute);
          if (value && !document.getElementById(value)) report.danglingAria.push(`${attribute}=${value}`);
        });
      });
      document.querySelectorAll('button, input, select, textarea, a[href]').forEach(node => {
        if (node.hidden || node.type === 'hidden' || node.offsetParent === null && node.closest('[hidden]')) return;
        const named = node.getAttribute('aria-label') || node.getAttribute('aria-labelledby') || node.getAttribute('title')
          || (node.textContent || '').trim() || node.closest('label') || (node.id && document.querySelector(`label[for="${CSS.escape(node.id)}"]`));
        if (!named) report.unlabeled.push(node.outerHTML.slice(0, 140));
      });
      report.inlineHandlers = document.querySelectorAll('[onclick], [onload], [onerror], [onchange], [onsubmit], [oninput]').length;
      return report;
    });
    assert.deepEqual(problems.duplicateIds, [], `IDs duplicados na aba ${label}`);
    assert.deepEqual(problems.unlabeled, [], `controles sem rótulo na aba ${label}`);
    assert.deepEqual(problems.danglingAria, [], `relações ARIA quebradas na aba ${label}`);
    assert.equal(problems.inlineHandlers, 0, `manipuladores inline na aba ${label}`);
    const panelId = await page.evaluate(() => document.querySelector('#panels [role="tabpanel"]')?.id);
    const labelledBy = await page.evaluate(id => document.getElementById(id)?.getAttribute('aria-labelledby'), panelId);
    assert.equal(labelledBy, panelId.replace('panel-', 'tab-'), `o painel ${panelId} precisa apontar para a própria aba`);
  }

  assert.deepEqual(errors, []);
});

test('identidade grafite mantém superfícies, marca e seleções neutras sem restringir cores semânticas', {timeout: 120000}, async t => {
  const {page, errors} = await openApp(t, {fixedTime: SEGUNDA_FIXA});

  const palette = await page.evaluate(() => {
    const channels = value => {
      const hex = String(value).trim().match(/^#([\da-f]{6})$/i);
      if (hex) return [0, 2, 4].map(offset => parseInt(hex[1].slice(offset, offset + 2), 16));
      const rgb = String(value).match(/^rgba?\(([^)]+)\)$/);
      if (!rgb) return null;
      const parts = rgb[1].split(/[,/]/).map(part => Number.parseFloat(part.trim()));
      if (parts.length > 3 && parts[3] === 0) return [];
      return parts.slice(0, 3);
    };
    const root = getComputedStyle(document.documentElement);
    const tokens = ['--bg', '--elev', '--card', '--card2', '--border', '--control-border', '--text', '--muted', '--dim', '--action'];
    const samples = tokens.map(token => ({name: token, colors: [channels(root.getPropertyValue(token))]}));
    for (const selector of ['.brand h1 span', '.week.on:not(.dl)', '.tab[aria-selected="true"]', '.primary-button']) {
      const nodes = [...document.querySelectorAll(selector)].filter(node => node.getBoundingClientRect().width > 0);
      if (!nodes.length) samples.push({name: selector, colors: [null]});
      for (const node of nodes) {
        const style = getComputedStyle(node);
        for (const property of ['color', 'backgroundColor', 'borderTopColor']) {
          samples.push({name: `${selector}.${property}`, colors: [channels(style[property])]});
        }
        if (style.backgroundImage !== 'none') {
          const colors = [...style.backgroundImage.matchAll(/rgba?\([^)]+\)|#[\da-f]{6}/gi)].map(match => channels(match[0]));
          samples.push({name: `${selector}.backgroundImage`, colors: colors.length ? colors : [null]});
        }
      }
    }
    return samples.map(sample => ({
      name: sample.name,
      invalid: sample.colors.some(color => color === null || color.some(channel => !Number.isFinite(channel))),
      chroma: Math.max(0, ...sample.colors.filter(Boolean).filter(color => color.length).map(color => Math.max(...color) - Math.min(...color)))
    }));
  });

  assert.deepEqual(palette.filter(sample => sample.invalid), [], 'os tokens e componentes da identidade precisam ter cores mensuráveis');
  assert.deepEqual(palette.filter(sample => sample.chroma > 24), [], 'a identidade deve permanecer cinza/grafite, sem recuperar os destaques rosas');
  assert.deepEqual(errors, []);
});

test('refino visual preserva ações, orientações expansíveis e leitura dos seletores', {timeout: 120000}, async t => {
  const {page, errors} = await openApp(t, {fixedTime: SEGUNDA_FIXA, viewport: {width: 390, height: 844}});
  await openTab(page, 'Empurrar A');
  const guide = page.locator('#push_a-effort-guide');
  assert.equal(await guide.evaluate(node => node.open), false);
  const before = await readStoredDocument(page);
  await guide.locator('summary').press('Enter');
  assert.match(await guide.innerText(), /RIR 0 não é obrigatório/);
  assert.equal((await readStoredDocument(page)).revision, before.revision, 'abrir orientação não pode gravar dados');
  const actions = page.locator('.session-actions');
  assert.deepEqual(await actions.locator('button').allTextContents(), ['Iniciar treino', 'Remarcar', 'Pular', 'Cancelar']);
  const layout = await actions.evaluate(node => ({
    display: getComputedStyle(node).display,
    width: node.getBoundingClientRect().width,
    primaryWidth: node.querySelector('.primary-button').getBoundingClientRect().width
  }));
  assert.equal(layout.display, 'grid');
  assert.ok(layout.primaryWidth >= layout.width - 2, 'a ação primária ocupa a linha inteira');
  await actions.getByRole('button', {name: 'Iniciar treino', exact: true}).click();
  await waitStatus(page, 'Iniciado');
  assert.equal(await guide.evaluate(node => node.open), true, 'a orientação aberta deve sobreviver ao redesenho do painel');
  assert.deepEqual(await actions.locator('button').allTextContents(), ['Pausar', 'Finalizar treino', 'Encerrar como parcial', 'Remarcar', 'Pular', 'Cancelar']);
  const rir = page.locator('.set-field-rir select').first();
  await rir.selectOption('5+');
  await page.waitForFunction(() => document.getElementById('save-state').textContent === 'Salvo neste aparelho');
  for (const width of [320, 390, 430, 440, 460, 560, 760]) {
    await page.setViewportSize({width, height: 844});
    assert.equal(await rir.inputValue(), '5+');
    const selector = await rir.evaluate(node => ({
      arrow: getComputedStyle(node.closest('.fieldwrap'), '::after').content,
      padding: parseFloat(getComputedStyle(node).paddingRight),
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth
    }));
    assert.notEqual(selector.arrow, 'none', `o seletor de RIR precisa de um sinal de expansão em ${width}px`);
    assert.ok(selector.padding >= 20, 'o valor não pode ficar sob o chevron');
    assert.equal(selector.overflow, false);
    const repsReadable = await page.locator('.set-row:not(.is-warmup) .set-field-reps input').first().evaluate(node => {
      const style = getComputedStyle(node);
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d');
      context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      return context.measureText(node.value || node.placeholder).width <= node.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) + 1;
    });
    assert.equal(repsReadable, true, `a faixa de repetições não pode ser cortada em ${width}px`);
  }
  for (const clip of await page.locator('.vclip').all()) {
    assert.equal(await clip.evaluate(node => getComputedStyle(node).display), 'block');
  }
  await openTab(page, 'Medidas');
  const form = page.locator('.measurement-form');
  assert.equal(await form.locator('fieldset').count(), 3);
  assert.ok(await form.evaluate(node => parseFloat(getComputedStyle(node).rowGap) >= 16));
  assert.equal(await form.locator('h3').evaluate(node => parseFloat(getComputedStyle(node).marginTop)), 0);
  assert.equal(await form.getByRole('button', {name: 'Salvar medidas', exact: true}).isVisible(), true);
  assert.deepEqual(errors, []);
});

test('contraste das combinações de texto atende ao mínimo aplicável do WCAG AA', {timeout: 150000}, async t => {
  const {page, errors} = await openApp(t);
  await seedSampleData(page);

  const measure = () => page.evaluate(() => {
    const parseColor = value => {
      const match = String(value).match(/rgba?\(([^)]+)\)/);
      if (!match) return null;
      const parts = match[1].split(/[,/]/).map(item => parseFloat(item.trim()));
      return {r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1};
    };
    const channel = value => {
      const ratio = value / 255;
      return ratio <= 0.03928 ? ratio / 12.92 : ((ratio + 0.055) / 1.055) ** 2.4;
    };
    const luminance = color => 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
    const blend = (top, bottom) => ({
      r: top.r * top.a + bottom.r * (1 - top.a),
      g: top.g * top.a + bottom.g * (1 - top.a),
      b: top.b * top.a + bottom.b * (1 - top.a),
      a: 1
    });
    const effectiveBackground = node => {
      let stack = [];
      let current = node;
      while (current && current !== document.documentElement.parentNode) {
        const color = parseColor(getComputedStyle(current).backgroundColor);
        if (color && color.a > 0) {
          stack.push(color);
          if (color.a === 1) break;
        }
        current = current.parentElement;
      }
      let result = {r: 10, g: 9, b: 11, a: 1};
      for (let index = stack.length - 1; index >= 0; index -= 1) result = blend(stack[index], result);
      return result;
    };
    const failures = [];
    document.querySelectorAll('body *').forEach(node => {
      const hasOwnText = [...node.childNodes].some(child => child.nodeType === 3 && child.textContent.trim().length > 0);
      if (!hasOwnText) return;
      const rect = node.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const style = getComputedStyle(node);
      if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) < 0.5) return;
      const color = parseColor(style.color);
      if (!color) return;
      const background = effectiveBackground(node);
      const foreground = color.a < 1 ? blend(color, background) : color;
      const lighter = Math.max(luminance(foreground), luminance(background));
      const darker = Math.min(luminance(foreground), luminance(background));
      const ratio = (lighter + 0.05) / (darker + 0.05);
      const size = parseFloat(style.fontSize);
      const bold = Number(style.fontWeight) >= 700;
      const large = size >= 24 || (bold && size >= 18.66);
      const required = large ? 3 : 4.5;
      if (ratio + 0.005 < required) {
        failures.push({
          selector: `${node.tagName.toLowerCase()}.${String(node.className || '').split(' ').filter(Boolean).join('.')}`,
          text: node.textContent.trim().slice(0, 40),
          ratio: Math.round(ratio * 100) / 100,
          required,
          size
        });
      }
    });
    return failures;
  });

  const seen = new Map();
  for (const label of ['Hoje', 'Empurrar A', 'Pernas A', 'Caminhada', 'Rotina em casa', 'Evolução', 'Medidas', 'Ciclos', 'Ajustes']) {
    await openTab(page, label);
    const guide = page.locator('.session-effort-guide');
    if (await guide.count()) await guide.locator('summary').click();
    await page.waitForTimeout(150);
    for (const failure of await measure()) seen.set(`${label} · ${failure.selector} · ${failure.text}`, failure);
  }
  assert.deepEqual([...seen.entries()].map(([key, value]) => `${key} = ${value.ratio}:1 (mínimo ${value.required})`), []);

  assert.deepEqual(errors, []);
});

test('larguras móveis, zoom de 200%, texto ampliado e movimento reduzido mantêm os fluxos utilizáveis', {timeout: 180000}, async t => {
  const {page, errors} = await openApp(t, {reducedMotion: 'reduce', viewport: {width: 320, height: 800}});

  const noHorizontalOverflow = async (width, step) => {
    const metrics = await page.evaluate(() => {
      const limit = document.documentElement.clientWidth;
      const offenders = [];
      document.querySelectorAll('body *').forEach(node => {
        if (node.closest('.tabs')) return; // a barra de abas rola dentro do próprio contêiner
        const rect = node.getBoundingClientRect();
        if (!rect.width && !rect.height) return;
        if (rect.right > limit + 0.5) {
          offenders.push(`${node.tagName.toLowerCase()}.${String(node.className || '').split(' ').filter(Boolean).join('.')} → ${Math.round(rect.right)}px`);
        }
      });
      return {client: limit, scroll: document.documentElement.scrollWidth, offenders: offenders.slice(0, 6)};
    });
    assert.equal(
      metrics.scroll,
      metrics.client,
      `transbordamento horizontal em ${width}px (${step}): ${metrics.offenders.join(' | ') || 'sem elemento identificado'}`
    );
  };

  // 640 px equivale à largura efetiva de uma janela de 1280 px com zoom de 200%.
  for (const width of [320, 360, 430, 640, 1280]) {
    await page.setViewportSize({width, height: 800});
    await page.waitForTimeout(150);

    await openTab(page, 'Empurrar A');
    await noHorizontalOverflow(width, 'ficha aberta');
    const start = page.getByRole('button', {name: 'Iniciar treino', exact: true});
    if (await start.count()) {
      await start.click();
      await waitStatus(page, 'Iniciado');
    }
    const row = page.locator('.set-row:not(.is-warmup)').first();
    await row.locator('input').nth(0).scrollIntoViewIfNeeded();
    await row.locator('input').nth(0).fill(String(40 + width / 100));
    await row.locator('input').nth(1).fill('12');
    await row.getByRole('button', {name: /^(Concluir|Atualizar) série \d+$/}).click();
    await page.waitForTimeout(400);
    await noHorizontalOverflow(width, 'série concluída');

    await openSetMore(row);
    await row.getByRole('button', {name: 'Iniciar descanso desta série', exact: true}).click();
    assert.equal(await page.locator('#timer-bar').isVisible(), true, `cronômetro invisível em ${width}px`);
    await noHorizontalOverflow(width, 'cronômetro visível');
    await page.locator('#timer-bar').getByRole('button', {name: 'Parar', exact: true}).click();

    await page.getByRole('button', {name: 'Remarcar', exact: true}).click();
    await page.locator('#app-modal').waitFor({state: 'visible'});
    assert.equal(await page.locator('#reschedule-date').isVisible(), true, `campo do modal invisível em ${width}px`);
    await noHorizontalOverflow(width, 'modal aberto');
    await page.keyboard.press('Escape');
    await page.locator('#app-modal').waitFor({state: 'hidden'});

    for (const label of ['Caminhada', 'Medidas', 'Ciclos', 'Ajustes', 'Evolução', 'Hoje']) {
      await openTab(page, label);
      await page.waitForTimeout(120);
      await noHorizontalOverflow(width, `aba ${label}`);
    }
    await openTab(page, 'Caminhada');
    assert.equal(await page.getByRole('button', {name: 'Salvar caminhada', exact: true}).isVisible(), true);
    await openTab(page, 'Medidas');
    assert.equal(await page.locator('input[name="weight"]').isVisible(), true);
    await openTab(page, 'Ajustes');
    assert.equal(await page.getByRole('button', {name: 'Exportar JSON completo', exact: true}).isVisible(), true);
    assert.equal(await page.getByRole('button', {name: 'Exportar JSON criptografado', exact: true}).isVisible(), true);
  }

  // Movimento reduzido precisa desligar transições e a rolagem suave.
  const motion = await page.evaluate(() => ({
    reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
    scrollBehavior: getComputedStyle(document.documentElement).scrollBehavior,
    transition: parseFloat(getComputedStyle(document.querySelector('.tab')).transitionDuration),
    animation: parseFloat(getComputedStyle(document.querySelector('.tab')).animationDuration)
  }));
  assert.equal(motion.reduced, true);
  assert.equal(motion.scrollBehavior, 'auto', 'com movimento reduzido a rolagem suave precisa ser desligada');
  assert.ok(motion.transition <= 0.001, `transição não neutralizada: ${motion.transition}s`);
  assert.ok(motion.animation <= 0.001, `animação não neutralizada: ${motion.animation}s`);

  // Texto ampliado precisa aumentar de fato e continuar sem transbordamento.
  await page.setViewportSize({width: 360, height: 800});
  await openTab(page, 'Medidas');
  const baseLabelSize = await page.locator('#panel-measurements .field > span').first().evaluate(node => parseFloat(getComputedStyle(node).fontSize));
  await openTab(page, 'Ajustes');
  const baseSize = await page.evaluate(() => parseFloat(getComputedStyle(document.body).fontSize));
  await page.locator('input[data-action="setting-toggle"][data-setting="largeText"]').check();
  await page.waitForTimeout(300);
  const largeSize = await page.evaluate(() => parseFloat(getComputedStyle(document.body).fontSize));
  assert.ok(largeSize > baseSize, `texto ampliado não aumentou: ${baseSize} → ${largeSize}`);
  await openTab(page, 'Medidas');
  const largeLabelSize = await page.locator('#panel-measurements .field > span').first().evaluate(node => parseFloat(getComputedStyle(node).fontSize));
  assert.ok(largeLabelSize > baseLabelSize && largeLabelSize >= 14, `o rótulo real não foi ampliado: ${baseLabelSize} → ${largeLabelSize}`);
  for (const label of ['Hoje', 'Empurrar A', 'Caminhada', 'Medidas', 'Ajustes']) {
    await openTab(page, label);
    await page.waitForTimeout(120);
    await noHorizontalOverflow(360, `texto ampliado · ${label}`);
  }

  assert.deepEqual(errors, []);
});

// Servidor com sw.js reescrito sob demanda, para exercitar duas versões reais de cache.
function startVersionedServer(state) {
  const server = http.createServer((request, response) => {
    const requested = new URL(request.url, 'http://127.0.0.1').pathname;
    const relative = requested === '/' ? 'index.html' : decodeURIComponent(requested.slice(1));
    const absolute = path.resolve(ROOT, relative);
    if (!absolute.startsWith(`${ROOT}${path.sep}`)) {
      response.writeHead(403).end('Forbidden');
      return;
    }
    if (state.missing && state.missing.includes(relative)) {
      response.writeHead(404, {'Content-Type': 'text/plain; charset=utf-8'}).end('ausente de propósito');
      return;
    }
    fs.readFile(absolute, (error, bytes) => {
      if (error) {
        response.writeHead(error.code === 'ENOENT' ? 404 : 500, {'Content-Type': 'text/plain; charset=utf-8'}).end(error.message);
        return;
      }
      let body = bytes;
      if (relative === 'sw.js' && state.version) {
        // O sw.js monta o nome do cache por template: `${CACHE_PREFIX}v3.0.1`.
        body = Buffer.from(bytes.toString('utf8').replace(/(\$\{CACHE_PREFIX\})v[\d.]+/, `$1${state.version}`), 'utf8');
      }
      response.writeHead(200, {'Content-Type': MIME[path.extname(absolute)] || 'application/octet-stream', 'Cache-Control': 'no-store'}).end(body);
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

test('manifesto e ícones da PWA existem, têm as dimensões declaradas e o maskable respeita a zona segura', {timeout: 120000}, async t => {
  const {page, baseUrl, errors} = await openApp(t);

  const manifestResponse = await page.request.get(`${baseUrl}manifest.webmanifest`);
  assert.equal(manifestResponse.status(), 200);
  assert.match(manifestResponse.headers()['content-type'], /application\/manifest\+json/);
  const manifest = JSON.parse(await manifestResponse.text());
  assert.equal(manifest.name, 'Treino Hard (Fofo)');
  assert.equal(manifest.short_name, 'Treino Hard');
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.scope, './');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.lang, 'pt-BR');
  assert.ok(manifest.background_color && manifest.theme_color);
  const theme = await page.evaluate(() => ({
    meta: document.querySelector('meta[name="theme-color"]')?.content.toLowerCase(),
    background: getComputedStyle(document.documentElement).getPropertyValue('--bg').trim().toLowerCase()
  }));
  assert.equal(theme.background, '#111315', 'a PWA precisa partir da mesma base grafite da interface');
  assert.equal(manifest.theme_color.toLowerCase(), theme.background, 'o manifesto não pode manter a cor da identidade anterior');
  assert.equal(manifest.background_color.toLowerCase(), theme.background, 'a tela de abertura deve usar o fundo do app');
  assert.equal(theme.meta, theme.background, 'a barra do navegador deve acompanhar a identidade grafite');

  const declared = manifest.icons.map(icon => `${icon.sizes}:${icon.purpose}`);
  assert.ok(declared.includes('192x192:any'), 'falta o ícone 192×192');
  assert.ok(declared.includes('512x512:any'), 'falta o ícone 512×512');
  assert.ok(declared.includes('512x512:maskable'), 'falta a arte maskable');

  for (const icon of manifest.icons) {
    const response = await page.request.get(new URL(icon.src, baseUrl).href);
    assert.equal(response.status(), 200, `${icon.src} respondeu ${response.status()}`);
    assert.match(response.headers()['content-type'], /image\/png/, `${icon.src} não é servido como PNG`);
    const measured = await page.evaluate(source => new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(`${image.naturalWidth}x${image.naturalHeight}`);
      image.onerror = () => reject(new Error(`falha ao carregar ${source}`));
      image.src = source;
    }), icon.src);
    assert.equal(measured, icon.sizes, `${icon.src} tem ${measured} e declara ${icon.sizes}`);
  }

  // O maskable precisa ser realmente preparado: conteúdo dentro do círculo central de 80%.
  const safety = await page.evaluate(async () => {
    const load = source => new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error(source));
      image.src = source;
    });
    const inspect = async source => {
      const image = await load(source);
      const size = image.naturalWidth;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const context = canvas.getContext('2d', {willReadFrequently: true});
      context.drawImage(image, 0, 0);
      const data = context.getImageData(0, 0, size, size).data;
      const corner = [data[4], data[5], data[6]];
      let outside = 0;
      let inside = 0;
      let maxRadius = 0;
      let opaquePixels = 0;
      let pinkPixels = 0;
      const center = size / 2;
      const safeRadius = size * 0.4;
      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
          const offset = (y * size + x) * 4;
          if (data[offset + 3] < 16) continue;
          opaquePixels += 1;
          if (data[offset] - data[offset + 1] > 20 && data[offset + 2] - data[offset + 1] > 5) pinkPixels += 1;
          const distinct = Math.abs(data[offset] - corner[0]) + Math.abs(data[offset + 1] - corner[1]) + Math.abs(data[offset + 2] - corner[2]) > 24;
          if (!distinct) continue;
          const radius = Math.hypot(x - center, y - center);
          if (radius > maxRadius) maxRadius = radius;
          if (radius > safeRadius) outside += 1; else inside += 1;
          const edge = x === 0 || y === 0 || x === size - 1 || y === size - 1;
          if (edge) outside += 1;
        }
      }
      return {size, safeRadius, maxRadius, outside, inside, transparentCorner: data[3] < 16, opaquePixels, pinkPixels};
    };
    return {
      maskable: await inspect('./icon-maskable-512.png'),
      any: await inspect('./icon-512.png'),
      small: await inspect('./icon-192.png'),
      logo: await inspect('./logo.png')
    };
  });

  assert.equal(safety.maskable.outside, 0, `há conteúdo do maskable fora da zona segura (raio máximo ${Math.round(safety.maskable.maxRadius)} de ${safety.maskable.safeRadius})`);
  assert.ok(safety.maskable.inside > 1000, 'o maskable precisa conter o desenho');
  assert.equal(safety.maskable.transparentCorner, false, 'o maskable precisa sangrar a cor de fundo até as bordas');
  assert.ok(safety.any.maxRadius > safety.maskable.maxRadius + 20, 'o maskable não pode ser uma cópia do ícone comum');
  assert.equal(safety.logo.size, 512, 'a logo precisa manter a fonte de 512 pixels');
  for (const [name, image] of Object.entries(safety)) {
    assert.ok(image.opaquePixels > 1000, `${name} precisa conter a arte do ursinho`);
    assert.ok(image.pinkPixels / image.opaquePixels <= 0.001, `${name} ainda contém rosa em ${(image.pinkPixels / image.opaquePixels * 100).toFixed(2)}% dos pixels visíveis`);
  }

  const links = await page.evaluate(() => [...document.querySelectorAll('link[rel~="icon"], link[rel="apple-touch-icon"]')].map(node => node.getAttribute('href')));
  for (const href of links) {
    const response = await page.request.get(new URL(href, baseUrl).href);
    assert.equal(response.status(), 200, `${href} referenciado no HTML respondeu ${response.status()}`);
  }

  assert.deepEqual(errors, []);
});

test('offline: recarregar, registrar série, salvar caminhada, fechar e reabrir', {timeout: 150000}, async t => {
  const {page, context, baseUrl, errors} = await openApp(t, {serviceWorkers: 'allow'});
  await page.evaluate(() => navigator.serviceWorker.ready);
  if (!await page.evaluate(() => Boolean(navigator.serviceWorker.controller))) await reloadApp(page);
  assert.equal(await page.evaluate(() => Boolean(navigator.serviceWorker.controller)), true);

  await context.setOffline(true);
  await reloadApp(page);
  assert.equal(await page.getByRole('heading', {name: 'Treino Hard (Fofo)', exact: true}).isVisible(), true);
  await page.locator('#app-notice').waitFor({state: 'visible', timeout: 8000});
  assert.match(await page.locator('#app-notice').innerText(), /offline/i);

  await openTab(page, 'Empurrar A');
  await page.getByRole('button', {name: 'Iniciar treino', exact: true}).click();
  await waitStatus(page, 'Iniciado');
  const row = page.locator('.set-row:not(.is-warmup)').first();
  await row.locator('input').nth(0).fill('48');
  await row.locator('input').nth(1).fill('14');
  await row.getByRole('button', {name: /^Concluir série \d+$/}).click();
  await page.waitForTimeout(400);
  assert.match(await row.getAttribute('class'), /is-complete/);

  await openTab(page, 'Caminhada');
  await page.locator('input[name="date"]').fill('2026-08-12');
  await page.locator('input[name="durationMinutes"]').fill('26');
  await page.getByRole('button', {name: 'Salvar caminhada', exact: true}).click();
  await page.waitForTimeout(400);

  await openTab(page, 'Evolução');
  await page.waitForTimeout(150);
  assert.equal(await page.locator('#panel-evolution').count(), 1, 'o histórico precisa continuar consultável offline');

  // Fechar e reabrir sem rede.
  await page.close();
  const reopened = await context.newPage();
  const reopenedErrors = [];
  reopened.on('pageerror', error => reopenedErrors.push(`pageerror: ${error.message}`));
  reopened.on('console', message => {
    if (message.type() === 'error') reopenedErrors.push(`console: ${message.text()}`);
  });
  await reopened.goto(baseUrl, {waitUntil: 'domcontentloaded'});
  await waitAppReady(reopened);
  const stored = await readStoredDocument(reopened);
  assert.equal(stored.cardio.length, 1);
  assert.equal(stored.cardio[0].durationMinutes, 26);
  const offlineSet = stored.sessions.find(session => session.workoutId === 'push_a').exercises
    .find(item => item.exerciseId === 'chest_press_machine').sets.filter(set => set.type === 'work')[0];
  assert.equal(offlineSet.load, '48');
  assert.equal(offlineSet.reps, '14');
  assert.equal(offlineSet.status, 'completed');

  await context.setOffline(false);
  await reloadApp(reopened);
  assert.equal((await readStoredDocument(reopened)).cardio.length, 1, 'voltar a ter rede não pode descartar o que foi salvo offline');

  assert.deepEqual(errors.filter(item => !/Failed to fetch|net::ERR/i.test(item)), []);
  assert.deepEqual(reopenedErrors.filter(item => !/Failed to fetch|net::ERR/i.test(item)), []);
});

test('atualização da PWA avisa, espera confirmação, troca de cache e preserva os dados', {timeout: 180000}, async t => {
  // A versão de partida vem do próprio sw.js publicado; a versão seguinte é
  // derivada dela, para o teste não envelhecer a cada publicação.
  const declared = /\$\{CACHE_PREFIX\}v(\d+)\.(\d+)\.(\d+)/.exec(fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8'));
  assert.ok(declared, 'sw.js precisa declarar um cache versionado');
  const baseVersion = `v${declared[1]}.${declared[2]}.${declared[3]}`;
  const nextVersion = `v${declared[1]}.${declared[2]}.${Number(declared[3]) + 1}`;
  const state = {version: baseVersion, missing: []};
  const server = await startVersionedServer(state);
  const baseUrl = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({headless: true, executablePath: CHROME});
  registerBrowserCleanup(t, browser, server);
  const context = await browser.newContext({viewport: {width: 1280, height: 800}, serviceWorkers: 'allow'});
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(`pageerror: ${error.message}`));
  page.on('console', message => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });

  await page.clock.setFixedTime(SEGUNDA_FIXA);
  await page.goto(baseUrl, {waitUntil: 'domcontentloaded'});
  await waitAppReady(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  if (!await page.evaluate(() => Boolean(navigator.serviceWorker.controller))) await reloadApp(page);
  assert.deepEqual(await page.evaluate(() => caches.keys()), [`treino-hard-${baseVersion}`]);

  // Treino em andamento e marcador para provar que ninguém recarregou sozinho.
  await openTab(page, 'Empurrar A');
  await page.getByRole('button', {name: 'Iniciar treino', exact: true}).click();
  await waitStatus(page, 'Iniciado');
  const row = page.locator('.set-row:not(.is-warmup)').first();
  await row.locator('input').nth(0).fill('61');
  await row.locator('input').nth(1).fill('11');
  await row.getByRole('button', {name: /^Concluir série \d+$/}).click();
  await page.waitForTimeout(400);
  await page.evaluate(() => { window.__semRecarga = true; });

  state.version = nextVersion;
  await page.evaluate(() => navigator.serviceWorker.getRegistration().then(registration => registration.update()));

  await page.waitForFunction(
    () => /nova versão do aplicativo está pronta/i.test(document.getElementById('app-notice')?.textContent || ''),
    null,
    {timeout: 30000}
  );
  assert.equal(await page.evaluate(() => window.__semRecarga === true), true, 'o app não pode recarregar antes da confirmação');
  assert.equal(await page.locator('#tab-push_a').getAttribute('aria-selected'), 'true', 'a aba aberta precisa continuar a mesma');
  assert.equal(await page.locator('.set-row:not(.is-warmup)').first().locator('input').nth(0).inputValue(), '61');
  const caches1 = await page.evaluate(() => caches.keys());
  assert.deepEqual(caches1.sort(), [`treino-hard-${baseVersion}`, `treino-hard-${nextVersion}`].sort(), 'a versão nova instala em cache próprio antes de ativar');

  await Promise.all([
    page.waitForNavigation({waitUntil: 'domcontentloaded', timeout: 30000}),
    page.getByRole('button', {name: 'Atualizar agora', exact: true}).click()
  ]);
  await waitAppReady(page);

  assert.equal(await page.evaluate(() => window.__semRecarga === undefined), true, 'a confirmação precisa recarregar a página');
  await page.waitForFunction(async () => (await caches.keys()).length === 1, null, {timeout: 20000});
  assert.deepEqual(await page.evaluate(() => caches.keys()), [`treino-hard-${nextVersion}`], 'o cache antigo precisa ser removido na ativação');
  assert.equal(await page.evaluate(() => Boolean(navigator.serviceWorker.controller)), true);

  const stored = await readStoredDocument(page);
  const preserved = stored.sessions.find(session => session.workoutId === 'push_a').exercises
    .find(item => item.exerciseId === 'chest_press_machine').sets.filter(set => set.type === 'work')[0];
  assert.equal(preserved.load, '61', 'a atualização não pode perder o registro do treino');
  assert.equal(preserved.reps, '11');
  assert.equal(stored.sessions.find(session => session.workoutId === 'push_a').status, 'started');

  assert.deepEqual(errors, []);
});

test('falha de cache do service worker é avisada em vez de silenciada', {timeout: 120000}, async t => {
  const state = {version: 'v3.0.9', missing: ['styles.css']};
  const server = await startVersionedServer(state);
  const baseUrl = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({headless: true, executablePath: CHROME});
  registerBrowserCleanup(t, browser, server);
  const context = await browser.newContext({viewport: {width: 1280, height: 800}, serviceWorkers: 'allow'});
  const page = await context.newPage();

  await page.clock.setFixedTime(SEGUNDA_FIXA);
  await page.goto(baseUrl, {waitUntil: 'domcontentloaded'});
  await waitAppReady(page);
  await page.waitForFunction(
    () => /Falha da PWA/i.test(document.getElementById('app-notice')?.textContent || ''),
    null,
    {timeout: 30000}
  );
  assert.match(await page.locator('#app-notice').innerText(), /Falha da PWA/i);
  assert.match(await page.locator('#app-notice').getAttribute('class'), /is-error/);
  assert.deepEqual(await page.evaluate(() => caches.keys()), [], 'um shell incompleto não pode ficar registrado como cache válido');
  // O aplicativo continua utilizável mesmo sem o pacote offline.
  await openTab(page, 'Empurrar A');
  assert.equal(await page.getByRole('button', {name: 'Iniciar treino', exact: true}).isVisible(), true);
});

// Ficha canônica conferida na interface real, e não apenas no catálogo.
const FICHA_NA_TELA = Object.freeze({
  'Empurrar A': {total: 20, linhas: 20, itens: [
    '1. Supino reto', '2. Supino inclinado', '3. Voador (peck deck)',
    '4. Desenvolvimento na máquina', '5. Elevação lateral com halteres',
    '6. Tríceps testa com halteres', '7. Tríceps na polia com corda'
  ]},
  'Puxar A': {total: 16, linhas: 16, itens: [
    '1. Puxada frontal com pegada supinada', '2. Remada sentada com triângulo',
    '3. Remada unilateral na máquina',
    '4. Crucifixo invertido no aparelho', '5. Rosca direta com barra W', '6. Rosca martelo em pé'
  ]},
  'Pernas A': {total: 15, linhas: 15, itens: [
    '1. Alongamento de adutores em borboleta', '2. Mobilidade de quadril em borboleta',
    '3. Alongamento de posterior da coxa sentado', '4. Mobilidade de tornozelo',
    '5. Agachamento', '6. Leg press 45°', '7. Cadeira extensora', '8. Flexora',
    '9. Panturrilha em pé ou no leg press'
  ]},
  'Empurrar B': {total: 20, linhas: 20, itens: [
    '1. Supino reto', '2. Supino inclinado', '3. Voador (peck deck)',
    '4. Desenvolvimento na máquina', '5. Elevação lateral com halteres',
    '6. Tríceps testa ou extensão acima da cabeça', '7. Tríceps na polia com corda'
  ]},
  'Puxar B': {total: 16, linhas: 16, itens: [
    '1. Puxada frontal com pegada neutra', '2. Remada sentada ou articulada',
    '3. Remada unilateral na máquina',
    '4. Crucifixo invertido no aparelho', '5. Rosca direta com barra W', '6. Rosca martelo em pé'
  ]},
  'Pernas B': {total: 15, linhas: 15, itens: [
    '1. Alongamento de adutores em borboleta', '2. Mobilidade de quadril em borboleta',
    '3. Alongamento de posterior da coxa sentado', '4. Mobilidade de tornozelo',
    '5. Levantamento terra com barra', '6. Leg press 45°', '7. Flexora',
    '8. Cadeira extensora', '9. Panturrilha sentada'
  ]}
});

test('ficha canônica aparece na interface dos seis treinos', {timeout: 180000}, async t => {
  const {page, errors} = await openApp(t);

  for (const [aba, esperado] of Object.entries(FICHA_NA_TELA)) {
    await openTab(page, aba);
    await page.waitForTimeout(120);
    const titulos = await page.locator('#panels article.section-card .card-title h3').allInnerTexts();
    assert.deepEqual(titulos.map(item => item.trim()), esperado.itens, `lista ou ordem divergente em ${aba}`);
    assert.equal(await page.locator('#panels .set-row:not(.is-warmup)').count(), esperado.linhas, `séries de trabalho divergentes em ${aba}`);
    assert.match(await page.locator('#panels .card p').first().innerText(), new RegExp(`${esperado.total} séries de trabalho planejadas`), `volume anunciado divergente em ${aba}`);
    const texto = await page.locator('#panels').innerText();
    assert.doesNotMatch(texto, /stiff|romen/i, `exercício proibido visível em ${aba}`);
  }

  // Remada unilateral: um único cartão com chips de lado e três séries por lado.
  await openTab(page, 'Puxar A');
  const unilateral = page.locator('#panels article.section-card').filter({hasText: 'Remada unilateral na máquina'});
  assert.equal(await unilateral.count(), 1, 'o exercício unilateral não pode duplicar o cartão');
  const chipsLado = unilateral.locator('button[data-action="side-pick"]');
  assert.deepEqual(
    (await chipsLado.allInnerTexts()).map(item => item.trim()),
    ['Direito 0/3', 'Esquerdo 0/3'],
    'os chips mostram o progresso de cada lado'
  );
  assert.equal(await chipsLado.nth(0).getAttribute('aria-pressed'), 'true', 'o lado direito abre selecionado');
  assert.equal(await unilateral.locator('.set-row:not(.is-warmup)').count(), 3, 'três séries por lado');

  // Cada lado guarda a própria máquina e as cargas não se misturam.
  await unilateral.getByText('Detalhes do exercício', {exact: true}).click();
  await unilateral.locator('input[data-field="machineId"]').fill('articulada direita');
  await page.waitForTimeout(300);
  await chipsLado.nth(1).click();
  await page.waitForTimeout(300);
  assert.equal(await chipsLado.nth(1).getAttribute('aria-pressed'), 'true');
  assert.equal(await unilateral.locator('.set-row:not(.is-warmup)').count(), 3);
  await unilateral.getByText('Detalhes do exercício', {exact: true}).click();
  assert.equal(await unilateral.locator('input[data-field="machineId"]').inputValue(), '', 'o lado esquerdo tem registro próprio');
  await unilateral.locator('input[data-field="machineId"]').fill('articulada esquerda');
  await page.keyboard.press('Tab');
  await page.waitForTimeout(400);

  const armazenado = await readStoredDocument(page);
  const registros = armazenado.sessions.find(session => session.workoutId === 'pull_a').exercises
    .filter(log => log.exerciseId === 'unilateral_row_machine');
  assert.deepEqual(registros.map(log => log.side).sort(), ['left', 'right']);
  assert.equal(new Set(registros.map(log => log.id)).size, 2);
  assert.equal(registros.find(log => log.side === 'right').machineId, 'articulada direita');
  assert.equal(registros.find(log => log.side === 'left').machineId, 'articulada esquerda');

  // Tríceps de Empurrar B oferece as duas execuções da ficha.
  await openTab(page, 'Empurrar B');
  const triceps = page.locator('#panels article.section-card').filter({hasText: 'Tríceps testa ou extensão acima da cabeça'});
  assert.equal(await triceps.count(), 1);
  const chips = triceps.locator('button[data-action="variation-pick"]');
  assert.deepEqual(
    (await chips.allInnerTexts()).map(item => item.trim()),
    ['Extensão acima da cabeça', 'Tríceps testa com halteres']
  );
  assert.equal(await chips.nth(0).getAttribute('aria-pressed'), 'true');
  await chips.nth(1).click();
  await page.waitForTimeout(400);
  assert.equal(
    (await readStoredDocument(page)).sessions.find(session => session.workoutId === 'push_b').exercises
      .find(log => log.exerciseId === 'triceps_overhead').variationId,
    'skull_crusher'
  );

  // Periodização visível: semana 1 e semana 7 nas metas dos cartões.
  await openTab(page, 'Empurrar A');
  assert.match(await page.locator('#panels article.section-card').first().innerText(), /3 × 12–15 reps · RIR 3/);
  await page.locator('button[data-action="cycle-week-set"][data-week="7"]').click();
  await page.waitForTimeout(500);
  await openTab(page, 'Empurrar A');
  assert.match(await page.locator('#panels article.section-card').first().innerText(), /3 × 6–8 reps · RIR 1–2/);
  await openTab(page, 'Pernas B');
  assert.match(await page.locator('#panels article.section-card').filter({hasText: 'Levantamento terra'}).innerText(), /2 × 4–6 reps · RIR 2–3/);

  assert.deepEqual(errors, []);
});

test('versão do app e esquema aparecem em Ajustes e no rodapé', {timeout: 90000}, async t => {
  const {page, errors} = await openApp(t);
  const esperada = fs.readFileSync(path.join(ROOT, 'js/core.js'), 'utf8').match(/APP_VERSION = '([^']+)'/)[1];
  const esquema = fs.readFileSync(path.join(ROOT, 'js/core.js'), 'utf8').match(/SCHEMA_VERSION = (\d+)/)[1];

  await openTab(page, 'Ajustes');
  await page.locator('#about-card').waitFor({state: 'visible'});
  const sobre = await page.locator('#about-card').innerText();
  assert.match(sobre, /Treino Hard \(Fofo\)/);
  assert.equal(await page.locator('#about-card [data-about="app-version"]').innerText(), esperada);
  assert.equal(await page.locator('#about-card [data-about="schema"]').innerText(), esquema);
  assert.match(sobre, /Cache do pacote offline/);
  assert.match(await page.locator('#footer-version').innerText(), new RegExp(`versão ${esperada.replace(/\./g, '\\.')} · esquema ${esquema}`));

  assert.deepEqual(errors, []);
});

// Caminho real de atualização de quem já tinha a versão 2.2 instalada como PWA.
// A 2.2 é reconstruída a partir do commit publicado anteriormente.
test('quem tem a 2.2 instalada recebe a 3.x e mantém o histórico legado', {timeout: 240000}, async t => {
  const {execFileSync} = require('node:child_process');
  const os = require('node:os');
  const legacyRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'treino-hard-v22-'));
  t.after(() => fs.rmSync(legacyRoot, {recursive: true, force: true}));
  for (const file of ['index.html', 'sw.js', 'manifest.webmanifest', 'logo.png']) {
    const bytes = execFileSync('git', ['show', `ad2e552:${file}`], {cwd: ROOT, maxBuffer: 64 * 1024 * 1024, encoding: 'buffer'});
    fs.writeFileSync(path.join(legacyRoot, file), bytes);
  }
  assert.match(fs.readFileSync(path.join(legacyRoot, 'sw.js'), 'utf8'), /treino-hard-v2\.2/);

  const state = {root: legacyRoot};
  const server = await new Promise(resolve => {
    const instance = http.createServer((request, response) => {
      const requested = new URL(request.url, 'http://127.0.0.1').pathname;
      const relative = requested === '/' ? 'index.html' : decodeURIComponent(requested.slice(1));
      fs.readFile(path.resolve(state.root, relative), (error, bytes) => {
        if (error) {
          response.writeHead(404, {'Content-Type': 'text/plain; charset=utf-8'}).end(error.message);
          return;
        }
        response.writeHead(200, {'Content-Type': MIME[path.extname(relative)] || 'application/octet-stream', 'Cache-Control': 'no-store'}).end(bytes);
      });
    });
    instance.listen(0, '127.0.0.1', () => resolve(instance));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}/`;

  const browser = await chromium.launch({headless: true, executablePath: CHROME});
  registerBrowserCleanup(t, browser, server);
  const context = await browser.newContext({viewport: {width: 1280, height: 800}, serviceWorkers: 'allow'});

  // 1. Versão antiga instalada, com dados reais do esquema 9.
  const antiga = await context.newPage();
  await antiga.clock.setFixedTime(SEGUNDA_FIXA);
  await antiga.goto(baseUrl, {waitUntil: 'domcontentloaded'});
  await antiga.evaluate(() => navigator.serviceWorker.ready);
  // A 2.2 recarrega sozinha quando o service worker assume o controle — o
  // comportamento que a 3.x corrigiu. Espera passar para ter contexto estável.
  await antiga.waitForTimeout(1500);
  await antiga.goto(baseUrl, {waitUntil: 'domcontentloaded'});
  await antiga.evaluate(() => navigator.serviceWorker.ready);
  await antiga.evaluate(() => {
    localStorage.setItem('jovilite_data', JSON.stringify({
      1: {1: {a_puxada_supinada: {done: true, sets: [{kg: 40, reps: 12}, {kg: 40, reps: 11}]},
              a_remada_smith: {done: true, sets: [{kg: 30, reps: 10}]}}}
    }));
    localStorage.setItem('jovilite_body_measurements', JSON.stringify([{date: '2026-07-01', weight: 112, arm: 39}]));
    localStorage.setItem('jovilite_cycle_started', '2026-06-01T09:00:00.000Z');
  });
  assert.deepEqual(await antiga.evaluate(() => caches.keys()), ['treino-hard-v2.2'], 'a 2.2 precisa estar em cache');

  // 2. Publicação da versão nova na mesma origem.
  state.root = ROOT;
  await antiga.evaluate(() => navigator.serviceWorker.getRegistration().then(registration => registration.update()));
  await antiga.waitForFunction(async () => (await caches.keys()).length >= 2, null, {timeout: 30000});

  // 3. Outra janela mantém o worker antigo ativo. Fechar o último cliente
  // permitiria ativação automática legítima, tornando aleatória a expectativa
  // de um aviso de worker em espera na página nova.
  const nova = await context.newPage();
  await nova.clock.setFixedTime(SEGUNDA_FIXA);
  const erros = [];
  nova.on('pageerror', error => erros.push(`pageerror: ${error.message}`));
  nova.on('console', message => {
    if (message.type() === 'error') erros.push(`console: ${message.text()}`);
  });
  await nova.goto(baseUrl, {waitUntil: 'domcontentloaded'});
  await waitAppReady(nova);

  // O service worker da 2.2 busca a navegação na rede antes do cache, então a
  // interface nova já aparece; o worker antigo, porém, continua no controle e o
  // novo fica em espera. É exatamente aí que o aviso de atualização precisa
  // existir, em vez de um reload forçado no meio de um treino.
  const esperada = fs.readFileSync(path.join(ROOT, 'js/core.js'), 'utf8').match(/APP_VERSION = '([^']+)'/)[1];
  await openTab(nova, 'Ajustes');
  await nova.locator('#about-card').waitFor({state: 'visible'});
  assert.equal(await nova.locator('#about-card [data-about="app-version"]').innerText(), esperada, 'a interface nova precisa aparecer ao reabrir');

  await nova.waitForFunction(
    () => /nova versão do aplicativo está pronta/i.test(document.getElementById('app-notice')?.textContent || ''),
    null,
    {timeout: 30000}
  );
  await Promise.all([
    nova.waitForNavigation({waitUntil: 'domcontentloaded', timeout: 30000}),
    nova.getByRole('button', {name: 'Atualizar agora', exact: true}).click()
  ]);
  await waitAppReady(nova);
  assert.equal(await nova.evaluate(() => Boolean(navigator.serviceWorker.controller)), true);
  await antiga.close();

  let caches1 = [];
  for (let tentativa = 0; tentativa < 60; tentativa += 1) {
    caches1 = await nova.evaluate(() => caches.keys());
    if (caches1.length === 1) break;
    await nova.waitForTimeout(500);
  }
  assert.deepEqual(caches1, [`treino-hard-v${esperada}`], 'só o cache da versão nova pode sobrar depois de atualizar');

  // 4. O histórico do esquema 9 vira ciclo legado, sem virar treino atual.
  const documento = await readStoredDocument(nova);
  assert.equal(documento.schemaVersion, 17);
  assert.equal(documento.legacyCycles.length >= 1, true, 'o ciclo ABC precisa ser preservado');
  const registros = documento.legacyCycles.flatMap(cycle => cycle.records);
  assert.equal(registros.length >= 2, true);
  const supinada = registros.find(record => record.legacyExerciseId === 'a_puxada_supinada');
  assert.equal(supinada.canonicalId, 'pulldown_supinated');
  assert.equal(supinada.sets.map(set => `${set.load}x${set.reps}`).join(','), '40x12,40x11');
  const ambiguo = registros.find(record => record.legacyExerciseId === 'a_remada_smith');
  assert.equal(ambiguo.mappingStatus, 'ambiguous', 'IDs ambíguos continuam ambíguos');
  assert.equal(ambiguo.canonicalId, '', 'ID ambíguo não pode virar exercício atual');
  assert.equal(documento.measurements.length, 1);
  assert.equal(documento.measurements[0].armLeft, '39');
  assert.equal(documento.measurements[0].armRight, '39');
  assert.ok(documento.measurements[0].quality.warnings.includes('legacy_single_arm_copied_to_both_sides'));
  assert.equal(documento.sessions.length, 6, 'a semana nova é criada sem apagar o legado');

  // 5. A fonte bruta anterior continua recuperável.
  await openTab(nova, 'Ajustes');
  await nova.waitForTimeout(600);
  assert.ok(await nova.getByRole('button', {name: 'Exportar arquivo bruto', exact: true}).count() >= 1, 'a fonte local anterior precisa ficar recuperável');

  assert.deepEqual(erros, []);
});

test('preferências de lado mudam a ordem e novas sessões sem remodelar registros existentes', {timeout: 120000}, async t => {
  const {page, errors} = await openApp(t, {fixedTime: SEGUNDA_FIXA});
  const initial = await readStoredDocument(page);
  assert.deepEqual(initial.settings.sideTracking, {enabled: true, affectedSide: 'right'});
  await openTab(page, 'Pernas A');
  const card = page.locator('#exercicio-leg_press_45');
  assert.deepEqual(await card.locator('[data-action="side-pick"][aria-pressed]').evaluateAll(items => items.map(item => item.dataset.side)), ['right', 'left']);
  await openTab(page, 'Ajustes');
  let revision = (await readStoredDocument(page)).revision;
  await page.locator('[data-action="setting-affected-side"]').selectOption('left');
  let stored = await waitForStoredRevision(page, revision);
  assert.deepEqual(stored.sessions, initial.sessions, 'mudar a preferência não regrava os registros');
  await openTab(page, 'Pernas A');
  assert.deepEqual(await card.locator('[data-action="side-pick"][aria-pressed]').evaluateAll(items => items.map(item => item.dataset.side)), ['left', 'right']);
  assert.equal(await card.locator('[data-action="side-pick"][aria-pressed="true"]').getAttribute('data-side'), 'left');
  await openTab(page, 'Ajustes');
  revision = stored.revision;
  await page.locator('[data-action="setting-side-tracking"]').uncheck();
  stored = await waitForStoredRevision(page, revision);
  assert.equal(stored.settings.sideTracking.enabled, false);
  assert.deepEqual(stored.sessions, initial.sessions, 'desligar acompanhamento também preserva as sessões antigas');
  await reloadApp(page);
  assert.deepEqual((await readStoredDocument(page)).sessions, initial.sessions);
  await page.clock.setFixedTime(new Date(2026, 7, 17, 8));
  await reloadApp(page);
  const next = await readStoredDocument(page);
  const newLegs = next.sessions.find(item => item.workoutId === 'legs_a' && item.plannedDate === '2026-08-19');
  assert.ok(newLegs);
  assert.deepEqual(newLegs.exercises.filter(item => item.exerciseId === 'leg_press_45').map(item => item.side), ['bilateral']);
  for (const old of initial.sessions) assert.deepEqual(next.sessions.find(item => item.id === old.id), old);
  assert.deepEqual(errors, []);
});

test('leg press e extensora trocam cardinalidade somente antes de qualquer registro', {timeout: 150000}, async t => {
  const {page, errors} = await openApp(t, {fixedTime: SEGUNDA_FIXA});
  await openTab(page, 'Pernas A');
  for (const exerciseId of ['leg_press_45', 'leg_extension']) {
    const card = page.locator(`#exercicio-${exerciseId}`);
    let before = await readStoredDocument(page);
    await card.locator('[data-action="variation-pick"][data-variation-id="machine_unspecified"]').click();
    let stored = await waitForStoredRevision(page, before.revision);
    let logs = stored.sessions.find(item => item.workoutId === 'legs_a').exercises.filter(item => item.exerciseId === exerciseId);
    assert.deepEqual(logs.map(item => item.side), ['bilateral']);
    assert.equal(await card.locator('[data-action="side-pick"][aria-pressed]').count(), 0);
    before = stored;
    await card.locator('[data-action="variation-pick"][data-variation-id="machine_unilateral"]').click();
    stored = await waitForStoredRevision(page, before.revision);
    logs = stored.sessions.find(item => item.workoutId === 'legs_a').exercises.filter(item => item.exerciseId === exerciseId);
    assert.deepEqual(logs.map(item => item.side).sort(), ['left', 'right']);
    assert.equal(logs.every(item => item.sideModeSnapshot === 'unilateral'), true);
    const videoText = await card.innerText();
    if (exerciseId === 'leg_press_45') {
      assert.match(videoText, /Fernando Maradona/, 'o leg press unilateral deve oferecer sua demonstração específica');
      assert.doesNotMatch(videoText, /GUIA DO MOVIMENTO-BASE/i);
    } else {
      assert.match(videoText, /Foco30Dias/, 'a extensora unilateral deve oferecer sua demonstração específica');
      assert.doesNotMatch(videoText, /GUIA DO MOVIMENTO-BASE/i);
      assert.equal(await card.locator('[data-action="open-video"]').getAttribute('data-video-key'), 'leg_extension_unilateral');
    }
    const input = card.locator('.set-row:not(.is-warmup) .set-field-load input').first();
    before = stored;
    await input.fill('20');
    await input.blur();
    stored = await waitForStoredRevision(page, before.revision);
    const beforeAttempt = stored.sessions.find(item => item.workoutId === 'legs_a');
    await card.locator('[data-action="variation-pick"][data-variation-id="machine_unspecified"]').click();
    await page.waitForFunction(() => /Já existem registros neste exercício/.test(document.getElementById('app-notice').textContent));
    assert.deepEqual((await readStoredDocument(page)).sessions.find(item => item.id === beforeAttempt.id), beforeAttempt);
    assert.equal(await card.locator('[data-action="side-pick"][aria-pressed]').count(), 2);
  }
  await reloadApp(page);
  assert.deepEqual(errors, []);
});

test('execução e carga anterior permanecem independentes por lado, inclusive após concluir o primeiro', {timeout: 180000}, async t => {
  const {page, errors} = await openApp(t, {fixedTime: SEGUNDA_FIXA});
  await openTab(page, 'Puxar A');
  await page.getByRole('button', {name: 'Iniciar treino', exact: true}).click();
  await waitStatus(page, 'Iniciado');
  const card = page.locator('#exercicio-unilateral_row_machine');
  await fillSideWorkSets(page, card, 20, 15, 3);
  assert.equal(await card.getByRole('button', {name: 'Ir para o lado esquerdo', exact: true}).count(), 1);
  assert.doesNotMatch(await card.getAttribute('class'), /\bdone\b/, 'o primeiro lado não conclui o exercício todo');
  const feedback = card.locator('details[id^="execution-feedback-"]');
  await feedback.locator('summary').click();
  let before = await readStoredDocument(page);
  await feedback.locator('[data-action="execution-flag"][data-flag="controlDifficulty"]').check();
  let stored = await waitForStoredRevision(page, before.revision);
  await feedback.locator('[data-action="execution-note"]').fill('Controle registrado somente à direita.');
  await feedback.locator('[data-action="execution-note"]').blur();
  await waitForStoredRevision(page, stored.revision);
  assert.match(await card.locator('.recommendation').getAttribute('class'), /is-review/);
  await card.locator('[data-action="side-pick"][aria-pressed][data-side="left"]').click();
  await fillSideWorkSets(page, card, 30, 15, 3);
  assert.match(await card.getAttribute('class'), /\bdone\b/);
  assert.match(await card.locator('.recommendation').getAttribute('class'), /is-increase/, 'a dificuldade direita não se atribui automaticamente à esquerda');
  before = await readStoredDocument(page);
  await page.getByRole('button', {name: 'Encerrar como parcial', exact: true}).click();
  await page.locator('#app-modal').getByRole('button', {name: 'Encerrar como parcial', exact: true}).click();
  stored = await waitForStoredRevision(page, before.revision);
  await fecharResumo(page);
  const finished = stored.sessions.find(item => item.workoutId === 'pull_a');
  const right = finished.exercises.find(item => item.exerciseId === 'unilateral_row_machine' && item.side === 'right');
  const left = finished.exercises.find(item => item.exerciseId === 'unilateral_row_machine' && item.side === 'left');
  assert.equal(right.executionFeedback.controlDifficulty, true);
  assert.equal(right.executionFeedback.note, 'Controle registrado somente à direita.');
  assert.equal(left.executionFeedback, null);
  assert.equal(stored.progressionDecisions.find(item => item.sessionId === finished.id && item.exerciseId === right.exerciseId && item.side === 'right').recommendation, 'review');
  assert.equal(stored.progressionDecisions.find(item => item.sessionId === finished.id && item.exerciseId === right.exerciseId && item.side === 'left').recommendation, 'increase');
  await page.clock.setFixedTime(new Date(2026, 7, 17, 8));
  await reloadApp(page);
  await openTab(page, 'Puxar A');
  for (const [side, expectedLoad] of [['right', '20'], ['left', '30']]) {
    await card.locator(`[data-action="side-pick"][aria-pressed][data-side="${side}"]`).click();
    before = await readStoredDocument(page);
    await card.getByRole('button', {name: '↩ Copiar anterior', exact: true}).click();
    stored = await waitForStoredRevision(page, before.revision);
    const current = stored.sessions.find(item => item.workoutId === 'pull_a' && item.plannedDate === '2026-08-18');
    const copied = current.exercises.find(item => item.exerciseId === 'unilateral_row_machine' && item.side === side);
    assert.equal(copied.executionFeedback, null, 'copiar carga não copia feedback');
    for (const set of copied.sets.filter(item => item.type === 'work')) {
      assert.equal(set.load, expectedLoad);
      assert.equal(set.reps, '');
      assert.equal(set.rir, '');
      assert.equal(set.status, '');
      assert.equal(set.completedAt, '');
    }
  }
  assert.deepEqual(errors, []);
});

test('check após pernas salva em sessões parciais e completas sem reabrir nem alterar séries', {timeout: 150000}, async t => {
  const {page, errors} = await openApp(t, {fixedTime: new Date(2026, 7, 12, 8)});
  for (const status of ['partial', 'completed']) {
    const document = await readStoredDocument(page);
    const session = document.sessions.find(item => item.workoutId === 'legs_a');
    Object.assign(session, {status, actualDate: session.plannedDate, startedAt: `${session.plannedDate}T10:00:00.000Z`, completedAt: `${session.plannedDate}T11:00:00.000Z`, durationSeconds: 3600, postLegCheck: null});
    session.exercises.forEach(log => {
      log.completed = true;
      log.sets.forEach(set => Object.assign(set, {load: '20', reps: String(log.prescriptionSnapshot.max || 10), rir: '3', status: 'completed', completedAt: session.completedAt}));
    });
    if (status === 'partial') {
      const last = session.exercises.at(-1);
      last.completed = false;
      Object.assign(last.sets.at(-1), {load: '', reps: '', rir: '', status: '', completedAt: ''});
    }
    await writeStoredDocument(page, document);
    await reloadApp(page);
    await openTab(page, 'Pernas A');
    const before = await readStoredDocument(page);
    const frozen = before.sessions.find(item => item.id === session.id);
    assert.equal(await page.locator('#panel-legs_a').getAttribute('aria-readonly'), 'true');
    const card = page.locator('#exercicio-leg_press_45');
    assert.equal(await card.locator('.set-field-load input').first().isDisabled(), true);
    // Mesmo forçando um controle encerrado a emitir evento, a defesa central
    // precisa preservar o registro; o check tem autorização separada e estreita.
    await card.locator('[data-action="execution-flag"]').first().evaluate(input => {
      input.disabled = false;
      input.checked = true;
      input.dispatchEvent(new Event('change', {bubbles: true}));
    });
    await page.waitForFunction(() => /sessão está encerrada/i.test(document.getElementById('app-notice').textContent));
    assert.deepEqual((await readStoredDocument(page)).sessions.find(item => item.id === session.id), frozen);
    const details = page.locator(`[id="post-leg-check-${session.id}"]`);
    await details.locator('summary').click();
    const form = details.locator('form[data-form="post-leg-check"]');
    await form.locator('[name="noRelevantChange"]').check();
    await form.locator('[name="rightCalfPain"]').check();
    assert.equal(await form.locator('[name="noRelevantChange"]').isChecked(), false);
    await form.locator('[name="note"]').fill(`Registro após sessão ${status}.`);
    await form.getByRole('button', {name: 'Salvar check após pernas', exact: true}).click();
    const saved = await waitForStoredRevision(page, before.revision);
    const checked = saved.sessions.find(item => item.id === session.id);
    assert.equal(checked.status, status);
    assert.deepEqual(checked.exercises, frozen.exercises);
    assert.deepEqual(checked.workoutSnapshot, frozen.workoutSnapshot);
    assert.equal(checked.postLegCheck.rightCalfPain, true);
    assert.equal(checked.postLegCheck.noRelevantChange, false);
    assert.equal(checked.postLegCheck.note, `Registro após sessão ${status}.`);
    assert.ok(checked.postLegCheck.savedAt);
    const decisions = saved.progressionDecisions.filter(item => item.sessionId === session.id);
    assert.ok(decisions.length > 0);
    assert.equal(decisions.every(item => item.recommendation === 'review'), true);
    await reloadApp(page);
    assert.deepEqual((await readStoredDocument(page)).sessions.find(item => item.id === session.id).postLegCheck, checked.postLegCheck);
  }
  const cancelled = await readStoredDocument(page);
  cancelled.sessions.find(item => item.workoutId === 'legs_a').status = 'cancelled';
  await writeStoredDocument(page, cancelled);
  await reloadApp(page);
  await openTab(page, 'Pernas A');
  assert.equal(await page.locator('form[data-form="post-leg-check"]').count(), 0, 'cancelamento não apresenta check de treino executado');
  assert.deepEqual(errors, []);
});

test('medidas por lado exibem valores absolutos, diferença de 3,5 cm e 5,7% sem inferência clínica', {timeout: 120000}, async t => {
  const {page, errors} = await openApp(t, {fixedTime: SEGUNDA_FIXA, viewport: {width: 390, height: 844}});
  await openTab(page, 'Medidas');
  const form = page.locator('form[data-form="measurement"]');
  await form.locator('[name="thighRight"]').fill('58');
  await form.locator('[name="thighLeft"]').fill('61.5');
  const before = await readStoredDocument(page);
  await form.locator('button[type="submit"]').click();
  await waitForStoredRevision(page, before.revision);
  const pair = page.locator('#measurement-pair-thigh');
  await pair.locator('summary').click();
  assert.deepEqual(await pair.locator('thead th').allTextContents(), ['Data', 'Direito (cm)', 'Esquerdo (cm)', 'Diferença (cm)', 'Diferença (%)']);
  assert.deepEqual(await pair.locator('tbody tr').first().locator('td').allTextContents(), ['58', '61,5', '3,5', '5,7%']);
  assert.match(await page.locator('.measurement-side-history').innerText(), /Circunferência não mede força nem composição corporal/);
  assert.doesNotMatch(await pair.innerText(), /assimetria (grave|moderada)|risco alto|diagnóstico de/i);
  await form.locator('[name="date"]').fill('2026-08-11');
  await form.locator('[name="thighRight"]').fill('59');
  await form.locator('[name="thighLeft"]').fill('');
  const revision = (await readStoredDocument(page)).revision;
  await form.locator('button[type="submit"]').click();
  await waitForStoredRevision(page, revision);
  if (!(await pair.evaluate(node => node.open))) await pair.locator('summary').click();
  assert.deepEqual(await pair.locator('tbody tr').first().locator('td').allTextContents(), ['59', 'Não informado', 'Sem par direto', 'Sem par direto']);
  assert.match(await pair.innerText(), /\+1 cm/);
  assert.match(await pair.innerText(), /São necessárias duas medições diretas deste lado/);
  const geometry = await page.evaluate(() => ({width: window.innerWidth, document: document.documentElement.scrollWidth}));
  assert.ok(geometry.document <= geometry.width + 1, 'a tabela rola dentro do próprio quadro sem alargar a página móvel');
  await reloadApp(page);
  await openTab(page, 'Medidas');
  await pair.locator('summary').click();
  assert.equal(await pair.locator('tbody tr').count(), 2);
  assert.deepEqual(errors, []);
});

test('a ficha histórica renderiza seu próprio retrato mesmo com nome e cardinalidade diferentes do catálogo', {timeout: 120000}, async t => {
  const {page, errors} = await openApp(t, {fixedTime: SEGUNDA_FIXA});
  const document = await readStoredDocument(page);
  const session = document.sessions.find(item => item.workoutId === 'push_a');
  session.status = 'partial';
  session.actualDate = session.plannedDate;
  session.startedAt = `${session.plannedDate}T10:00:00.000Z`;
  session.completedAt = `${session.plannedDate}T11:00:00.000Z`;
  session.durationSeconds = 3600;
  const removed = session.workoutSnapshot.exercises.pop();
  session.workoutSnapshot.workSetTotal -= removed.workSets;
  session.exercises = session.exercises.filter(item => item.exerciseId !== removed.id);
  session.workoutSnapshot.exercises[0].name = 'Supino do retrato histórico preservado';
  session.workoutSnapshot.label = 'Empurrar A — ficha anterior';
  const archive = await page.evaluate(value => {
    const state = THFCore.migratePayload(value);
    return state.archives[0];
  }, readLegacyState(12));
  archive.sessions[0].workoutSnapshot.label = 'Pernas B — retrato arquivado';
  document.archives.push(archive);
  await writeStoredDocument(page, document);
  await reloadApp(page);
  await openTab(page, 'Empurrar A');
  assert.equal(await page.locator('#exercicio-chest_press_machine h3').innerText(), '1. Supino do retrato histórico preservado');
  assert.equal(await page.locator(`#exercicio-${removed.id}`).count(), 0, 'o catálogo atual não pode preencher artificialmente o exercício ausente no retrato');
  assert.equal(await page.locator('#panel-push_a').getAttribute('aria-readonly'), 'true');
  assert.match(await page.locator('#panel-push_a').innerText(), /Empurrar A — ficha anterior/);
  await openTab(page, 'Ciclos');
  await page.locator('#panel-cycles details.timeline-item > summary').first().click();
  assert.match(await page.locator('#panel-cycles').innerText(), /Pernas B — retrato arquivado/);
  await reloadApp(page);
  const saved = await readStoredDocument(page);
  assert.deepEqual(saved.sessions.find(item => item.id === session.id), session);
  assert.deepEqual(saved.archives.find(item => item.id === archive.id), archive);
  assert.deepEqual(errors, []);
});

test('atualização física 12 para 13 preserva registros reais, recuperação e backup após dois reloads', {timeout: 120000}, async t => {
  const {page, errors} = await openApp(t, {fixedTime: new Date(2026, 7, 30, 8)});
  const old = readLegacyState(12);
  await writeStoredDocument(page, old);
  // A cópia diária do primeiro boot é legítima. Uma nova data força a criação
  // de outra cópia, permitindo verificar o estado posterior à migração.
  await page.clock.setFixedTime(new Date(2026, 7, 31, 8));
  await reloadApp(page);
  const migrated = await readStoredDocument(page);
  assert.equal(migrated.schemaVersion, 17);
  assert.ok(migrated.revision > old.revision);
  const all = state => [...state.sessions, ...state.archives.flatMap(item => item.sessions)];
  for (const source of all(old)) {
    const target = all(migrated).find(item => item.id === source.id);
    assert.ok(target, `sessão preservada: ${source.id}`);
    const refreshablePlan = source.status === 'planned' && source.exercises.every(log =>
      !log.sets.some(set => set.load !== '' || set.reps !== '' || set.rir !== '' || set.status)
      && !log.feedback && !log.note
    );
    if (refreshablePlan) {
      assert.equal(target.workoutSnapshot.revision, '3.6.10', 'o plano futuro recebe a ficha atual');
      assert.equal(target.id, source.id);
      assert.equal(target.status, 'planned');
      continue;
    }
    assert.equal(target.workoutSnapshot.revision, '3.5.1', 'sessões executadas mantêm o retrato histórico');
    assert.equal(target.exercises.length, source.exercises.length);
    for (const sourceLog of source.exercises) {
      const targetLog = target.exercises.find(item => item.id === sourceLog.id);
      assert.ok(targetLog);
      for (const key of Object.keys(sourceLog)) assert.deepEqual(targetLog[key], sourceLog[key], `${sourceLog.id}.${key}`);
      assert.equal(targetLog.sideModeSnapshot, sourceLog.side === 'bilateral' ? 'bilateral' : 'unilateral');
      assert.equal(targetLog.executionFeedback, null, 'a migração não inventa relato de execução');
    }
    assert.equal(target.postLegCheck, null);
  }
  const oldCurl = all(migrated).find(item => item.id === 'fixture-session-legs-partial').exercises.filter(item => item.exerciseId === 'leg_curl');
  assert.equal(oldCurl.length, 1, 'flexora em pé antiga não pode virar dois registros fictícios');
  assert.equal(oldCurl[0].variationId, 'standing_unilateral');
  assert.equal(oldCurl[0].side, 'bilateral');
  const recovery = await readStoredRows(page, 'migrationRecovery');
  assert.ok(recovery.some(item => item.sourceSchemaVersion === 12 && JSON.stringify(JSON.parse(item.raw)) === JSON.stringify(old)));
  const backups = await readStoredRows(page, 'automaticBackups');
  const backup = backups.find(item => item.id === 'auto-2026-08-31');
  assert.ok(backup, 'o backup diário deve existir depois da confirmação física');
  assert.equal(backup.state.schemaVersion, 17);
  assert.deepEqual(backup.state.sessions.find(item => item.id === 'fixture-session-legs-partial'), migrated.sessions.find(item => item.id === 'fixture-session-legs-partial'));
  await reloadApp(page);
  await reloadApp(page);
  const reopened = await readStoredDocument(page);
  for (const source of all(old)) assert.deepEqual(all(reopened).find(item => item.id === source.id), all(migrated).find(item => item.id === source.id));
  assert.equal(await page.locator('#save-state').innerText(), 'Salvo neste aparelho');
  assert.deepEqual(errors, []);
});

test('atualização física 11 para 13 confirma a migração antes do backup inicial', {timeout: 90000}, async t => {
  const {page, errors} = await openApp(t, {fixedTime: new Date(2026, 7, 30, 8)});
  const oldState = readLegacyState(11);

  await page.evaluate(document11 => new Promise((resolve, reject) => {
    const request = indexedDB.open('treino-hard-v3');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const database = request.result;
      const transaction = database.transaction('documents', 'readwrite');
      transaction.objectStore('documents').put(document11, 'current');
      transaction.oncomplete = () => { database.close(); resolve(); };
      transaction.onerror = () => { database.close(); reject(transaction.error); };
    };
  }), oldState);

  await reloadApp(page);
  assert.equal(await page.locator('#save-state').innerText(), 'Salvo neste aparelho');
  assert.doesNotMatch(await page.locator('#app-notice').innerText().catch(() => ''), /esquema atual|falha na inicialização/i);
  const migrated = await readStoredDocument(page);
  assert.equal(migrated.schemaVersion, 17);
  assert.ok(migrated.revision > oldState.revision, 'a migração precisa ser confirmada no documento físico');
  assert.equal(migrated.sessions.length, oldState.sessions.length, 'as sessões existentes precisam ser preservadas');
  assert.deepEqual(errors, []);
});

test('preferência de reprodução de vídeo: três modos, persistência e domínio sem cookies', {timeout: 150000}, async t => {
  const {page, context, errors} = await openApp(t, {fixedTime: SEGUNDA_FIXA});

  await openTab(page, 'Ajustes');
  const seletor = page.locator('select[data-action="setting-video-mode"]');
  assert.equal(await seletor.count(), 1, 'o modo de vídeo precisa estar em Ajustes');
  assert.deepEqual(
    (await seletor.locator('option').allInnerTexts()).map(item => item.trim()),
    ['Abrir no YouTube (usa sua conta/Premium)', 'Assistir dentro do app', 'Perguntar a cada vídeo']
  );
  assert.equal(await seletor.inputValue(), 'external', 'o padrão é abrir no YouTube');

  // Persistência da escolha.
  await seletor.selectOption('inline');
  await page.waitForTimeout(400);
  await reloadApp(page);
  await openTab(page, 'Ajustes');
  assert.equal(await page.locator('select[data-action="setting-video-mode"]').inputValue(), 'inline');
  assert.equal((await readStoredDocument(page)).settings.videoMode, 'inline');

  // Modo interno: iframe restrito ao domínio sem cookies, com o recorte revisado.
  await openTab(page, 'Pernas A');
  const botao = await legPressVideoButton(page);
  assert.equal(await botao.count(), 1, 'o leg press precisa expor o vídeo brasileiro aprovado');
  await botao.click();
  await page.locator('#video-modal iframe').waitFor({state: 'attached', timeout: 15000});
  const src = await page.locator('#video-modal iframe').getAttribute('src');
  assert.ok(src.startsWith('https://www.youtube-nocookie.com/embed/'), `prévia fora do domínio sem cookies: ${src}`);
  assert.ok(src.includes('rel=0'), 'a prévia não sugere vídeos de terceiros ao terminar');
  assert.match(await page.locator('#video-external').getAttribute('href'), /^https:\/\/www\.youtube\.com\/watch\?v=/);
  await page.keyboard.press('Escape');
  await page.locator('#video-modal').waitFor({state: 'hidden'});

  // Modo perguntar: nada abre antes da escolha.
  await openTab(page, 'Ajustes');
  await page.locator('select[data-action="setting-video-mode"]').selectOption('ask');
  await page.waitForTimeout(400);
  await openTab(page, 'Pernas A');
  await (await legPressVideoButton(page)).click();
  await page.locator('#app-modal').waitFor({state: 'visible', timeout: 10000});
  const rotulos = (await page.locator('#app-modal button').allInnerTexts()).map(item => item.trim());
  assert.ok(rotulos.includes('Abrir no YouTube'), `faltou a opção externa: ${rotulos.join(' | ')}`);
  assert.ok(rotulos.includes('Assistir dentro do app'), `faltou a opção interna: ${rotulos.join(' | ')}`);
  assert.equal(await page.locator('#video-modal').isHidden(), true, 'nada pode abrir antes da escolha');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);

  // Modo externo: abre uma aba nova para o YouTube, sem embed.
  await openTab(page, 'Ajustes');
  await page.locator('select[data-action="setting-video-mode"]').selectOption('external');
  await page.waitForTimeout(400);
  await openTab(page, 'Pernas A');
  const externalVideo = await legPressVideoButton(page);
  const [aba] = await Promise.all([
    context.waitForEvent('page', {timeout: 15000}),
    externalVideo.click()
  ]);
  assert.ok(aba, 'o modo externo precisa abrir uma aba');
  assert.equal(await page.locator('#video-modal').isHidden(), true, 'o modo externo não abre a prévia interna');
  await aba.close();

  assert.deepEqual(errors, []);
});

test('vídeos revisados mostram o recorte e limitam o player à variante correta', {timeout: 120000}, async t => {
  const {page, errors} = await openApp(t, {fixedTime: SEGUNDA_FIXA});
  await page.route('https://www.youtube-nocookie.com/**', route => route.fulfill({status: 200, contentType: 'text/html', body: '<html><body>Player isolado para testar integração</body></html>'}));
  await openTab(page, 'Ajustes');
  await page.locator('select[data-action="setting-video-mode"]').selectOption('inline');
  for (const [tab, key, start, end, label] of [
    ['Empurrar A', 'lateral_raise_dumbbell', 0, 55, '0:00–0:55'],
    ['Empurrar A', 'triceps_rope', 72, 90, '1:12–1:30'],
    ['Empurrar B', 'triceps_overhead', 16, 46, '0:16–0:46'],
    ['Puxar A', 'pulldown_supinated', 81, 100, '1:21–1:40'],
    ['Puxar B', 'pulldown_neutral', 114, 140, '1:54–2:20']
  ]) {
    await openTab(page, tab);
    const button = page.locator(`#panels [data-action="open-video"][data-video-key="${key}"]`);
    assert.ok((await button.innerText()).includes(`Trecho indicado: ${label}`));
    await button.click();
    const frame = page.locator('#video-modal iframe');
    await frame.waitFor({state: 'attached'});
    const url = new URL(await frame.getAttribute('src'));
    assert.equal(Number(url.searchParams.get('start') || 0), start);
    assert.equal(Number(url.searchParams.get('end')), end);
    assert.ok((await page.locator('#video-modal').innerText()).includes(label));
    const external = new URL(await page.locator('#video-external').getAttribute('href'));
    assert.equal(external.searchParams.get('t'), start ? `${start}s` : null);
    await page.keyboard.press('Escape');
  }
  assert.deepEqual(errors, []);
});

test('demonstrações unilaterais, mobilidade e posições de vacuum abrem internamente no trecho correto', {timeout: 120000}, async t => {
  const {page, errors} = await openApp(t, {fixedTime: SEGUNDA_FIXA});
  await page.route('https://www.youtube-nocookie.com/**', route => route.fulfill({status: 200, contentType: 'text/html', body: '<html><body>Player isolado de integração</body></html>'}));
  await openTab(page, 'Ajustes');
  await page.locator('select[data-action="setting-video-mode"]').selectOption('inline');
  const cases = [
    ['Pernas A', 'leg_press_45', 'machine_unilateral', 'leg_press_45_unilateral', 'ausscKK91R8', 115, 165],
    ['Pernas A', 'leg_extension', 'machine_unilateral', 'leg_extension_unilateral', '7HcK7fmYJP0', 0, 0],
    ['Pernas A', 'calf_standing_or_leg_press', 'standing_machine_unilateral', 'calf_standing_unilateral', 'fSQ5LGWfnYU', 0, 0],
    ['Pernas A', 'calf_standing_or_leg_press', 'leg_press_45_unilateral', 'calf_leg_press_unilateral', 'm4ky4df0t4Y', 25, 55],
    ['Pernas B', 'calf_seated', 'seated_machine_unilateral', 'calf_seated_unilateral', 'MhUzkSK2Slk', 0, 10],
    ['Pernas A', '', '', 'mob_hip_butterfly', 'VFd1fO_H7do', 0, 17],
    ['Puxar A', 'unilateral_row_machine', 'plate_loaded', 'unilateral_row_plate_loaded', 'rXAP7YQF6ps', 3, 15],
    ['Rotina em casa', '', '', 'vacuum_standing', 'TU9XSn6TYxs', 138, 153],
    ['Rotina em casa', '', '', 'vacuum_all_fours', 'TU9XSn6TYxs', 154, 167]
  ];
  for (const [tab, exerciseId, variant, key, id, start, end] of cases) {
    await openTab(page, tab);
    if (exerciseId) {
      await page.locator(`#exercicio-${exerciseId} [data-action="variation-pick"][data-variation-id="${variant}"]`).click();
      await page.waitForFunction(() => document.querySelector('#save-state').textContent === 'Salvo neste aparelho');
    }
    const trigger = page.locator(`#panels [data-action="open-video"][data-video-key="${key}"]`);
    assert.doesNotMatch(await trigger.innerText(), /GUIA DO MOVIMENTO-BASE/);
    await trigger.click();
    const frame = page.locator('#video-modal iframe');
    await frame.waitFor({state: 'attached'});
    const src = new URL(await frame.getAttribute('src'));
    assert.equal(src.hostname, 'www.youtube-nocookie.com');
    assert.equal(src.pathname, `/embed/${id}`);
    assert.equal(Number(src.searchParams.get('start') || 0), start);
    assert.equal(Number(src.searchParams.get('end') || 0), end);
    await page.keyboard.press('Escape');
  }
  assert.deepEqual(errors, []);
});

test('curadoria atual alcança remada com anilhas de sessão anterior sem remodelar o snapshot ou os registros', {timeout: 120000}, async t => {
  const {page, errors} = await openApp(t, {fixedTime: SEGUNDA_FIXA});
  await page.route('https://www.youtube-nocookie.com/**', route => route.fulfill({status: 200, contentType: 'text/html', body: '<html><body>Player isolado de integração</body></html>'}));
  await openTab(page, 'Ajustes');
  await page.locator('select[data-action="setting-video-mode"]').selectOption('inline');
  await openTab(page, 'Puxar A');
  await page.locator('#exercicio-unilateral_row_machine [data-action="variation-pick"][data-variation-id="plate_loaded"]').click();
  await page.getByRole('button', {name: 'Iniciar treino', exact: true}).click();
  await waitStatus(page, 'Iniciado');
  await page.locator('#exercicio-unilateral_row_machine .set-field-load input').first().fill('45');
  await page.waitForFunction(() => document.querySelector('#save-state').textContent === 'Salvo neste aparelho');
  const document = await readStoredDocument(page);
  const session = document.sessions.find(item => item.workoutId === 'pull_a' && item.status === 'started');
  const snapshotExercise = session.workoutSnapshot.exercises.find(item => item.id === 'unilateral_row_machine');
  delete snapshotExercise.variants.find(item => item.id === 'plate_loaded').videoKey;
  snapshotExercise.variants.find(item => item.id === 'plate_loaded').label = 'Articulada com anilhas';
  const before = {snapshot: session.workoutSnapshot, logs: session.exercises};
  await writeStoredDocument(page, document);
  await reloadApp(page);
  await openTab(page, 'Puxar A');
  await page.locator('#exercicio-unilateral_row_machine [data-action="open-video"][data-video-key="unilateral_row_plate_loaded"]').click();
  const frame = page.locator('#video-modal iframe');
  await frame.waitFor({state: 'attached'});
  assert.equal(new URL(await frame.getAttribute('src')).pathname, '/embed/rXAP7YQF6ps');
  await page.keyboard.press('Escape');
  const after = (await readStoredDocument(page)).sessions.find(item => item.id === session.id);
  assert.deepEqual(after.workoutSnapshot, before.snapshot, 'a curadoria não deve regravar a prescrição antiga');
  assert.deepEqual(after.exercises, before.logs, 'cargas, lados e identidades históricas devem permanecer intactos');
  assert.deepEqual(errors, []);
});

test('supinos oferecem barra e halteres nas duas fichas com vídeos e unidades corretos após reload', {timeout: 120000}, async t => {
  const {page, errors} = await openApp(t, {fixedTime: SEGUNDA_FIXA});
  await page.route('https://www.youtube-nocookie.com/**', route => route.fulfill({status: 200, contentType: 'text/html', body: '<html><body>Player isolado de integração</body></html>'}));
  await openTab(page, 'Ajustes');
  await page.locator('select[data-action="setting-video-mode"]').selectOption('inline');
  const options = [
    ['chest_press_machine', 'barbell', 'chest_press_barbell', 'EZMYCLKuGow', 2, 24, 3, /carga total \(barra \+ anilhas\)/],
    ['incline_press_machine', 'dumbbell', 'incline_press_dumbbell', 'ZvNNhS9csqw', 0, 0, 0, /peso de cada halter, não a soma do par/]
  ];
  for (const tab of ['Empurrar A', 'Empurrar B']) {
    await openTab(page, tab);
    for (const [exerciseId, variantId, videoKey, videoId, start, end, warmups, unit] of options) {
      const card = page.locator(`#exercicio-${exerciseId}`);
      assert.equal(await card.locator('[data-action="variation-pick"]').count(), 2);
      assert.equal(await card.locator('[data-variation-id="machine"]').getAttribute('aria-pressed'), 'true');
      await card.locator(`[data-variation-id="${variantId}"]`).click();
      await page.waitForFunction(() => document.querySelector('#save-state').textContent === 'Salvo neste aparelho');
      assert.doesNotMatch(await card.locator('h3').innerText(), /na máquina/);
      assert.match(await card.innerText(), unit);
      assert.equal(await card.locator('.set-row.is-warmup').count(), warmups);
      assert.equal(await card.locator('.set-row:not(.is-warmup)').count(), 3);
      await card.locator(`[data-action="open-video"][data-video-key="${videoKey}"]`).click();
      const frame = page.locator('#video-modal iframe');
      await frame.waitFor({state: 'attached'});
      const url = new URL(await frame.getAttribute('src'));
      assert.equal(url.pathname, `/embed/${videoId}`);
      assert.equal(Number(url.searchParams.get('start') || 0), start);
      assert.equal(Number(url.searchParams.get('end') || 0), end);
      await page.keyboard.press('Escape');
    }
    await reloadApp(page);
    await openTab(page, tab);
    for (const [exerciseId, variantId, videoKey] of options) {
      const card = page.locator(`#exercicio-${exerciseId}`);
      assert.equal(await card.locator(`[data-variation-id="${variantId}"]`).getAttribute('aria-pressed'), 'true');
      assert.equal(await card.locator(`[data-video-key="${videoKey}"]`).count(), 1);
    }
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({width, height: 844});
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth === document.documentElement.clientWidth), true, `supinos não podem causar overflow global em ${width}px`);
    }
  }
  assert.deepEqual(errors, []);
});

test('cartão de exercício expõe a estrutura da referência', {timeout: 120000}, async t => {
  const {page, errors} = await openApp(t, {fixedTime: SEGUNDA_FIXA});
  await openTab(page, 'Empurrar A');
  await page.getByRole('button', {name: 'Iniciar treino', exact: true}).click();
  await waitStatus(page, 'Iniciado');

  const cartao = page.locator('#panels article.section-card').filter({hasText: 'Voador (peck deck)'}).first();
  const itens = [
    ['nome', '.cname'],
    ['selo', '.badges .badge'],
    ['botão Marcar', 'button[data-action="exercise-complete"]'],
    ['bloco de alvo', '.target .t1'],
    ['bloco de vídeo', 'button[data-action="open-video"], p.video-pending'],
    ['cabeçalho das séries', '.setshd .lab'],
    ['alvo das séries', '.setshd .goal'],
    ['carga', '.set-field-load input'],
    ['repetições', '.set-field-reps input'],
    ['RIR', '.set-field-rir select'],
    ['confirmação por série', 'button[data-action="set-complete"]'],
    ['como me senti', 'details.feedback > summary'],
    ['descanso', 'button[data-action="timer-start-rest"]']
  ];
  for (const [nome, seletor] of itens) {
    assert.ok(await cartao.locator(seletor).count() > 0, `o cartão precisa expor ${nome}`);
  }

  // As séries são linhas do cartão, não cartões aninhados.
  const aninhado = await cartao.locator('.set-row').first().evaluate(node => {
    const estilo = getComputedStyle(node);
    return {borda: estilo.borderTopWidth, fundo: estilo.backgroundColor};
  });
  assert.equal(aninhado.borda, '0px', 'a linha da série não pode ter borda de cartão');
  assert.match(aninhado.fundo, /rgba\(0, 0, 0, 0\)|transparent/, 'a linha da série não pode ter fundo próprio');

  // Ações rápidas: Repetir aparece sempre; Desfazer só depois de confirmar.
  assert.equal(await cartao.locator('button[data-action="repeat-first-set"]').count(), 1);
  assert.equal(await cartao.locator('button[data-action="timer-undo"]').count(), 0);
  await cartao.locator('.set-field-load input').first().fill('30');
  await cartao.locator('.set-field-reps input').first().fill('14');
  await cartao.locator('button[data-action="set-complete"]').first().click();
  await page.waitForTimeout(500);
  assert.equal(await cartao.locator('button[data-action="timer-undo"]').count(), 1, 'Desfazer precisa aparecer após confirmar');

  // Repetir 1ª série copia carga e repetições sem confirmar as demais.
  await cartao.locator('button[data-action="repeat-first-set"]').click();
  await page.waitForTimeout(500);
  const segunda = cartao.locator('.set-row:not(.is-warmup)').nth(1);
  assert.equal(await segunda.locator('.set-field-load input').inputValue(), '30');
  assert.equal(await segunda.locator('.set-field-reps input').inputValue(), '14');
  assert.doesNotMatch(await segunda.getAttribute('class'), /is-complete/, 'repetir não pode confirmar a série sozinha');

  assert.deepEqual(errors, []);
});

test('vídeo bloqueado para incorporação abre no YouTube sem prévia interna', {timeout: 150000}, async t => {
  const {page, context, errors} = await openApp(t, {fixedTime: SEGUNDA_FIXA});
  const catalogo = fs.readFileSync(path.join(ROOT, 'js/workouts.js'), 'utf8');
  assert.match(catalogo, /availability: 'external_only'/, 'o catálogo precisa exercitar o caso external_only');

  // Pernas A traz o agachamento, cuja variante livre é external_only.
  await openTab(page, 'Pernas A');
  await page.waitForTimeout(200);
  const agacho = page.locator('#panels article.section-card').filter({hasText: 'Agachamento'}).first();
  await agacho.locator('button[data-action="variation-pick"]', {hasText: 'Livre com barra'}).click();
  await page.waitForTimeout(500);

  const botao = agacho.locator('button[data-action="open-video"]');
  assert.equal(await botao.count(), 1);
  const rotulo = await botao.innerText();
  assert.match(rotulo, /Abrir no YouTube/, `o cartão external_only não oferece prévia interna: ${rotulo}`);
  assert.match(rotulo, /Reprodução externa/, 'o cartão informa que a reprodução é fora do app');
  assert.match(await botao.getAttribute('class'), /is-external/);

  // Mesmo com a preferência "assistir dentro do app", nada é incorporado.
  await openTab(page, 'Ajustes');
  await page.locator('select[data-action="setting-video-mode"]').selectOption('inline');
  await page.waitForTimeout(400);
  await openTab(page, 'Pernas A');
  await page.waitForTimeout(300);
  const [aba] = await Promise.all([
    context.waitForEvent('page', {timeout: 15000}),
    page.locator('#panels article.section-card').filter({hasText: 'Agachamento'}).first().locator('button[data-action="open-video"]').click()
  ]);
  assert.ok(aba, 'o vídeo bloqueado precisa abrir fora do app');
  assert.equal(await page.locator('#video-modal').isHidden(), true, 'nenhuma prévia interna pode abrir');
  await aba.close();

  // O modal interno sempre oferece a saída para o YouTube.
  await openTab(page, 'Pernas A');
  await page.waitForTimeout(200);
  await (await legPressVideoButton(page)).click();
  await page.locator('#video-modal iframe').waitFor({state: 'attached', timeout: 15000});
  assert.equal(await page.locator('#video-fallback').isVisible(), true, 'o modal precisa explicar o que fazer se não tocar');
  assert.equal(await page.locator('#video-external').isVisible(), true, 'o modal precisa oferecer o YouTube');
  await page.keyboard.press('Escape');
  await page.locator('#video-modal').waitFor({state: 'hidden'});

  assert.deepEqual(errors, []);
});

test('todos os exercícios visíveis oferecem vídeo brasileiro revisado', {timeout: 120000}, async t => {
  const {page, errors} = await openApp(t, {fixedTime: SEGUNDA_FIXA});
  await openTab(page, 'Puxar A');
  await page.waitForTimeout(250);
  const pendentes = page.locator('#panel-pull_a p.video-pending');
  const quantidade = await pendentes.count();
  assert.equal(quantidade, 0, 'Puxar A não deve ter lacunas de vídeo');
  const botoesPendentes = await page.locator('#panel-pull_a button[data-action="open-video"]').evaluateAll(nodes =>
    nodes.map(node => node.dataset.videoKey).filter(key => window.THFData.VIDEOS[key].status !== 'accepted'));
  assert.deepEqual(botoesPendentes, [], 'um candidato pendente nunca vira botão clicável de vídeo');
  assert.ok(await page.locator('#panel-pull_a button[data-action="open-video"]').count() > 0, 'Puxar A precisa oferecer vídeos');

  // E o caminho positivo também é fiscalizado na interface: cada botão visível
  // precisa apontar para uma entrada que cumpra integralmente a política.
  await openTab(page, 'Pernas A');
  const chavesVisiveis = await page.locator('#panel-legs_a button[data-action="open-video"]')
    .evaluateAll(nodes => nodes.map(node => node.dataset.videoKey));
  assert.ok(chavesVisiveis.length > 0, 'Pernas A precisa exercitar vídeos brasileiros aprovados');
  const violacoes = await page.evaluate(chaves => chaves.map(chave => {
    const video = window.THFData.VIDEOS[chave];
    return {
      chave,
      valido: video.status === 'accepted'
        && video.creatorCountry === 'BR'
        && video.language === 'pt-BR'
        && /^https:\/\//.test(video.originEvidence || '')
        && /^[\w-]{11}$/.test(video.youtubeId || '')
        && video.availability !== 'removed_or_private'
    };
  }).filter(item => !item.valido), chavesVisiveis);
  assert.deepEqual(violacoes, [], `botões fora da política brasileira: ${JSON.stringify(violacoes)}`);
  assert.deepEqual(errors, []);
});

test('tela Hoje responde treino, semana, faixa, progresso e próxima ação', {timeout: 150000}, async t => {
  const {page, errors} = await openApp(t, {fixedTime: SEGUNDA_FIXA});
  const hoje = page.locator('#panels .today-card');
  await hoje.waitFor({state: 'visible'});
  const texto = await hoje.innerText();
  assert.match(texto, /Treino de hoje/i);
  assert.match(texto, /Empurrar A/);
  assert.match(texto, /segunda-feira · Semana 1/i, texto);
  assert.match(texto, /12–15 reps · RIR 3/);
  assert.match(texto, /0 de 7 exercícios concluídos/);
  assert.equal(await hoje.getByRole('button', {name: 'Iniciar treino', exact: true}).count(), 1);
  assert.equal(await page.locator('#panels .progwrap').count(), 1, 'a barra de progresso precisa estar em Hoje');

  await openTab(page, 'Empurrar A');
  await page.getByRole('button', {name: 'Iniciar treino', exact: true}).click();
  await waitStatus(page, 'Iniciado');
  const cartao = page.locator('#panels article.section-card').filter({hasText: 'Voador (peck deck)'}).first();
  const quantidade = await cartao.locator('.set-row:not(.is-warmup)').count();
  for (let index = 0; index < quantidade; index += 1) {
    const linha = cartao.locator('.set-row:not(.is-warmup)').nth(index);
    await linha.locator('.set-field-load input').fill('30');
    await linha.locator('.set-field-reps input').fill('14');
    await linha.getByRole('button', {name: /^(Concluir|Atualizar) série \d+$/}).click();
    await page.waitForTimeout(400);
  }
  assert.match(await cartao.locator('.donebox').innerText(), /Exercício concluído/);
  assert.match(await cartao.locator('.donebox').innerText(), /Próximo:/);
  assert.equal(await cartao.getByRole('button', {name: 'Ir para o próximo', exact: true}).count(), 1);

  await openTab(page, 'Hoje');
  assert.match(await page.locator('#panels .today-card').innerText(), /1 de 7 exercícios concluídos/);
  assert.equal(await page.locator('#panels .today-card').getByRole('button', {name: 'Continuar treino', exact: true}).count(), 1);

  assert.deepEqual(errors, []);
});

test('confirmar série mantém a rolagem onde estava', {timeout: 120000}, async t => {
  const {page, errors} = await openApp(t, {fixedTime: SEGUNDA_FIXA});
  await openTab(page, 'Empurrar A');
  await page.getByRole('button', {name: 'Iniciar treino', exact: true}).click();
  await waitStatus(page, 'Iniciado');

  const cartao = page.locator('#panels article.section-card').filter({hasText: 'Tríceps na polia com corda'}).first();
  await cartao.scrollIntoViewIfNeeded();
  const linha = cartao.locator('.set-row:not(.is-warmup)').first();
  await linha.locator('.set-field-load input').fill('25');
  await linha.locator('.set-field-reps input').fill('12');
  const rolagemAntes = await page.evaluate(() => window.scrollY);
  assert.ok(rolagemAntes > 200, `o cenário precisa estar rolado: ${rolagemAntes}`);

  await linha.getByRole('button', {name: /^Concluir série 1$/}).click();
  await page.waitForTimeout(700);
  const rolagemDepois = await page.evaluate(() => window.scrollY);
  assert.ok(Math.abs(rolagemDepois - rolagemAntes) < 150, `a página pulou ao confirmar: ${rolagemAntes} → ${rolagemDepois}`);
  assert.match(await cartao.locator('.set-row:not(.is-warmup)').first().getAttribute('class'), /is-complete/);

  assert.deepEqual(errors, []);
});

test('finalizar com pendências oferece voltar ou encerrar parcialmente, e resume no fim', {timeout: 180000}, async t => {
  const {page, errors} = await openApp(t, {fixedTime: SEGUNDA_FIXA});
  await openTab(page, 'Empurrar A');
  await page.getByRole('button', {name: 'Iniciar treino', exact: true}).click();
  await waitStatus(page, 'Iniciado');

  await page.getByRole('button', {name: 'Finalizar treino do dia', exact: true}).click();
  await page.locator('#app-modal').waitFor({state: 'visible'});
  const aviso = await page.locator('#app-modal').innerText();
  assert.match(aviso, /exercício\(s\) incompleto\(s\)/i, aviso);
  assert.match(aviso, /série\(s\) sem confirmação/i, aviso);
  assert.equal(await page.locator('#app-modal').getByRole('button', {name: 'Voltar ao treino', exact: true}).count(), 1);
  await page.locator('#app-modal').getByRole('button', {name: 'Finalizar parcialmente', exact: true}).click();
  await page.waitForTimeout(900);

  const resumo = await page.locator('#app-modal').innerText();
  assert.match(resumo, /Treino encerrado como parcial/i, resumo);
  assert.match(resumo, /Duração/);
  assert.match(resumo, /Séries confirmadas/);
  assert.match(resumo, /Volume registrado/);
  assert.equal(await page.locator('#app-modal').getByRole('button', {name: 'Ver evolução', exact: true}).count(), 1);
  await page.locator('#app-modal').getByRole('button', {name: 'Voltar para Hoje', exact: true}).click();
  await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => document.querySelector('#panels [role="tabpanel"]')?.id), 'panel-today');

  const documento = await readStoredDocument(page);
  assert.equal(documento.sessions.find(session => session.workoutId === 'push_a').status, 'partial');

  assert.deepEqual(errors, []);
});

test('copiar anterior e repetir 1ª nunca confirmam série nem sobrescrevem confirmada', {timeout: 180000}, async t => {
  const {page, errors} = await openApp(t, {fixedTime: SEGUNDA_FIXA});
  await openTab(page, 'Empurrar A');
  await page.getByRole('button', {name: 'Iniciar treino', exact: true}).click();
  await waitStatus(page, 'Iniciado');

  const cartao = page.locator('#panels article.section-card').filter({hasText: 'Voador (peck deck)'}).first();
  const primeira = cartao.locator('.set-row:not(.is-warmup)').nth(0);
  await primeira.locator('.set-field-load input').fill('32');
  await primeira.locator('.set-field-reps input').fill('13');
  await primeira.locator('.set-field-rir select').selectOption('2');
  await primeira.getByRole('button', {name: /^Concluir série 1$/}).click();
  await page.waitForTimeout(500);

  await cartao.getByRole('button', {name: '⧉ Repetir 1ª série', exact: true}).click();
  await page.waitForTimeout(600);
  const segunda = cartao.locator('.set-row:not(.is-warmup)').nth(1);
  assert.equal(await segunda.locator('.set-field-load input').inputValue(), '32');
  assert.equal(await segunda.locator('.set-field-reps input').inputValue(), '13');
  assert.doesNotMatch(await segunda.getAttribute('class'), /is-complete/, 'repetir não confirma a série');

  const documento = await readStoredDocument(page);
  const registro = documento.sessions.find(session => session.workoutId === 'push_a').exercises
    .find(log => log.exerciseId === 'machine_fly');
  const series = registro.sets.filter(set => set.type === 'work');
  assert.equal(series[0].status, 'completed');
  assert.ok(series[0].completedAt, 'a série confirmada guarda o horário');
  assert.equal(series[1].status, '', 'a série copiada continua sem status');
  assert.equal(series[1].completedAt, '', 'a série copiada nunca herda o horário');

  assert.deepEqual(errors, []);
});

// Abre o bloco recolhido "Detalhes do exercício" de um cartão.
async function abrirDetalhes(cartao) {
  const resumo = cartao.locator('details.exdetails > summary');
  if (await resumo.count() && !(await cartao.locator('details.exdetails').first().evaluate(node => node.open))) {
    await resumo.first().click();
  }
}

test('degrau personalizado persiste por aparelho e o volume muscular usa apenas séries confirmadas', {timeout: 180000}, async t => {
  const {page, errors} = await openApp(t, {fixedTime: SEGUNDA_FIXA});
  await openTab(page, 'Empurrar A');
  await page.getByRole('button', {name: 'Iniciar treino', exact: true}).click();
  await waitStatus(page, 'Iniciado');

  const cartao = () => page.locator('#panels article.section-card').filter({hasText: 'Supino reto'}).first();
  await abrirDetalhes(cartao());
  const documentoAntes = await readStoredDocument(page);
  const maquina = cartao().locator('input[data-action="exercise-field"][data-field="machineId"]');
  await maquina.fill('supino convergente 3');
  await maquina.blur();
  const documentoComMaquina = await waitForStoredRevision(page, documentoAntes.revision);

  await abrirDetalhes(cartao());
  const degrau = cartao().locator('input[data-action="equipment-load-step"]');
  await degrau.fill('7.5');
  await degrau.blur();
  const documentoComDegrau = await waitForStoredRevision(page, documentoComMaquina.revision);
  assert.equal(documentoComDegrau.schemaVersion, 17);
  assert.deepEqual(documentoComDegrau.settings.equipmentLoadSteps.map(item => ({
    machineId: item.machineId,
    step: item.step
  })), [{machineId: 'supino convergente 3', step: 7.5}]);

  const primeira = cartao().locator('.set-row:not(.is-warmup)').first();
  await primeira.locator('.set-field-load input').fill('40');
  await primeira.locator('.set-field-reps input').fill('12');
  await primeira.getByRole('button', {name: /^Concluir série 1$/}).click();
  await page.waitForTimeout(400);
  await page.getByRole('button', {name: 'Encerrar como parcial', exact: true}).click();
  await page.locator('#app-modal').getByRole('button', {name: 'Encerrar como parcial', exact: true}).click();
  await page.waitForTimeout(500);
  await fecharResumo(page);

  await reloadApp(page);
  await openTab(page, 'Ajustes');
  const configuracao = page.locator('.load-step-setting').filter({hasText: 'Supino reto'}).first();
  assert.match(await configuracao.innerText(), /supino convergente 3/i);
  assert.match(await configuracao.innerText(), /7,5 kg/);

  await openTab(page, 'Evolução');
  const peito = page.locator('.muscle-volume-row').filter({hasText: 'Peito'}).first();
  assert.match(await peito.innerText(), /1 de 18 séries diretas/);
  const triceps = page.locator('.muscle-volume-row').filter({hasText: 'Tríceps'}).first();
  assert.match(await triceps.innerText(), /Participação secundária: 1 de/);
  assert.deepEqual(errors, []);
});

test('histórico por máquina: referência anterior, degrau real e configuração não comparável', {timeout: 240000}, async t => {
  const {page, errors} = await openApp(t, {fixedTime: SEGUNDA_FIXA});
  await openTab(page, 'Empurrar A');
  await page.getByRole('button', {name: 'Iniciar treino', exact: true}).click();
  await waitStatus(page, 'Iniciado');

  const cartao = () => page.locator('#panels article.section-card').filter({hasText: 'Voador (peck deck)'}).first();

  // Uma máquina nomeada é o que torna duas execuções comparáveis.
  await abrirDetalhes(cartao());
  await cartao().locator('input[data-action="exercise-field"][data-field="machineId"]').fill('polia 1');
  await cartao().locator('input[data-action="exercise-field"][data-field="machineId"]').blur();
  await page.waitForTimeout(600);

  // Topo da faixa da semana, com o RIR planejado, nas duas séries.
  const alvo = await cartao().locator('.setshd .goal').innerText();
  const topo = Number(/(\d+)\D+(\d+)/.exec(alvo)[2]);
  const rirTexto = await cartao().locator('.target .t2').innerText();
  const rirAlvo = /RIR\s*(\d+)/.exec(rirTexto)[1];
  const linhas = cartao().locator('.set-row:not(.is-warmup)');
  const total = await linhas.count();
  for (let indice = 0; indice < total; indice += 1) {
    const linha = linhas.nth(indice);
    await linha.locator('.set-field-load input').fill('30');
    await linha.locator('.set-field-reps input').fill(String(topo));
    await linha.locator('.set-field-rir select').selectOption(rirAlvo);
    await linha.getByRole('button', {name: /^(Concluir|Atualizar) série \d+$/}).click();
    await page.waitForTimeout(350);
  }

  // Degrau real do equipamento: 30 kg com passo de 5 kg vira 35, nunca 32,5.
  const recomendacao = await cartao().locator('.recommendation').innerText();
  assert.match(recomendacao, /Próximo degrau: 35 kg/, `recomendação inesperada: ${recomendacao}`);
  assert.match(recomendacao, /nunca é alterada automaticamente/);
  assert.doesNotMatch(recomendacao, /32,5|32\.5/, 'não pode sugerir carga que o aparelho não tem');

  // Encerra a sessão para que ela vire histórico.
  await page.getByRole('button', {name: 'Encerrar como parcial', exact: true}).click();
  await page.locator('#app-modal').getByRole('button', {name: 'Encerrar como parcial', exact: true}).click();
  await page.waitForTimeout(600);
  await fecharResumo(page);

  // Semana seguinte, mesma ficha.
  await page.clock.setFixedTime(new Date(2026, 7, 17, 8, 0, 0));
  await reloadApp(page);
  await openTab(page, 'Empurrar A');
  const planejar = page.getByRole('button', {name: 'Planejar para hoje', exact: true});
  if (await planejar.count()) { await planejar.click(); await page.waitForTimeout(600); }

  // A máquina é herdada da última execução: sem isso, redigitar o nome toda
  // semana seria condição para existir histórico, e ninguém faria isso.
  await abrirDetalhes(cartao());
  assert.equal(
    await cartao().locator('input[data-action="exercise-field"][data-field="machineId"]').inputValue(),
    'polia 1',
    'a sessão nova precisa herdar a identificação da máquina'
  );

  const referencia = await cartao().locator('.prevref').innerText();
  assert.match(referencia, /Último treino/, `sem referência anterior: ${referencia}`);
  assert.match(referencia, /30×/, 'a carga anterior precisa aparecer');
  assert.match(referencia, new RegExp(`RIR ${rirAlvo}`), 'o RIR anterior precisa aparecer junto das cargas');

  // O histórico da configuração atual, com a melhor série fora de deload.
  await cartao().getByRole('button', {name: '☰ Histórico', exact: true}).click();
  await page.locator('#app-modal').waitFor({state: 'visible'});
  const historico = await page.locator('#modal-content').innerText();
  assert.match(historico, /polia 1/, `o histórico precisa dizer de qual configuração é: ${historico}`);
  assert.match(historico, /30×/, 'as séries anteriores precisam estar listadas');
  assert.match(historico, /Melhor série registrada: 30 × /);
  assert.match(historico, /deload não entram/i, 'o deload precisa estar explicitamente fora da melhor marca');
  await page.keyboard.press('Escape');
  await page.locator('#app-modal').waitFor({state: 'hidden'});

  // Outra máquina inicia outro histórico, e o app diz isso em vez de ficar mudo.
  await abrirDetalhes(cartao());
  await cartao().locator('input[data-action="exercise-field"][data-field="machineId"]').fill('polia 2');
  await cartao().locator('input[data-action="exercise-field"][data-field="machineId"]').blur();
  await page.waitForTimeout(900);
  const semComparacao = await cartao().locator('.prevref').innerText();
  assert.match(semComparacao, /Sem histórico comparável/, `esperado aviso de incomparabilidade: ${semComparacao}`);
  assert.match(semComparacao, /polia 1/, 'precisa dizer onde o registro existe');
  assert.doesNotMatch(semComparacao, /30×/, 'não pode oferecer a carga de outra máquina como referência');

  assert.deepEqual(errors, []);
});

test('faixa nova da periodização não apaga o histórico de carga da máquina', {timeout: 240000}, async t => {
  const {page, errors} = await openApp(t, {fixedTime: SEGUNDA_FIXA});
  await openTab(page, 'Empurrar A');
  await page.getByRole('button', {name: 'Iniciar treino', exact: true}).click();
  await waitStatus(page, 'Iniciado');

  const cartao = () => page.locator('#panels article.section-card').filter({hasText: 'Voador (peck deck)'}).first();
  const primeira = cartao().locator('.set-row:not(.is-warmup)').first();
  await primeira.locator('.set-field-load input').fill('28');
  await primeira.locator('.set-field-reps input').fill('13');
  await primeira.getByRole('button', {name: /^Concluir série 1$/}).click();
  await page.waitForTimeout(500);
  await page.getByRole('button', {name: 'Encerrar como parcial', exact: true}).click();
  await page.locator('#app-modal').getByRole('button', {name: 'Encerrar como parcial', exact: true}).click();
  await page.waitForTimeout(600);
  await fecharResumo(page);

  const faixaSemana1 = await cartao().locator('.setshd .goal').innerText();

  // Semana 3 tem faixa diferente da semana 1. A carga daquela polia continua
  // sendo a mesma informação útil, então precisa continuar visível.
  await page.clock.setFixedTime(new Date(2026, 7, 17, 8, 0, 0));
  await reloadApp(page);
  await page.locator('button[data-action="cycle-week-set"][data-week="3"]').click();
  await page.waitForTimeout(800);
  await openTab(page, 'Empurrar A');
  const planejar = page.getByRole('button', {name: 'Planejar para hoje', exact: true});
  if (await planejar.count()) { await planejar.click(); await page.waitForTimeout(600); }

  const faixaSemana3 = await cartao().locator('.setshd .goal').innerText();
  assert.notEqual(faixaSemana3, faixaSemana1, 'o cenário exige duas faixas diferentes para ter sentido');

  const referencia = await cartao().locator('.prevref').innerText();
  assert.match(referencia, /Último treino/, `a troca de faixa não pode apagar a referência: ${referencia}`);
  assert.match(referencia, /28×13/);
  assert.match(referencia, /Faixa naquele dia/, 'a faixa antiga precisa vir declarada para não confundir');

  // Registra um segundo ponto na faixa nova para provar que o gráfico não se
  // fragmenta por faixa de repetições.
  await page.getByRole('button', {name: 'Iniciar treino', exact: true}).click();
  await waitStatus(page, 'Iniciado');
  const segundaFaixa = cartao().locator('.set-row:not(.is-warmup)').first();
  await segundaFaixa.locator('.set-field-load input').fill('30');
  await segundaFaixa.locator('.set-field-reps input').fill('11');
  await segundaFaixa.getByRole('button', {name: /^Concluir série 1$/}).click();
  await page.waitForTimeout(400);
  await page.getByRole('button', {name: 'Encerrar como parcial', exact: true}).click();
  await page.locator('#app-modal').getByRole('button', {name: 'Encerrar como parcial', exact: true}).click();
  await page.waitForTimeout(500);
  await fecharResumo(page);

  await openTab(page, 'Evolução');
  const seletor = page.locator('select[data-action="evolution-key"]');
  const opcoesCrossover = seletor.locator('option').filter({hasText: 'Voador (peck deck)'});
  assert.equal(await opcoesCrossover.count(), 1, 'a faixa não pode criar outra opção para a mesma configuração');
  await seletor.selectOption(await opcoesCrossover.first().getAttribute('value'));
  await page.waitForTimeout(150);
  assert.equal(await page.locator('#panel-evolution .chart-svg circle.chart-point').count(), 2, 'as duas faixas devem aparecer na mesma linha');
  const painelEvolucao = await page.locator('#panel-evolution').innerText();
  assert.match(painelEvolucao, /Faixas presentes:/);
  assert.match(painelEvolucao, /12–15|12-15/);
  assert.match(painelEvolucao, /10–12|10-12/);

  assert.deepEqual(errors, []);
});

test('falha ao salvar série ou finalização não inicia descanso nem mostra sucesso', {timeout: 150000}, async t => {
  const {page, context, baseUrl, errors} = await openApp(t, {skipGoto: true, fixedTime: SEGUNDA_FIXA});
  await context.addInitScript(() => {
    Object.defineProperty(window, 'indexedDB', {configurable: true, get() { throw new Error('IndexedDB indisponível neste teste.'); }});
  });
  await page.goto(baseUrl, {waitUntil: 'domcontentloaded'});
  await waitAppReady(page);

  await openTab(page, 'Ajustes');
  await page.locator('input[data-setting="autoStartRest"]').check();
  await page.waitForFunction(() => document.getElementById('save-state')?.textContent.includes('Salvo'));
  await openTab(page, 'Empurrar A');
  await page.getByRole('button', {name: 'Iniciar treino', exact: true}).click();
  await waitStatus(page, 'Iniciado');
  const beforeFailureBackup = await page.evaluate(() => localStorage.getItem('treinohard_auto_backups_v11'));

  const row = page.locator('article.section-card').filter({hasText: '1. Supino reto'}).first().locator('.set-row:not(.is-warmup)').first();
  await row.locator('.set-field-reps input').fill('12');
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function failPrimary(key, value) {
      if (String(key).startsWith('treinohard_document_v11')) throw new Error('Falha dirigida na persistência.');
      return original.call(this, key, value);
    };
  });
  await row.getByRole('button', {name: /^Concluir série 1$/}).click();
  await page.waitForFunction(() => document.getElementById('save-state')?.textContent.includes('Falha ao salvar'));
  assert.equal(await page.locator('#timer-bar').isHidden(), true, 'descanso automático não pode iniciar após falha');
  let stored = await page.evaluate(() => JSON.parse(localStorage.getItem('treinohard_document_v11')));
  let set = stored.sessions.find(session => session.workoutId === 'push_a').exercises
    .find(log => log.exerciseId === 'chest_press_machine').sets.find(item => item.type === 'work');
  assert.equal(set.completedAt, '');
  assert.equal(set.status, '');

  await page.getByRole('button', {name: 'Encerrar como parcial', exact: true}).click();
  await page.locator('#app-modal').getByRole('button', {name: 'Encerrar como parcial', exact: true}).click();
  await page.waitForFunction(() => document.getElementById('save-state')?.textContent.includes('Falha ao salvar'));
  stored = await page.evaluate(() => JSON.parse(localStorage.getItem('treinohard_document_v11')));
  assert.equal(stored.sessions.find(session => session.workoutId === 'push_a').status, 'started');
  assert.doesNotMatch(await page.locator('#app-modal').innerText(), /Treino encerrado como parcial/i);
  assert.equal(await page.evaluate(() => localStorage.getItem('treinohard_auto_backups_v11')), beforeFailureBackup, 'não criar backup de uma finalização que falhou');
  assert.deepEqual(errors, []);
});

test('sessão terminal é somente leitura até reabertura, inclusive contra evento sintético', {timeout: 150000}, async t => {
  const {page, errors} = await openApp(t, {fixedTime: SEGUNDA_FIXA});
  await openTab(page, 'Empurrar A');
  await page.getByRole('button', {name: 'Iniciar treino', exact: true}).click();
  await waitStatus(page, 'Iniciado');
  const row = page.locator('article.section-card').filter({hasText: '1. Supino reto'}).first().locator('.set-row:not(.is-warmup)').first();
  await row.locator('.set-field-load input').fill('40');
  await row.locator('.set-field-load input').blur();
  await page.getByRole('button', {name: 'Cancelar', exact: true}).click();
  await page.locator('#app-modal').getByRole('button', {name: 'Cancelar sessão', exact: true}).click();
  await waitStatus(page, 'Cancelado');

  assert.equal(await page.locator('#panel-push_a').getAttribute('aria-readonly'), 'true');
  assert.match(await page.locator('.session-readonly-banner').innerText(), /somente leitura/i);
  assert.equal(await row.locator('.set-field-load input').isDisabled(), true);
  const before = await readStoredDocument(page);
  await page.evaluate(() => {
    const input = document.querySelector('.set-row:not(.is-warmup) input[data-field="load"]');
    input.disabled = false;
    input.value = '999';
    input.dispatchEvent(new Event('change', {bubbles: true}));
  });
  await page.waitForTimeout(400);
  const afterAttempt = await readStoredDocument(page);
  assert.equal(afterAttempt.revision, before.revision);
  assert.equal(afterAttempt.sessions.find(session => session.workoutId === 'push_a').exercises
    .find(log => log.exerciseId === 'chest_press_machine').sets.find(item => item.type === 'work').load, '40');

  await page.getByRole('button', {name: 'Reabrir sessão', exact: true}).click();
  await waitStatus(page, 'Pausado');
  const reopened = page.locator('article.section-card').filter({hasText: '1. Supino reto'}).first().locator('.set-row:not(.is-warmup)').first();
  assert.equal(await reopened.locator('.set-field-load input').isEnabled(), true);
  const revision = (await readStoredDocument(page)).revision;
  await reopened.locator('.set-field-load input').fill('42');
  await reopened.locator('.set-field-load input').blur();
  const saved = await waitForStoredRevision(page, revision);
  assert.equal(saved.sessions.find(session => session.workoutId === 'push_a').exercises
    .find(log => log.exerciseId === 'chest_press_machine').sets.find(item => item.type === 'work').load, '42');
  assert.deepEqual(errors, []);
});

test('editar carga, repetições ou RIR invalida confirmação e restaura foco semântico', {timeout: 180000}, async t => {
  const {page, errors} = await openApp(t, {fixedTime: SEGUNDA_FIXA});
  await openTab(page, 'Empurrar A');
  await page.getByRole('button', {name: 'Iniciar treino', exact: true}).click();
  await waitStatus(page, 'Iniciado');
  const row = () => page.locator('article.section-card').filter({hasText: '1. Supino reto'}).first().locator('.set-row:not(.is-warmup)').first();
  await row().locator('.set-field-load input').fill('40');
  await row().locator('.set-field-reps input').fill('12');
  await row().locator('.set-field-rir select').selectOption('2');

  const confirm = async () => {
    const previous = (await readStoredDocument(page)).revision;
    const button = row().getByRole('button', {name: /^(Concluir|Atualizar) série 1$/});
    const setId = await button.getAttribute('data-set-id');
    await button.click();
    await waitForStoredRevision(page, previous);
    assert.deepEqual(await page.evaluate(() => ({action: document.activeElement?.dataset?.action, setId: document.activeElement?.dataset?.setId})), {action: 'set-complete', setId});
  };
  const assertInvalidated = async field => {
    const stored = await readStoredDocument(page);
    const log = stored.sessions.find(session => session.workoutId === 'push_a').exercises.find(item => item.exerciseId === 'chest_press_machine');
    const set = log.sets.find(item => item.type === 'work');
    assert.equal(set.completedAt, '', `${field} precisa limpar completedAt`);
    assert.equal(log.completed, false);
    assert.doesNotMatch(await row().getAttribute('class'), /is-complete/);
  };

  await confirm();
  let revision = (await readStoredDocument(page)).revision;
  const load = row().locator('.set-field-load input');
  await load.fill('42');
  await load.evaluate(node => node.dispatchEvent(new Event('change', {bubbles: true})));
  await waitForStoredRevision(page, revision);
  assert.equal(await page.evaluate(() => document.activeElement?.dataset?.field), 'load');
  await assertInvalidated('carga');

  await confirm();
  revision = (await readStoredDocument(page)).revision;
  const reps = row().locator('.set-field-reps input');
  await reps.fill('13');
  await reps.evaluate(node => node.dispatchEvent(new Event('change', {bubbles: true})));
  await waitForStoredRevision(page, revision);
  assert.equal(await page.evaluate(() => document.activeElement?.dataset?.field), 'reps');
  await assertInvalidated('repetições');

  await confirm();
  revision = (await readStoredDocument(page)).revision;
  await row().locator('.set-field-rir select').selectOption('3');
  await waitForStoredRevision(page, revision);
  assert.equal(await page.evaluate(() => document.activeElement?.dataset?.field), 'rir');
  await assertInvalidated('RIR');
  assert.deepEqual(errors, []);
});

test('troca de semana preserva máquina, variante e faixa alta de sessão vazia', {timeout: 150000}, async t => {
  const {page, errors} = await openApp(t, {fixedTime: SEGUNDA_FIXA});
  await openTab(page, 'Empurrar B');
  const chest = () => page.locator('article.section-card').filter({hasText: '1. Supino reto'}).first();
  await abrirDetalhes(chest());
  let revision = (await readStoredDocument(page)).revision;
  await chest().locator('input[data-field="machineId"]').fill('máquina convergente 7');
  await chest().locator('input[data-field="machineId"]').blur();
  await waitForStoredRevision(page, revision);
  const triceps = () => page.locator('article.section-card').filter({hasText: 'Tríceps testa ou extensão acima da cabeça'}).first();
  await abrirDetalhes(triceps());
  const alternate = triceps().locator('button[data-action="variation-pick"]:not(.on)').first();
  const variationId = await alternate.getAttribute('data-variation-id');
  revision = (await readStoredDocument(page)).revision;
  await alternate.click();
  await waitForStoredRevision(page, revision);

  const lateral = () => page.locator('article.section-card').filter({hasText: 'Elevação lateral com halteres'}).first();
  await abrirDetalhes(lateral());
  revision = (await readStoredDocument(page)).revision;
  await lateral().locator('input[data-action="high-rep-toggle"]').check();
  await waitForStoredRevision(page, revision);
  const before = await readStoredDocument(page);
  const beforeSession = before.sessions.find(session => session.workoutId === 'push_b');
  const chestBefore = beforeSession.exercises.find(log => log.exerciseId === 'chest_press_machine');
  const tricepsBefore = beforeSession.exercises.find(log => log.exerciseId === 'triceps_overhead');
  const lateralBefore = beforeSession.exercises.find(log => log.exerciseId === 'lateral_raise_dumbbell');

  revision = before.revision;
  await page.locator('button[data-action="cycle-week-set"][data-week="3"]').click();
  const after = await waitForStoredRevision(page, revision);
  const session = after.sessions.find(item => item.id === beforeSession.id);
  const chestAfter = session.exercises.find(log => log.exerciseId === 'chest_press_machine');
  const tricepsAfter = session.exercises.find(log => log.exerciseId === 'triceps_overhead');
  const lateralAfter = session.exercises.find(log => log.exerciseId === 'lateral_raise_dumbbell');
  assert.equal(session.week, 3);
  assert.equal(chestAfter.id, chestBefore.id);
  assert.equal(chestAfter.machineId, 'máquina convergente 7');
  assert.deepEqual([chestAfter.prescriptionSnapshot.min, chestAfter.prescriptionSnapshot.max], [10, 12]);
  assert.equal(tricepsAfter.id, tricepsBefore.id);
  assert.equal(tricepsAfter.variationId, variationId);
  assert.equal(lateralAfter.id, lateralBefore.id);
  assert.equal(lateralAfter.highRepPreference, true);
  assert.equal(lateralAfter.prescriptionSnapshot.label, '12–20');
  assert.equal(session.exercises.flatMap(log => log.sets).some(set => set.load || set.reps || set.status || set.completedAt), false);
  assert.deepEqual(errors, []);
});

test('+30 segundos reinicia o cronômetro depois de zero e continua decrementando', {timeout: 90000}, async t => {
  const {page, errors} = await openApp(t, {fixedTime: SEGUNDA_FIXA});
  await openTab(page, 'Empurrar A');
  await page.getByRole('button', {name: 'Iniciar treino', exact: true}).click();
  await waitStatus(page, 'Iniciado');
  const row = () => page.locator('article.section-card').filter({hasText: '1. Supino reto'}).first().locator('.set-row:not(.is-warmup)').first();
  await openSetMore(row());
  const revision = (await readStoredDocument(page)).revision;
  const rest = row().locator('input[data-field="nextRestSeconds"]');
  await rest.fill('1');
  await rest.blur();
  await waitForStoredRevision(page, revision);
  await openSetMore(row());
  await row().getByRole('button', {name: 'Iniciar descanso desta série', exact: true}).click();
  // O restante da suíte fixa o relógio civil para tornar a agenda determinística.
  // Avance esse relógio explicitamente: os callbacks continuam reais, e o teste
  // comprova que +30 recria o intervalo depois de ele ter sido zerado.
  await page.clock.setFixedTime(new Date(SEGUNDA_FIXA.getTime() + 2000));
  await page.waitForFunction(() => document.getElementById('timer-number')?.textContent === '0:00', null, {timeout: 5000});
  await page.locator('#timer-bar').getByRole('button', {name: '+30 s', exact: true}).click();
  const first = Number(/(\d+)/.exec(await page.locator('#timer-number').getAttribute('aria-label'))[1]);
  assert.ok(first >= 29 && first <= 30, `esperado aproximadamente 30 s, recebido ${first}`);
  await page.clock.setFixedTime(new Date(SEGUNDA_FIXA.getTime() + 3500));
  await page.waitForFunction(previous => {
    const current = Number(/(\d+)/.exec(document.getElementById('timer-number')?.getAttribute('aria-label') || '')?.[1]);
    return Number.isFinite(current) && current < previous;
  }, first, {timeout: 5000});
  const second = Number(/(\d+)/.exec(await page.locator('#timer-number').getAttribute('aria-label'))[1]);
  assert.ok(second < first && second >= 27, `o cronômetro congelou após +30: ${first} → ${second}`);
  assert.deepEqual(errors, []);
});

test('série adversa permanece no histórico bruto mas nunca vira referência ou melhor carga', {timeout: 210000}, async t => {
  const {page, errors} = await openApp(t, {fixedTime: SEGUNDA_FIXA});
  await openTab(page, 'Empurrar A');
  await page.getByRole('button', {name: 'Iniciar treino', exact: true}).click();
  await waitStatus(page, 'Iniciado');
  const card = () => page.locator('article.section-card').filter({hasText: 'Voador (peck deck)'}).first();
  await abrirDetalhes(card());
  await card().locator('input[data-field="machineId"]').fill('polia segura');
  await card().locator('input[data-field="machineId"]').blur();
  await page.waitForTimeout(400);

  let first = card().locator('.set-row:not(.is-warmup)').nth(0);
  await first.locator('.set-field-load input').fill('99');
  await first.locator('.set-field-reps input').fill('5');
  await openSetMore(first);
  await first.locator('select[data-field="status"]').selectOption('pain');
  await first.getByRole('button', {name: /^Concluir série 1$/}).click();
  await page.waitForTimeout(350);

  const second = card().locator('.set-row:not(.is-warmup)').nth(1);
  await second.locator('.set-field-load input').fill('30');
  await second.locator('.set-field-reps input').fill('12');
  await second.locator('.set-field-rir select').selectOption('2');
  await second.getByRole('button', {name: /^Concluir série 2$/}).click();
  await page.getByRole('button', {name: 'Encerrar como parcial', exact: true}).click();
  await page.locator('#app-modal').getByRole('button', {name: 'Encerrar como parcial', exact: true}).click();
  await page.waitForTimeout(600);
  await fecharResumo(page);

  const previous = await readStoredDocument(page);
  const oldSession = previous.sessions.find(session => session.workoutId === 'push_a');
  const oldLog = oldSession.exercises.find(log => log.exerciseId === 'machine_fly');
  assert.equal(oldLog.sets.some(set => set.load === '99' && set.status === 'pain'), true, 'a ocorrência adversa deve permanecer registrada');
  const decision = previous.progressionDecisions.find(item => item.sessionId === oldSession.id && item.exerciseId === 'machine_fly');
  assert.equal(decision.load, '30', 'a decisão não pode usar os 99 kg associados à dor');

  await page.clock.setFixedTime(new Date(2026, 7, 17, 8, 0, 0));
  await reloadApp(page);
  await openTab(page, 'Empurrar A');
  const plan = page.getByRole('button', {name: 'Planejar para hoje', exact: true});
  if (await plan.count()) await plan.click();
  const reference = await card().locator('.prevref').innerText();
  assert.match(reference, /30×12/);
  assert.doesNotMatch(reference, /99×5/);
  await card().getByRole('button', {name: '☰ Histórico', exact: true}).click();
  const history = await page.locator('#modal-content').innerText();
  assert.match(history, /Melhor série registrada: 30 × 12/);
  assert.doesNotMatch(history, /99 × 5/);
  await page.keyboard.press('Escape');
  const beforeCopy = await readStoredDocument(page);
  await card().getByRole('button', {name: '↩ Copiar anterior', exact: true}).click();
  await waitForStoredRevision(page, beforeCopy.revision);
  const copied = card().locator('.set-row:not(.is-warmup) .set-field-load input');
  assert.equal(await copied.nth(0).getAttribute('placeholder'), 'kg');
  assert.deepEqual(await copied.evaluateAll(inputs => inputs.map(input => input.value)), ['', '30', ''],
    'a primeira série com dor não sugere carga; a segunda válida permanece na segunda posição');
  assert.deepEqual(errors, []);
});

test('funcional: Hoje distingue pausa e consulta encerrada sem retomar ou reabrir sozinho', {timeout: 120000}, async t => {
  const {page, errors} = await openApp(t, {fixedTime: SEGUNDA_FIXA});
  const base = await readStoredDocument(page);
  for (const status of ['paused', 'completed', 'partial', 'skipped']) {
    const document = structuredClone(base);
    const session = document.sessions.find(item => item.workoutId === 'push_a');
    Object.assign(session, {status, startedAt: '2026-08-10T11:00:00.000Z', actualDate: '2026-08-10', pausedAt: status === 'paused' ? '2026-08-10T11:00:00.000Z' : '', completedAt: status === 'paused' ? '' : '2026-08-10T11:01:00.000Z', durationSeconds: 60});
    await writeStoredDocument(page, document);
    await reloadApp(page);
    const label = status === 'paused' ? 'Abrir treino pausado' : 'Consultar treino encerrado';
    const before = await readStoredDocument(page);
    await page.locator('.today-card').getByRole('button', {name: label, exact: true}).click();
    assert.equal((await readStoredDocument(page)).sessions.find(item => item.id === session.id).status, status);
    assert.equal((await readStoredDocument(page)).revision, before.revision, 'navegar não pode salvar ou reabrir');
    if (status === 'paused') assert.equal(await page.getByRole('button', {name: 'Retomar', exact: true}).count(), 1);
    else {
      assert.equal(await page.getByRole('button', {name: 'Reabrir sessão', exact: true}).count(), 1);
      assert.equal(await page.locator('.session-next-action').count(), 0);
      assert.equal(await page.locator('.set-field-load input').first().isDisabled(), true);
    }
  }
  assert.deepEqual(errors, []);
});

test('funcional: próximo pendente alcança mobilidade e primeira série útil sem gravar', {timeout: 120000}, async t => {
  const {page, errors} = await openApp(t, {fixedTime: SEGUNDA_FIXA, viewport: {width: 390, height: 844}});
  const document = await readStoredDocument(page);
  const legs = document.sessions.find(item => item.workoutId === 'legs_a');
  const firstMobility = legs.exercises.find(log => !log.sets.length);
  assert.ok(firstMobility);
  legs.exercises.forEach(log => {
    log.completed = log.id !== firstMobility.id;
    log.sets.filter(set => set.type === 'work').forEach(set => Object.assign(set, {load: '20', reps: '12', status: 'completed', completedAt: '2026-08-10T11:00:00.000Z'}));
  });
  const push = document.sessions.find(item => item.workoutId === 'push_a');
  Object.assign(push, {status: 'started', actualDate: '2026-08-10', startedAt: '2026-08-10T11:00:00.000Z'});
  const pushLog = push.exercises.find(log => log.exerciseId === 'chest_press_machine');
  Object.assign(pushLog.sets.find(set => set.type === 'work'), {load: '35', reps: '12', status: 'completed', completedAt: '2026-08-10T11:00:00.000Z'});
  await writeStoredDocument(page, document);
  await reloadApp(page);
  const before = await readStoredDocument(page);
  await page.locator('.today-card').getByRole('button', {name: 'Continuar treino', exact: true}).click();
  const second = page.locator('#exercicio-chest_press_machine .set-row:not(.is-warmup)').nth(1).locator('.set-field-load input');
  assert.equal(await second.evaluate(node => node === document.activeElement), true, 'continuar deve chegar à série pendente, não ao botão Marcar');
  assert.equal(await second.evaluate(node => {
    const r = node.getBoundingClientRect();
    return r.top > document.querySelector('.tabs-nav').getBoundingClientRect().bottom && r.bottom < innerHeight;
  }), true);
  assert.match(await second.evaluate(node => node.closest('[role="group"]').getAttribute('aria-label')), /Supino reto · série de trabalho 2/);
  await openTab(page, 'Pernas A');
  await page.getByRole('button', {name: 'Ir ao próximo pendente', exact: true}).click();
  const mobility = page.locator(`#exercicio-${firstMobility.exerciseId}`);
  assert.equal(await mobility.locator('[data-action="mobility-complete"]').evaluate(node => node === document.activeElement), true);
  const lastStrength = page.locator('.section-card').filter({has: page.locator('.donebox')}).last();
  await lastStrength.getByRole('button', {name: 'Ir para o próximo', exact: true}).click();
  assert.equal(await mobility.locator('[data-action="mobility-complete"]').evaluate(node => node === document.activeElement), true, 'retorno do último exercício à mobilidade deve funcionar');
  const after = await readStoredDocument(page);
  assert.equal(after.revision, before.revision);
  assert.deepEqual(after.sessions, before.sessions);
  assert.deepEqual(errors, []);
});

test('funcional: navegação mantém foco na aba e atalhos levam à nova tarefa', {timeout: 90000}, async t => {
  const {page, errors} = await openApp(t, {fixedTime: SEGUNDA_FIXA});
  await openTab(page, 'Medidas');
  assert.equal(await page.locator('#tab-measurements').evaluate(node => node === document.activeElement), true);
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.locator('#tab-cycles').evaluate(node => node === document.activeElement), true);
  await openTab(page, 'Hoje');
  await page.getByRole('button', {name: '+ Registrar caminhada', exact: true}).click();
  assert.equal(await page.locator('#panel-cardio').evaluate(node => node === document.activeElement), true);
  assert.deepEqual(errors, []);
});

test('funcional: rascunho de Medidas sobrevive à navegação, redesenho e falha sem virar histórico', {timeout: 120000}, async t => {
  const {page, errors} = await openApp(t, {fixedTime: SEGUNDA_FIXA});
  await openTab(page, 'Medidas');
  await page.locator('[name="weight"]').fill('109,5');
  await page.locator('[name="thighLeft"]').fill('61,2');
  await page.locator('[name="note"]').fill('rascunho de teste');
  assert.match(await page.locator('#measurement-draft-status').innerText(), /Rascunho não salvo/);
  assert.equal((await readStoredDocument(page)).measurements.length, 0);
  assert.equal(await page.evaluate(() => { const event = new Event('beforeunload', {cancelable: true}); window.dispatchEvent(event); return event.defaultPrevented; }), true);
  await openTab(page, 'Hoje');
  await openTab(page, 'Medidas');
  assert.equal(await page.locator('[name="weight"]').inputValue(), '109,5');
  await page.locator('[data-action="cycle-week-set"][data-week="2"]').click();
  assert.equal(await page.locator('[name="thighLeft"]').inputValue(), '61,2');
  await page.evaluate(() => {
    window.failMeasure = true;
    const write = THFStorage.AppStorage.prototype.writeDocument;
    THFStorage.AppStorage.prototype.writeDocument = function (...args) { return window.failMeasure ? Promise.reject(new Error('Falha simulada em Medidas.')) : write.apply(this, args); };
  });
  await page.getByRole('button', {name: 'Salvar medidas', exact: true}).click();
  await page.waitForFunction(() => document.querySelector('#save-state').textContent === 'Falha ao salvar');
  await openTab(page, 'Hoje');
  await openTab(page, 'Medidas');
  assert.equal(await page.locator('[name="note"]').inputValue(), 'rascunho de teste');
  assert.equal((await readStoredDocument(page)).measurements.length, 0);
  await page.evaluate(() => { window.failMeasure = false; });
  const revision = (await readStoredDocument(page)).revision;
  await page.getByRole('button', {name: 'Salvar medidas', exact: true}).click();
  await waitForStoredRevision(page, revision);
  await page.waitForFunction(() => document.querySelector('[name="weight"]').value === '');
  assert.equal((await readStoredDocument(page)).measurements.length, 1);
  assert.equal(await page.locator('#measurement-draft-status').getAttribute('data-dirty'), 'false');
  assert.equal(await page.evaluate(() => { const event = new Event('beforeunload', {cancelable: true}); window.dispatchEvent(event); return event.defaultPrevented; }), false);
  await page.locator('[name="weight"]').fill('107');
  await page.getByRole('button', {name: 'Limpar formulário', exact: true}).click();
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('[name="weight"]').inputValue(), '107', 'cancelar descarte deve manter rascunho');
  await page.getByRole('button', {name: 'Limpar formulário', exact: true}).click();
  await page.getByRole('button', {name: 'Descartar rascunho', exact: true}).click();
  assert.equal(await page.locator('[name="weight"]').inputValue(), '');
  assert.equal((await readStoredDocument(page)).measurements.length, 1, 'limpar formulário não apaga histórico');
  assert.deepEqual(errors, []);
});

test('funcional: Medidas evita submit duplicado e conserva edição feita durante gravação lenta', {timeout: 120000}, async t => {
  const {page, errors} = await openApp(t, {fixedTime: SEGUNDA_FIXA});
  await openTab(page, 'Medidas');
  await page.locator('[name="weight"]').fill('110');
  await page.evaluate(() => {
    window.measureWrites = [];
    const write = THFStorage.AppStorage.prototype.writeDocument;
    THFStorage.AppStorage.prototype.writeDocument = async function (...args) { await new Promise(resolve => window.measureWrites.push(resolve)); return write.apply(this, args); };
  });
  await page.getByRole('button', {name: 'Salvar medidas', exact: true}).click();
  await page.waitForFunction(() => window.measureWrites.length === 1);
  await page.locator('[name="weight"]').fill('109');
  await page.locator('.measurement-form').dispatchEvent('submit');
  await page.evaluate(() => window.measureWrites[0]());
  await page.waitForFunction(() => document.querySelector('#save-state').textContent === 'Salvo neste aparelho');
  assert.equal((await readStoredDocument(page)).measurements.length, 1);
  assert.equal((await readStoredDocument(page)).measurements[0].weight, '110');
  assert.equal(await page.locator('[name="weight"]').inputValue(), '109');
  assert.equal(await page.locator('#measurement-draft-status').getAttribute('data-dirty'), 'true');
  assert.equal(await page.evaluate(() => window.measureWrites.length), 1);
  assert.deepEqual(errors, []);
});

test('funcional: atalho unilateral escolhe só o lado pendente e não altera registros', {timeout: 90000}, async t => {
  const {page, errors} = await openApp(t, {fixedTime: SEGUNDA_FIXA});
  const document = await readStoredDocument(page);
  const session = document.sessions.find(item => item.workoutId === 'pull_a');
  session.exercises.forEach(log => {
    log.completed = !(log.exerciseId === 'unilateral_row_machine' && log.side === 'left');
    if (log.completed) log.sets.filter(set => set.type === 'work').forEach(set => Object.assign(set, {load: '20', reps: '12', status: 'completed', completedAt: '2026-08-10T11:00:00.000Z'}));
  });
  await writeStoredDocument(page, document);
  await reloadApp(page);
  await openTab(page, 'Puxar A');
  const card = page.locator('#exercicio-unilateral_row_machine');
  assert.equal(await card.locator('[data-action="side-pick"][data-side="right"]').getAttribute('aria-pressed'), 'true');
  const before = await readStoredDocument(page);
  await page.getByRole('button', {name: 'Ir ao próximo pendente', exact: true}).click();
  assert.equal(await card.locator('[data-action="side-pick"][data-side="left"]').getAttribute('aria-pressed'), 'true');
  assert.equal(await card.locator('.set-field-load input').first().evaluate(node => node === document.activeElement), true);
  const after = await readStoredDocument(page);
  assert.deepEqual(after, before);
  assert.deepEqual(errors, []);
});

test('funcional: atualização PWA não descarta rascunho nem o que foi digitado durante ativação', {timeout: 120000}, async t => {
  const {page, errors} = await openApp(t, {fixedTime: SEGUNDA_FIXA, serviceWorkers: 'allow'});
  await page.evaluate(() => navigator.serviceWorker.ready);
  await openTab(page, 'Medidas');
  await page.locator('[name="weight"]').fill('110');
  await page.evaluate(() => {
    window.updateMessages = [];
    window.__treinoHardWaitingRegistration = {waiting: {postMessage: message => window.updateMessages.push(message)}};
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.dataset.action = 'pwa-update';
    trigger.textContent = 'Atualizar teste';
    document.body.append(trigger);
  });
  await page.getByRole('button', {name: 'Atualizar teste', exact: true}).click();
  assert.deepEqual(await page.evaluate(() => window.updateMessages), []);
  assert.match(await page.locator('#app-notice').innerText(), /Salve ou descarte o rascunho/);
  assert.equal(await page.locator('[name="weight"]').inputValue(), '110');
  await page.getByRole('button', {name: 'Limpar formulário', exact: true}).click();
  await page.getByRole('button', {name: 'Descartar rascunho', exact: true}).click();
  await page.getByRole('button', {name: 'Atualizar teste', exact: true}).click();
  await page.waitForFunction(() => window.updateMessages.length === 1);
  assert.deepEqual(await page.evaluate(() => window.updateMessages), [{type: 'SKIP_WAITING'}]);
  await page.locator('[name="weight"]').fill('109');
  await page.evaluate(() => navigator.serviceWorker.dispatchEvent(new Event('controllerchange')));
  assert.match(await page.locator('#app-notice').innerText(), /seu rascunho de Medidas continua aberto/);
  assert.equal(await page.locator('[name="weight"]').inputValue(), '109');
  assert.equal(await page.evaluate(() => window.updateMessages.length), 1, 'a página não foi recarregada');
  await page.getByRole('button', {name: 'Limpar formulário', exact: true}).click();
  await page.getByRole('button', {name: 'Descartar rascunho', exact: true}).click();
  await openTab(page, 'Empurrar A');
  await page.evaluate(() => {
    window.updateWrites = [];
    const write = THFStorage.AppStorage.prototype.writeDocument;
    let holdFirst = true;
    THFStorage.AppStorage.prototype.writeDocument = async function (...args) {
      // O blur também enfileira uma gravação: só a primeira precisa ficar
      // suspensa para provar a janela de atualização, sem bloquear a fila toda.
      if (holdFirst) { holdFirst = false; await new Promise(resolve => window.updateWrites.push(resolve)); }
      return write.apply(this, args);
    };
  });
  await page.locator('#exercicio-chest_press_machine .set-field-load input').first().fill('25');
  await page.waitForFunction(() => window.updateWrites.length === 1);
  await page.getByRole('button', {name: 'Atualizar teste', exact: true}).click();
  await openTab(page, 'Medidas');
  await page.locator('[name="weight"]').fill('108');
  await page.evaluate(() => window.updateWrites[0]());
  await page.waitForFunction(() => document.querySelector('#save-state').textContent === 'Salvo neste aparelho');
  assert.equal(await page.locator('[name="weight"]').inputValue(), '108', 'o rascunho surgido durante flush também bloqueia reload');
  assert.match(await page.locator('#app-notice').innerText(), /Salve ou descarte o rascunho/);
  assert.deepEqual(errors, []);
});

test('descanso: desfazer na barra exige a mesma série e o cartão não para outro intervalo', {timeout: 120000}, async t => {
  const {page, errors} = await openApp(t, {fixedTime: SEGUNDA_FIXA});
  await openTab(page, 'Empurrar A');
  const firstCard = () => page.locator('#exercicio-chest_press_machine');
  const firstRow = () => firstCard().locator('.set-row:not(.is-warmup)').first();
  const otherCard = () => page.locator('#exercicio-incline_press_machine');
  await firstRow().locator('.set-field-reps input').fill('12');
  let before = await readStoredDocument(page);
  await firstRow().getByRole('button', {name: 'Concluir série 1', exact: true}).click();
  await waitForStoredRevision(page, before.revision);
  await openSetMore(firstRow());
  await firstRow().getByRole('button', {name: 'Iniciar descanso desta série', exact: true}).click();
  const timerUndo = page.locator('#timer-bar [data-action="timer-undo"]');
  assert.equal(await timerUndo.isEnabled(), true, 'a série que iniciou o descanso pode ser desfeita pela barra');

  await otherCard().locator('[data-action="timer-start-rest"]').click();
  assert.equal(await timerUndo.isDisabled(), true, 'um descanso manual de outro exercício não pode desfazer a série anterior');
  before = await readStoredDocument(page);
  // Mesmo um evento sintético não pode ultrapassar a guarda de contexto.
  await timerUndo.dispatchEvent('click');
  assert.deepEqual(await readStoredDocument(page), before, 'não alterar outra série ao acionar a barra fora de contexto');
  assert.match(await page.locator('#timer-label').innerText(), /Supino inclinado/);

  await firstCard().locator('.quickrow [data-action="timer-undo"]').click();
  const undone = await waitForStoredRevision(page, before.revision);
  const set = undone.sessions.find(session => session.workoutId === 'push_a').exercises
    .find(log => log.exerciseId === 'chest_press_machine').sets.find(item => item.type === 'work');
  assert.equal(set.completedAt, '', 'Desfazer no cartão ainda restaura a última série confirmada');
  assert.equal(await page.locator('#timer-bar').isVisible(), true, 'desfazer outro registro não pode parar o intervalo atual');
  assert.match(await page.locator('#timer-label').innerText(), /Supino inclinado/);
  assert.deepEqual(errors, []);
});

test('descanso: cancelar, pular e remarcar só param o próprio intervalo após salvar', {timeout: 180000}, async t => {
  const cases = [
    {name: 'cancelar', action: 'session-cancel', confirm: 'session-cancel-confirm', status: 'cancelled'},
    {name: 'pular', action: 'session-skip', confirm: 'session-skip-confirm', status: 'skipped'},
    {name: 'remarcar', action: 'session-reschedule', confirm: 'session-reschedule-confirm', status: 'rescheduled'}
  ];
  for (const item of cases) await t.test(item.name, async subtest => {
    const {page, errors} = await openApp(subtest, {fixedTime: SEGUNDA_FIXA});
    await openTab(page, 'Empurrar A');
    await page.getByRole('button', {name: 'Iniciar treino', exact: true}).click();
    await waitStatus(page, 'Iniciado');
    await page.locator('#exercicio-chest_press_machine [data-action="timer-start-rest"]').click();
    const before = await readStoredDocument(page);
    const tracked = before.sessions.find(session => session.workoutId === 'push_a').id;
    await page.evaluate(() => {
      window.rejectTimerTransition = true;
      const original = THFStorage.AppStorage.prototype.writeDocument;
      THFStorage.AppStorage.prototype.writeDocument = function (...args) {
        if (window.rejectTimerTransition) return Promise.reject(new Error('Falha dirigida ao encerrar sessão com intervalo.'));
        return original.apply(this, args);
      };
    });
    await page.locator(`#panels [data-action="${item.action}"]`).click();
    if (item.status === 'rescheduled') await page.locator('#reschedule-date').fill('2026-08-11');
    await page.locator(`#app-modal [data-action="${item.confirm}"]`).click();
    await page.waitForFunction(() => document.getElementById('save-state')?.textContent === 'Falha ao salvar');
    assert.equal((await readStoredDocument(page)).sessions.find(session => session.id === tracked).status, 'started');
    assert.equal(await page.locator('#timer-bar').isVisible(), true, 'falha de gravação deve conservar o intervalo');
    await page.evaluate(() => { window.rejectTimerTransition = false; });
    await page.locator(`#app-modal [data-action="${item.confirm}"]`).click();
    const saved = await waitForStoredRevision(page, before.revision);
    await page.locator('#app-modal').waitFor({state: 'hidden'});
    assert.equal(saved.sessions.find(session => session.id === tracked).status, item.status);
    assert.equal(await page.locator('#timer-bar').isHidden(), true, 'sucesso deve parar o intervalo da sessão encerrada');
    assert.deepEqual(errors, []);
  });
});

test('descanso: encerrar outra sessão preserva o cronômetro atual', {timeout: 120000}, async t => {
  const {page, errors} = await openApp(t, {fixedTime: SEGUNDA_FIXA});
  await openTab(page, 'Empurrar A');
  await page.getByRole('button', {name: 'Iniciar treino', exact: true}).click();
  await waitStatus(page, 'Iniciado');
  await page.locator('#exercicio-chest_press_machine [data-action="timer-start-rest"]').click();
  await openTab(page, 'Puxar A');
  await page.locator('article.section-card [data-action="timer-start-rest"]').first().click();
  const label = await page.locator('#timer-label').innerText();
  await openTab(page, 'Empurrar A');
  const before = await readStoredDocument(page);
  await page.getByRole('button', {name: 'Cancelar', exact: true}).click();
  await page.locator('#app-modal').getByRole('button', {name: 'Cancelar sessão', exact: true}).click();
  await waitForStoredRevision(page, before.revision);
  await waitStatus(page, 'Cancelado');
  assert.equal(await page.locator('#timer-bar').isVisible(), true, 'cancelar Empurrar A não pode parar o intervalo de Puxar A');
  assert.equal(await page.locator('#timer-label').innerText(), label);
  await openTab(page, 'Empurrar B');
  await page.getByRole('button', {name: 'Iniciar treino', exact: true}).click();
  await waitStatus(page, 'Iniciado');
  await page.getByRole('button', {name: 'Encerrar como parcial', exact: true}).click();
  await page.locator('#app-modal').getByRole('button', {name: 'Encerrar como parcial', exact: true}).click();
  await page.waitForFunction(() => document.querySelector('#modal-title').textContent === 'Treino encerrado como parcial');
  assert.equal(await page.locator('#timer-bar').isVisible(), true, 'finalizar Empurrar B não pode parar o intervalo de Puxar A');
  assert.equal(await page.locator('#timer-label').innerText(), label);
  assert.deepEqual(errors, []);
});

test('descanso: novo intervalo limpa anúncio anterior e cada término avisa uma vez', {timeout: 120000}, async t => {
  const {page, errors} = await openApp(t, {fixedTime: SEGUNDA_FIXA});
  await page.evaluate(() => {
    window.timerVibrations = [];
    Object.defineProperty(navigator, 'vibrate', {configurable: true, value: pattern => {
      window.timerVibrations.push(pattern);
      return true;
    }});
  });
  await openTab(page, 'Empurrar A');
  const row = () => page.locator('#exercicio-chest_press_machine .set-row:not(.is-warmup)').first();
  await openSetMore(row());
  const before = await readStoredDocument(page);
  await row().locator('input[data-field="nextRestSeconds"]').fill('1');
  await row().locator('input[data-field="nextRestSeconds"]').blur();
  await waitForStoredRevision(page, before.revision);
  await openSetMore(row());
  await row().getByRole('button', {name: 'Iniciar descanso desta série', exact: true}).click();
  await page.clock.setFixedTime(new Date(SEGUNDA_FIXA.getTime() + 2000));
  await page.waitForFunction(() => document.getElementById('timer-announcement')?.textContent === 'Intervalo concluído.');
  assert.equal(await page.evaluate(() => window.timerVibrations.filter(Array.isArray).length), 1);
  await page.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('pageshow'));
  });
  await page.waitForTimeout(600);
  assert.equal(await page.evaluate(() => window.timerVibrations.filter(Array.isArray).length), 1, 'voltar à página não deve repetir o aviso');
  await row().getByRole('button', {name: 'Iniciar descanso desta série', exact: true}).click();
  assert.equal(await page.locator('#timer-announcement').textContent(), '', 'o intervalo novo não pode continuar anunciado como concluído');
  await page.clock.setFixedTime(new Date(SEGUNDA_FIXA.getTime() + 4000));
  await page.waitForFunction(() => document.getElementById('timer-announcement')?.textContent === 'Intervalo concluído.');
  assert.equal(await page.evaluate(() => window.timerVibrations.filter(Array.isArray).length), 2, 'cada intervalo deve ter seu próprio aviso');
  assert.deepEqual(errors, []);
});
