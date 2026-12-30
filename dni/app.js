// Zebra DNI. Tres accesos: seguridad (solo escanea), boletería (escanea + mail) y dueños (todo).
import { PISO_LEGAL, evaluar, calcularEdad, parseDni, fechaValida, personaId, mailValido, armarCsv } from './dni.js';

const CUENTAS = { puerta: 'seguridad@zebraclub.app', boleteria: 'boleteria@zebraclub.app', base: 'base@zebraclub.app' };
const ROLES = { puerta: 'Seguridad', boleteria: 'Boletería', base: 'Dueños y encargados' };
const FIREBASE = {
  apiKey: 'AIzaSyDYjdQw1YS2fGOb5EmwNSk8X-mGOtlUduQ', authDomain: 'zebra-puerta.firebaseapp.com', projectId: 'zebra-puerta',
  storageBucket: 'zebra-puerta.firebasestorage.app', messagingSenderId: '953302953272', appId: '1:953302953272:web:ffea2258d872b34a6d25cd'
};
const $ = id => document.getElementById(id);
const app = $('app');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const on = (id, fn) => $(id).addEventListener('click', fn);
let modo = localStorage.getItem('zdni_modo');
if (!ROLES[modo]) modo = null;

/* ---------- Cámara y lector ---------- */
let stream = null, vuelta = 0, nativo;
const lienzo = document.createElement('canvas');
const ctx = lienzo.getContext('2d', { willReadFrequently: true });
ZXingWASM.prepareZXingModule({ overrides: { locateFile: p => new URL('vendor/' + p, location.href).href }, fireImmediately: true })
  ?.catch?.(() => {});

async function detectorNativo() {
  if (nativo !== undefined) return nativo;
  nativo = null;
  try {
    const f = 'BarcodeDetector' in window ? await BarcodeDetector.getSupportedFormats() : [];
    if (f.includes('pdf417')) nativo = new BarcodeDetector({ formats: ['pdf417', 'qr_code'].filter(x => f.includes(x)) });
  } catch (e) {}
  return nativo;
}
function apagarCamara() {
  vuelta++;
  if (stream) stream.getTracks().forEach(t => t.stop());
  stream = null;
}
async function leer(video, n) {
  const vw = video.videoWidth, vh = video.videoHeight, c = video.getBoundingClientRect();
  if (!vw || !c.width) return [];
  const s = Math.max(c.width / vw, c.height / vh), w = c.width / s, h = c.height / s, k = Math.min(1, 1600 / w);
  lienzo.width = Math.round(w * k); lienzo.height = Math.round(h * k);
  ctx.drawImage(video, (vw - w) / 2, (vh - h) / 2, w, h, 0, 0, lienzo.width, lienzo.height);
  const det = await detectorNativo();
  if (det) {
    try { const r = await det.detect(lienzo); if (r.length) return r.map(x => x.rawValue); } catch (e) {}
    if (n % 3) return [];   // el segundo lector ayuda cada 3 cuadros
  }
  try {
    const r = await ZXingWASM.readBarcodes(ctx.getImageData(0, 0, lienzo.width, lienzo.height), { formats: ['PDF417', 'QRCode'], tryHarder: true, maxNumberOfSymbols: 2 });
    return r.filter(x => x.isValid).map(x => x.text);
  } catch (e) { return []; }
}
const VISOR = `<div class="visor"><video id="video" playsinline muted></video></div>
  <button id="luz" class="luz" aria-pressed="false" hidden>Linterna</button><p id="camMsg" role="status">Abriendo la cámara…</p>`;
async function escanear(alLeer) {
  const mia = ++vuelta, video = $('video');
  try {
    if (!stream || !stream.active) {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
      if (mia !== vuelta) { s.getTracks().forEach(t => t.stop()); return; }
      stream = s;
    }
    video.srcObject = stream;
    await video.play().catch(() => {});
  } catch (e) {
    if (mia === vuelta) { $('camMsg').className = 'error'; $('camMsg').textContent = 'No se pudo abrir la cámara. Dale permiso en el navegador y volvé a entrar.'; }
    return;
  }
  const pista = stream.getVideoTracks()[0], caps = pista.getCapabilities ? pista.getCapabilities() : {};
  if (caps.focusMode && caps.focusMode.includes('continuous')) pista.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
  if (caps.torch) {
    const b = $('luz');
    const pintar = v => { b.setAttribute('aria-pressed', v); b.textContent = v ? 'Apagar linterna' : 'Linterna'; };
    b.hidden = false; pintar(!!pista.luz);
    b.onclick = () => { pista.luz = !pista.luz; pintar(pista.luz); pista.applyConstraints({ advanced: [{ torch: pista.luz }] }).catch(() => {}); };
  }
  $('camMsg').textContent = 'Apuntá al código de barras o al QR del DNI.';
  for (let n = 0; mia === vuelta; n++) {
    const textos = await leer(video, n);
    if (mia !== vuelta) return;
    const dni = textos.map(parseDni).find(Boolean);
    if (dni) { vuelta++; try { navigator.vibrate && navigator.vibrate(80); } catch (e) {} alLeer(dni); return; }
    await new Promise(r => setTimeout(r, 60));
  }
}
// Al bloquear el celular se suelta la cámara; al volver se abre de nuevo.
let reabrir = null;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (stream) apagarCamara(); } else if (reabrir && $('video')) reabrir();
});

/* ---------- Pantallas comunes ---------- */
function pantalla(html) { app.innerHTML = html; scrollTo(0, 0); }
function cambiarModo(m) { m ? localStorage.setItem('zdni_modo', m) : localStorage.removeItem('zdni_modo'); location.reload(); }
function elegirModo() {
  pantalla(`<h1>¿Quién usa este celular?</h1>
    <button class="rol" data-m="puerta"><b>Seguridad</b><small>Escanear el DNI y ver si puede comprar</small></button>
    <button class="rol" data-m="boleteria"><b>Boletería</b><small>Escanear el DNI y cargar el mail</small></button>
    <button class="rol" data-m="base"><b>Dueños y encargados</b><small>Escanear, autorizar, base de mails y edad mínima</small></button>`);
  app.querySelectorAll('[data-m]').forEach(b => b.addEventListener('click', () => cambiarModo(b.dataset.m)));
}
const CAMPO_NAC = `<label>Fecha de nacimiento<input id="nac" inputmode="numeric" autocomplete="off" maxlength="10" placeholder="DD/MM/AAAA"></label>`;
function activarNac() {
  $('nac').addEventListener('input', e => {
    if (e.inputType && e.inputType.startsWith('delete')) return;
    const d = e.target.value.replace(/\D/g, '').slice(0, 8);
    e.target.value = [d.slice(0, 2), d.slice(2, 4), d.slice(4)].filter(Boolean).join('/');
  });
}
function fechaExiste(s) {
  if (!fechaValida(s)) return false;
  const [d, m, a] = s.split('/').map(Number);
  return new Date(a, m - 1, d).getDate() === d && calcularEdad(s) >= 0;
}

/* ---------- Seguridad ---------- */
const TITULO = { apto: 'Puede comprar', autorizado: 'Puede comprar', no: 'No puede pasar' };
const motivo = r => r.estado === 'autorizado' ? `Es menor de ${r.minima}, pero tiene autorización.`
  : r.estado === 'apto' ? `Cumple la edad mínima de ${r.minima}.`
  : r.edad !== null && r.edad < PISO_LEGAL ? `Es menor de ${PISO_LEGAL}.` : `Es menor de ${r.minima} y no tiene autorización.`;
const pintarMinima = () => document.querySelectorAll('.minima').forEach(e => { e.textContent = edadMinima; });
function puerta() {
  pantalla(`<h1>Escaneá el DNI</h1>${VISOR}
    <div class="abajo"><p>Edad mínima: <b class="minima">${edadMinima}</b> años. Sin DNI no entra nadie.</p><button id="noLee">El DNI no lee</button></div>`);
  reabrir = () => escanear(resultadoPuerta); reabrir();
  on('noLee', () => {
    vuelta++; reabrir = null;
    pantalla(`<h1>Cargá la fecha</h1><p>Solo con el DNI en la mano. Copiá la fecha de nacimiento que figura en el documento.</p>
      ${CAMPO_NAC}<div id="nombres" class="fila" hidden><label>Nombre<input id="nom" autocomplete="off" maxlength="60"></label><label>Apellido<input id="ape" autocomplete="off" maxlength="60"></label></div>
      <p id="err" class="error" role="alert"></p>
      <div class="abajo"><button class="pri" id="ver">Ver si puede comprar</button><button class="link" id="volver">Volver a escanear</button></div>`);
    activarNac(); $('nac').focus();
    on('volver', puerta);
    on('ver', () => {
      const p = { fechaNacimiento: $('nac').value.trim(), nombre: $('nom').value.trim().toUpperCase(), apellido: $('ape').value.trim().toUpperCase() };
      if (!fechaExiste(p.fechaNacimiento)) { $('err').textContent = 'Esa fecha no es válida. Va como 05/03/2001.'; return; }
      const r = evaluar(p, edadMinima, autorizados);
      // sin nombre no se puede saber si está autorizado: se pide recién cuando hace falta
      if (r.estado === 'no' && r.edad >= PISO_LEGAL && $('nombres').hidden) {
        $('nombres').hidden = false; $('err').textContent = `Tiene ${r.edad}. Cargá nombre y apellido para ver si tiene autorización.`; $('nom').focus(); return;
      }
      resultadoPuerta(p);
    });
  });
}
function resultadoPuerta(p) {
  reabrir = null;
  const r = evaluar(p, edadMinima, autorizados), el = document.createElement('div');
  el.className = 'res ' + r.estado;
  el.setAttribute('role', 'alert');
  el.innerHTML = `<h1>${TITULO[r.estado]}</h1><div class="edad">${r.edad === null ? '?' : r.edad}</div><div class="anios">años</div>
    ${p.nombre ? `<b>${esc(p.nombre)} ${esc(p.apellido)}</b>` : ''}
    <p>${motivo(r)}${r.estado === 'no' ? '' : ' Mirá que la foto del DNI sea de la misma persona.'}</p><button class="pri" id="sig">Siguiente</button>`;
  document.body.append(el);
  on('sig', () => { el.remove(); puerta(); });
}

/* ---------- Conexión con la base ---------- */
let db, auth, usuario = null, edadMinima = PISO_LEGAL, autorizados = [];
function cargarScript(src) {
  return new Promise((ok, mal) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = mal; document.head.append(s); });
}
async function conectar() {
  for (const f of ['app', 'auth', 'firestore']) await cargarScript(`vendor/firebase-${f}-compat.js`);
  // Nombre propio: así no pisa la sesión de App Puerta en el mismo celular.
  const fb = firebase.initializeApp(FIREBASE, 'zebra-dni');
  auth = fb.auth(); db = fb.firestore();
  // Seguridad y boletería siguen andando sin señal. La base completa no se guarda en el celular.
  if (modo !== 'base') await db.enablePersistence({ synchronizeTabs: true }).catch(() => {});
  usuario = await new Promise(r => { const u = auth.onAuthStateChanged(x => { u(); r(x); }); });
}
/** Trae edad mínima y autorizados, y los mantiene al día: lo que cambia un dueño llega solo. */
const reglas = () => db.collection('dni_config').doc('general');
const fila = d => ({ ...d.data(), id: d.id });
let escuchando = null;
function escucharReglas() {
  return escuchando = escuchando || new Promise((listo, mal) => {
    let a = false, b = false;
    const ver = () => { if (a && b) listo(); };
    const error = e => { escuchando = null; mal(e); };
    reglas().onSnapshot({ includeMetadataChanges: true }, d => {
      if (!d.exists && d.metadata.fromCache) return; // todavía no se sabe la edad: no se inventa
      edadMinima = d.exists ? d.data().edadMinima : PISO_LEGAL; pintarMinima(); a = true; ver();
    }, error);
    db.collection('autorizados').onSnapshot(q => { autorizados = q.docs.map(fila); b = true; ver(); }, error);
  });
}
async function empezar() {
  pantalla('<p role="status">Trayendo la edad mínima…</p>');
  try {
    await Promise.race([escucharReglas(), new Promise((_, mal) => setTimeout(() => mal(new Error('lento')), 12000))]);
  } catch (e) {
    pantalla(`<h1>No se pudo empezar</h1><p>${e.code === 'permission-denied' ? 'Este usuario todavía no tiene permiso. Avisale a Manu.' : 'La primera vez hace falta señal para traer la edad mínima.'}</p><div class="abajo"><button class="pri" id="re">Reintentar</button></div>`);
    on('re', () => location.reload()); return;
  }
  modo === 'puerta' ? puerta() : modo === 'base' ? base() : escanearCliente('boleteria');
}
const quien = () => localStorage.getItem('zdni_quien') || '';
function ingresar(seguir) {
  pantalla(`<h1>${ROLES[modo]}</h1><p>Se pide una sola vez en este celular.</p>
    ${modo === 'puerta' ? '' : `<label>Tu nombre<input id="quien" autocomplete="name" maxlength="40" value="${esc(quien())}"></label>`}
    <label>Clave<input id="clave" type="password" autocomplete="current-password"></label>
    <p id="err" class="error" role="alert"></p><div class="abajo"><button class="pri" id="entrar">Entrar</button></div>`);
  on('entrar', async () => {
    const n = modo === 'puerta' ? quien() : $('quien').value.trim(), c = $('clave').value;
    if (!c || (!n && modo !== 'puerta')) { $('err').textContent = modo === 'puerta' ? 'Poné la clave.' : 'Completá tu nombre y la clave.'; return; }
    $('entrar').disabled = true; $('err').textContent = '';
    try {
      usuario = (await auth.signInWithEmailAndPassword(CUENTAS[modo], c)).user;
      if (n) localStorage.setItem('zdni_quien', n);
      seguir();
    } catch (e) {
      $('entrar').disabled = false;
      $('err').textContent = e.code === 'auth/network-request-failed' ? 'No hay señal. Probá de nuevo.' : e.code === 'auth/too-many-requests' ? 'Demasiados intentos. Esperá unos minutos.' : 'La clave no es correcta.';
    }
  });
}
const clientes = () => db.collection('clientes');
function guardarCliente(p, mail, origen) {
  const datos = {
    nombre: p.nombre.slice(0, 60), apellido: p.apellido.slice(0, 60), fechaNacimiento: p.fechaNacimiento || '', mail: mail.trim().toLowerCase(),
    acepta: true, origen, cargadoPor: quien().slice(0, 40), creadoEn: firebase.firestore.FieldValue.serverTimestamp()
  };
  const id = p.fechaNacimiento ? personaId(p) : 'mail_' + datos.mail.replace(/\//g, '-');
  return clientes().doc(id).set(datos);
}
// Sin señal Firestore no contesta nunca: se corta a los 8 segundos para no dejar el botón trabado.
const confirmar = p => Promise.race([p, new Promise((_, mal) => setTimeout(() => mal(new Error('lento')), 8000))]);
const errorBase = e => e && e.code === 'permission-denied' ? 'Este usuario no tiene permiso en la base. Avisale a Manu.' : 'No se confirmó el cambio. Revisá la señal y probá de nuevo.';
const tapar = m => m.replace(/^(.{2}).*(@.*)$/, '$1•••$2');
const ACEPTA = `<label class="check"><input type="checkbox" id="acepta"><span>Acepta recibir novedades de Zebra Club por mail</span></label>`;

/* ---------- Boletería (y carga con DNI desde la base) ---------- */
let aviso = '';
function escanearCliente(origen, volver) {
  pantalla(`<h1>Escaneá el DNI</h1>${VISOR}<p class="aviso" id="aviso" role="status">${esc(aviso)}</p>
    <div class="abajo"><p>Edad mínima: <b class="minima">${edadMinima}</b> años.</p><button id="noLee">El DNI no lee</button>${volver ? '<button class="link" id="atras">Volver al inicio</button>' : ''}</div>`);
  aviso = '';
  reabrir = () => escanear(d => ficha(d, origen, volver)); reabrir();
  if (volver) on('atras', () => { reabrir = null; apagarCamara(); volver(); });
  on('noLee', () => {
    vuelta++; reabrir = null;
    pantalla(`<h1>Copiá los datos del DNI</h1><label>Nombre<input id="nom" autocomplete="off" maxlength="60"></label><label>Apellido<input id="ape" autocomplete="off" maxlength="60"></label>${CAMPO_NAC}
      <p id="err" class="error" role="alert"></p><div class="abajo"><button class="pri" id="ver">Seguir</button><button class="link" id="volver">Volver a escanear</button></div>`);
    activarNac(); on('volver', () => escanearCliente(origen, volver));
    on('ver', () => {
      const p = { nombre: $('nom').value.trim().toUpperCase(), apellido: $('ape').value.trim().toUpperCase(), fechaNacimiento: $('nac').value.trim() };
      if (!p.nombre || !p.apellido || !fechaExiste(p.fechaNacimiento)) { $('err').textContent = 'Completá nombre, apellido y una fecha válida (05/03/2001).'; return; }
      ficha(p, origen, volver);
    });
  });
}
async function ficha(p, origen, volver) {
  reabrir = null;
  const r = evaluar(p, edadMinima, autorizados);
  const siguiente = () => escanearCliente(origen, volver);
  const cabeza = `<div class="ficha ${r.estado}"><div class="n">${r.edad === null ? '?' : r.edad}</div><div><strong>${TITULO[r.estado]}</strong><b>${esc(p.nombre)} ${esc(p.apellido)}</b><small>${motivo(r)}</small></div></div>`;
  if (r.estado === 'no') {
    // solo los dueños autorizan, y nunca a un menor de 18
    const puede = modo === 'base' && r.edad !== null && r.edad >= PISO_LEGAL;
    pantalla(`${cabeza}<p id="err" class="error" role="alert"></p><div class="abajo"><button class="pri" id="sig">Siguiente</button>${puede ? '<button id="aut">Autorizar a comprar igual</button>' : ''}</div>`);
    on('sig', siguiente);
    if (puede) on('aut', async () => {
      $('aut').disabled = true;
      try { await autorizar(p); ficha(p, origen, volver); } catch (e) { $('aut').disabled = false; $('err').textContent = errorBase(e); }
    });
    return;
  }
  const formulario = previo => {
    pantalla(`${cabeza}<label>Mail<input id="mail" type="email" inputmode="email" autocapitalize="off" autocorrect="off" autocomplete="off" maxlength="120" placeholder="nombre@gmail.com"></label>
      <div class="fila"><button data-d="gmail.com">@gmail.com</button><button data-d="hotmail.com">@hotmail.com</button></div>${ACEPTA}
      <p id="err" class="error" role="alert"></p>
      <div class="abajo"><button class="pri" id="ok">Guardar</button><button class="link" id="sin">${previo ? 'Dejar el que estaba' : 'No quiere dejarlo'}</button></div>`);
    app.querySelectorAll('[data-d]').forEach(b => b.addEventListener('click', () => { const m = $('mail'); m.value = m.value.split('@')[0].trim() + '@' + b.dataset.d; }));
    on('sin', siguiente);
    on('ok', () => {
      const m = $('mail').value.trim();
      if (!mailValido(m)) { $('err').textContent = 'Revisá el mail, le falta algo.'; return; }
      if (!$('acepta').checked) { $('err').textContent = 'Preguntale si acepta recibir mails y tildalo.'; return; }
      // Sin señal queda en el celular y sube solo, por eso no se espera la respuesta.
      guardarCliente(p, m, origen).catch(e => { aviso = `${p.nombre}: ${errorBase(e)}`; if ($('aviso')) $('aviso').textContent = aviso; });
      siguiente();
    });
  };
  pantalla(`${cabeza}<p role="status">Buscando en la base…</p>`);
  let previo = null;
  try {
    const d = await Promise.race([clientes().doc(personaId(p)).get(), new Promise((_, mal) => setTimeout(() => mal(new Error('lento')), 2500))]);
    previo = d.exists ? d.data() : null;
  } catch (e) { /* sin señal: se pide el mail igual */ }
  if (!previo) { formulario(null); return; }
  pantalla(`${cabeza}<p>Ya está en la base con <b>${esc(tapar(previo.mail))}</b>. No hace falta pedirle nada.</p>
    <div class="abajo"><button class="pri" id="sig">Siguiente</button><button class="link" id="otro">Cambió de mail</button></div>`);
  on('sig', siguiente); on('otro', () => formulario(previo));
}

/* ---------- Base de clientes ---------- */
let lista = [];
async function base() {
  pantalla('<p role="status">Cargando la base…</p>');
  try {
    lista = (await clientes().get()).docs.map(d => { const x = d.data(); return { ...x, id: d.id, ms: x.creadoEn ? x.creadoEn.toMillis() : 0 }; }).sort((a, b) => b.ms - a.ms);
  } catch (e) {
    pantalla(`<h1>No se pudo abrir la base</h1><p>${e.code === 'permission-denied' ? 'Este usuario no tiene permiso todavía.' : 'Revisá la señal y probá de nuevo.'}</p><div class="abajo"><button class="pri" id="re">Reintentar</button></div>`);
    on('re', base); return;
  }
  pantalla(`<div><div class="total">${lista.length}</div><p>clientes con mail en la base</p></div>
    <div class="fila"><button id="edad">Edad mínima: <span class="minima">${edadMinima}</span></button><button id="autz">Autorizados</button></div>
    <div class="fila"><button id="nuevo">Cargar a mano</button><button id="bajar" ${lista.length ? '' : 'disabled'}>Descargar mails</button></div>
    <label>Buscar<input id="q" type="search" autocomplete="off" placeholder="Nombre o mail"></label><div id="lista"></div>
    <div class="abajo"><button class="pri" id="conDni">Escanear DNI</button></div>`);
  on('nuevo', () => nuevoCliente('')); on('conDni', () => escanearCliente('base', base)); on('bajar', descargar); on('edad', cambiarEdad); on('autz', () => verAutorizados(''));
  $('q').addEventListener('input', pintarLista); pintarLista();
}
function pintarLista() {
  const n = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(), q = n($('q').value.trim());
  const r = lista.filter(c => n(`${c.nombre} ${c.apellido} ${c.mail}`).includes(q));
  $('lista').innerHTML = r.slice(0, 50).map(c => `<div class="item"><div><b>${esc(c.nombre)} ${esc(c.apellido)}</b><small>${esc(c.mail)}, lo cargó ${esc(c.cargadoPor)}</small></div><button data-b="${esc(c.id)}">Borrar</button></div>`).join('')
    + (r.length > 50 ? `<p>Hay ${r.length - 50} más. Buscá por nombre o mail.</p>` : '') || `<p>${lista.length ? 'Nadie coincide con esa búsqueda.' : 'Todavía no hay clientes cargados.'}</p>`;
  $('lista').querySelectorAll('[data-b]').forEach(b => b.addEventListener('click', () => borrar(lista.find(c => c.id === b.dataset.b))));
}
function borrar(c) {
  pantalla(`<h1>¿Borrar a ${esc(c.nombre)}?</h1><p>${esc(c.mail)} sale de la base y no se puede recuperar.</p><p id="err" class="error" role="alert"></p>
    <div class="abajo"><button class="pri" id="no">No, dejarlo</button><button id="si">Borrar para siempre</button></div>`);
  on('no', base);
  on('si', async () => { $('si').disabled = true; try { await confirmar(clientes().doc(c.id).delete()); base(); } catch (e) { $('si').disabled = false; $('err').textContent = 'No se pudo borrar. Probá de nuevo.'; } });
}
function nuevoCliente(msg) {
  pantalla(`<h1>Cargar cliente</h1><p class="aviso" role="status">${esc(msg)}</p><div class="fila"><label>Nombre<input id="nom" autocomplete="off" maxlength="60"></label><label>Apellido<input id="ape" autocomplete="off" maxlength="60"></label></div>
    <label>Mail<input id="mail" type="email" inputmode="email" autocapitalize="off" autocomplete="off" maxlength="120"></label>${CAMPO_NAC.replace('nacimiento', 'nacimiento (opcional)')}${ACEPTA}
    <p id="err" class="error" role="alert"></p><div class="abajo"><button class="pri" id="ok">Guardar y cargar otro</button><button class="link" id="volver">Volver al inicio</button></div>`);
  activarNac(); on('volver', base);
  on('ok', async () => {
    const p = { nombre: $('nom').value.trim().toUpperCase(), apellido: $('ape').value.trim().toUpperCase(), fechaNacimiento: $('nac').value.trim() }, m = $('mail').value.trim();
    const err = !p.nombre || !p.apellido ? 'Completá nombre y apellido.' : !mailValido(m) ? 'Revisá el mail, le falta algo.'
      : p.fechaNacimiento && !fechaExiste(p.fechaNacimiento) ? 'La fecha no es válida. Va como 05/03/2001.'
      : p.fechaNacimiento && calcularEdad(p.fechaNacimiento) < PISO_LEGAL ? 'Es menor de ' + PISO_LEGAL + ', no se puede cargar.'
      : !$('acepta').checked ? 'Tildá que acepta recibir mails.' : '';
    if (err) { $('err').textContent = err; return; }
    $('ok').disabled = true;
    try { await confirmar(guardarCliente(p, m, 'base')); nuevoCliente(p.nombre + ' quedó en la base.'); } catch (e) { $('ok').disabled = false; $('err').textContent = errorBase(e); }
  });
}
/* ---------- Edad mínima y autorizados (solo dueños y encargados) ---------- */
function cambiarEdad() {
  pantalla(`<h1>Edad mínima</h1><p>Vale para todos los celulares y cambia en el momento. No puede ser menos de ${PISO_LEGAL}.</p>
    <label>Años<input id="anios" inputmode="numeric" maxlength="2" autocomplete="off" value="${edadMinima}"></label><p id="err" class="error" role="alert"></p>
    <div class="abajo"><button class="pri" id="ok">Guardar</button><button class="link" id="volver">Volver al inicio</button></div>`);
  on('volver', base);
  on('ok', async () => {
    const n = Number($('anios').value);
    if (!Number.isInteger(n) || n < PISO_LEGAL || n > 99) { $('err').textContent = `Poné un número de ${PISO_LEGAL} en adelante.`; return; }
    $('ok').disabled = true;
    try { await confirmar(reglas().set({ edadMinima: n, cambiadoPor: quien().slice(0, 40), cambiadoEn: firebase.firestore.FieldValue.serverTimestamp() })); edadMinima = n; base(); }
    catch (e) { $('ok').disabled = false; $('err').textContent = errorBase(e); }
  });
}
async function autorizar(p) {
  const id = p.fechaNacimiento ? personaId(p) : personaId({ ...p, fechaNacimiento: '//' });
  const datos = { nombre: p.nombre.slice(0, 60), apellido: p.apellido.slice(0, 60), fechaNacimiento: p.fechaNacimiento || '', cargadoPor: quien().slice(0, 40), creadoEn: firebase.firestore.FieldValue.serverTimestamp() };
  await confirmar(db.collection('autorizados').doc(id).set(datos));
  autorizados = [...autorizados.filter(a => a.id !== id), { ...datos, id }];
}
function verAutorizados(msg) {
  const orden = [...autorizados].sort((a, b) => a.apellido.localeCompare(b.apellido));
  pantalla(`<h1>Autorizados</h1><p>No llegan a la edad mínima, pero pueden comprar. A un menor de ${PISO_LEGAL} la app no lo deja pasar aunque esté acá.</p>
    <div class="fila"><label>Nombre<input id="nom" autocomplete="off" maxlength="60"></label><label>Apellido<input id="ape" autocomplete="off" maxlength="60"></label></div>
    ${CAMPO_NAC.replace('nacimiento', 'nacimiento (opcional, evita confundir tocayos)')}<p class="aviso" role="status">${esc(msg)}</p><p id="err" class="error" role="alert"></p>
    <button id="ok">Autorizar</button>
    <div id="lista">${orden.map(a => `<div class="item"><div><b>${esc(a.nombre)} ${esc(a.apellido)}</b><small>${a.fechaNacimiento ? calcularEdad(a.fechaNacimiento) + ' años, ' : ''}lo cargó ${esc(a.cargadoPor)}</small></div><button data-q="${esc(a.id)}">Quitar</button></div>`).join('') || '<p>Todavía no hay autorizados.</p>'}</div>
    <div class="abajo"><button class="pri" id="volver">Volver al inicio</button></div>`);
  activarNac(); on('volver', base);
  on('ok', async () => {
    const p = { nombre: $('nom').value.trim().toUpperCase(), apellido: $('ape').value.trim().toUpperCase(), fechaNacimiento: $('nac').value.trim() };
    const err = !p.nombre || !p.apellido ? 'Completá nombre y apellido.' : p.fechaNacimiento && !fechaExiste(p.fechaNacimiento) ? 'La fecha no es válida. Va como 05/03/2001.'
      : p.fechaNacimiento && calcularEdad(p.fechaNacimiento) < PISO_LEGAL ? `Es menor de ${PISO_LEGAL}, no se puede autorizar.` : '';
    if (err) { $('err').textContent = err; return; }
    $('ok').disabled = true;
    try { await autorizar(p); verAutorizados(p.nombre + ' ya puede comprar.'); } catch (e) { $('ok').disabled = false; $('err').textContent = errorBase(e); }
  });
  $('lista').querySelectorAll('[data-q]').forEach(b => b.addEventListener('click', async () => {
    if (b.textContent === 'Quitar') { b.textContent = '¿Seguro?'; return; }
    b.disabled = true;
    try { await confirmar(db.collection('autorizados').doc(b.dataset.q).delete()); autorizados = autorizados.filter(a => a.id !== b.dataset.q); verAutorizados('Quitado.'); }
    catch (e) { b.disabled = false; $('err').textContent = errorBase(e); }
  }));
}
function descargar() {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([armarCsv(lista)], { type: 'text/csv;charset=utf-8' }));
  a.download = 'clientes-zebra.csv'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/* ---------- Arranque ---------- */
async function arrancar() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (!modo) return elegirModo();
  $('modo').textContent = ROLES[modo]; $('cambiar').hidden = false; on('cambiar', () => cambiarModo(null));
  pantalla('<p role="status">Conectando…</p>');
  try { await conectar(); } catch (e) { pantalla('<h1>No se pudo conectar</h1><p>Revisá la señal y volvé a abrir la app.</p>'); return; }
  // la cuenta de dueños también sirve para los otros dos accesos, pero no al revés
  const sirve = usuario && (usuario.email === CUENTAS.base || usuario.email === CUENTAS[modo]);
  sirve && (modo === 'puerta' || quien()) ? empezar() : ingresar(empezar);
}
arrancar();
