(function(){
 
  // ---------- utilidades de almacenamiento ----------
  async function sGet(key){
    try{ const r = await window.storage.get(key, true); return r ? JSON.parse(r.value) : null; }
    catch(e){ return null; }
  }
  async function sSet(key, val){
    try{ return await window.storage.set(key, JSON.stringify(val), true); }
    catch(e){ console.error('storage set error', e); return null; }
  }
  async function sList(prefix){
    try{ const r = await window.storage.list(prefix, true); return r ? r.keys : []; }
    catch(e){ return []; }
  }
  async function sDelete(key){
    try{ await window.storage.delete(key, true); }catch(e){}
  }
 
  function slug(name){
    return name.trim().toLowerCase().replace(/[^a-z0-9áéíóúñ_\- ]/gi,'').replace(/\s+/g,'_').slice(0,60) || 'estudiante';
  }
  function fmtTime(ms){
    if(ms<0) ms=0;
    const s = Math.floor(ms/1000);
    const m = Math.floor(s/60);
    const ss = s%60;
    return String(m).padStart(2,'0')+':'+String(ss).padStart(2,'0');
  }
  function poissonPmf(k, lambda){
    if(lambda<=0) return k===0?1:0;
    let logP = -lambda + k*Math.log(lambda) - lnFactorial(k);
    return Math.exp(logP);
  }
  function lnFactorial(n){
    let r=0;
    for(let i=2;i<=n;i++) r+=Math.log(i);
    return r;
  }
 
  const app = document.getElementById('app');
  let timers = []; // interval ids activos, se limpian al cambiar de pantalla
  function clearTimers(){ timers.forEach(t=>clearInterval(t)); timers=[]; }
  function render(html){ clearTimers(); app.innerHTML = html; }
 
  // ---------- pantalla inicial ----------
  function screenRoleSelect(){
    render(`
      <div class="card">
        <h1>🔔 Experimento Poisson en vivo</h1>
        <p class="lead">Registro por notificación real en el celular, en lugar de datos digitados a mano.</p>
        <button class="btn btn-primary" id="btnProfesor">Soy el profesor</button>
        <button class="btn btn-secondary" id="btnEstudiante">Soy estudiante</button>
      </div>
    `);
    document.getElementById('btnProfesor').onclick = screenProfesorEntry;
    document.getElementById('btnEstudiante').onclick = screenEstudianteJoin;
  }
 
  // ==========================================================
  // FLUJO PROFESOR
  // ==========================================================
  async function screenProfesorEntry(){
    const meta = await sGet('session:meta');
    if(meta && meta.status === 'running'){
      screenProfesorRunning(meta);
    } else if(meta && meta.status === 'finished'){
      screenProfesorResults(meta);
    } else {
      screenProfesorSetup();
    }
  }
 
  function screenProfesorSetup(){
    render(`
      <div class="card">
        <h1>Panel del profesor</h1>
        <h2>Configura el experimento</h2>
        <label>λ esperado (eventos por minuto, para todo el curso)</label>
        <input type="number" id="lambda" value="6" min="0.5" step="0.5">
        <label>Duración del experimento (minutos)</label>
        <input type="number" id="duracion" value="5" min="1" step="1">
        <label>Tamaño de cada intervalo para el histograma (segundos)</label>
        <input type="number" id="bin" value="15" min="5" step="5">
        <button class="btn btn-primary" id="btnLobby">Continuar → sala de espera</button>
        <div id="err"></div>
      </div>
      <div class="card">
        <button class="link-btn" id="btnReset">Borrar datos de una sesión anterior</button>
      </div>
    `);
    document.getElementById('btnLobby').onclick = async ()=>{
      const lambda = parseFloat(document.getElementById('lambda').value);
      const duracion = parseFloat(document.getElementById('duracion').value);
      const bin = parseFloat(document.getElementById('bin').value);
      if(!lambda || !duracion || !bin || lambda<=0 || duracion<=0 || bin<=0){
        document.getElementById('err').innerHTML = '<div class="error">Revisa los valores ingresados.</div>';
        return;
      }
      await sSet('session:meta', {status:'waiting', lambda, duracionMin:duracion, binSec:bin});
      screenProfesorLobby();
    };
    document.getElementById('btnReset').onclick = async ()=>{
      if(!confirm('Esto borra estudiantes registrados, respuestas y la sesión actual. ¿Continuar?')) return;
      const studentKeys = await sList('student:');
      const respKeys = await sList('responses:');
      for(const k of studentKeys) await sDelete(k);
      for(const k of respKeys) await sDelete(k);
      await sDelete('session:meta');
      screenProfesorSetup();
    };
  }
 
  async function screenProfesorLobby(){
    async function refresh(){
      const keys = await sList('student:');
      const students = [];
      for(const k of keys){
        const v = await sGet(k);
        if(v) students.push(v.name);
      }
      const listHtml = students.length
        ? students.map(n=>`<li>${n}<span class="muted">registrado</span></li>`).join('')
        : `<li class="muted">Nadie se ha registrado todavía…</li>`;
      const el = document.getElementById('studentList');
      if(el){
        el.innerHTML = listHtml;
        document.getElementById('countBadge').textContent = students.length;
      }
      return students;
    }
 
    render(`
      <div class="card">
        <span class="pill pill-wait">ESPERANDO</span>
        <h1 style="margin-top:10px;">Sala de espera</h1>
        <p class="lead">Comparte con tus estudiantes que ingresen a esta misma herramienta y elijan "Soy estudiante". Solo se contará a quien realmente ingrese con su nombre.</p>
        <div class="stat" style="margin-bottom:14px;">
          <b id="countBadge">0</b>
          <span>estudiantes registrados</span>
        </div>
        <ul class="student-list" id="studentList"></ul>
        <button class="btn btn-primary" id="btnStart">Iniciar cronómetro</button>
        <button class="btn btn-secondary" id="btnBack">← Volver a configuración</button>
      </div>
    `);
 
    let currentStudents = await refresh();
    timers.push(setInterval(async ()=>{ currentStudents = await refresh(); }, 2000));
 
    document.getElementById('btnBack').onclick = screenProfesorSetup;
    document.getElementById('btnStart').onclick = async ()=>{
      if(currentStudents.length === 0){
        if(!confirm('Todavía no hay estudiantes registrados. ¿Iniciar de todas formas?')) return;
      }
      const meta = await sGet('session:meta');
      const events = generarEventosPoisson(currentStudents, meta.duracionMin, meta.lambda);
      const nuevaMeta = {
        ...meta,
        status:'running',
        startTime: Date.now(),
        durationMs: meta.duracionMin*60000,
        binMs: meta.binSec*1000,
        students: currentStudents,
        events
      };
      await sSet('session:meta', nuevaMeta);
      screenProfesorRunning(nuevaMeta);
    };
  }
 
  function generarEventosPoisson(students, duracionMin, lambdaPerMin){
    const durSec = duracionMin*60;
    const ratePerSec = lambdaPerMin/60;
    let t=0;
    const events=[];
    if(students.length===0) return events;
    while(true){
      const u = Math.random();
      const gap = -Math.log(1-u)/ratePerSec;
      t += gap;
      if(t > durSec) break;
      const student = students[Math.floor(Math.random()*students.length)];
      events.push({t: Math.round(t*1000), student});
    }
    return events.sort((a,b)=>a.t-b.t);
  }
 
  function screenProfesorRunning(meta){
    render(`
      <div class="card">
        <span class="pill pill-run">EN CURSO</span>
        <h1 style="margin-top:10px;">Cronómetro</h1>
        <div class="timer" id="timerDisplay">00:00</div>
        <div class="stat-grid">
          <div class="stat"><b>${meta.students.length}</b><span>estudiantes</span></div>
          <div class="stat"><b id="firedCount">0</b><span>notificaciones enviadas</span></div>
        </div>
        <button class="btn btn-danger" id="btnFinish">Finalizar ahora</button>
      </div>
    `);
 
    function tick(){
      const elapsed = Date.now() - meta.startTime;
      const remaining = meta.durationMs - elapsed;
      document.getElementById('timerDisplay').textContent = fmtTime(remaining);
      const fired = meta.events.filter(e => e.t <= elapsed).length;
      document.getElementById('firedCount').textContent = fired;
      if(remaining <= 0){
        finalizarSesion(meta);
      }
    }
    tick();
    timers.push(setInterval(tick, 1000));
 
    document.getElementById('btnFinish').onclick = ()=>{
      if(confirm('¿Finalizar el experimento ahora y calcular resultados?')) finalizarSesion(meta);
    };
  }
 
  async function finalizarSesion(meta){
    render(`<div class="card"><p class="muted">Calculando resultados…</p></div>`);
    const respKeys = await sList('responses:');
    const respuestas = [];
    for(const k of respKeys){
      const arr = await sGet(k);
      if(Array.isArray(arr)) respuestas.push(...arr);
    }
    const metaFinal = {...meta, status:'finished', respuestas};
    await sSet('session:meta', metaFinal);
    screenProfesorResults(metaFinal);
  }
 
  function screenProfesorResults(meta){
    const respuestas = meta.respuestas || [];
    const numBins = Math.max(1, Math.ceil(meta.durationMs / meta.binMs));
    const counts = new Array(numBins).fill(0);
    respuestas.forEach(r=>{
      let idx = Math.floor(r.t / meta.binMs);
      if(idx>=numBins) idx = numBins-1;
      if(idx<0) idx = 0;
      counts[idx]++;
    });
    const lambdaHat = respuestas.length / numBins;
    const lambdaPorMin = lambdaHat * (60/meta.binSec);
    const maxK = Math.max(4, ...counts, Math.ceil(lambdaHat*2)+2);
 
    const freqObs = new Array(maxK+1).fill(0);
    counts.forEach(c=>{ const k = Math.min(c, maxK); freqObs[k]++; });
 
    let rows = '';
    let bars = '';
    const maxBarVal = Math.max(...freqObs, 1);
    for(let k=0;k<=maxK;k++){
      const pmf = poissonPmf(k, lambdaHat);
      const esperado = pmf * numBins;
      rows += `<tr><td>${k}</td><td>${freqObs[k]}</td><td>${pmf.toFixed(4)}</td><td>${esperado.toFixed(2)}</td></tr>`;
      const obsPct = (freqObs[k]/maxBarVal*100).toFixed(0);
      const poiPct = (esperado/maxBarVal*100).toFixed(0);
      bars += `
        <div class="bar-row">
          <div>${k}</div>
          <div class="bar-track"><div class="bar-fill fill-obs" style="width:${obsPct}%"></div></div>
          <div class="bar-track"><div class="bar-fill fill-poi" style="width:${poiPct}%"></div></div>
        </div>`;
    }
 
    render(`
      <div class="card">
        <span class="pill pill-done">FINALIZADO</span>
        <h1 style="margin-top:10px;">Resultados</h1>
        <div class="stat-grid">
          <div class="stat"><b>${respuestas.length}</b><span>notificaciones registradas</span></div>
          <div class="stat"><b>${numBins}</b><span>intervalos de ${meta.binSec}s</span></div>
          <div class="stat"><b>${lambdaHat.toFixed(2)}</b><span>λ estimado por intervalo</span></div>
          <div class="stat"><b>${lambdaPorMin.toFixed(2)}</b><span>λ estimado por minuto</span></div>
        </div>
      </div>
 
      <div class="card">
        <h2 style="color:var(--text);">Histograma: observado vs. Poisson</h2>
        <div class="bars">${bars}</div>
        <div class="legend">
          <span><span class="dot" style="background:var(--accent-2)"></span>Observado (n° de intervalos)</span>
          <span><span class="dot" style="background:var(--accent)"></span>Esperado bajo Poisson(λ=${lambdaHat.toFixed(2)})</span>
        </div>
      </div>
 
      <div class="card">
        <h2 style="color:var(--text);">Tabla de proyección</h2>
        <table class="proj">
          <thead><tr><th>k</th><th>Obs.</th><th>P(X=k)</th><th>Esperado</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
 
      <div class="card">
        <button class="btn btn-secondary" id="btnNueva">Configurar nueva sesión</button>
      </div>
    `);
    document.getElementById('btnNueva').onclick = async ()=>{
      if(!confirm('Esto borra estudiantes y respuestas para empezar una sesión nueva. ¿Continuar?')) return;
      const studentKeys = await sList('student:');
      const respKeys = await sList('responses:');
      for(const k of studentKeys) await sDelete(k);
      for(const k of respKeys) await sDelete(k);
      await sDelete('session:meta');
      screenProfesorSetup();
    };
  }
 
  // ==========================================================
  // FLUJO ESTUDIANTE
  // ==========================================================
  function screenEstudianteJoin(){
    render(`
      <div class="card">
        <h1>Ingresar al experimento</h1>
        <p class="lead">Escribe tu nombre para registrarte. Solo se contará a quien ingrese aquí.</p>
        <label>Tu nombre</label>
        <input type="text" id="nombre" placeholder="Ej: Dayana Barriga">
        <button class="btn btn-primary" id="btnJoin">Registrarme</button>
        <div id="err"></div>
      </div>
    `);
    document.getElementById('btnJoin').onclick = async ()=>{
      const nombre = document.getElementById('nombre').value.trim();
      if(!nombre){
        document.getElementById('err').innerHTML = '<div class="error">Escribe tu nombre.</div>';
        return;
      }
      const key = 'student:'+slug(nombre);
      await sSet(key, {name: nombre, at: Date.now()});
      screenEstudianteLobby(nombre);
    };
  }
 
  function screenEstudianteLobby(nombre){
    render(`
      <div class="card">
        <span class="pill pill-wait">REGISTRADO</span>
        <h1 style="margin-top:10px;">Hola, ${nombre} 👋</h1>
        <p class="lead"><span class="waiting-dot"></span>Esperando que el profesor inicie el cronómetro…</p>
      </div>
    `);
    timers.push(setInterval(async ()=>{
      const meta = await sGet('session:meta');
      if(meta && meta.status === 'running'){
        screenEstudianteRunning(nombre, meta);
      } else if(meta && meta.status === 'finished'){
        screenEstudianteFinished(nombre, meta);
      }
    }, 1500));
  }
 
  async function screenEstudianteRunning(nombre, meta){
    const key = slug(nombre);
    const respKey = 'responses:'+key;
    let respondidos = await sGet(respKey) || [];
    let respondidosSet = new Set(respondidos.map(r=>r.t));
    let waitingForClick = false;
 
    function misEventos(){
      return meta.events.filter(e => e.student === nombre);
    }
 
    function pintarEspera(elapsedMs, remainingMs){
      render(`
        <div class="card">
          <span class="pill pill-run">EN CURSO</span>
          <h1 style="margin-top:10px;">${nombre}</h1>
          <div class="timer" id="tRest">${fmtTime(remainingMs)}</div>
          <p class="lead"><span class="waiting-dot"></span>Mantén el celular a la vista. Cuando llegue tu notificación, aparecerá un botón grande — presiónalo apenas lo veas.</p>
          <div class="stat-grid">
            <div class="stat"><b>${respondidos.length}</b><span>registradas por ti</span></div>
          </div>
        </div>
      `);
    }
 
    function pintarNotificacion(){
      render(`
        <div class="card notify-screen">
          <span class="pill pill-run">¡NOTIFICACIÓN!</span>
          <div class="notify-badge"><span>🔔</span></div>
          <p class="lead">Te llegó una notificación real. Presiona el botón ahora.</p>
          <button class="big-btn" id="btnPress">TOCAR AHORA</button>
        </div>
      `);
      document.getElementById('btnPress').onclick = async ()=>{
        const eventoActual = pendiente;
        document.getElementById('btnPress').disabled = true;
        respondidos.push({t: eventoActual.t, pressedAt: Date.now()});
        respondidosSet.add(eventoActual.t);
        await sSet(respKey, respondidos);
        waitingForClick = false;
        loopTick();
      };
    }
 
    let pendiente = null;
    async function loopTick(){
      const freshMeta = await sGet('session:meta');
      if(freshMeta && freshMeta.status === 'finished'){
        screenEstudianteFinished(nombre, freshMeta);
        return;
      }
      const elapsed = Date.now() - meta.startTime;
      const remaining = meta.durationMs - elapsed;
      if(remaining <= 0 && !waitingForClick){
        screenEstudianteFinished(nombre, freshMeta || meta);
        return;
      }
      if(waitingForClick) return;
      const candidato = misEventos().find(e => e.t <= elapsed && !respondidosSet.has(e.t));
      if(candidato){
        pendiente = candidato;
        waitingForClick = true;
        pintarNotificacion();
      } else {
        pintarEspera(elapsed, remaining);
      }
    }
 
    loopTick();
    timers.push(setInterval(loopTick, 1000));
  }
 
  function screenEstudianteFinished(nombre, meta){
    const key = slug(nombre);
    sGet('responses:'+key).then(arr=>{
      const n = (arr||[]).length;
      render(`
        <div class="card">
          <span class="pill pill-done">FINALIZADO</span>
          <h1 style="margin-top:10px;">Gracias, ${nombre}</h1>
          <p class="lead">El experimento terminó. Registraste ${n} notificación(es).</p>
          <p class="muted">Pídele al profesor que comparta los resultados (λ, histograma y tabla de proyección).</p>
        </div>
      `);
    });
  }
 
  // ---------- arranque ----------
  if(!window.storage){
    render(`<div class="card"><p class="error">Este entorno no tiene almacenamiento disponible.</p></div>`);
  } else {
    screenRoleSelect();
  }
})();