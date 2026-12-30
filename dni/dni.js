// @ts-check
// Lectura del código del DNI. Copiado de App Puerta (index.html): si se corrige allá, corregir acá.

function calcularEdad(fechaDDMMYYYY) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec((fechaDDMMYYYY || '').trim());
  if (!m) return null;
  const [_, dd, mm, yyyy] = m;
  const nacimiento = new Date(Number(yyyy), Number(mm) - 1, Number(dd));
  if (isNaN(nacimiento.getTime())) return null;
  const hoy = new Date();
  let edad = hoy.getFullYear() - nacimiento.getFullYear();
  const noCumplioAun = hoy.getMonth() < nacimiento.getMonth() ||
    (hoy.getMonth() === nacimiento.getMonth() && hoy.getDate() < nacimiento.getDate());
  if (noCumplioAun) edad--;
  return edad;
}

/* ---------- Lectura del código del DNI (3 formatos) ----------
   Los campos se reconocen por su FORMA (número de 7-9 dígitos, fecha, sexo M/F/X, nombre solo
   con letras), no por su posición fija. Si la lectura vino con basura (pasaba en ~11% de los
   escaneos: apellido con símbolos, número con letras) devuelve null y el visor sigue leyendo,
   en vez de mostrar datos rotos.
   - PDF417 tarjeta 2012+:  tramite@APELLIDO@NOMBRE@SEXO@DNI@EJEMPLAR@DD/MM/AAAA@EMISION[@CUIL]
   - PDF417 tarjeta 2009-12: @DNI@EJEMPLAR@..@APELLIDO@NOMBRE@NACIONALIDAD@DD/MM/AAAA@SEXO@... (14+ campos)
   - QR DNI electrónico:    tramite@APELLIDO@NOMBRES@DNI@EJEMPLAR@DD/MM/AA@DD/MM/AA@<firma JWT>
     (no trae sexo y el año viene con 2 dígitos). */
const RE_NOMBRE_DNI = /^[A-ZÁÉÍÓÚÜÑÀÈÌÒÙÂÊÎÔÛÄËÏÖÇ' .\-]{2,60}$/;
function esNombreValido(s) { return RE_NOMBRE_DNI.test((s || '').trim().toUpperCase()); }
function esNumeroDni(s) { return /^\d{6,9}$/.test((s || '').trim()); }
function esSexo(s) { return /^[MFX]$/.test((s || '').trim().toUpperCase()); }
function fechaValida(s) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec((s || '').trim());
  if (!m) return false;
  const d = Number(m[1]), mo = Number(m[2]), y = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const anioActual = new Date().getFullYear();
  return y >= 1900 && y <= anioActual;
}
// DD/MM/AA → DD/MM/AAAA. Nadie nace en el futuro: si 20AA es posterior a este año, es 19AA.
function expandirAnio(s) {
  const m = /^(\d{2})\/(\d{2})\/(\d{2})$/.exec((s || '').trim());
  if (!m) return (s || '').trim();
  const yy = Number(m[3]), actual = new Date().getFullYear();
  return m[1] + '/' + m[2] + '/' + (2000 + yy <= actual ? 2000 + yy : 1900 + yy);
}
function datosDni(formato, apellido, nombre, dni, fechaNacimiento, sexo, raw) {
  const r = {
    formato,
    apellido: (apellido || '').trim().toUpperCase(),
    nombre: (nombre || '').trim().toUpperCase(),
    dni: (dni || '').trim(),
    fechaNacimiento: (fechaNacimiento || '').trim(),
    sexo: (sexo || '').trim().toUpperCase(),
    raw
  };
  if (!esNombreValido(r.apellido) || !esNombreValido(r.nombre)) return null;
  if (!esNumeroDni(r.dni) || !fechaValida(r.fechaNacimiento)) return null;
  return r;
}
function parseDni(raw) {
  const t = (raw || '').trim();
  if (!t.includes('@')) return null;
  const p = t.split('@').map(s => s.trim());
  // QR del DNI electrónico: DNI en el 4° campo, ejemplar letra en el 5°, fechas con año corto
  if (p.length >= 7 && esNumeroDni(p[3]) && /^[A-Z]$/i.test(p[4]) && /^\d{2}\/\d{2}\/\d{2}$/.test(p[5])) {
    let nac = expandirAnio(p[5]);
    const emi = expandirAnio(p[6]);
    // con año de 2 dígitos, un nacimiento posterior a la emisión es del siglo anterior
    if (fechaValida(nac) && fechaValida(emi) && Number(nac.slice(6)) > Number(emi.slice(6))) nac = nac.slice(0, 6) + (Number(nac.slice(6)) - 100);
    const r = datosDni('qr', p[1], p[2], p[3], nac, '', t);
    if (r) return r;
  }
  // Tarjeta 2009-2012 (empieza con @ y tiene muchos campos)
  if (p.length >= 14 && esNumeroDni(p[1])) {
    const r = datosDni('pdf417_viejo', p[4], p[5], p[1], p[7], p[8], t);
    if (r) return r;
  }
  // Tarjeta 2012+ en su lugar normal
  if (p.length >= 8) {
    const r = datosDni('pdf417', p[1], p[2], p[4], p[6], p[3], t);
    if (r) return r;
  }
  // Rescate por forma: a veces un "@" se lee mal y los campos quedan corridos. Se busca la
  // secuencia SEXO @ DNI @ EJEMPLAR @ FECHA y se toma nombre y apellido de los 2 campos previos
  // (al apellido se le sacan números pegados del trámite).
  for (let i = 1; i + 3 < p.length; i++) {
    if (esSexo(p[i]) && esNumeroDni(p[i + 1]) && fechaValida(p[i + 3])) {
      const nombre = p[i - 1];
      const apellido = (i >= 2 ? p[i - 2] : '').replace(/^[^A-ZÁÉÍÓÚÜÑ]+/i, '');
      const r = datosDni('pdf417', apellido, nombre, p[i + 1], p[i + 3], p[i], t);
      if (r) return r;
    }
  }
  return null;
}

/** Clave de la persona en la base: apellido + nombre + nacimiento. A propósito NO usa el número
    de DNI, así la base reconoce a quien vuelve sin guardar su documento. */
function personaId(p) {
  const n = s => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z]+/g, '-').replace(/^-|-$/g, '');
  const [d, m, a] = p.fechaNacimiento.split('/');
  return `${n(p.apellido)}_${n(p.nombre)}_${a}${m}${d}`;
}
function mailValido(s) { return /^[^\s@,;]+@[^\s@,;]+\.[a-z]{2,}$/i.test((s || '').trim()) && s.trim().length <= 120; }
/** Una celda de CSV; el apóstrofo evita que Excel ejecute algo como fórmula. */
function celda(v) {
  let s = String(v == null ? '' : v);
  if (/^[=+\-@\t]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}
/** CSV para la herramienta de mails: un renglón por mail, el más nuevo gana. */
function armarCsv(clientes) {
  const porMail = new Map();
  [...clientes].sort((a, b) => (a.ms || 0) - (b.ms || 0)).forEach(c => { if (c.acepta === true && c.mail) porMail.set(c.mail.toLowerCase(), c); });
  const filas = [...porMail.values()].map(c => [c.mail, c.nombre, c.apellido, c.fechaNacimiento, c.origen, c.cargadoPor].map(celda).join(','));
  return '\ufeff' + ['Email,Nombre,Apellido,Nacimiento,Origen,Cargado por', ...filas].join('\r\n');
}
const PISO_LEGAL = 18; // por debajo de esto no hay excepción posible
const palabras = s => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().split(/[^A-Z]+/).filter(Boolean);
/** ¿Esta persona está en la lista de autorizados? Todas las palabras cargadas tienen que estar en el
    DNI ("Maria Perez" vale para MARIA LAURA PEREZ). Si se cargó la fecha, también tiene que coincidir. */
function buscarAutorizado(p, autorizados) {
  const dni = palabras(`${p.nombre || ''} ${p.apellido || ''}`);
  return autorizados.find(a => {
    const w = palabras(`${a.nombre} ${a.apellido}`);
    return w.length >= 2 && w.every(x => dni.includes(x)) && (!a.fechaNacimiento || a.fechaNacimiento === p.fechaNacimiento);
  }) || null;
}
/** Resultado único para seguridad, boletería y dueños: 'apto', 'autorizado' o 'no'. */
function evaluar(p, edadMinima, autorizados) {
  const edad = calcularEdad(p.fechaNacimiento), minima = Math.max(PISO_LEGAL, edadMinima);
  if (edad === null || edad < PISO_LEGAL) return { estado: 'no', edad, minima, autorizado: null };
  if (edad >= minima) return { estado: 'apto', edad, minima, autorizado: null };
  const autorizado = buscarAutorizado(p, autorizados);
  return { estado: autorizado ? 'autorizado' : 'no', edad, minima, autorizado };
}
export { PISO_LEGAL, evaluar, calcularEdad, parseDni, fechaValida, personaId, mailValido, armarCsv };
