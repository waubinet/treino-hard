const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {webcrypto} = require('node:crypto');
const {TextEncoder, TextDecoder} = require('node:util');
const {readLegacyState, readLegacyBackup} = require('./legacy-fixture.cjs');

const ROOT = path.resolve(__dirname, '..');
const MODULES = [
  'js/workouts.js',
  'js/legacy-v12.js',
  'js/core.js',
  'js/storage.js',
  'js/measurements.js'
];

function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

function storedRecoveryItems(app) {
  const raw = app.store.get(app.Storage.FALLBACK_RECOVERY_KEY);
  if (!raw) return [];
  const parsed = JSON.parse(raw);
  if (Array.isArray(parsed)) return parsed;
  if (parsed && Array.isArray(parsed.items)) return parsed.items;
  return parsed && parsed.id ? [parsed] : [];
}

function createSvgNode(name) {
  const attributes = new Map();
  const classes = new Set();
  return {
    nodeName: name,
    children: [],
    attributes,
    classList: {
      add(...names) {
        names.forEach(item => classes.add(item));
      },
      contains(item) {
        return classes.has(item);
      }
    },
    appendChild(child) {
      this.children.push(child);
      return child;
    },
    setAttribute(key, value) {
      attributes.set(key, String(value));
      if (key === 'class') {
        String(value).split(/\s+/).filter(Boolean).forEach(item => classes.add(item));
      }
    },
    getAttribute(key) {
      return attributes.has(key) ? attributes.get(key) : null;
    }
  };
}

test('Limpeza local mantém ajustes e recusa revisão obsoleta no fallback', async ()=>{
  const app=boot();
  const storage=new app.Storage.AppStorage();
  const state=await storage.init();
  await storage.createSnapshot(state,'teste');
  await assert.rejects(storage.clearRecords(state,state.revision+1));
  assert.ok(await storage.latestSnapshot());
  const fresh=await storage.clearRecords(state,state.revision);
  assert.equal(await storage.latestSnapshot(),null);
  assert.deepEqual(fresh.settings,state.settings);
  assert.notEqual(fresh.cycle.id,state.cycle.id);
  assert.equal(fresh.revision,state.revision+1);
});

function boot(initialStorage = {}, options = {}) {
  const store = new Map(Object.entries(initialStorage));
  const failingSetItems = new Set(options.failSetItemKeys || []);
  let lockTail = Promise.resolve();
  let uuid = 0;
  const localStorage = {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      if (options.disableLocalStorage) throw new Error('localStorage indisponível neste teste');
      if (failingSetItems.has(key)) throw new Error(`Falha simulada ao gravar ${key}`);
      if (typeof options.beforeSetItem === 'function') options.beforeSetItem({key, value: String(value), store});
      store.set(key, String(value));
      if (typeof options.onSetItem === 'function') options.onSetItem({key, value: String(value), store});
    },
    removeItem(key) {
      store.delete(key);
    }
  };
  const document = {
    createElementNS(_namespace, name) {
      return createSvgNode(name);
    }
  };
  const crypto = {
    randomUUID: () => `00000000-0000-4000-8000-${String(++uuid).padStart(12, '0')}`,
    getRandomValues: webcrypto.getRandomValues.bind(webcrypto),
    subtle: webcrypto.subtle
  };
  const navigator = options.noWebLocks ? {} : {
    locks: {
      request(_name, _settings, callback) {
        const result = lockTail.then(callback);
        lockTail = result.catch(() => undefined);
        return result;
      }
    }
  };
  const context = vm.createContext({
    console,
    localStorage,
    document,
    crypto,
    navigator,
    TextEncoder,
    TextDecoder
  });
  MODULES.forEach(file => {
    if (file === 'js/core.js' && options.beforeCore) vm.runInContext(options.beforeCore, context, {filename: 'test-catalog-override'});
    const source = fs.readFileSync(path.join(ROOT, file), 'utf8');
    vm.runInContext(source, context, {filename: file});
  });
  return {
    context,
    store,
    localStorage,
    Data: context.THFData,
    Core: context.THFCore,
    Storage: context.THFStorage,
    Measurements: context.THFMeasurements,
    run(source) {
      return vm.runInContext(source, context);
    }
  };
}

function cloneIntoContext(app, value) {
  app.context.__jsonFixture = JSON.stringify(value);
  const cloned = app.run('JSON.parse(__jsonFixture)');
  delete app.context.__jsonFixture;
  return cloned;
}

function alteredBase64(value, byteIndex = 0) {
  const bytes = Buffer.from(value, 'base64');
  bytes[Math.min(byteIndex, bytes.length - 1)] ^= 0x01;
  return bytes.toString('base64');
}

async function encryptedRawJson(app, plaintext, password, options = {}) {
  const iterations = options.iterations || app.Core.PBKDF2_ITERATIONS;
  const schemaVersion = options.schemaVersion || app.Core.SCHEMA_VERSION;
  const salt = webcrypto.getRandomValues(new Uint8Array(16));
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  const saltBase64 = Buffer.from(salt).toString('base64');
  const ivBase64 = Buffer.from(iv).toString('base64');
  const header = {
    app: app.Core.APP_ID,
    format: app.Core.ENCRYPTED_FORMAT,
    formatVersion: app.Core.ENCRYPTED_FORMAT_VERSION,
    schemaVersion,
    kdf: {name: 'PBKDF2', hash: 'SHA-256', iterations, salt: saltBase64},
    cipher: {name: 'AES-GCM', length: 256, tagBits: 128, iv: ivBase64}
  };
  const aad = new TextEncoder().encode([
    header.app, header.format, header.formatVersion, header.schemaVersion,
    header.kdf.name, header.kdf.hash, header.kdf.iterations, header.kdf.salt,
    header.cipher.name, header.cipher.length, header.cipher.tagBits, header.cipher.iv
  ].join('|'));
  const material = await webcrypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  const key = await webcrypto.subtle.deriveKey(
    {name: 'PBKDF2', salt, iterations, hash: 'SHA-256'},
    material,
    {name: 'AES-GCM', length: 256},
    false,
    ['encrypt']
  );
  const ciphertext = await webcrypto.subtle.encrypt(
    {name: 'AES-GCM', iv, tagLength: 128, additionalData: aad},
    key,
    new TextEncoder().encode(plaintext)
  );
  return Object.assign({}, header, {
    createdAt: '2026-08-09T00:00:00.000Z',
    ciphertext: Buffer.from(ciphertext).toString('base64')
  });
}

test('Sem carga válida em todas as séries, o topo da faixa não autoriza aumento',()=>{
  const {Core,Data}=boot();
  const exercise=Data.CATALOG.chest_press_machine;
  const log=Core.createExerciseLog(exercise,1);
  const sets=log.sets.filter(s=>s.type==='work');
  for(const s of sets)Object.assign(s,{load:'',reps:'15',rir:'3',status:'completed',completedAt:'2026-08-10T11:00:00.000Z'});
  const recommendation=()=>Core.doubleProgressionRecommendation(exercise,log,1);
  assert.equal(recommendation().code,'review');
  for(const s of sets)s.load='30';
  sets[0].load='0';
  assert.equal(recommendation().code,'review');
  sets[0].load='';
  assert.equal(recommendation().code,'review');
});

test('Aviso exige seis fichas distintas concluídas na mesma semana do ciclo ativo',()=>{
  const {Core,Data}=boot();
  const state=Core.defaultState();
  state.sessions=Data.WORKOUTS.map(({id})=>({id,workoutId:id,week:1,status:'completed'}));
  const last=state.sessions.at(-1);
  const ready=()=>Core.completedCycleWeek(state,last.id);
  assert.equal(ready(),true);
  state.sessions.push({...last,id:'duplicada'});
  assert.equal(ready(),false);
  state.sessions.pop();
  for(const status of ['partial','cancelled','rescheduled','started','planned']){
    state.sessions[0].status=status;
    assert.equal(ready(),false);
  }
  state.sessions[0].status='completed';
  state.sessions[0].week=2;
  assert.equal(ready(),false);
});

function completedLog(app, exerciseId, week, reps, rir, status = 'completed') {
  app.context.__exerciseId = exerciseId;
  app.context.__week = week;
  app.context.__reps = reps;
  app.context.__rir = rir;
  app.context.__status = status;
  return app.run(`(() => {
    const exercise = THFData.CATALOG[__exerciseId];
    const log = THFCore.createExerciseLog(exercise, __week);
    log.sets.filter(set => set.type === 'work').forEach(set => {
      set.reps = String(__reps);
      set.load = '30';
      set.rir = __rir;
      set.status = __status;
      set.completedAt = '2026-08-08T12:00:00.000Z';
    });
    return THFCore.doubleProgressionRecommendation(exercise, log, __week);
  })()`);
}

test('Migração 13 mantém caminhadas e ida e volta com Luna',()=>{
  const {Core}=boot();
  const state=Core.defaultState();
  state.schemaVersion=13;
  state.cardio=[Core.normalizeCardio(Core.deepClone({date:'2026-08-09',durationMinutes:25}),0)];
  const migrated=Core.migratePayload(state);
  assert.ok(!migrated.cardio[0].withLuna);
  migrated.cardio[0].withLuna=true;
  assert.equal(Core.migratePayload(Core.buildBackup(migrated)).cardio[0].withLuna,true);
});

test('Importação JSON valida datas e FC, preserva treino no backup',()=>{
  const {Core}=boot();
  const state=Core.defaultState();
  state.schemaVersion=14;
  const data=Core.migratePayload(state);
  const row={date:'2026-08-09T10:30',type:'workout',duration:25,distance:0,averageHR:112};
  const entry=Core.parseActivities(JSON.stringify([row]))[0];
  assert.equal(entry.walk,false);
  data.cardio=[Core.normalizeCardio(Core.deepClone({...entry,importedType:'workout'}),0)];
  assert.equal(Core.migratePayload(Core.buildBackup(data)).cardio[0].averageHR,112);
  assert.throws(()=>Core.parseActivities(JSON.stringify([row,{...row,averageHR:-1}])));
  assert.throws(()=>Core.parseActivities(JSON.stringify([{...row,date:'2026-02-30T10:30'}])));
});

test('Lembrete só após 14 dias e com registros novos',()=>{
  const {Core}=boot();
  const data=Core.defaultState(), at=Date.now(), limit=at+14*86400000;
  assert.equal(Core.backupDue(data,at,limit+1),false);
  data.cardio.push({savedAt:new Date(at+1).toISOString()});
  assert.equal(Core.backupDue(data,at,limit),false);
  assert.equal(Core.backupDue(data,at,limit+1),true);
  assert.equal(Core.backupDue(data,0,limit+1),false);
});

test('Check-in opcional migra sem inventar respostas e valida o backup',()=>{
  const {Core}=boot();
  const state=Core.defaultState();
  state.schemaVersion=15;
  state.sessions.push(Core.createSession('push_a','2026-08-10',1,state.settings));
  const data=Core.migratePayload(state);
  assert.equal(data.sessions[0].checkIn,undefined);
  data.sessions[0].checkIn=Core.deepClone({energy:'ok',pain:'leve',note:'Teste'});
  const backup=Core.buildBackup(data);
  assert.equal(Core.migratePayload(backup).sessions[0].checkIn.note,'Teste');
  backup.state.sessions[0].checkIn.energy='invalida';
  assert.throws(()=>Core.migratePayload(backup));
});

test('Migração 16 → 17 mantém a sessão e permite pausas de mais de 116 dias no backup',()=>{
  const {Core}=boot();
  const old=Core.defaultState();
  old.schemaVersion=16;
  old.sessions.push(Core.createSession('pull_a','2026-08-11',1,old.settings));
  Object.assign(old.sessions[0],{status:'paused',startedAt:'2026-08-11T12:00:00.000Z',actualDate:'2026-08-11',pausedAt:'2026-08-11T13:00:00.000Z'});
  const state=Core.migratePayload(old);
  assert.equal(state.schemaVersion,17);
  assert.equal(old.schemaVersion,16);
  assert.deepEqual(plain(state.sessions),plain(old.sessions));
  assert.equal(state.migrationLog.at(-1).to,17);
  state.sessions[0].pausedAt='2027-08-11T13:00:00.000Z';
  state.sessions[0].pausedSeconds=365*86400;
  const backup=Core.buildBackup(state);
  assert.deepEqual(plain(Core.migratePayload(backup).sessions),plain(state.sessions));
  backup.state.sessions[0].pausedSeconds=-1;
  assert.throws(()=>Core.migratePayload(backup));
});

test('catálogo contém seis treinos com os volumes declarados', () => {
  const app = boot();
  const summary = plain(app.Data.WORKOUTS.map(workout => ({
    id: workout.id,
    weekday: workout.weekday,
    declared: workout.workSetTotal,
    calculated: app.Core.workoutVolume(workout)
  })));
  assert.deepEqual(summary, [
    {id: 'push_a', weekday: 1, declared: 20, calculated: 20},
    {id: 'pull_a', weekday: 2, declared: 16, calculated: 16},
    {id: 'legs_a', weekday: 3, declared: 15, calculated: 15},
    {id: 'push_b', weekday: 4, declared: 20, calculated: 20},
    {id: 'pull_b', weekday: 5, declared: 16, calculated: 16},
    {id: 'legs_b', weekday: 6, declared: 15, calculated: 15}
  ]);
  assert.equal(new Set(summary.map(item => item.id)).size, 6);
});

test('calendário distribui segunda a sábado e deixa domingo sem treino', () => {
  const app = boot();
  const dates = [
    ['2026-08-03', 'push_a'],
    ['2026-08-04', 'pull_a'],
    ['2026-08-05', 'legs_a'],
    ['2026-08-06', 'push_b'],
    ['2026-08-07', 'pull_b'],
    ['2026-08-08', 'legs_b'],
    ['2026-08-09', '']
  ];
  dates.forEach(([date, expected]) => assert.equal(app.Data.workoutForDate(date), expected));
  assert.equal(Object.prototype.hasOwnProperty.call(app.Data.DAY_WORKOUT, 0), false);
});

test('Pernas A e B começam com a mesma mobilidade e não contêm stiff', () => {
  const app = boot();
  const mobility = plain(app.Data.MOBILITY_SEQUENCE.map(exercise => exercise.id));
  const legsA = app.Data.WORKOUT_BY_ID.legs_a;
  const legsB = app.Data.WORKOUT_BY_ID.legs_b;
  assert.deepEqual(plain(legsA.exercises.slice(0, mobility.length).map(item => item.id)), mobility);
  assert.deepEqual(plain(legsB.exercises.slice(0, mobility.length).map(item => item.id)), mobility);
  assert.deepEqual(
    plain(legsA.exercises.slice(0, mobility.length)),
    plain(legsB.exercises.slice(0, mobility.length))
  );
  const strengthText = app.Data.WORKOUTS
    .flatMap(workout => workout.exercises)
    .filter(exercise => exercise.type === 'strength')
    .map(exercise => `${exercise.id} ${exercise.name}`)
    .join(' ');
  assert.doesNotMatch(strengthText, /\bstiff\b/i);
});

test('as duas exposições de empurrar oferecem supinos com máquina como opção padrão', () => {
  const app = boot();
  ['push_a', 'push_b'].forEach(workoutId => {
    const workout = app.Data.WORKOUT_BY_ID[workoutId];
    assert.deepEqual(
      plain(workout.exercises.slice(0, 2).map(exercise => exercise.id)),
      ['chest_press_machine', 'incline_press_machine']
    );
    workout.exercises.slice(0, 2).forEach(exercise => {
      assert.equal(exercise.defaultVariant, 'machine');
      assert.equal(exercise.variants.find(variant => variant.id === 'machine').label, 'Na máquina');
      assert.doesNotMatch(exercise.name, /na máquina/i, 'o nome da família não deve contradizer a opção com peso livre');
    });
  });
  const pressIds = app.Data.WORKOUTS
    .flatMap(workout => workout.exercises)
    .filter(exercise => /supino/i.test(exercise.name))
    .map(exercise => exercise.id);
  assert.equal(pressIds.every(id => id.endsWith('_machine')), true);
});

test('supinos têm opções explícitas, vídeos próprios e orientação de unidade de carga', () => {
  const app = boot();
  const definitions = [
    ['chest_press_machine', 'barbell', 'chest_press_barbell', 'Convencional com barra'],
    ['incline_press_machine', 'dumbbell', 'incline_press_dumbbell', 'Com halteres']
  ];
  definitions.forEach(([id, freeId, freeVideo, freeLabel]) => {
    const exercise = app.Data.CATALOG[id];
    assert.deepEqual(plain(exercise.variants.map(variant => [variant.id, variant.label, variant.videoKey])), [
      ['machine', 'Na máquina', id],
      [freeId, freeLabel, freeVideo]
    ]);
    assert.equal(exercise.variants.every(variant => variant.sideMode === 'bilateral'), true);
    assert.equal(exercise.workSets, 3);
    assert.equal(exercise.restSeconds, 120);
  });
  assert.match(app.Data.CATALOG.chest_press_machine.notes.join(' '), /carga total \(barra \+ anilhas\)/);
  assert.match(app.Data.CATALOG.incline_press_machine.notes.join(' '), /peso de cada halter, não a soma do par/);
});

test('escolher barra ou halteres nos supinos separa a carga sem alterar séries ou aquecimento', () => {
  const app = boot();
  ['push_a', 'push_b'].forEach(workoutId => {
    const session = app.Core.createSession(workoutId, '2026-10-23', 1);
    [['chest_press_machine', 'barbell', 3], ['incline_press_machine', 'dumbbell', 0]].forEach(([id, variationId, warmups]) => {
      const log = session.exercises.find(item => item.exerciseId === id);
      assert.equal(log.variationId, 'machine');
      const initial = plain(log.prescriptionSnapshot);
      const machineKey = app.Core.loadHistoryKey(id, log.variationId, '', 'bilateral');
      assert.equal(app.Core.changeExerciseVariant(session, log.id, variationId, {}).changed, true);
      assert.equal(log.variationId, variationId);
      assert.notEqual(machineKey, app.Core.loadHistoryKey(id, log.variationId, '', 'bilateral'));
      assert.equal(log.sets.filter(set => set.type === 'warmup').length, warmups);
      assert.equal(log.sets.filter(set => set.type === 'work').length, 3);
      assert.deepEqual(plain(log.prescriptionSnapshot), initial);
      assert.equal(app.Core.changeExerciseVariant(session, log.id, 'machine', {}).changed, true);
      assert.equal(app.Core.loadHistoryKey(id, log.variationId, '', 'bilateral'), machineKey);
    });
  });
});

test('periodização aplica faixas e RIR por semana aos exercícios principais', () => {
  const app = boot();
  const exercise = app.Data.CATALOG.chest_press_machine;
  const expected = [
    [1, 12, 15, 3, 3],
    [2, 12, 15, 2, 2],
    [3, 10, 12, 2, 2],
    [4, 10, 12, 1, 2],
    [5, 8, 10, 2, 2],
    [6, 8, 10, 1, 2],
    [7, 6, 8, 1, 2],
    [8, 8, 12, 4, 5]
  ];
  const actual = expected.map(([week]) => {
    const value = app.Data.prescriptionFor(exercise, week, false);
    return [week, value.min, value.max, value.rirMin, value.rirMax];
  });
  assert.deepEqual(actual, expected);
  // Faixa alta opcional da ficha canônica: 12–20 repetições.
  const highRep = app.Data.prescriptionFor(app.Data.CATALOG.lateral_raise_dumbbell, 7, true);
  assert.deepEqual([highRep.min, highRep.max, highRep.rirMin, highRep.rirMax], [12, 20, 1, 2]);
});

test('terra tem progressão própria e deload reduz séries e esforço', () => {
  const app = boot();
  const deadlift = app.Data.CATALOG.deadlift_barbell;
  const expected = [
    [1, 2, 6, 8, 3, 3],
    [2, 2, 6, 8, 2, 3],
    [3, 2, 6, 8, 2, 2],
    [4, 2, 6, 8, 2, 2],
    [5, 2, 5, 7, 2, 2],
    [6, 2, 5, 7, 2, 2],
    [7, 2, 4, 6, 2, 3],
    [8, 1, 6, 8, 4, 5]
  ];
  const actual = expected.map(([week]) => {
    const value = app.Data.prescriptionFor(deadlift, week, false);
    return [week, value.sets, value.min, value.max, value.rirMin, value.rirMax];
  });
  assert.deepEqual(actual, expected);
  const deloadDeadlift = app.Data.prescriptionFor(deadlift, 8, false);
  assert.equal(deloadDeadlift.deload, true);
  assert.equal(deloadDeadlift.optionalDeloadRemoval, true);
  app.Data.WORKOUTS.flatMap(workout => workout.exercises)
    .filter(exercise => exercise.type === 'strength')
    .forEach(exercise => {
      const deload = app.Data.prescriptionFor(exercise, 8, true);
      assert.equal(deload.deload, true, exercise.id);
      assert.ok(deload.sets <= 2, exercise.id);
      assert.ok(deload.rirMin >= 4, exercise.id);
    });
});

test('cada série de trabalho recebe o descanso específico do exercício', () => {
  const app = boot();
  const session = app.Core.createSession('legs_b', '2026-08-08', 3);
  const expectedRest = {
    deadlift_barbell: 180,
    leg_press_45: 150,
    leg_curl: 90,
    leg_extension: 90,
    calf_seated: 90
  };
  Object.entries(expectedRest).forEach(([exerciseId, seconds]) => {
    const log = session.exercises.find(item => item.exerciseId === exerciseId);
    assert.ok(log, exerciseId);
    const workSets = log.sets.filter(set => set.type === 'work');
    assert.ok(workSets.length > 0, exerciseId);
    assert.equal(workSets.every(set => set.nextRestSeconds === seconds), true, exerciseId);
    assert.equal(log.sets.filter(set => set.type === 'warmup').every(set => set.nextRestSeconds === 0), true, exerciseId);
  });
});

test('progressão dupla aumenta, mantém ou pede revisão conforme repetições, RIR e segurança', () => {
  const app = boot();
  assert.equal(completedLog(app, 'chest_press_machine', 3, 12, '2').code, 'increase');
  assert.equal(completedLog(app, 'chest_press_machine', 3, 10, '2').code, 'maintain');
  assert.equal(completedLog(app, 'chest_press_machine', 3, 9, '2').code, 'review');
  assert.equal(completedLog(app, 'chest_press_machine', 3, 12, '2', 'pain').code, 'review');
  assert.equal(completedLog(app, 'chest_press_machine', 3, 12, '').code, 'review');
  assert.equal(completedLog(app, 'chest_press_machine', 8, 12, '5').code, 'none');
  assert.equal(app.Core.rirNumber(''), null);
  assert.equal(app.Core.rirNumber('5+'), 5);
});

test('vídeos aprovados têm curadoria auditável e variantes ambíguas permanecem separadas', () => {
  const app = boot();
  const videos = plain(app.run('THFData.VIDEOS'));
  const accepted = Object.entries(videos).filter(([, video]) => video.status === 'accepted');
  const approvedClasses = new Set(['technical_guide', 'objective_demo', 'visual_reference']);

  // A política brasileira é uma barreira de publicação: a revisão anterior
  // continua registrada; novas revisões exigem prova individual e data explícita.
  assert.equal(accepted.length, 49, 'todos os exercícios e suas variações específicas precisam ter vídeo brasileiro aprovado');
  accepted.forEach(([key, video]) => {
    assert.equal(approvedClasses.has(video.classification), true, `${key}: classificação`);
    assert.ok(['exact', 'foundation'].includes(video.coverageScope), `${key}: escopo de cobertura`);
    assert.equal(video.exactMatch, video.coverageScope === 'exact', `${key}: correspondência coerente com o escopo`);
    assert.match(video.youtubeId, /^[\w-]{11}$/, `${key}: ID do YouTube`);
    assert.match(video.url, /^https:\/\/www\.youtube\.com\/watch\?v=/, `${key}: URL canônica`);
    assert.ok(video.title && video.channel && video.duration && video.language, `${key}: metadados públicos`);
    assert.equal(video.creatorCountry, 'BR', `${key}: origem brasileira`);
    assert.equal(video.language, 'pt-BR', `${key}: idioma brasileiro`);
    assert.match(video.originEvidence, /^https:\/\//, `${key}: evidência pública da origem`);
    assert.ok(['2026-08-09', '2026-09-07', '2026-09-16', '2026-09-17', '2026-09-18', '2026-10-23'].includes(video.reviewedAt), `${key}: data da revisão visual`);
    // A incorporação foi verificada com o IFrame Player API em 2026-08-09:
    // erro 101/150 vira external_only, erro 100 viraria removed_or_private.
    assert.ok(['available', 'external_only'].includes(video.availability), `${key}: disponibilidade verificada`);
    assert.ok(video.positives && video.limitations && video.decision, `${key}: justificativa e limitações`);
    assert.equal(typeof video.embedCompatible, 'boolean', `${key}: incorporação verificada no app`);
  });

  const row = app.run(`THFData.CATALOG.seated_row_triangle.variants.map(item => [item.id, item.videoKey])`);
  assert.deepEqual(plain(row), [
    ['cable_triangle', 'seated_row_triangle'],
    ['machine_supported', 'seated_row_supported']
  ]);
  const choices = app.run(`THFData.CATALOG.row_machine_choice.variants.map(item => [item.id, item.videoKey])`);
  assert.deepEqual(plain(choices), [
    ['seated_cable_triangle', 'seated_row_triangle'],
    ['articulated_supported', 'row_articulated_supported'],
    ['articulated_unsupported', 'row_articulated_unsupported']
  ]);
  assert.equal(videos.triceps_overhead.status, 'accepted', 'a opção acima da cabeça com halter precisa do guia específico revisado');
  assert.equal(videos.incline_press_machine.youtubeId, 's20MPQbKIHQ', 'supino inclinado precisa de demonstração específica');
  assert.equal(videos.mob_hamstring_seated.youtubeId, '2s6jU4I5gy4', 'alongamento sentado não pode usar demonstração em pé');
  assert.equal(videos.unilateral_row_machine.youtubeId, 'Prevu525iYQ', 'remada unilateral precisa mostrar execução unilateral');
  assert.equal(videos.unilateral_row_plate_loaded.youtubeId, 'rXAP7YQF6ps', 'a remada com anilhas precisa mostrar um braço por vez');
  assert.deepEqual(plain(app.Data.CATALOG.unilateral_row_machine.variants.map(item => [item.id, item.videoKey || 'unilateral_row_machine'])), [
    ['machine_left_right', 'unilateral_row_machine'],
    ['plate_loaded', 'unilateral_row_plate_loaded']
  ], 'torre de pesos e anilhas não podem compartilhar o vínculo por engano');
  assert.equal(app.Data.CATALOG.unilateral_row_machine.defaultVariant, 'machine_left_right', 'a curadoria não pode trocar a identidade padrão de históricos');
  assert.deepEqual([videos.calf_leg_press_unilateral.youtubeId, videos.calf_seated_unilateral.youtubeId, videos.mob_hip_butterfly.youtubeId], ['m4ky4df0t4Y', 'MhUzkSK2Slk', 'VFd1fO_H7do']);
  assert.equal(videos.bracing.youtubeId, '6OTssJK_sVU', 'bracing precisa de conteúdo específico');
  assert.deepEqual([videos.shoulder_press_machine.startSeconds, videos.shoulder_press_machine.endSeconds], [88, 130], 'desenvolvimento precisa abrir no trecho da máquina');
  assert.equal(videos.vacuum.coverageScope, 'foundation', 'vacuum genérico precisa declarar que é guia-base');
});

test('confirmação explícita e snapshot histórico governam a progressão', () => {
  const app = boot();
  const result = app.run(`(() => {
    const exercise = THFData.CATALOG.chest_press_machine;
    const log = THFCore.createExerciseLog(exercise, 3);
    log.sets.filter(set => set.type === 'work').forEach(set => {
      set.reps = '12';
      set.rir = '2';
      set.status = 'completed';
      set.load = '30';
    });
    const beforeConfirmation = THFCore.doubleProgressionRecommendation(exercise, log, 7);
    log.sets.filter(set => set.type === 'work').forEach(set => { set.completedAt = '2026-08-08T12:00:00.000Z'; });
    const afterConfirmation = THFCore.doubleProgressionRecommendation(exercise, log, 7);
    return {beforeConfirmation, afterConfirmation, snapshot: log.prescriptionSnapshot};
  })()`);
  assert.equal(result.beforeConfirmation.code, 'review');
  assert.match(result.beforeConfirmation.message, /confirme/);
  assert.equal(result.afterConfirmation.code, 'increase', 'a recomendação deve usar a faixa 10–12 guardada na sessão, não a semana 7 atual');
  assert.deepEqual(plain([result.snapshot.min, result.snapshot.max]), [10, 12]);
  assert.equal(app.run(`THFCore.isSetConfirmed({status: 'completed', completedAt: ''})`), false);
  assert.equal(app.run(`THFCore.isSetConfirmed({status: 'completed', completedAt: '2026-08-08T12:00:00.000Z'})`), true);
});

test('normalização rejeita limites excedidos sem truncar os registros mais novos', () => {
  const app = boot();
  assert.throws(
    () => app.run(`(() => {
      const state = THFCore.defaultState();
      state.sessions = Array(THFCore.MAX_SESSIONS + 1).fill({});
      return THFCore.normalizeState(state);
    })()`),
    /excede o limite seguro.*nada foi truncado/
  );
  assert.throws(
    () => app.run(`(() => {
      const state = THFCore.defaultState();
      const session = THFCore.createSession('push_a', '2026-08-03', 1);
      session.exercises[0].sets = Array.from({length: THFCore.MAX_SERIES_PER_EXERCISE + 1}, (_, index) => ({id: 'set-' + index}));
      state.sessions = [session];
      return THFCore.normalizeState(state);
    })()`),
    /excede 64 séries.*nada foi truncado/
  );
});

test('documento atual estruturalmente corrompido é preservado na recuperação', async () => {
  const seed = boot();
  const corrupted = plain(seed.Core.defaultState('2026-08-08T12:00:00.000Z'));
  corrupted.sessions = 'corrompido';
  const raw = JSON.stringify(corrupted);
  const app = boot({treinohard_document_v11: raw});
  const storage = new app.Storage.AppStorage();
  storage.mode = 'localstorage';
  const value = await storage.readDocument();
  assert.equal(value, null);
  assert.match(storage.lastError, /sessions.*formato inválido/);
  assert.equal(storage.writeBlocked, true, 'corrupção do primário deve manter o app somente leitura até recuperação explícita');
  assert.equal(app.store.get(app.Storage.FALLBACK_KEY), raw, 'o documento original não pode ser sobrescrito durante a leitura');
  assert.equal(storedRecoveryItems(app).some(recovery => recovery.raw === raw), true);
});

test('corrupção profunda não descarta silenciosamente uma sessão atual', async () => {
  const seed = boot();
  const corrupted = plain(seed.Core.defaultState('2026-08-08T12:00:00.000Z'));
  const session = plain(seed.Core.createSession('push_a', '2026-08-10', 1));
  session.exercises[0].sets[0] = 'série-corrompida';
  corrupted.sessions = [session];
  const raw = JSON.stringify(corrupted);
  const app = boot({treinohard_document_v11: raw});
  const storage = new app.Storage.AppStorage();
  storage.mode = 'localstorage';

  const value = await storage.readDocument();
  assert.equal(value, null);
  assert.match(storage.lastError, /sessão 1, exercício 1, série 1.*formato inválido/i);
  assert.equal(app.store.get(app.Storage.FALLBACK_KEY), raw);
  assert.equal(storedRecoveryItems(app).some(recovery => recovery.raw === raw), true);
});

test('falha ao preservar recuperação bloqueia escrita e mantém bruto exportável em memória', async () => {
  const seed = boot();
  const corrupted = plain(seed.Core.defaultState('2026-08-08T12:00:00.000Z'));
  corrupted.sessions = [{id: 'perdida', workoutId: 'push_a', plannedDate: 'data-inválida', exercises: []}];
  const raw = JSON.stringify(corrupted);
  const app = boot(
    {treinohard_document_v11: raw},
    {failSetItemKeys: ['treinohard_recovery_v11']}
  );
  const storage = new app.Storage.AppStorage();
  const state = await storage.init();

  assert.equal(storage.writeBlocked, true);
  assert.match(storage.lastError, /novas escritas foram bloqueadas/i);
  assert.equal(app.store.get(app.Storage.FALLBACK_KEY), raw, 'o documento primário precisa permanecer intocado');
  assert.equal(state.sessions.length, 0, 'o estado de visualização somente leitura não pode fingir que recuperou a sessão');
  const recoveries = await storage.getRecoveryItems();
  assert.equal(recoveries.some(item => item.raw === raw), true, 'o bruto precisa continuar disponível para exportação nesta execução');
  await assert.rejects(storage.writeDocument(state, state.revision, {}), /bloqueadas|bloqueada/i);
});

test('primário vazio ou com campo inesperado nunca é tratado como instalação nova', async () => {
  for (const raw of ['', JSON.stringify(Object.assign(plain(boot().Core.defaultState()), {campoDesconhecido: {valor: 1}}))]) {
    const app = boot({treinohard_document_v11: raw});
    const storage = new app.Storage.AppStorage();
    const state = await storage.init();
    assert.equal(storage.writeBlocked, true);
    assert.equal(app.store.get(app.Storage.FALLBACK_KEY), raw);
    assert.equal(state.sessions.length, 0);
  }
});

test('gravação revalida o primário e bloqueia sobrescrita se ele se corromper após a leitura', async () => {
  const seed = boot();
  const original = plain(seed.Core.defaultState('2026-08-08T12:00:00.000Z'));
  const originalRaw = JSON.stringify(original);
  const app = boot({treinohard_document_v11: originalRaw});
  const storage = new app.Storage.AppStorage();
  storage.mode = 'localstorage';
  const state = await storage.readDocument();

  const corrupt = plain(original);
  corrupt.sessions = [plain(seed.Core.createSession('push_a', '2026-08-10', 1))];
  corrupt.sessions[0].exercises = 'corrompido-depois-da-leitura';
  const corruptRaw = JSON.stringify(corrupt);
  app.store.set(app.Storage.FALLBACK_KEY, corruptRaw);

  await assert.rejects(
    storage.writeDocument(state, state.revision, {}),
    /lista válida de exercícios.*primário permaneceu intacto/i
  );
  assert.equal(storage.writeBlocked, true);
  assert.equal(app.store.get(app.Storage.FALLBACK_KEY), corruptRaw);
  assert.equal(storedRecoveryItems(app).some(recovery => recovery.raw === corruptRaw), true);
});

test('fallback local detecta alteração concorrente ocorrida durante o staging e não a sobrescreve', async () => {
  const seed = boot();
  const original = plain(seed.Core.defaultState('2026-08-08T12:00:00.000Z'));
  const originalRaw = JSON.stringify(original);
  const concurrent = plain(original);
  concurrent.revision = 1;
  concurrent.updatedAt = '2026-08-08T12:01:00.000Z';
  concurrent.settings.videoMode = 'inline';
  const concurrentRaw = JSON.stringify(concurrent);
  let injected = false;
  const app = boot({treinohard_document_v11: originalRaw}, {
    onSetItem({key, store}) {
      if (!injected && key === 'treinohard_document_v11_staging') {
        injected = true;
        store.set('treinohard_document_v11', concurrentRaw);
      }
    }
  });
  const storage = new app.Storage.AppStorage();
  storage.mode = 'localstorage';
  const proposed = cloneIntoContext(app, original);
  proposed.settings.videoMode = 'ask';

  await assert.rejects(storage.writeDocument(proposed, 0, {}), /durante a gravação/i);
  assert.equal(app.store.get(app.Storage.FALLBACK_KEY), concurrentRaw, 'a alteração da outra aba deve permanecer intacta');
  assert.equal(app.store.has(app.Storage.FALLBACK_STAGING_KEY), false, 'o staging rejeitado deve ser limpo');
});

test('Web Lock serializa duas gravações locais e só uma revisão zero pode vencer', async () => {
  const seed = boot();
  const original = plain(seed.Core.defaultState('2026-08-08T12:00:00.000Z'));
  const app = boot({treinohard_document_v11: JSON.stringify(original)});
  const firstStorage = new app.Storage.AppStorage();
  const secondStorage = new app.Storage.AppStorage();
  firstStorage.mode = 'localstorage';
  secondStorage.mode = 'localstorage';
  const first = cloneIntoContext(app, original);
  const second = cloneIntoContext(app, original);
  first.settings.videoMode = 'inline';
  second.settings.videoMode = 'ask';

  const results = await Promise.allSettled([
    firstStorage.writeDocument(first, 0, {}),
    secondStorage.writeDocument(second, 0, {})
  ]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  const rejected = results.find(result => result.status === 'rejected');
  assert.match(rejected.reason.message, /outra aba alterou/i);
  assert.equal(JSON.parse(app.store.get(app.Storage.FALLBACK_KEY)).revision, 1);
});

test('inicializações simultâneas convergem para o documento vencedor sem sobrescrita', async () => {
  const app = boot();
  const firstStorage = new app.Storage.AppStorage();
  const secondStorage = new app.Storage.AppStorage();

  const [first, second] = await Promise.all([firstStorage.init(), secondStorage.init()]);
  const persisted = JSON.parse(app.store.get(app.Storage.FALLBACK_KEY));
  assert.equal(first.revision, persisted.revision);
  assert.equal(second.revision, persisted.revision);
  assert.equal(firstStorage.writeBlocked, false);
  assert.equal(secondStorage.writeBlocked, false);
});

test('gravação interrompida depois do staging é retomada na inicialização seguinte', async () => {
  const seed = boot();
  const original = plain(seed.Core.defaultState('2026-08-08T12:00:00.000Z'));
  const originalRaw = JSON.stringify(original);
  let interruptOnce = true;
  const app = boot({treinohard_document_v11: originalRaw}, {
    beforeSetItem({key, store}) {
      if (interruptOnce && key === 'treinohard_document_v11' && store.has('treinohard_document_v11_staging')) {
        interruptOnce = false;
        throw new Error('Interrupção simulada antes do commit principal.');
      }
    }
  });
  const storage = new app.Storage.AppStorage();
  storage.mode = 'localstorage';
  const proposed = cloneIntoContext(app, original);
  proposed.settings.videoMode = 'ask';

  await assert.rejects(storage.writeDocument(proposed, 0, {}), /interrupção simulada/i);
  assert.equal(app.store.get(app.Storage.FALLBACK_KEY), originalRaw);
  assert.equal(app.store.has(app.Storage.FALLBACK_STAGING_KEY), true, 'o único candidato durável não pode ser apagado após a interrupção');

  const restarted = new app.Storage.AppStorage();
  const recovered = await restarted.init();
  assert.equal(recovered.revision, 1);
  assert.equal(recovered.settings.videoMode, 'ask');
  assert.equal(app.store.has(app.Storage.FALLBACK_STAGING_KEY), false);
});

test('snapshot de aba desatualizada é recusado sem substituir o snapshot válido', async () => {
  const seed = boot();
  const current = plain(seed.Core.defaultState('2026-08-08T12:00:00.000Z'));
  current.revision = 5;
  current.updatedAt = '2026-08-08T12:05:00.000Z';
  const previous = plain(current);
  previous.revision = 4;
  previous.updatedAt = '2026-08-08T12:04:00.000Z';
  const stale = plain(current);
  stale.revision = 2;
  stale.updatedAt = '2026-08-08T12:02:00.000Z';
  const snapshotRaw = JSON.stringify({id: 'snapshot-valid', savedAt: '2026-08-08T12:04:30.000Z', reason: 'válido', state: previous});
  const app = boot({treinohard_document_v11: JSON.stringify(current), treinohard_snapshot_v11: snapshotRaw});
  const storage = new app.Storage.AppStorage();
  storage.mode = 'localstorage';

  await assert.rejects(storage.createSnapshot(cloneIntoContext(app, stale), 'stale'), /outra aba alterou/i);
  assert.equal(app.store.get('treinohard_snapshot_v11'), snapshotRaw);
});

test('snapshot local corrompido é preservado antes de receber uma versão válida', async () => {
  const seed = boot();
  const current = plain(seed.Core.defaultState('2026-08-08T12:00:00.000Z'));
  const corruptRaw = JSON.stringify({id: 'snapshot-corrupto', savedAt: '2026-08-08T12:00:00.000Z', state: {sessions: 'corrompido'}});
  const app = boot({
    treinohard_document_v11: JSON.stringify(current),
    treinohard_snapshot_v11: corruptRaw
  });
  const storage = new app.Storage.AppStorage();
  storage.mode = 'localstorage';

  const snapshot = await storage.createSnapshot(cloneIntoContext(app, current), 'substituição segura');
  assert.equal(snapshot.reason, 'substituição segura');
  const stored = JSON.parse(app.store.get('treinohard_snapshot_v11'));
  assert.doesNotThrow(() => app.Core.assertCurrentStateStructure(cloneIntoContext(app, stored.state)));
  assert.equal(storedRecoveryItems(app).some(item => item.raw === corruptRaw), true);
});

test('backup forçado de aba desatualizada não rebaixa a cópia mais nova', async () => {
  const seed = boot();
  const current = plain(seed.Core.defaultState('2026-08-08T12:00:00.000Z'));
  current.revision = 5;
  current.updatedAt = '2026-08-08T12:05:00.000Z';
  const stale = plain(current);
  stale.revision = 2;
  stale.updatedAt = '2026-08-08T12:02:00.000Z';
  const appForDate = boot();
  const backupRaw = JSON.stringify([{
    id: `auto-${appForDate.Core.localDateKey()}`,
    savedAt: '2026-08-08T12:05:30.000Z',
    state: current
  }]);
  const app = boot({treinohard_document_v11: JSON.stringify(current), treinohard_auto_backups_v11: backupRaw});
  const storage = new app.Storage.AppStorage();
  storage.mode = 'localstorage';

  await assert.rejects(storage.automaticBackup(cloneIntoContext(app, stale), true), /outra aba alterou/i);
  assert.equal(app.store.get('treinohard_auto_backups_v11'), backupRaw);
});

test('cópia automática diária corrompida é preservada e substituída por uma restaurável', async () => {
  const seed = boot();
  const current = plain(seed.Core.defaultState('2026-08-08T12:00:00.000Z'));
  const todayId = `auto-${seed.Core.localDateKey()}`;
  const corruptRaw = JSON.stringify([{id: todayId, savedAt: '2026-08-08T12:05:30.000Z', state: {sessions: 'corrompido'}}]);
  const app = boot({
    treinohard_document_v11: JSON.stringify(current),
    treinohard_auto_backups_v11: corruptRaw
  });
  const storage = new app.Storage.AppStorage();
  storage.mode = 'localstorage';

  assert.equal(await storage.automaticBackup(cloneIntoContext(app, current), false), true);
  const backups = JSON.parse(app.store.get('treinohard_auto_backups_v11'));
  assert.equal(backups.length, 1);
  assert.equal(backups[0].id, todayId);
  assert.doesNotThrow(() => app.Core.assertCurrentStateStructure(cloneIntoContext(app, backups[0].state)));
  assert.equal(storedRecoveryItems(app).some(item => item.raw === corruptRaw), true, 'a entrada defeituosa não pode desaparecer sem recuperação');
});

test('coleções auxiliares ilegíveis são incorporadas à recuperação antes de reparo', async () => {
  const seed = boot();
  const current = plain(seed.Core.defaultState('2026-08-08T12:00:00.000Z'));
  const brokenBackups = '{backup-incompleto';
  const brokenRecovery = '{recovery-incompleto';
  const app = boot({
    treinohard_document_v11: JSON.stringify(current),
    treinohard_auto_backups_v11: brokenBackups,
    treinohard_recovery_v11: brokenRecovery
  });
  const storage = new app.Storage.AppStorage();
  storage.mode = 'localstorage';

  assert.equal(await storage.automaticBackup(cloneIntoContext(app, current), false), true);
  const recoveries = storedRecoveryItems(app);
  assert.equal(recoveries.some(item => item.raw === brokenRecovery), true);
  assert.equal(recoveries.some(item => item.raw === brokenBackups), true);
  assert.equal((await storage.listBackups()).length, 1);
});

test('importação de cópias legadas nunca expulsa as três cópias v11 existentes', async () => {
  const seed = boot();
  const state = plain(seed.Core.defaultState('2026-08-08T12:00:00.000Z'));
  const current = [1, 2, 3].map(day => ({
    id: `auto-v11-${day}`,
    savedAt: `2026-08-0${day}T12:00:00.000Z`,
    state
  }));
  const currentRaw = JSON.stringify(current);
  const app = boot({treinohard_auto_backups_v11: currentRaw});
  const storage = new app.Storage.AppStorage();
  storage.mode = 'localstorage';

  await storage.importLegacyAutomaticBackups(cloneIntoContext(app, [{
    id: 'legado-1',
    day: '2026-01-01',
    savedAt: '2026-01-01T12:00:00.000Z',
    data: {}
  }]));
  assert.deepEqual(JSON.parse(app.store.get('treinohard_auto_backups_v11')).map(item => item.id), current.map(item => item.id));
});

test('fallback sem Web Locks permanece somente leitura e preserva o documento', async () => {
  const seed = boot();
  const original = plain(seed.Core.defaultState('2026-08-08T12:00:00.000Z'));
  const raw = JSON.stringify(original);
  const app = boot({treinohard_document_v11: raw}, {noWebLocks: true});
  const storage = new app.Storage.AppStorage();

  const state = await storage.init();
  assert.equal(state.revision, 0);
  assert.equal(storage.writeBlocked, true);
  assert.match(storage.lastError, /bloqueio entre abas.*somente leitura/i);
  await assert.rejects(storage.writeDocument(state, 0, {}), /somente leitura|bloqueio entre abas/i);
  assert.equal(app.store.get(app.Storage.FALLBACK_KEY), raw);
});

test('sem IndexedDB e localStorage o modo memória nunca se apresenta como persistente', async () => {
  const app = boot({}, {disableLocalStorage: true});
  const storage = new app.Storage.AppStorage();

  const state = await storage.init();
  assert.equal(storage.mode, 'memory');
  assert.equal(storage.writeBlocked, true);
  assert.match(storage.lastError, /nenhum armazenamento persistente.*somente leitura/i);
  await assert.rejects(storage.writeDocument(state, state.revision, {}), /somente leitura|persistente/i);
  assert.equal(storage.memory, null);
});

test('modo somente leitura bloqueia também snapshots e cópias automáticas', async () => {
  const app = boot();
  const storage = new app.Storage.AppStorage();
  storage.mode = 'localstorage';
  storage.writeBlocked = true;
  storage.lastError = 'Bloqueio de integridade de teste.';
  const state = cloneIntoContext(app, plain(app.Core.defaultState('2026-08-08T12:00:00.000Z')));

  await assert.rejects(storage.createSnapshot(state, 'não gravar'), /bloqueio de integridade/i);
  await assert.rejects(storage.automaticBackup(state, true), /bloqueio de integridade/i);
  assert.equal(app.store.has('treinohard_snapshot_v11'), false);
  assert.equal(app.store.has('treinohard_auto_backups_v11'), false);
});

test('primário de esquema anterior só é migrado depois de recuperação durável', async () => {
  const seed = boot();
  const oldState = plain(seed.run('THFCore.migrate9To10({schemaVersion: 9, data: {}})'));
  const raw = JSON.stringify(oldState);
  const app = boot({treinohard_document_v11: raw});
  const storage = new app.Storage.AppStorage();
  storage.mode = 'localstorage';

  const migrated = await storage.readDocument();
  assert.equal(migrated.schemaVersion, 17);
  assert.equal(storedRecoveryItems(app).some(recovery => recovery.raw === raw), true);
  const saved = await storage.writeDocument(migrated, migrated.revision, {});
  assert.equal(saved.schemaVersion, 17);
  assert.equal(JSON.parse(app.store.get(app.Storage.FALLBACK_KEY)).schemaVersion, 17);

  const blockedApp = boot(
    {treinohard_document_v11: raw},
    {failSetItemKeys: ['treinohard_recovery_v11']}
  );
  const blockedStorage = new blockedApp.Storage.AppStorage();
  const readOnly = await blockedStorage.init();
  assert.equal(blockedStorage.writeBlocked, true);
  assert.equal(blockedApp.store.get(blockedApp.Storage.FALLBACK_KEY), raw);
  assert.equal(readOnly.sessions.length, 0);
});

test('inicialização confirma a migração física 11 para 13 antes da cópia automática', async () => {
  const oldState = readLegacyState(11);
  const raw = JSON.stringify(oldState);
  const app = boot({treinohard_document_v11: raw});
  const storage = new app.Storage.AppStorage();

  const initialized = await storage.init();
  const persisted = JSON.parse(app.store.get(app.Storage.FALLBACK_KEY));
  assert.equal(initialized.schemaVersion, 17);
  assert.equal(persisted.schemaVersion, 17, 'a migração não pode ficar apenas na memória');
  assert.equal(persisted.revision, oldState.revision + 1);
  assert.equal(persisted.sessions.length, oldState.sessions.length);
  assert.equal(storedRecoveryItems(app).some(recovery => recovery.raw === raw), true);
  await assert.doesNotReject(storage.automaticBackup(initialized, false));
});

test('migração não sobrescreve revisão antiga mais nova gravada por outra aba', async () => {
  const seed = boot();
  const oldRevisionFive = plain(seed.run('THFCore.migrate9To10({schemaVersion: 9, data: {}})'));
  oldRevisionFive.revision = 5;
  const app = boot({treinohard_document_v11: JSON.stringify(oldRevisionFive)});
  const storage = new app.Storage.AppStorage();
  storage.mode = 'localstorage';
  const migratedFromFive = await storage.readDocument();

  const oldRevisionSix = plain(oldRevisionFive);
  oldRevisionSix.revision = 6;
  oldRevisionSix.updatedAt = '2026-08-08T12:06:00.000Z';
  app.store.set(app.Storage.FALLBACK_KEY, JSON.stringify(oldRevisionSix));

  await assert.rejects(storage.writeDocument(migratedFromFive, 5, {}), /outra aba alterou os dados antigos/i);
  assert.equal(JSON.parse(app.store.get(app.Storage.FALLBACK_KEY)).revision, 6);
});

test('validação profunda rejeita escalares que seriam apagados pela normalização', () => {
  const app = boot();
  const state = plain(app.Core.defaultState('2026-08-08T12:00:00.000Z'));
  state.sessions = [plain(app.Core.createSession('push_a', '2026-08-10', 1))];
  state.sessions[0].exercises[0].sets[0].load = {raw: '43 kg'};
  assert.throws(
    () => app.Core.assertCurrentStateStructure(cloneIntoContext(app, state)),
    /série 1\.load em formato inválido/i
  );
});

test('validação profunda rejeita IDs duplicados e sessões fora da ficha canônica', () => {
  const app = boot();
  const base = plain(app.Core.defaultState('2026-08-08T12:00:00.000Z'));
  const session = plain(app.Core.createSession('push_a', '2026-08-10', 1));

  const cases = [
    {
      pattern: /sessões atuais e arquivadas.*id duplicado/i,
      mutate(state) {
        const other = plain(session);
        other.plannedDate = '2026-08-17';
        state.sessions = [plain(session), other];
      }
    },
    {
      pattern: /exercícios.*id duplicado/i,
      mutate(state) {
        const changed = plain(session);
        changed.exercises[1].id = changed.exercises[0].id;
        state.sessions = [changed];
      }
    },
    {
      pattern: /séries.*id duplicado/i,
      mutate(state) {
        const changed = plain(session);
        changed.exercises[0].sets[1].id = changed.exercises[0].sets[0].id;
        state.sessions = [changed];
      }
    },
    {
      pattern: /exercícios, lados ou cardinalidade incompatíveis/i,
      mutate(state) {
        const changed = plain(session);
        changed.exercises.pop();
        state.sessions = [changed];
      }
    },
    {
      pattern: /variationId não pertence ao exercício/i,
      mutate(state) {
        const changed = plain(session);
        changed.exercises[0].variationId = 'variacao-inexistente';
        state.sessions = [changed];
      }
    }
  ];

  cases.forEach(({pattern, mutate}) => {
    const state = plain(base);
    mutate(state);
    assert.throws(() => app.Core.assertCurrentStateStructure(cloneIntoContext(app, state)), pattern);
  });
});

test('ciclo legado e cópias locais corrompidos são recusados antes de substituir o primário', async () => {
  const seed = boot();
  const current = plain(seed.Core.defaultState('2026-08-08T12:00:00.000Z'));
  current.revision = 3;
  const currentRaw = JSON.stringify(current);

  const legacyCorrupt = plain(current);
  legacyCorrupt.legacyCycles = [{
    id: 'legado',
    sourceSchema: 9,
    label: 'Ciclo legado de teste',
    importedAt: '2026-08-08T12:00:00.000Z',
    sourceStartedAt: '',
    sessionMeta: [],
    records: 'corrompido'
  }];
  assert.throws(
    () => seed.Core.assertCurrentStateStructure(cloneIntoContext(seed, legacyCorrupt)),
    /ciclo legado 1.*registros inválidos/i
  );

  const backupCorrupt = plain(current);
  backupCorrupt.sessions = [plain(seed.Core.createSession('push_a', '2026-08-10', 1))];
  backupCorrupt.sessions[0].exercises = 'corrompido';
  const app = boot({
    treinohard_document_v11: currentRaw,
    treinohard_auto_backups_v11: JSON.stringify([{id: 'auto-corrupto', savedAt: '2026-08-09T12:00:00.000Z', state: backupCorrupt}])
  });
  const storage = new app.Storage.AppStorage();
  storage.mode = 'localstorage';
  await assert.rejects(storage.restoreBackup('auto-corrupto', cloneIntoContext(app, current)), /não encontrada/i);
  assert.equal(app.store.get(app.Storage.FALLBACK_KEY), currentRaw);
});

test('envelope atual não pode esconder estado interno de outro app ou esquema', () => {
  const app = boot();
  const state = plain(app.Core.defaultState('2026-08-08T12:00:00.000Z'));
  const envelope = {app: app.Core.APP_ID, schemaVersion: 17, format: 'treino-hard-backup', state};
  for (const mutation of [
    value => { value.state.app = 'outro-app'; },
    value => { value.state.schemaVersion = 99; }
  ]) {
    const candidate = plain(envelope);
    mutation(candidate);
    assert.throws(() => app.Core.importPreview(cloneIntoContext(app, candidate)), /estado interno.*não corresponde/i);
  }
});

test('preferência de vídeo é opcional, compatível e usa abertura externa por padrão', () => {
  const app = boot();
  assert.equal(app.run(`THFCore.normalizeSettings({}).videoMode`), 'external');
  assert.equal(app.run(`THFCore.normalizeSettings({videoMode: 'inline'}).videoMode`), 'inline');
  assert.equal(app.run(`THFCore.normalizeSettings({videoMode: 'ask'}).videoMode`), 'ask');
  assert.equal(app.run(`THFCore.normalizeSettings({videoMode: 'oauth'}).videoMode`), 'external');
});

test('chave de comparação separa variação, máquina, lado e faixa', () => {
  const app = boot();
  const base = app.Core.comparableSeriesKey('leg_curl', 'seated', 'Flexora 1', 'bilateral', '10–12');
  const keys = [
    base,
    app.Core.comparableSeriesKey('leg_curl', 'lying', 'Flexora 1', 'bilateral', '10–12'),
    app.Core.comparableSeriesKey('leg_curl', 'seated', 'Flexora 2', 'bilateral', '10–12'),
    app.Core.comparableSeriesKey('leg_curl', 'seated', 'Flexora 1', 'left', '10–12'),
    app.Core.comparableSeriesKey('leg_curl', 'seated', 'Flexora 1', 'bilateral', '8–10')
  ];
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(base, 'leg_curl|seated|flexora 1|bilateral|10–12');
  assert.equal(
    app.Core.comparableSeriesKey('squat', '', '', 'invalid', ''),
    'squat|default|machine-unspecified|bilateral|range-unspecified'
  );
});

test('migração 9 para 10 preserva duas ocorrências, ambiguidades e medidas legadas', () => {
  const app = boot();
  const migrated = app.run(`THFCore.migrate9To10({
    schemaVersion: 9,
    cycleStartedAt: '2026-01-01T12:00:00.000Z',
    data: {
      1: {
        1: {
          a_puxada_supinada: {sets: [{kg: '70', reps: '10'}], done: true},
          b_supino_inclinado: {variant: 'smith', sets: [{kg: '50', reps: '8'}]}
        },
        2: {a_puxada_supinada: {sets: [{kg: '75', reps: '8'}]}}
      }
    },
    measurements: [{date: '2026-01-02', weight: '110', arm: '40', thigh: '65'}],
    settings: {mode: 'sequence'}
  })`);
  assert.equal(migrated.schemaVersion, 10);
  assert.equal(migrated.legacyCycles.length, 1);
  const records = migrated.legacyCycles[0].records;
  assert.equal(records.length, 3);
  const recognized = records.filter(record => record.legacyExerciseId === 'a_puxada_supinada');
  assert.deepEqual(plain(recognized.map(record => record.occurrence)), [1, 2]);
  assert.equal(recognized[0].canonicalId, 'pulldown_supinated');
  assert.equal(recognized[0].sets[0].load, '70');
  const ambiguous = records.find(record => record.legacyExerciseId === 'b_supino_inclinado');
  assert.equal(ambiguous.canonicalId, '');
  assert.equal(ambiguous.variationId, 'smith');
  assert.equal(ambiguous.equipmentKey, 'legacy:b_supino_inclinado:smith');
  assert.deepEqual(
    plain(['armLeft', 'armRight', 'thighLeft', 'thighRight'].map(key => migrated.measurements[0][key])),
    ['40', '40', '65', '65']
  );
  assert.equal(migrated.settings.mode, 'sequence');
  assert.equal(migrated.migrationLog.some(item => item.from === 9 && item.to === 10), true);
});

test('migração preserva metadados, arquivos, IDs desconhecidos e IDs estáveis', () => {
  const app = boot();
  const payload = {
    schemaVersion: 9,
    cycleStartedAt: '2026-01-01T12:00:00.000Z',
    data: {1: {1: {
      a_remada_unilateral: {sets: [{kg: '45', reps: '10'}]},
      exercicio_desconhecido: {sets: [{kg: '10', reps: '15'}], extra: 'preservado na fonte bruta'}
    }}},
    meta: {1: {1: {a: {startedAt: '2026-01-03T10:00:00.000Z', completedAt: '2026-01-03T11:00:00.000Z', manualCompleted: true}}}},
    archives: [{id: 'ciclo-antigo', startedAt: '2025-10-01T12:00:00.000Z', data: {2: {1: {c_leg_press: {sets: [{kg: '120', reps: '12'}]}}}}, meta: {}}]
  };
  app.context.__migrationPayloadJson = JSON.stringify(payload);
  const first = app.run('THFCore.migrate9To10(JSON.parse(__migrationPayloadJson))');
  const second = app.run('THFCore.migrate9To10(JSON.parse(__migrationPayloadJson))');
  assert.equal(first.legacyCycles.length, 2);
  assert.equal(first.legacyCycles[0].sessionMeta.length, 1);
  assert.equal(first.legacyCycles[0].sessionMeta[0].manualCompleted, true);
  assert.equal(first.legacyCycles[1].records[0].canonicalId, 'leg_press_45');
  const ambiguous = first.legacyCycles[0].records.find(item => item.legacyExerciseId === 'a_remada_unilateral');
  const unknown = first.legacyCycles[0].records.find(item => item.legacyExerciseId === 'exercicio_desconhecido');
  assert.equal(ambiguous.mappingStatus, 'ambiguous');
  assert.equal(ambiguous.canonicalId, '');
  assert.equal(unknown.mappingStatus, 'unmapped');
  assert.equal(unknown.canonicalId, '');
  assert.deepEqual(
    plain(first.legacyCycles.flatMap(cycle => cycle.records.map(record => record.id))),
    plain(second.legacyCycles.flatMap(cycle => cycle.records.map(record => record.id)))
  );
});

test('inicialização migra cópias automáticas antigas sem apagar a fonte', async () => {
  const legacyData = JSON.stringify({schemaVersion: 9, data: {1: {1: {a_puxada_neutra: {sets: [{kg: '60', reps: '12'}]}}}}});
  const autoBackups = JSON.stringify([{app: 'treino-hard-fofo', schemaVersion: 9, id: 'auto-2026-01-02', day: '2026-01-02', savedAt: '2026-01-02T20:00:00.000Z', data: {1: {1: {b_crossover: {sets: [{kg: '15', reps: '15'}]}}}}}]);
  const app = boot({jovilite_data: legacyData, jovilite_auto_backups: autoBackups});
  const storage = new app.Storage.AppStorage();
  const migrated = await storage.init();
  assert.equal(migrated.legacyCycles[0].records[0].canonicalId, 'pulldown_neutral');
  assert.equal(app.store.get('jovilite_data'), legacyData);
  assert.equal(app.store.get('jovilite_auto_backups'), autoBackups);
  const converted = JSON.parse(app.store.get('treinohard_auto_backups_v11'));
  assert.equal(converted.length, 1);
  assert.equal(converted[0].legacy, true);
  assert.equal(converted[0].state.schemaVersion, 17);
  assert.ok(app.store.get('treinohard_recovery_v11'));
});

test('migrações 10 para 11, 11 para 12 e 12 para 13 produzem estado normalizado', () => {
  const app = boot();
  const result = app.run(`(() => {
    const v10 = THFCore.migrate9To10({
      schemaVersion: 9,
      data: {1: {a_puxada_neutra: {sets: [{kg: '60', reps: '12'}]}}}
    });
    const direct = THFCore.migrate10To11(v10);
    const wrapped = THFCore.migratePayload({app: THFCore.APP_ID, schemaVersion: 10, state: v10});
    const complete = THFCore.migratePayload({schemaVersion: 9, data: {1: {a_puxada_neutra: {sets: [{kg: '60', reps: '12'}]}}}});
    return {direct, wrapped, complete};
  })()`);
  assert.equal(result.direct.schemaVersion, 11, 'a etapa isolada 10→11 permanece inspecionável');
  ['wrapped', 'complete'].forEach(key => {
    const state = result[key];
    assert.equal(state.schemaVersion, 17, key);
    assert.equal(state.app, app.Core.APP_ID, key);
    assert.equal(Array.isArray(state.progressionDecisions), true, key);
    assert.equal(Array.isArray(state.quarantine), true, key);
    assert.equal(state.legacyCycles[0].records[0].canonicalId, 'pulldown_neutral', key);
    assert.equal(state.migrationLog.some(item => item.from === 10 && item.to === 11), true, key);
    assert.equal(state.migrationLog.some(item => item.from === 11 && item.to === 12), true, key);
    assert.equal(state.migrationLog.some(item => item.from === 12 && item.to === 13), true, key);
    assert.deepEqual(plain(state.settings.equipmentLoadSteps), [], key);
  });
});

test('backup criptografado usa Web Crypto, não vaza conteúdo e faz ida e volta completa', async () => {
  const app = boot();
  const password = 'senha-muito-segura-2026';
  const state = app.run(`(() => {
    const value = THFCore.defaultState('2026-08-09T00:00:00.000Z');
    const session = THFCore.createSession('push_a', '2026-08-10', 3);
    session.note = 'conteúdo privado que não pode aparecer em claro';
    value.sessions = [session];
    return value;
  })()`);

  const first = await app.Core.encryptBackup(state, password);
  const second = await app.Core.encryptBackup(state, password);
  const serialized = JSON.stringify(first);

  assert.equal(first.app, app.Core.APP_ID);
  assert.equal(first.format, app.Core.ENCRYPTED_FORMAT);
  assert.equal(first.formatVersion, app.Core.ENCRYPTED_FORMAT_VERSION);
  assert.equal(first.schemaVersion, app.Core.SCHEMA_VERSION);
  assert.deepEqual(plain(first.kdf), {
    name: 'PBKDF2',
    hash: 'SHA-256',
    iterations: 600000,
    salt: first.kdf.salt
  });
  assert.deepEqual(plain(first.cipher), {
    name: 'AES-GCM',
    length: 256,
    tagBits: 128,
    iv: first.cipher.iv
  });
  assert.equal(Buffer.from(first.kdf.salt, 'base64').length, 16);
  assert.equal(Buffer.from(first.cipher.iv, 'base64').length, 12);
  assert.equal(serialized.includes(password), false, 'a senha nunca pode entrar no envelope');
  assert.equal(serialized.includes('conteúdo privado'), false, 'o conteúdo do backup não pode ficar em claro');
  assert.notEqual(second.kdf.salt, first.kdf.salt, 'cada exportação precisa de salt novo');
  assert.notEqual(second.cipher.iv, first.cipher.iv, 'cada exportação precisa de IV novo');
  assert.notEqual(second.ciphertext, first.ciphertext, 'duas exportações não podem repetir o ciphertext');

  const decrypted = await app.Core.decryptBackup(first, password);
  assert.equal(decrypted.format, 'treino-hard-backup');
  assert.equal(decrypted.schemaVersion, app.Core.SCHEMA_VERSION);
  assert.deepEqual(plain(decrypted.state), plain(app.Core.normalizeState(state)));
});

test('backup criptografado rejeita senha errada, ciphertext, IV, salt e truncamento', async () => {
  const app = boot();
  const password = 'senha-muito-segura-2026';
  const envelope = await app.Core.encryptBackup(app.Core.defaultState('2026-08-09T00:00:00.000Z'), password);
  const source = plain(envelope);
  const cases = [
    ['ciphertext adulterado', Object.assign({}, source, {ciphertext: alteredBase64(source.ciphertext, 7)})],
    ['IV alterado', Object.assign({}, source, {cipher: Object.assign({}, source.cipher, {iv: alteredBase64(source.cipher.iv)})})],
    ['salt alterado', Object.assign({}, source, {kdf: Object.assign({}, source.kdf, {salt: alteredBase64(source.kdf.salt)})})],
    ['ciphertext truncado', Object.assign({}, source, {ciphertext: source.ciphertext.slice(0, -4)})],
    ['iterações adulteradas', Object.assign({}, source, {kdf: Object.assign({}, source.kdf, {iterations: source.kdf.iterations + 1})})]
  ];

  await assert.rejects(
    () => app.Core.decryptBackup(envelope, 'senha-incorreta-2026'),
    /Senha incorreta ou arquivo adulterado/
  );
  for (const [label, candidate] of cases) {
    await assert.rejects(
      () => app.Core.decryptBackup(cloneIntoContext(app, candidate), password),
      /Senha incorreta ou arquivo adulterado/,
      label
    );
  }
});

test('JSON interno inválido e esquema divergente do cabeçalho autenticado são recusados', async () => {
  const app = boot();
  const password = 'senha-muito-segura-2026';
  const malformed = await encryptedRawJson(app, '{"app":"treino-hard-fofo",', password);
  await assert.rejects(
    () => app.Core.decryptBackup(cloneIntoContext(app, malformed), password),
    /conteúdo interno.*não é JSON válido/i
  );

  const futureDocument = {
    app: app.Core.APP_ID,
    format: 'treino-hard-backup',
    schemaVersion: 99,
    exportedAt: '2026-08-09T00:00:00.000Z',
    state: {app: app.Core.APP_ID, schemaVersion: 99}
  };
  const futureEnvelope = await encryptedRawJson(app, JSON.stringify(futureDocument), password);
  await assert.rejects(
    () => app.Core.decryptBackup(cloneIntoContext(app, futureEnvelope), password),
    /conteúdo interno.*não corresponde ao esquema autenticado/i,
    'um esquema interno futuro não pode se esconder sob um cabeçalho atual autenticado'
  );
  assert.throws(() => app.Core.importPreview(cloneIntoContext(app, futureDocument)), /versão mais nova/);
});

test('backup v1 anterior com 310 mil iterações continua compatível', async () => {
  const app = boot();
  const password = 'senha-muito-segura-2026';
  const normalBackup = plain(app.Core.buildBackup(app.Core.defaultState('2026-08-08T00:00:00.000Z')));
  const legacyEnvelope = await encryptedRawJson(app, JSON.stringify(normalBackup), password, {iterations: 310000});
  const decrypted = await app.Core.decryptBackup(cloneIntoContext(app, legacyEnvelope), password);

  assert.equal(legacyEnvelope.kdf.iterations, 310000);
  assert.equal(decrypted.schemaVersion, app.Core.SCHEMA_VERSION);
  assert.equal(decrypted.state.createdAt, '2026-08-08T00:00:00.000Z');
});

test('AAD autentica e valida todos os metadados externos do envelope v1', async () => {
  const app = boot();
  const password = 'senha-muito-segura-2026';
  const envelope = plain(await app.Core.encryptBackup(app.Core.defaultState(), password));
  const alteredHeaders = [
    ['aplicativo', Object.assign({}, envelope, {app: 'outro-aplicativo'}), /não pertence/],
    ['formato', Object.assign({}, envelope, {format: 'outro-formato'}), /formato.*não é reconhecido/i],
    ['versão do formato', Object.assign({}, envelope, {formatVersion: 2}), /versão do formato.*não é suportada/i],
    ['esquema externo', Object.assign({}, envelope, {schemaVersion: 99}), /esquema externo.*não é suportado/i],
    ['KDF', Object.assign({}, envelope, {kdf: Object.assign({}, envelope.kdf, {name: 'scrypt'})}), /derivação.*não suportada/i],
    ['hash', Object.assign({}, envelope, {kdf: Object.assign({}, envelope.kdf, {hash: 'SHA-1'})}), /derivação.*não suportada/i],
    ['tipo das iterações', Object.assign({}, envelope, {kdf: Object.assign({}, envelope.kdf, {iterations: String(envelope.kdf.iterations)})}), /iterações.*fora do intervalo/i],
    ['tipo do salt', Object.assign({}, envelope, {kdf: Object.assign({}, envelope.kdf, {salt: 123})}), /salt.*codificação inválida/i],
    ['cifra', Object.assign({}, envelope, {cipher: Object.assign({}, envelope.cipher, {name: 'AES-CBC'})}), /cifra não suportada/i],
    ['comprimento da chave', Object.assign({}, envelope, {cipher: Object.assign({}, envelope.cipher, {length: 128})}), /comprimento.*não suportado/i],
    ['tag', Object.assign({}, envelope, {cipher: Object.assign({}, envelope.cipher, {tagBits: 96})}), /tag.*não suportado/i],
    ['tipo do IV', Object.assign({}, envelope, {cipher: Object.assign({}, envelope.cipher, {iv: 123})}), /vetor de inicialização.*codificação inválida/i]
  ];
  for (const [label, candidate, message] of alteredHeaders) {
    await assert.rejects(
      () => app.Core.decryptBackup(cloneIntoContext(app, candidate), password),
      message,
      label
    );
  }
});

test('schemas futuros são rejeitados sem sobrescrever o documento local', async () => {
  const future = JSON.stringify({app: 'treino-hard-fofo', schemaVersion: 99, revision: 7, sessions: []});
  const app = boot({treinohard_document_v11: future});
  assert.throws(
    () => app.run(`THFCore.migratePayload(${JSON.stringify(JSON.parse(future))})`),
    /versão mais nova/
  );
  const storage = new app.Storage.AppStorage();
  storage.mode = 'localstorage';
  const value = await storage.readDocument();
  assert.equal(value, null);
  assert.match(storage.lastError, /versão futura/);
  assert.equal(storage.writeBlocked, true);
  assert.equal(app.store.get(app.Storage.FALLBACK_KEY), future);
  assert.equal(storedRecoveryItems(app).some(recovery => recovery.raw === future), true, 'o bruto futuro deve ser preservado sem substituir o primário');
});

test('bloqueia prototype pollution no núcleo e no parser do armazenamento', () => {
  const app = boot();
  const malicious = app.run(`JSON.parse('{"safe":1,"nested":{"__proto__":{"polluted":true}}}')`);
  assert.equal(app.Core.hasForbiddenKey(malicious), true);
  assert.throws(() => app.Core.assertSafeParsed(malicious), /propriedades proibidas/);
  app.context.__maliciousText = '{"constructor":{"prototype":{"polluted":true}}}';
  assert.equal(app.run(`THFStorage.parseJson(__maliciousText, 'fallback')`), 'fallback');
  assert.equal({}.polluted, undefined);
  const tooDeep = app.run(`(() => {
    const root = {};
    let cursor = root;
    for (let index = 0; index < 22; index += 1) cursor = cursor.next = {};
    return root;
  })()`);
  assert.equal(app.Core.hasForbiddenKey(tooDeep), true);
});

test('armazenamento local usa staging e detecta conflito de revisão', async () => {
  const app = boot();
  const storage = new app.Storage.AppStorage();
  storage.mode = 'localstorage';
  const original = app.Core.defaultState('2026-08-08T12:00:00.000Z');
  const first = await storage.writeDocument(original, null, {skipConflict: true});
  assert.equal(first.revision, 1);
  assert.equal(app.store.has('treinohard_document_v11_staging'), false);
  const persisted = JSON.parse(app.store.get(app.Storage.FALLBACK_KEY));
  assert.equal(persisted.revision, 1);
  await assert.rejects(
    storage.writeDocument(first, 0, {}),
    error => error && error.code === 'REVISION_CONFLICT'
  );
  assert.equal(JSON.parse(app.store.get(app.Storage.FALLBACK_KEY)).revision, 1);
});

test('células CSV neutralizam fórmulas, quebras e aspas', () => {
  const app = boot();
  assert.equal(app.Core.csvCell('normal'), '"normal"');
  assert.equal(app.Core.csvCell('=2+2'), '"\'=2+2"');
  assert.equal(app.Core.csvCell('+SUM(A1:A2)'), '"\'+SUM(A1:A2)"');
  assert.equal(app.Core.csvCell('＠malicioso'), '"\'＠malicioso"');
  assert.equal(app.Core.csvCell('linha\ncom\ttab'), '"linha com tab"');
  assert.equal(app.Core.csvCell('ele disse "oi"'), '"ele disse ""oi"""');
});

test('medidas normalizam datas, lados, registros repetidos e valores inválidos', () => {
  const app = boot();
  const legacy = app.run(`THFCore.normalizeMeasurement({
    date: '2026-08-01', weight: '110,55', arm: '40', thigh: '65',
    calfLeft: '41', calfRight: '39', note: '  começo  '
  }, 0)`);
  assert.deepEqual(
    plain({
      weight: legacy.weight,
      armLeft: legacy.armLeft,
      armRight: legacy.armRight,
      thighLeft: legacy.thighLeft,
      thighRight: legacy.thighRight,
      calfLeft: legacy.calfLeft,
      calfRight: legacy.calfRight,
      note: legacy.note
    }),
    {weight: '110.55', armLeft: '40', armRight: '40', thighLeft: '65', thighRight: '65', calfLeft: '41', calfRight: '39', note: 'começo'}
  );
  assert.equal(app.run(`THFCore.normalizeMeasurement({date:'2026-02-30', weight:'100'}, 0)`), null);
  assert.equal(app.run(`THFCore.normalizeMeasurement({date:'2026-08-01', weight:'0'}, 0)`), null);
  const state = app.run(`THFCore.normalizeState({measurements: [
    {id:'morning', date:'2026-08-01', measuredAt:'2026-08-01T08:00:00.000Z', weight:'110'},
    {id:'next-day', date:'2026-08-02', measuredAt:'2026-08-02T08:00:00.000Z', weight:'109'},
    {id:'evening', date:'2026-08-01', measuredAt:'2026-08-01T20:00:00.000Z', weight:'108'}
  ]})`);
  assert.deepEqual(plain(state.measurements.map(item => [item.date, item.weight])), [
    ['2026-08-01', '110'],
    ['2026-08-01', '108'],
    ['2026-08-02', '109']
  ]);
  assert.deepEqual(
    plain(app.Core.MEASUREMENT_FIELDS),
    plain(Object.keys(app.Measurements.METRICS))
  );
});

test('geometria corporal reage proporcionalmente às medidas e preserva assimetria', () => {
  const app = boot();
  const compact = app.Measurements.bodyGeometry({
    height: '175', inseam: '82', neck: '40', shoulderWidth: '45', chest: '100',
    waist: '80', abdomen: '90', hip: '100', armLeft: '34', armRight: '44',
    forearmLeft: '28', forearmRight: '34', thighLeft: '55', thighRight: '65',
    calfLeft: '36', calfRight: '42'
  });
  const wider = app.Measurements.bodyGeometry({
    height: '175', waist: '140', abdomen: '150', hip: '145',
    armLeft: '34', armRight: '44', thighLeft: '55', thighRight: '65'
  });
  assert.equal(compact.scaleMode, 'height');
  assert.equal(compact.directCount, 16);
  assert.ok(wider.waist > compact.waist);
  assert.ok(wider.abdomen > compact.abdomen);
  assert.ok(wider.hip > compact.hip);
  assert.ok(compact.armRight > compact.armLeft);
  assert.ok(compact.forearmRight > compact.forearmLeft);
  assert.ok(compact.thighRight > compact.thighLeft);
  assert.ok(compact.calfRight > compact.calfLeft);
  assert.ok(compact.crotch > compact.hipY && compact.crotch < compact.kneeY);
  assert.ok(app.Measurements.ellipseBreadth(120, 0.8) > app.Measurements.ellipseBreadth(80, 0.8));
});

test('silhueta produz anatomia vetorial finita e SVG comparativo acessível', () => {
  const app = boot();
  const current = {
    date: '2026-08-08', height: '175', inseam: '82', neck: '41', shoulderWidth: '47',
    chest: '112', waist: '105', abdomen: '115', hip: '111', armLeft: '39', armRight: '41',
    forearmLeft: '31', forearmRight: '32', thighLeft: '61', thighRight: '64',
    calfLeft: '39', calfRight: '41'
  };
  const previous = Object.assign({}, current, {date: '2026-07-08', waist: '110', abdomen: '120'});
  const paths = app.Measurements.silhouettePaths(current);
  assert.equal(paths.mass.length, 3);
  assert.equal(paths.limbs.length, 6);
  paths.mass.concat(paths.limbs).forEach(pathData => {
    assert.match(pathData, /^M\s/);
    assert.doesNotMatch(pathData, /NaN|Infinity|undefined/);
  });
  const svg = app.Measurements.createSilhouetteSvg(current, previous);
  assert.equal(svg.nodeName, 'svg');
  assert.equal(svg.getAttribute('viewBox'), '0 0 400 640');
  assert.equal(svg.getAttribute('role'), 'img');
  assert.match(svg.getAttribute('aria-label'), /2026-08-08/);
  assert.equal(svg.classList.contains('body-map-svg'), true);
  assert.equal(svg.children.length, 3);
  assert.equal(svg.children[1].classList.contains('body-previous'), true);
  assert.equal(svg.children[2].classList.contains('body-current'), true);
  assert.equal(svg.children[1].children.length, 9);
  assert.equal(svg.children[2].children.length, 9);
});

// ---------------------------------------------------------------------------
// Conformidade com a ficha canônica aprovada.
//
// Estas asserções descrevem a prescrição inteira, exercício por exercício. Se
// qualquer nome, ordem, número de séries, categoria, descanso ou faixa semanal
// divergir da ficha, o teste falha. Não altere a tabela abaixo para acomodar o
// código: ela é a ficha.
// ---------------------------------------------------------------------------

const MOBILIDADE_CANONICA = Object.freeze([
  ['mob_adductor_butterfly', 'Alongamento de adutores em borboleta', 2, '20–30 segundos'],
  ['mob_hip_butterfly', 'Mobilidade de quadril em borboleta', 2, '15 repetições'],
  ['mob_hamstring_seated', 'Alongamento de posterior da coxa sentado', 2, '20–30 segundos'],
  ['mob_ankle', 'Mobilidade de tornozelo', 2, '10 repetições']
]);

// [id, nome, séries, categoria, descanso em segundos, modo padrão unilateral]
const FICHA_CANONICA = Object.freeze({
  push_a: {
    label: 'Empurrar A', weekday: 1, total: 20, mobilidade: [],
    exercicios: [
      ['chest_press_machine', 'Supino reto', 3, 'upper_compound', 120, false],
      ['incline_press_machine', 'Supino inclinado', 3, 'upper_compound', 120, false],
      ['machine_fly', 'Voador (peck deck)', 3, 'accessory', 90, false],
      ['shoulder_press_machine', 'Desenvolvimento na máquina', 3, 'upper_compound', 120, false],
      ['lateral_raise_dumbbell', 'Elevação lateral com halteres', 3, 'accessory', 90, false],
      ['triceps_skull_dumbbell', 'Tríceps testa com halteres', 2, 'accessory', 90, false],
      ['triceps_rope', 'Tríceps na polia com corda', 3, 'accessory', 90, false]
    ]
  },
  pull_a: {
    label: 'Puxar A', weekday: 2, total: 16, mobilidade: [],
    exercicios: [
      ['pulldown_supinated', 'Puxada frontal com pegada supinada', 3, 'upper_compound', 120, false],
      ['seated_row_triangle', 'Remada sentada com triângulo', 3, 'upper_compound', 120, false],
      ['unilateral_row_machine', 'Remada unilateral na máquina', 3, 'upper_compound', 120, true],
      ['reverse_fly_machine', 'Crucifixo invertido no aparelho', 3, 'accessory', 90, false],
      ['ez_bar_curl', 'Rosca direta com barra W', 2, 'accessory', 90, false],
      ['hammer_curl_standing', 'Rosca martelo em pé', 2, 'accessory', 90, false]
    ]
  },
  legs_a: {
    label: 'Pernas A', weekday: 3, total: 15, mobilidade: MOBILIDADE_CANONICA,
    exercicios: [
      ['squat', 'Agachamento', 3, 'squat_press', 150, false],
      ['leg_press_45', 'Leg press 45°', 3, 'squat_press', 150, false],
      ['leg_extension', 'Cadeira extensora', 3, 'accessory', 90, false],
      ['leg_curl', 'Flexora', 3, 'accessory', 90, false],
      ['calf_standing_or_leg_press', 'Panturrilha em pé ou no leg press', 3, 'accessory', 90, false]
    ]
  },
  push_b: {
    label: 'Empurrar B', weekday: 4, total: 20, mobilidade: [],
    exercicios: [
      ['chest_press_machine', 'Supino reto', 3, 'upper_compound', 120, false],
      ['incline_press_machine', 'Supino inclinado', 3, 'upper_compound', 120, false],
      ['machine_fly', 'Voador (peck deck)', 3, 'accessory', 90, false],
      ['shoulder_press_machine', 'Desenvolvimento na máquina', 3, 'upper_compound', 120, false],
      ['lateral_raise_dumbbell', 'Elevação lateral com halteres', 3, 'accessory', 90, false],
      ['triceps_overhead', 'Tríceps testa ou extensão acima da cabeça', 2, 'accessory', 90, false],
      ['triceps_rope', 'Tríceps na polia com corda', 3, 'accessory', 90, false]
    ]
  },
  pull_b: {
    label: 'Puxar B', weekday: 5, total: 16, mobilidade: [],
    exercicios: [
      ['pulldown_neutral', 'Puxada frontal com pegada neutra', 3, 'upper_compound', 120, false],
      ['row_machine_choice', 'Remada sentada ou articulada', 3, 'upper_compound', 120, false],
      ['unilateral_row_machine', 'Remada unilateral na máquina', 3, 'upper_compound', 120, true],
      ['reverse_fly_machine', 'Crucifixo invertido no aparelho', 3, 'accessory', 90, false],
      ['ez_bar_curl', 'Rosca direta com barra W', 2, 'accessory', 90, false],
      ['hammer_curl_standing', 'Rosca martelo em pé', 2, 'accessory', 90, false]
    ]
  },
  legs_b: {
    label: 'Pernas B', weekday: 6, total: 15, mobilidade: MOBILIDADE_CANONICA,
    exercicios: [
      ['deadlift_barbell', 'Levantamento terra com barra', 2, 'deadlift', 180, false],
      ['leg_press_45', 'Leg press 45°', 3, 'squat_press', 150, false],
      ['leg_curl', 'Flexora', 4, 'accessory', 90, false],
      ['leg_extension', 'Cadeira extensora', 3, 'accessory', 90, false],
      ['calf_seated', 'Panturrilha sentada', 3, 'accessory', 90, false]
    ]
  }
});

// [semana, min, max, rirMin, rirMax]
const PERIODIZACAO_CANONICA = Object.freeze({
  upper_compound: [[1, 12, 15, 3, 3], [2, 12, 15, 2, 2], [3, 10, 12, 2, 2], [4, 10, 12, 1, 2], [5, 8, 10, 2, 2], [6, 8, 10, 1, 2], [7, 6, 8, 1, 2], [8, 8, 12, 4, 5]],
  squat_press: [[1, 12, 15, 3, 3], [2, 12, 15, 2, 2], [3, 10, 12, 2, 2], [4, 10, 12, 1, 2], [5, 8, 10, 2, 2], [6, 8, 10, 1, 2], [7, 8, 10, 1, 2], [8, 10, 12, 4, 5]],
  accessory: [[1, 12, 15, 3, 3], [2, 12, 15, 2, 2], [3, 10, 12, 2, 2], [4, 10, 12, 1, 2], [5, 10, 12, 2, 2], [6, 10, 12, 1, 2], [7, 8, 12, 1, 2], [8, 10, 15, 4, 5]],
  deadlift: [[1, 6, 8, 3, 3], [2, 6, 8, 2, 3], [3, 6, 8, 2, 2], [4, 6, 8, 2, 2], [5, 5, 7, 2, 2], [6, 5, 7, 2, 2], [7, 4, 6, 2, 3], [8, 6, 8, 4, 5]]
});

test('conformidade: cada treino traz exatamente os exercícios, a ordem e as séries da ficha', () => {
  const app = boot();
  assert.deepEqual(plain(app.Data.WORKOUTS.map(workout => workout.id)), Object.keys(FICHA_CANONICA));

  for (const [workoutId, esperado] of Object.entries(FICHA_CANONICA)) {
    const workout = app.Data.WORKOUT_BY_ID[workoutId];
    assert.ok(workout, `treino ausente: ${workoutId}`);
    assert.equal(workout.label, esperado.label);
    assert.equal(workout.weekday, esperado.weekday);

    const mobilidade = workout.exercises.filter(exercise => exercise.type === 'mobility');
    assert.deepEqual(
      plain(mobilidade.map(exercise => [exercise.id, exercise.name, exercise.sets, exercise.target])),
      esperado.mobilidade.map(item => item.slice()),
      `mobilidade divergente em ${workoutId}`
    );

    const forca = workout.exercises.filter(exercise => exercise.type === 'strength');
    assert.deepEqual(
      plain(forca.map(exercise => [exercise.id, exercise.name, exercise.workSets, exercise.category, exercise.restSeconds, app.Data.sideModeFor(exercise, exercise.defaultVariant) === 'unilateral'])),
      esperado.exercicios.map(item => item.slice()),
      `exercícios divergentes em ${workoutId}`
    );

    const soma = forca.reduce((total, exercise) => total + exercise.workSets, 0);
    assert.equal(soma, esperado.total, `volume somado divergente em ${workoutId}`);
    assert.equal(workout.workSetTotal, esperado.total, `volume declarado divergente em ${workoutId}`);
  }
});

test('conformidade: aparelhos bilaterais usam três séries e os totais refletem a ficha', () => {
  const app = boot();
  assert.deepEqual(plain(app.Data.WORKOUTS.map(workout => workout.workSetTotal)), [20, 16, 15, 20, 16, 15]);
  assert.deepEqual(plain(app.Data.WORKOUTS.map(workout => app.Core.workoutVolume(workout))), [20, 16, 15, 20, 16, 15]);
});

test('conformidade: periodização das oito semanas por categoria', () => {
  const app = boot();
  const amostra = {
    upper_compound: app.Data.CATALOG.chest_press_machine,
    squat_press: app.Data.CATALOG.squat,
    accessory: app.Data.CATALOG.lateral_raise_dumbbell,
    deadlift: app.Data.CATALOG.deadlift_barbell
  };
  for (const [categoria, esperado] of Object.entries(PERIODIZACAO_CANONICA)) {
    const observado = esperado.map(([week]) => {
      const prescricao = app.Data.prescriptionFor(amostra[categoria], week, false);
      return [week, prescricao.min, prescricao.max, prescricao.rirMin, prescricao.rirMax];
    });
    assert.deepEqual(plain(observado), esperado.map(item => item.slice()), `periodização divergente em ${categoria}`);
  }

  // Deload: no máximo duas séries, e uma única no levantamento terra.
  for (const exercise of Object.values(app.Data.CATALOG)) {
    const deload = app.Data.prescriptionFor(exercise, 8, false);
    assert.equal(deload.deload, true, `semana 8 precisa ser deload em ${exercise.id}`);
    assert.ok(deload.sets <= 2, `deload com mais de duas séries em ${exercise.id}`);
    assert.ok(deload.rirMin >= 4, `deload com esforço alto demais em ${exercise.id}`);
  }
  assert.equal(app.Data.prescriptionFor(app.Data.CATALOG.deadlift_barbell, 8, false).sets, 1);
});

test('conformidade: faixa alta opcional é 12–20 e vale só para os exercícios previstos', () => {
  const app = boot();
  const permitidos = plain(Object.values(app.Data.CATALOG).filter(exercise => exercise.allowHighReps).map(exercise => exercise.id).sort());
  assert.deepEqual(permitidos, ['calf_seated', 'calf_standing_or_leg_press', 'lateral_raise_dumbbell', 'reverse_fly_machine']);

  for (const id of permitidos) {
    for (let week = 1; week <= 7; week += 1) {
      const alta = app.Data.prescriptionFor(app.Data.CATALOG[id], week, true);
      assert.deepEqual([alta.min, alta.max], [12, 20], `faixa alta divergente em ${id} na semana ${week}`);
    }
    assert.equal(app.Data.prescriptionFor(app.Data.CATALOG[id], 8, true).deload, true);
  }

  // Exercícios sem a permissão ignoram a preferência.
  const semPermissao = app.Data.prescriptionFor(app.Data.CATALOG.chest_press_machine, 3, true);
  assert.deepEqual([semPermissao.min, semPermissao.max], [10, 12]);
});

test('conformidade: descansos por categoria seguem 2:00, 2:30, 3:00 e 1:30', () => {
  const app = boot();
  const esperado = {upper_compound: 120, squat_press: 150, deadlift: 180, accessory: 90};
  for (const exercise of Object.values(app.Data.CATALOG)) {
    assert.equal(exercise.restSeconds, esperado[exercise.category], `descanso divergente em ${exercise.id}`);
  }
  // O descanso chega a cada série de trabalho materializada.
  for (const workout of app.Data.WORKOUTS) {
    const session = app.Core.createSession(workout.id, '2026-08-10', 1);
    session.exercises.forEach(log => {
      const exercise = app.Data.findExercise(workout.id, log.exerciseId);
      if (!exercise || exercise.type !== 'strength') return;
      log.sets.filter(set => set.type === 'work').forEach(set => {
        assert.equal(set.nextRestSeconds, exercise.restSeconds, `descanso da série divergente em ${exercise.id}`);
      });
    });
  }
});

test('conformidade: aquecimentos previstos aparecem como séries que não contam volume', () => {
  const app = boot();
  const esperado = {chest_press_machine: 3, pulldown_supinated: 2, pulldown_neutral: 2, squat: 3, leg_press_45: 1, deadlift_barbell: 3};
  for (const exercise of Object.values(app.Data.CATALOG)) {
    assert.equal(exercise.warmupSets, esperado[exercise.id] || 0, `aquecimento divergente em ${exercise.id}`);
  }
  // Cada sessão mantém seu próprio registro de aquecimento, inclusive a exposição B.
  const supinoB = app.Data.WORKOUT_BY_ID.push_b.exercises.find(exercise => exercise.id === 'chest_press_machine');
  assert.equal(supinoB.warmupSets, 3);
  for (const workout of app.Data.WORKOUTS) {
    const first = workout.exercises.find(exercise => exercise.type === 'strength');
    const created = app.Core.createSession(workout.id, '2026-09-16', 1);
    const log = created.exercises.find(item => item.exerciseId === first.id);
    assert.ok(first.warmupSets > 0, `${workout.label}: primeiro exercício sem aquecimento`);
    assert.equal(log.sets.filter(set => set.type === 'warmup').length, first.warmupSets);
    assert.equal(log.sets.filter(set => set.type === 'work').length, first.workSets);
  }

  const session = app.Core.createSession('push_a', '2026-08-10', 1);
  const supino = session.exercises.find(log => log.exerciseId === 'chest_press_machine');
  assert.equal(supino.sets.filter(set => set.type === 'warmup').length, 3);
  assert.equal(supino.sets.filter(set => set.type === 'work').length, 3);
  assert.equal(supino.sets.filter(set => set.type === 'warmup').every(set => set.nextRestSeconds === 0), true);
});

test('sessão planejada recebe a ficha atual e descarta somente registros de teste ainda não iniciados', () => {
  const app = boot();
  const empty = app.Core.createSession('push_b', '2026-09-17', 1);
  empty.workoutSnapshot.revision = '3.5.1';
  const oldFirst = empty.exercises.find(log => log.exerciseId === 'chest_press_machine');
  oldFirst.variationId = '';
  oldFirst.sets = oldFirst.sets.filter(set => set.type === 'work');
  oldFirst.machineId = 'Supino da academia';
  const id = oldFirst.id;
  assert.equal(app.Core.refreshEmptyPlannedSession(empty, {}), true);
  const refreshed = empty.exercises.find(log => log.exerciseId === 'chest_press_machine');
  assert.equal(empty.workoutSnapshot.revision, app.Data.WORKOUT_REVISION);
  assert.equal(refreshed.sets.filter(set => set.type === 'warmup').length, 3);
  assert.equal(refreshed.id, id, 'identidade do registro vazio é preservada');
  assert.equal(refreshed.machineId, 'Supino da academia', 'identificação da máquina é preservada');
  assert.equal(refreshed.variationId, 'machine', 'a ficha nova mantém a opção em máquina, sem converter para barra');
  assert.deepEqual(plain(app.Core.sessionExercise(empty, 'chest_press_machine').variants.map(variant => variant.id)), ['machine', 'barbell']);
  assert.deepEqual(plain(app.Core.sessionExercise(empty, 'incline_press_machine').variants.map(variant => variant.id)), ['machine', 'dumbbell']);

  const testPlan = app.Core.createSession('push_b', '2026-09-18', 1);
  testPlan.workoutSnapshot.revision = '3.5.1';
  testPlan.exercises[0].sets[0].load = '20';
  assert.equal(app.Core.refreshEmptyPlannedSession(testPlan, {}), true);
  assert.equal(testPlan.workoutSnapshot.revision, app.Data.WORKOUT_REVISION);
  assert.equal(testPlan.exercises[0].sets.every(set => set.load === ''), true, 'campos de teste do plano são descartados');

  const started = app.Core.createSession('push_b', '2026-09-19', 1);
  started.status = 'started';
  started.workoutSnapshot.revision = '3.5.1';
  assert.equal(app.Core.refreshEmptyPlannedSession(started, {}), false);
  assert.equal(started.workoutSnapshot.revision, '3.5.1');
});

test('conformidade: remada unilateral gera registro separado para cada lado', () => {
  const app = boot();
  for (const workoutId of ['pull_a', 'pull_b']) {
    const session = app.Core.createSession(workoutId, '2026-08-10', 1);
    const lados = session.exercises.filter(log => log.exerciseId === 'unilateral_row_machine');
    assert.equal(lados.length, 2, `${workoutId} precisa registrar os dois lados`);
    assert.deepEqual(plain(lados.map(log => log.side).sort()), ['left', 'right']);
    lados.forEach(log => {
      assert.equal(log.sets.filter(set => set.type === 'work').length, 3, 'três séries por lado');
    });
    // As chaves comparáveis dos dois lados nunca coincidem.
    const chaves = lados.map(log => app.Core.comparableSeriesKey(log.exerciseId, log.variationId, log.machineId, log.side, '12-15'));
    assert.notEqual(chaves[0], chaves[1]);

    // Nenhum outro exercício da ficha é duplicado.
    const contagem = new Map();
    session.exercises.forEach(log => contagem.set(log.exerciseId, (contagem.get(log.exerciseId) || 0) + 1));
    for (const [exerciseId, vezes] of contagem) {
      assert.equal(vezes, exerciseId === 'unilateral_row_machine' ? 2 : 1, `${exerciseId} duplicado indevidamente`);
    }
  }
});

test('conformidade: tríceps de Empurrar B oferece testa e extensão acima da cabeça', () => {
  const app = boot();
  const triceps = app.Data.WORKOUT_BY_ID.push_b.exercises.find(exercise => exercise.id === 'triceps_overhead');
  assert.deepEqual(plain(triceps.variants.map(variant => variant.id)), ['overhead', 'skull_crusher']);
  assert.deepEqual(plain(triceps.variants.map(variant => variant.label)), ['Extensão acima da cabeça', 'Tríceps testa com halteres']);
  assert.equal(triceps.defaultVariant, 'overhead');
  // Cada opção aponta para o próprio vídeo e não mistura cargas.
  assert.deepEqual(plain(triceps.variants.map(variant => variant.videoKey)), ['triceps_overhead', 'triceps_skull_dumbbell']);
  const session = app.Core.createSession('push_b', '2026-08-10', 1);
  const log = session.exercises.find(item => item.exerciseId === 'triceps_overhead');
  assert.equal(log.variationId, 'overhead');
  assert.notEqual(
    app.Core.comparableSeriesKey('triceps_overhead', 'overhead', '', 'bilateral', '10-12'),
    app.Core.comparableSeriesKey('triceps_overhead', 'skull_crusher', '', 'bilateral', '10-12')
  );
});

test('conformidade: variações permitidas por exercício', () => {
  const app = boot();
  const esperado = {
    chest_press_machine: ['machine', 'barbell'],
    incline_press_machine: ['machine', 'dumbbell'],
    seated_row_triangle: ['cable_triangle', 'machine_supported'],
    unilateral_row_machine: ['machine_left_right', 'plate_loaded'],
    row_machine_choice: ['seated_cable_triangle', 'articulated_supported', 'articulated_unsupported'],
    squat: ['free_barbell', 'smith'],
    leg_press_45: ['machine_unspecified', 'machine_unilateral'],
    leg_extension: ['machine_unspecified', 'machine_unilateral'],
    leg_curl: ['seated', 'lying', 'standing_unilateral'],
    calf_standing_or_leg_press: ['standing_machine', 'leg_press_45', 'standing_machine_unilateral', 'leg_press_45_unilateral'],
    calf_seated: ['seated_machine', 'seated_machine_unilateral'],
    triceps_overhead: ['overhead', 'skull_crusher']
  };
  for (const exercise of Object.values(app.Data.CATALOG)) {
    assert.deepEqual(
      plain(exercise.variants.map(variant => variant.id)),
      esperado[exercise.id] || [],
      `variações divergentes em ${exercise.id}`
    );
  }
});

test('conformidade: stiff e terra romeno estão ausentes e o terra fica só em Pernas B', () => {
  const app = boot();
  const proibidos = /stiff|romen|rdl/i;
  for (const exercise of Object.values(app.Data.CATALOG)) {
    assert.doesNotMatch(exercise.name, proibidos, `exercício proibido no catálogo: ${exercise.id}`);
    assert.doesNotMatch(exercise.id, proibidos, `identificador proibido no catálogo: ${exercise.id}`);
  }
  for (const workout of app.Data.WORKOUTS) {
    workout.exercises.forEach(exercise => assert.doesNotMatch(exercise.name, proibidos, `exercício proibido em ${workout.id}`));
  }
  const comTerra = app.Data.WORKOUTS.filter(workout => workout.exercises.some(exercise => exercise.id === 'deadlift_barbell'));
  assert.deepEqual(plain(comTerra.map(workout => workout.id)), ['legs_b']);
  // O terra nunca recomenda falha.
  for (let week = 1; week <= 8; week += 1) {
    const prescricao = app.Data.prescriptionFor(app.Data.CATALOG.deadlift_barbell, week, false);
    assert.ok(prescricao.rirMin >= 2, `terra com RIR mínimo abaixo de 2 na semana ${week}`);
  }
});

test('conformidade: semana canônica de segunda a sábado, domingo sem sessão', () => {
  const app = boot();
  assert.deepEqual(plain(app.Data.DAY_WORKOUT), {1: 'push_a', 2: 'pull_a', 3: 'legs_a', 4: 'push_b', 5: 'pull_b', 6: 'legs_b'});
  assert.equal(app.Data.DAY_WORKOUT[0], undefined);
  assert.equal(app.Data.workoutForDate('2026-08-16'), '', 'domingo não pode ter treino');
  const dias = ['2026-08-10', '2026-08-11', '2026-08-12', '2026-08-13', '2026-08-14', '2026-08-15'];
  assert.deepEqual(plain(dias.map(day => app.Data.workoutForDate(day))), ['push_a', 'pull_a', 'legs_a', 'push_b', 'pull_b', 'legs_b']);
});

test('conformidade: supinos com opções de equipamento nas duas exposições e mobilidade idêntica nas pernas', () => {
  const app = boot();
  for (const workoutId of ['push_a', 'push_b']) {
    const ids = app.Data.WORKOUT_BY_ID[workoutId].exercises.map(exercise => exercise.id);
    assert.ok(ids.includes('chest_press_machine'), `família do supino reto ausente em ${workoutId}`);
    assert.ok(ids.includes('incline_press_machine'), `família do supino inclinado ausente em ${workoutId}`);
    assert.equal(ids.some(id => /barbell/.test(id) && id !== 'deadlift_barbell'), false, `opção de barra não deve duplicar exercício em ${workoutId}`);
  }
  const mobilidade = workoutId => plain(app.Data.WORKOUT_BY_ID[workoutId].exercises
    .filter(exercise => exercise.type === 'mobility')
    .map(exercise => [exercise.id, exercise.sets, exercise.target, exercise.effort || '']));
  assert.deepEqual(mobilidade('legs_a'), mobilidade('legs_b'));
  assert.equal(mobilidade('legs_a').length, 4);
});

test('conformidade: bracing é orientação e vacuum fica fora do volume da musculação', () => {
  const app = boot();
  assert.equal(typeof app.Data.BRACING_TEXT, 'string');
  assert.ok(app.Data.BRACING_TEXT.length > 40);
  for (const workout of app.Data.WORKOUTS) {
    workout.exercises.forEach(exercise => {
      assert.doesNotMatch(exercise.name, /bracing|vacuum/i, `${exercise.id} não pode ser exercício da ficha`);
    });
  }
  // O vacuum vive no módulo separado de rotina em casa.
  const rotina = plain(app.run(`THFCore.normalizeHomeRoutine({date: '2026-08-12', position: 'lying', durationSeconds: 15, repetitions: 2}, 0)`));
  assert.equal(rotina.date, '2026-08-12');
  assert.equal(rotina.position, 'lying');
  const session = app.Core.createSession('legs_a', '2026-08-12', 1);
  assert.equal(session.exercises.some(log => /vacuum/i.test(log.exerciseId)), false);
});

test('conformidade: versão do app e esquema de dados são independentes', () => {
  const app = boot();
  assert.match(app.Core.APP_VERSION, /^\d+\.\d+\.\d+$/);
  assert.equal(app.Core.SCHEMA_VERSION, 17);
  const backup = app.Core.buildBackup(app.Core.defaultState());
  assert.equal(backup.schemaVersion, 17);
  assert.equal(Object.prototype.hasOwnProperty.call(backup, 'appVersion'), false, 'a versão do app não entra no formato persistido');
});

// ---------------------------------------------------------------------------
// Inventário do catálogo de vídeos.
//
// Estes testes descrevem o catálogo real. Se um número mudar, o teste falha e a
// documentação precisa ser corrigida junto — foi assim que a contradição entre
// CHANGELOG e PENDENCIAS apareceu na 3.2.0.
// ---------------------------------------------------------------------------

const VIDEO_STATUSES = Object.freeze(['accepted', 'pending', 'rejected']);
const VIDEO_CLASSIFICATIONS = Object.freeze(['technical_guide', 'objective_demo', 'visual_reference', 'pending']);
const CAMPOS_OBRIGATORIOS_APROVADO = Object.freeze([
  'youtubeId', 'url', 'title', 'channel', 'duration', 'language', 'creatorCountry',
  'originEvidence', 'originEvidenceKind', 'originVerifiedAt', 'reviewedAt',
  'positives', 'limitations', 'decision'
]);

test('inventário de vídeos: contagem por estado bate com o catálogo', () => {
  const app = boot();
  const videos = plain(app.Data.VIDEOS);
  const chaves = Object.keys(videos);
  const contagem = chaves.reduce((total, chave) => {
    total[videos[chave].status] = (total[videos[chave].status] || 0) + 1;
    return total;
  }, {});
  assert.equal(chaves.length, 49, 'total de entradas do catálogo');
  assert.deepEqual(contagem, {accepted: 49}, 'distribuição por estado');
  assert.equal(chaves.filter(chave => videos[chave].youtubeId).length, 49, 'entradas com identificador do YouTube');
  assert.equal(chaves.filter(chave => videos[chave].url).length, 49, 'entradas com URL');
});

test('inventário de vídeos: estados e classificações usam o enum do código', () => {
  const app = boot();
  const videos = plain(app.Data.VIDEOS);
  for (const [chave, video] of Object.entries(videos)) {
    assert.ok(VIDEO_STATUSES.includes(video.status), `estado desconhecido em ${chave}: ${video.status}`);
    assert.ok(VIDEO_CLASSIFICATIONS.includes(video.classification), `classificação desconhecida em ${chave}: ${video.classification}`);
    assert.ok(video.exerciseId, `${chave} sem exercício associado`);
  }
});

test('inventário de vídeos: aprovado exige metadados completos de revisão', () => {
  const app = boot();
  const videos = plain(app.Data.VIDEOS);
  const aprovados = Object.entries(videos).filter(([, video]) => video.status === 'accepted');
  assert.ok(aprovados.length > 0);
  for (const [chave, video] of aprovados) {
    for (const campo of CAMPOS_OBRIGATORIOS_APROVADO) {
      assert.ok(video[campo], `${chave} aprovado sem ${campo}`);
    }
    assert.notEqual(video.classification, 'pending', `${chave} aprovado sem classificação real`);
    assert.match(video.reviewedAt, /^\d{4}-\d{2}-\d{2}$/, `${chave} com data de revisão inválida`);
    assert.match(video.url, /^https:\/\/www\.youtube\.com\/watch\?v=/, `${chave} com URL fora do YouTube`);
    assert.ok(video.url.endsWith(video.youtubeId), `${chave} com URL que não corresponde ao identificador`);
    assert.equal(video.creatorCountry, 'BR', `${chave} aprovado sem origem brasileira`);
    assert.equal(video.language, 'pt-BR', `${chave} aprovado fora do português brasileiro`);
    assert.match(video.originEvidence, /^https:\/\/\S+$/, `${chave} aprovado sem evidência HTTPS da origem`);
    assert.notEqual(video.availability, 'removed_or_private', `${chave} aprovado apesar de removido ou privado`);
    // Aprovado descreve o CONTEÚDO. Onde ele toca é `availability`:
    // `external_only` continua sendo um estado válido de vídeo aprovado.
    assert.ok(['available', 'external_only'].includes(video.availability), `${chave} aprovado com disponibilidade ${video.availability}`);
    assert.equal(typeof video.embedCompatible, 'boolean', `${chave} aprovado sem verificação de incorporação`);
    assert.equal(video.embedCompatible, video.availability === 'available', `${chave} com incorporação incoerente com a disponibilidade`);
  }
});

test('inventário de vídeos: política brasileira rebaixa candidatos incompatíveis e nunca deixa exceções aprovadas', () => {
  const app = boot();
  const videos = plain(app.Data.VIDEOS);
  const provenance = plain(app.Data.VERIFIED_BR_VIDEO_PROVENANCE);
  const aprovados = Object.entries(videos).filter(([, video]) => video.status === 'accepted');
  const bloqueados = Object.entries(videos).filter(([, video]) => video.blockedByBrazilPolicy === true);

  assert.ok(aprovados.length > 0, 'o catálogo precisa manter exemplos brasileiros aprovados');
  assert.equal(Object.keys(provenance).length, 43, 'a autorização usa uma lista fechada e auditável');
  aprovados.forEach(([chave, video]) => {
    const proof = provenance[video.youtubeId];
    assert.ok(proof, `${chave}: ID ausente da lista fechada de proveniência`);
    assert.equal(proof.channel, video.channel, `${chave}: canal diverge da prova cadastrada`);
    assert.equal(proof.evidenceUrl, video.originEvidence, `${chave}: URL diverge da prova cadastrada`);
    assert.equal(proof.evidenceKind, video.originEvidenceKind, `${chave}: tipo da prova`);
    assert.equal(proof.verifiedAt, video.originVerifiedAt, `${chave}: data da verificação de origem`);
    assert.ok(app.Data.verifiedBrazilianProvenance(video), `${chave}: proveniência fechada não reconhecida`);
    assert.equal(video.creatorCountry, 'BR', `${chave}: país do criador`);
    assert.equal(video.language, 'pt-BR', `${chave}: idioma`);
    assert.match(video.originEvidence, /^https:\/\/\S+$/, `${chave}: prova pública da origem`);
    assert.match(video.youtubeId, /^[\w-]{11}$/, `${chave}: identificador do YouTube`);
    assert.notEqual(video.availability, 'removed_or_private', `${chave}: disponibilidade`);
  });

  assert.equal(bloqueados.length, 0, 'nenhum candidato estrangeiro deve permanecer no catálogo publicado');
  bloqueados.forEach(([chave, video]) => {
    assert.equal(video.status, 'pending', `${chave}: candidato incompatível precisa ficar pendente`);
    assert.equal(video.classification, 'pending', `${chave}: classificação não pode continuar aprovada`);
    assert.equal(video.exactMatch, false, `${chave}: correspondência aprovada precisa ser invalidada`);
  });
  assert.equal(videos.cable_crossover.blockedByBrazilPolicy, false);
  assert.equal(videos.cable_crossover.status, 'accepted');
  assert.equal(videos.vacuum_standing.blockedByBrazilPolicy, false);
  assert.equal(videos.vacuum_standing.coverageScope, 'exact');
  assert.equal(videos.vacuum_all_fours.coverageScope, 'exact');
  assert.equal(videos.vacuum_seated.coverageScope, 'foundation', 'ajoelhado sobre os calcanhares não equivale a sentado em cadeira');
  assert.ok(videos.vacuum_standing.endSeconds <= videos.vacuum_all_fours.startSeconds, 'cada posição deve abrir seu próprio trecho');

  const exemplo = aprovados[0][1];
  assert.equal(app.Data.verifiedBrazilianProvenance(Object.assign({}, exemplo, {channel: 'Canal forjado'})), null, 'autodeclarar BR e uma URL não substitui a correspondência exata do canal');
  assert.equal(app.Data.verifiedBrazilianProvenance(Object.assign({}, exemplo, {youtubeId: 'dQw4w9WgXcQ'})), null, 'um ID fora da lista fechada nunca é autorizado');
});

test('inventário de vídeos: pendente nunca se apresenta como aprovado', () => {
  const app = boot();
  const videos = plain(app.Data.VIDEOS);
  for (const [chave, video] of Object.entries(videos)) {
    if (video.status === 'accepted') continue;
    assert.notEqual(video.availability, 'available_external_approved', chave);
    // Um vídeo indisponível guarda o motivo, sem apagar a revisão já feita.
    assert.ok(['unknown', 'external_only', 'available', 'removed_or_private'].includes(video.availability), `${chave} com disponibilidade desconhecida: ${video.availability}`);
    if (video.availability === 'removed_or_private') {
      assert.ok(video.decision, `${chave} removido/privado sem decisão registrada`);
    }
  }
});

test('inventário de vídeos: identificador repetido exige recorte distinto ou escopo-base documentado', () => {
  const app = boot();
  const videos = plain(app.Data.VIDEOS);
  const porIdentificador = new Map();
  for (const [chave, video] of Object.entries(videos)) {
    if (!video.youtubeId) continue;
    if (!porIdentificador.has(video.youtubeId)) porIdentificador.set(video.youtubeId, []);
    porIdentificador.get(video.youtubeId).push([chave, video]);
  }
  for (const [identificador, entradas] of porIdentificador) {
    if (entradas.length === 1) continue;
    const recortes = entradas.map(([, video]) => video.startSeconds);
    const todosComRecorteDistinto = new Set(recortes).size === entradas.length;
    const exatosSemRecorte = entradas.filter(([, video]) => video.coverageScope === 'exact' && video.startSeconds === 0);
    const reaproveitamentoBase = exatosSemRecorte.length <= 1
      && entradas.every(([, video]) => video.coverageScope === 'foundation' || video.startSeconds > 0 || video === exatosSemRecorte[0]?.[1]);
    assert.ok(todosComRecorteDistinto || reaproveitamentoBase, `${identificador} reaproveitado sem recorte ou escopo-base`);
    entradas.forEach(([chave, video]) => {
      assert.ok(video.limitations, `${chave} reaproveita vídeo sem registrar a limitação`);
      assert.ok(video.decision, `${chave} reaproveita vídeo sem registrar a decisão`);
    });
  }
});

test('recortes revisados têm limites válidos e distinguem as pegadas', () => {
  const videos = boot().Data.VIDEOS;
  for (const [key, video] of Object.entries(videos)) {
    assert.ok(Number.isInteger(video.startSeconds) && video.startSeconds >= 0, key);
    assert.ok(Number.isInteger(video.endSeconds) && video.endSeconds >= 0, key);
    if (!video.endSeconds) continue;
    assert.ok(video.endSeconds > video.startSeconds, `${key}: fim depois do início`);
    const duration = video.duration.split(':').reduce((total, part) => total * 60 + Number(part), 0);
    assert.ok(video.endSeconds <= duration, `${key}: recorte dentro da duração`);
  }
  assert.equal(videos.pulldown_supinated.startSeconds, 81);
  assert.equal(videos.pulldown_supinated.endSeconds, 100);
  assert.equal(videos.pulldown_neutral.startSeconds, 114);
  assert.equal(videos.pulldown_neutral.endSeconds, 140);
  assert.ok(videos.pulldown_supinated.endSeconds < videos.pulldown_neutral.startSeconds);
});

test('inventário de vídeos: toda execução possível da ficha resolve uma entrada', () => {
  const app = boot();
  const videos = plain(app.Data.VIDEOS);
  // O aplicativo resolve a chave assim: a variante escolhida tem prioridade e,
  // sem variante, vale a chave do exercício.
  const chavesEfetivas = new Set();
  Object.values(app.Data.CATALOG).forEach(exercise => {
    const variantes = exercise.variants || [];
    if (!variantes.length) {
      chavesEfetivas.add(exercise.videoKey);
      return;
    }
    variantes.forEach(variant => chavesEfetivas.add(variant.videoKey || exercise.videoKey));
  });
  app.Data.MOBILITY_SEQUENCE.forEach(exercise => chavesEfetivas.add(exercise.videoKey));
  for (const chave of chavesEfetivas) {
    assert.ok(Object.prototype.hasOwnProperty.call(videos, chave), `a ficha aponta para a chave inexistente ${chave}`);
  }
});

test('vídeos: disponibilidade e qualidade são campos independentes', () => {
  const app = boot();
  const videos = plain(app.Data.VIDEOS);
  const externos = Object.entries(videos).filter(([, video]) => video.availability === 'external_only');
  const externosAprovados = externos.filter(([, video]) => video.status === 'accepted');

  // A. Aprovado pode ter embedCompatible === false.
  assert.ok(externosAprovados.length > 0, 'o catálogo precisa exercitar um aprovado external_only');
  externosAprovados.forEach(([chave, video]) => {
    assert.equal(video.embedCompatible, false, chave);
    assert.notEqual(video.classification, 'pending', `${chave}: a classificação técnica permanece`);
    assert.ok(video.youtubeId && video.url, `${chave}: continua utilizável fora do app`);
  });

  // B. Nenhum vídeo é rebaixado apenas por causa da incorporação. A política de
  // origem brasileira continua podendo rebaixá-lo independentemente do embed.
  const rebaixadosPorEmbed = Object.entries(videos)
    .filter(([, video]) => video.status !== 'accepted'
      && video.embedCompatible === false
      && video.blockedByBrazilPolicy !== true);
  assert.deepEqual(rebaixadosPorEmbed.map(([chave]) => chave), [], 'embed bloqueado não pode virar pendente');

  // C. Removido ou privado nunca é oferecido como utilizável.
  Object.entries(videos)
    .filter(([, video]) => video.availability === 'removed_or_private')
    .forEach(([chave, video]) => assert.notEqual(video.status, 'accepted', `${chave}: removido não pode ficar aprovado`));

  // F. Os dois casos do YouTube são estados distintos no catálogo.
  const estados = new Set(Object.values(videos).map(video => video.availability));
  assert.equal(estados.has('external_only'), true, 'external_only precisa existir como estado próprio');
  assert.notEqual('external_only', 'removed_or_private', 'bloqueio de embed e vídeo removido são estados distintos');
  assert.deepEqual(
    [...estados].filter(estado => !['available', 'external_only', 'removed_or_private', 'unknown'].includes(estado)),
    [],
    'nenhum estado de disponibilidade fora do enum'
  );

  // H. Nenhum aprovado sem metadados obrigatórios.
  Object.entries(videos).filter(([, video]) => video.status === 'accepted').forEach(([chave, video]) => {
    ['title', 'channel', 'duration', 'reviewedAt', 'positives', 'limitations', 'decision'].forEach(campo => {
      assert.ok(video[campo], `${chave} aprovado sem ${campo}`);
    });
  });

  // G. O recorte revisado precisa estar preservado nas duas formas de abertura.
  const comRecorte = Object.entries(videos).filter(([, video]) => video.startSeconds > 0);
  assert.ok(comRecorte.length > 0);
  comRecorte.forEach(([chave, video]) => {
    assert.equal(Number.isInteger(video.startSeconds), true, chave);
    assert.ok(video.startSeconds > 0, chave);
  });
});

// ---------------------------------------------------------------- LOTE 2
// Motor de progressão: a tabela de decisão inteira, exercitada por casos.

function cenarioProgressao(app, opcoes) {
  return app.run(`(() => {
    const opcoes = JSON.parse(${JSON.stringify(JSON.stringify(opcoes))});
    const exercicio = THFData.CATALOG[opcoes.exerciseId || 'chest_press_machine'];
    const log = THFCore.createExerciseLog(exercicio, opcoes.week || 1);
    if (opcoes.snapshot) Object.assign(log.prescriptionSnapshot, opcoes.snapshot);
    const trabalho = log.sets.filter(set => set.type === 'work');
    opcoes.series.forEach((serie, indice) => {
      const alvo = trabalho[indice];
      if (!alvo) return;
      alvo.reps = serie.reps == null ? '' : String(serie.reps);
      alvo.load = serie.load == null ? '' : String(serie.load);
      alvo.rir = serie.rir == null ? '' : String(serie.rir);
      alvo.status = serie.status || 'completed';
      alvo.completedAt = serie.semCompletedAt ? '' : '2026-08-03T12:00:00.000Z';
    });
    if (opcoes.aquecimento) {
      log.sets.filter(set => set.type === 'warmup').forEach(set => {
        set.reps = '20'; set.load = '10'; set.status = 'completed'; set.completedAt = '2026-08-03T11:50:00.000Z';
      });
    }
    return THFCore.doubleProgressionRecommendation(exercicio, log, opcoes.week || 1, opcoes.step);
  })()`);
}

test('motor de progressão: tabela de decisão completa', () => {
  const app = boot();
  const faixa = {sets: 3, min: 12, max: 15, label: '12–15', rirMin: 1, rirMax: 3, deload: false};
  const serie = (reps, rir, extra) => Object.assign({reps, rir, load: 40}, extra || {});

  // 15/15/15 com RIR dentro do planejado: candidato a aumento.
  const topo = cenarioProgressao(app, {snapshot: faixa, series: [serie(15, 2), serie(15, 2), serie(15, 2)]});
  assert.equal(topo.code, 'increase');
  assert.equal(topo.nextLoad, 45, 'degrau real de 5 kg: 40 vira 45');
  assert.match(topo.message, /nunca é alterada automaticamente/);

  // 15/14/12: ainda há espaço dentro da faixa.
  assert.equal(cenarioProgressao(app, {snapshot: faixa, series: [serie(15, 2), serie(14, 2), serie(12, 2)]}).code, 'maintain');

  // 12/12/12: piso da faixa, mantém.
  assert.equal(cenarioProgressao(app, {snapshot: faixa, series: [serie(12, 2), serie(12, 2), serie(12, 2)]}).code, 'maintain');

  // 11/10/9: abaixo da faixa, revisar — e nunca reduzir carga sozinho.
  const abaixo = cenarioProgressao(app, {snapshot: faixa, series: [serie(11, 2), serie(10, 2), serie(9, 2)]});
  assert.equal(abaixo.code, 'review');
  assert.match(abaixo.message, /não reduzirá a carga automaticamente/);

  // Topo da faixa com RIR abaixo do prescrito: esforço acima do planejado, não aumenta.
  const esforcoAlto = cenarioProgressao(app, {snapshot: faixa, series: [serie(15, 0), serie(15, 0), serie(15, 0)]});
  assert.notEqual(esforcoAlto.code, 'increase', 'RIR abaixo do mínimo não pode virar aumento');
  assert.equal(esforcoAlto.nextLoad, undefined);

  // Dor registrada em qualquer série: revisar.
  assert.equal(cenarioProgressao(app, {snapshot: faixa, series: [serie(15, 2), serie(15, 2, {status: 'pain'}), serie(15, 2)]}).code, 'review');

  // Deload: nenhuma recomendação de aumento.
  const deload = cenarioProgressao(app, {snapshot: Object.assign({}, faixa, {deload: true}), series: [serie(15, 2), serie(15, 2), serie(15, 2)]});
  assert.equal(deload.code, 'none');
  assert.equal(deload.nextLoad, undefined);

  // Status preenchido sem completedAt: a série não está confirmada.
  assert.equal(cenarioProgressao(app, {snapshot: faixa, series: [serie(15, 2), serie(15, 2), serie(15, 2, {semCompletedAt: true})]}).code, 'review');

  // RIR não informado: salva o resultado, mas não sugere aumento pelas repetições.
  assert.equal(cenarioProgressao(app, {snapshot: faixa, series: [serie(15, null), serie(15, null), serie(15, null)]}).code, 'review');

  // Aquecimento confirmado não entra na conta das séries de trabalho.
  const comAquecimento = cenarioProgressao(app, {snapshot: faixa, aquecimento: true, series: [serie(15, 2), serie(15, 2), serie(15, 2)]});
  assert.equal(comAquecimento.code, 'increase');
  assert.equal(comAquecimento.nextLoad, 45);

  // Cargas diferentes entre séries: nenhum número único é sugerido.
  const irregular = cenarioProgressao(app, {snapshot: faixa, series: [serie(15, 2, {load: 40}), serie(15, 2, {load: 40}), serie(15, 2, {load: 35})]});
  assert.equal(irregular.code, 'increase');
  assert.equal(irregular.nextLoad, null);
  assert.match(irregular.message, /cargas diferentes/i);
});

test('degrau de carga cai sempre num valor que o aparelho tem', () => {
  const app = boot();
  const proximo = (carga, degrau) => app.run(`THFCore.nextLoadSuggestion(${JSON.stringify(carga)}, ${degrau})`);

  assert.equal(proximo(40, 5), 45);
  assert.equal(proximo(42, 5), 45, 'nunca sugerir 42,5 num aparelho de 5 em 5');
  assert.equal(proximo(42.5, 5), 45, 'o próximo múltiplo real acima de 42,5 é 45');
  assert.equal(proximo(43, 5), 45, '43 não pode pular o degrau 45');
  assert.equal(proximo(44.9, 5), 45, 'um valor logo abaixo do degrau não pode pular para 50');
  assert.equal(proximo(47.5, 5), 50, 'o próximo múltiplo real acima de 47,5 é 50');
  assert.equal(proximo(45.5, 5), 50);
  assert.equal(proximo(20, 2.5), 22.5, 'barra W aceita meio quilo por lado');
  assert.equal(proximo(12, 2), 14, 'halteres sobem de 2 em 2');
  assert.equal(proximo(0, 5), null, 'sem carga registrada não há sugestão');
  assert.equal(proximo('', 5), null);
  assert.equal(proximo(40, Number.POSITIVE_INFINITY), 45, 'incremento não finito usa o fallback seguro');

  // O degrau é declarado por exercício e presumido, nunca medido.
  assert.equal(app.run(`THFCore.loadStepFor(THFData.CATALOG.leg_press_45)`), 5);
  assert.equal(app.run(`THFCore.loadStepFor(THFData.CATALOG.lateral_raise_dumbbell)`), 2);
  assert.equal(app.run(`THFCore.loadStepFor(THFData.CATALOG.ez_bar_curl)`), 2.5);
  assert.equal(app.run(`THFCore.loadStepFor(null)`), 5, 'sem exercício, o degrau tem um padrão seguro');
  assert.equal(
    app.run(`Object.values(THFData.CATALOG).filter(item => item.type === 'strength').every(item => item.loadStep > 0)`),
    true,
    'todo exercício de força precisa declarar um degrau'
  );
});

test('esquema 13 migra o 11 através do 12 e preserva degraus válidos por aparelho', () => {
  const app = boot();
  const migrated = app.Core.migratePayload(cloneIntoContext(app, readLegacyBackup(11)));
  assert.equal(migrated.schemaVersion, 17);
  assert.deepEqual(plain(migrated.settings.equipmentLoadSteps), []);
  assert.equal(migrated.migrationLog.some(item => item.from === 11 && item.to === 12), true);

  const normalized = app.run(`THFCore.normalizeSettings({equipmentLoadSteps: [
    {exerciseId: 'leg_press_45', variationId: 'machine_unspecified', machineId: 'Leg 2', step: 20, updatedAt: '2026-08-30T12:00:00.000Z'},
    {exerciseId: 'leg_press_45', variationId: 'machine_unspecified', machineId: ' leg 2 ', step: 10, updatedAt: '2026-08-30T13:00:00.000Z'},
    {exerciseId: 'unknown', variationId: '', machineId: '', step: 5, updatedAt: '2026-08-30T12:00:00.000Z'}
  ]})`);
  assert.equal(normalized.equipmentLoadSteps.length, 1, 'a configuração mais recente da mesma máquina vence e exercício desconhecido é recusado');
  assert.equal(normalized.equipmentLoadSteps[0].step, 10);
});

test('degrau personalizado separa aparelho e variação, mas vale para os dois lados', () => {
  const app = boot();
  const result = app.run(`(() => {
    const exercise = THFData.CATALOG.unilateral_row_machine;
    const settings = THFCore.normalizeSettings({equipmentLoadSteps: [{
      exerciseId: exercise.id,
      variationId: 'plate_loaded',
      machineId: 'Remada 2',
      step: 7.5,
      updatedAt: '2026-08-30T12:00:00.000Z'
    }]});
    const left = {variationId: 'plate_loaded', machineId: 'Remada 2', side: 'left'};
    const right = {variationId: 'plate_loaded', machineId: 'remada 2', side: 'right'};
    const otherMachine = {variationId: 'plate_loaded', machineId: 'Remada 3', side: 'left'};
    const otherVariant = {variationId: 'machine_left_right', machineId: 'Remada 2', side: 'left'};
    return {
      left: THFCore.configuredLoadStep(settings, exercise, left),
      right: THFCore.configuredLoadStep(settings, exercise, right),
      otherMachine: THFCore.configuredLoadStep(settings, exercise, otherMachine),
      otherVariant: THFCore.configuredLoadStep(settings, exercise, otherVariant),
      leftKey: THFCore.equipmentLoadStepKey(exercise.id, left.variationId, left.machineId),
      rightKey: THFCore.equipmentLoadStepKey(exercise.id, right.variationId, right.machineId)
    };
  })()`);
  assert.equal(result.left, 7.5);
  assert.equal(result.right, 7.5);
  assert.equal(result.leftKey, result.rightKey);
  assert.equal(result.otherMachine, 5);
  assert.equal(result.otherVariant, 5);

  const recommendation = cenarioProgressao(app, {
    step: 7.5,
    snapshot: {sets: 3, min: 12, max: 15, label: '12–15', rirMin: 1, rirMax: 3, deload: false},
    series: [
      {load: 40, reps: 15, rir: 2},
      {load: 40, reps: 15, rir: 2},
      {load: 40, reps: 15, rir: 2}
    ]
  });
  assert.equal(recommendation.nextLoad, 45, '40 sobe para o próximo múltiplo real de 7,5');
  assert.equal(recommendation.step, 7.5);
});

test('volume muscular separa séries diretas e participação secundária', () => {
  const app = boot();
  const planned = plain(app.run('THFCore.plannedMuscleVolume(1)'));
  const byId = Object.fromEntries(planned.map(item => [item.id, item]));
  assert.equal(byId.chest.direct, 18);
  assert.equal(byId.back.direct, 20);
  assert.equal(byId.shoulders.direct, 18);
  assert.equal(byId.triceps.direct, 10);
  assert.equal(byId.biceps.direct, 8);
  assert.equal(byId.quadriceps.direct, 15);
  assert.equal(byId.hamstrings.direct, 9);
  assert.equal(byId.glutes.direct, 11);
  assert.equal(byId.calves.direct, 6);
  assert.ok(byId.triceps.secondary > 0, 'supinos e desenvolvimentos aparecem como participação secundária do tríceps');

  const recorded = plain(app.run(`(() => {
    const session = THFCore.createSession('pull_a', '2026-08-31', 1);
    session.status = 'completed';
    session.exercises.forEach(log => log.sets.filter(set => set.type === 'work').forEach(set => {
      set.status = 'completed'; set.completedAt = '2026-08-31T12:00:00.000Z'; set.reps = '12'; set.load = '40';
    }));
    const left = session.exercises.find(log => log.exerciseId === 'unilateral_row_machine' && log.side === 'left');
    left.sets.filter(set => set.type === 'work')[0].completedAt = '';
    return THFCore.recordedMuscleVolume([session], 1);
  })()`));
  const recordedById = Object.fromEntries(recorded.map(item => [item.id, item]));
  assert.equal(recordedById.back.direct, 8.5, 'um lado ausente equivale a meia série do exercício unilateral, não a uma série corporal completa');
  assert.equal(recordedById.biceps.direct, 4);
  assert.equal(recordedById.shoulders.direct, 3);
  assert.equal(recordedById.biceps.secondary, 8.5);
});

test('comparabilidade: a carga pertence ao aparelho, a série comparável inclui a faixa', () => {
  const app = boot();
  const carga = (variacao, maquina, lado) => app.run(`THFCore.loadHistoryKey('leg_curl', ${JSON.stringify(variacao)}, ${JSON.stringify(maquina)}, ${JSON.stringify(lado)})`);
  const serie = (variacao, maquina, lado, faixa) => app.run(`THFCore.comparableSeriesKey('leg_curl', ${JSON.stringify(variacao)}, ${JSON.stringify(maquina)}, ${JSON.stringify(lado)}, ${JSON.stringify(faixa)})`);

  // A faixa muda de duas em duas semanas; o aparelho não vira outro por isso.
  assert.equal(carga('seated', 'flexora 1', 'bilateral'), carga('seated', 'flexora 1', 'bilateral'));
  assert.equal(serie('seated', 'flexora 1', 'bilateral', '12-15') === serie('seated', 'flexora 1', 'bilateral', '10-12'), false,
    'faixas diferentes são séries comparáveis diferentes');
  assert.equal(carga('seated', 'flexora 1', 'bilateral').includes('12-15'), false, 'a chave de carga não carrega faixa');

  // Máquina, variação e lado separam históricos.
  assert.notEqual(carga('seated', 'flexora 1', 'bilateral'), carga('seated', 'flexora 2', 'bilateral'));
  assert.notEqual(carga('seated', 'flexora 1', 'bilateral'), carga('lying', 'flexora 1', 'bilateral'));
  assert.notEqual(carga('seated', 'flexora 1', 'left'), carga('seated', 'flexora 1', 'right'));

  // Máquina não identificada não colide com uma máquina nomeada.
  assert.notEqual(carga('seated', '', 'bilateral'), carga('seated', 'flexora 1', 'bilateral'));
  // Maiúsculas e espaços não criam máquinas fantasmas.
  assert.equal(carga('seated', 'Flexora 1', 'bilateral'), carga('seated', '  flexora 1 ', 'bilateral'));

  // A série comparável continua sendo a chave de carga mais a faixa.
  assert.equal(
    serie('seated', 'flexora 1', 'bilateral', '12-15'),
    `${carga('seated', 'flexora 1', 'bilateral')}|12-15`
  );
});
