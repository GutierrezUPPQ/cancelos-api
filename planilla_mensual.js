/* CancelOS · Llena la hoja de un mes en la planilla anual "Suspensiones <año> Especialidad" (el Excel del usuario).
   Conserva el archivo tal cual: solo reescribe las celdas de los días (Programadas/Suspendidas por especialidad),
   las columnas TOTAL, la fila TOTAL y las notas pedidas. El resto de las partes del .xlsx se copia byte a byte.
   - La hoja del mes se busca por nombre (sin importar tildes, mayúsculas ni espacios: "Enero ", "OCTUBRE").
   - Las filas de los días y la fila TOTAL se buscan por contenido (columna "DIA"), y las columnas por su rótulo.
   - TOTAL Programadas/Suspendidas de cada día y la fila TOTAL quedan como fórmulas, con su valor ya calculado.
   - Se quita calcChain.xml y se pide recalcular al abrir (fullCalcOnLoad), como hace Excel al cambiar fórmulas.
   Funciona en el navegador y en Node (pruebas). */
(function (root) {
  'use strict';
  const X = root.UGCQ_XLSX || (typeof require !== 'undefined' ? require('./ugcq_xlsx.js') : null);

  // ═══════════════════════════════════════════════
  // ZIP: lectura cruda (para copiar sin tocar) y escritura
  // ═══════════════════════════════════════════════
  const u16 = (b, o) => b[o] | (b[o + 1] << 8);
  const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

  function leerZip(b) {
    let fin = -1;
    for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 65535); i--) if (u32(b, i) === 0x06054b50) { fin = i; break; }
    if (fin < 0) throw new Error('El archivo no es un Excel (.xlsx) válido.');
    const n = u16(b, fin + 10);
    let p = u32(b, fin + 16);
    const dec = new TextDecoder();
    const entradas = [];
    for (let k = 0; k < n; k++) {
      if (u32(b, p) !== 0x02014b50) throw new Error('Excel dañado: no pude leer su índice interno.');
      const lenNom = u16(b, p + 28), lenExtra = u16(b, p + 30), lenCom = u16(b, p + 32);
      const local = u32(b, p + 42);
      if (u32(b, local) !== 0x04034b50) throw new Error('Excel dañado: no pude leer una de sus partes.');
      const ini = local + 30 + u16(b, local + 26) + u16(b, local + 28);
      const tamComp = u32(b, p + 20);
      entradas.push({
        nombre: dec.decode(b.subarray(p + 46, p + 46 + lenNom)), flags: u16(b, p + 8), metodo: u16(b, p + 10),
        hora: u16(b, p + 12), fecha: u16(b, p + 14), crc: u32(b, p + 16), tam: u32(b, p + 24), datos: b.subarray(ini, ini + tamComp),
      });
      p += 46 + lenNom + lenExtra + lenCom;
    }
    return entradas;
  }
  async function contenido(e) {
    if (e.metodo === 0) return e.datos;
    if (e.metodo !== 8) throw new Error('Excel con compresión no soportada (método ' + e.metodo + ').');
    if (typeof DecompressionStream === 'undefined') throw new Error('Este navegador no puede abrir Excel: actualiza Chrome o Edge.');
    const flujo = new Blob([e.datos]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(flujo).arrayBuffer());
  }
  // entradas: [{nombre, metodo, crc, tam, datos, flags, hora, fecha}] (datos comprimidos si metodo = 8)
  function escribirZip(entradas) {
    const enc = new TextEncoder();
    const partes = [], centrales = [];
    let off = 0;
    for (const e of entradas) {
      const nom = enc.encode(e.nombre);
      const flags = ((e.flags || 0) & ~0x0008) | (/[^\x20-\x7e]/.test(e.nombre) ? 0x0800 : 0);
      const h = new Uint8Array(30 + nom.length), v = new DataView(h.buffer);
      v.setUint32(0, 0x04034b50, true); v.setUint16(4, 20, true); v.setUint16(6, flags, true); v.setUint16(8, e.metodo, true);
      v.setUint16(10, e.hora || 0, true); v.setUint16(12, e.fecha || 0x5C21, true); v.setUint32(14, e.crc, true);
      v.setUint32(18, e.datos.length, true); v.setUint32(22, e.tam, true); v.setUint16(26, nom.length, true); v.setUint16(28, 0, true);
      h.set(nom, 30);
      const c = new Uint8Array(46 + nom.length), w = new DataView(c.buffer);
      w.setUint32(0, 0x02014b50, true); w.setUint16(4, 20, true); w.setUint16(6, 20, true); w.setUint16(8, flags, true);
      w.setUint16(10, e.metodo, true); w.setUint16(12, e.hora || 0, true); w.setUint16(14, e.fecha || 0x5C21, true); w.setUint32(16, e.crc, true);
      w.setUint32(20, e.datos.length, true); w.setUint32(24, e.tam, true); w.setUint16(28, nom.length, true); w.setUint32(42, off, true);
      c.set(nom, 46);
      partes.push(h, e.datos);
      centrales.push(c);
      off += h.length + e.datos.length;
    }
    const tamCentral = centrales.reduce((s, c) => s + c.length, 0);
    const fin = new Uint8Array(22), f = new DataView(fin.buffer);
    f.setUint32(0, 0x06054b50, true); f.setUint16(8, entradas.length, true); f.setUint16(10, entradas.length, true);
    f.setUint32(12, tamCentral, true); f.setUint32(16, off, true);
    const total = new Uint8Array(off + tamCentral + 22);
    let p = 0;
    for (const x of partes.concat(centrales, [fin])) { total.set(x, p); p += x.length; }
    return total;
  }

  // ═══════════════════════════════════════════════
  // XML y referencias de celdas
  // ═══════════════════════════════════════════════
  const norm = (s) => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  const desXml = (s) => String(s).replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e.toLowerCase()];
  });
  function atributo(etiqueta, nombre) {
    const m = etiqueta.match(new RegExp('\\s' + nombre.replace(':', '\\:') + '\\s*=\\s*("([^"]*)"|\'([^\']*)\')'));
    return m ? desXml(m[2] != null ? m[2] : m[3]) : null;
  }
  const textoDe = (xml) => [...String(xml).replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)]
    .map(m => desXml(m[1]).replace(/_x([0-9A-Fa-f]{4})_/g, (q, h) => String.fromCharCode(parseInt(h, 16)))).join('');
  function numCol(letras) { let n = 0; for (const ch of letras) n = n * 26 + (ch.charCodeAt(0) - 64); return n; }   // A = 1
  function letraCol(n) { let s = ''; for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; }
  const partirRef = (ref) => { const m = /^([A-Z]{1,3})(\d+)$/.exec(ref); return m ? { col: numCol(m[1]), fila: Number(m[2]) } : null; };

  // Traslada las referencias relativas de una fórmula (para convertir una fórmula compartida en fórmulas propias)
  function desplazarFormula(f, dFila, dCol) {
    return String(f).split(/("(?:[^"]|"")*"|'(?:[^']|'')*')/).map((parte, i) => i % 2 ? parte :
      parte.replace(/(^|[^A-Za-z0-9_.$])(\$?)([A-Z]{1,3})(\$?)(\d+)(?![A-Za-z0-9_(])/g, (m, pre, dc, col, dr, fila) =>
        pre + dc + (dc ? col : letraCol(numCol(col) + dCol)) + dr + (dr ? fila : String(Number(fila) + dFila)))).join('');
  }

  // Filas y celdas de <sheetData>: lo que no se toca queda con su XML original
  function leerFilas(xml) {
    const filas = [];
    for (const m of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const abre = '<row' + m[1].replace(/\/$/, '') + '>';
      const r = Number(atributo(abre, 'r'));
      if (!r) throw new Error('La hoja tiene filas sin número: no puedo modificarla sin riesgo.');
      const celdas = [];
      for (const c of (m[2] || '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const abreC = '<c' + c[1].replace(/\/$/, '') + '>';
        const ref = atributo(abreC, 'r');
        const pos = ref && partirRef(ref);
        if (!pos) throw new Error('La hoja tiene celdas sin referencia: no puedo modificarla sin riesgo.');
        celdas.push({ ref, col: pos.col, fila: r, abre: abreC, interior: c[2] || '', xml: c[0] });
      }
      filas.push({ r, abre, celdas, xml: m[0], cambiada: false });
    }
    return filas;
  }
  function valorCelda(c, compartidas) {
    const t = atributo(c.abre, 't') || 'n';
    const vm = c.interior.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/);
    const v = vm ? vm[1] : null;
    if (t === 's') return v != null ? (compartidas[Number(v)] != null ? compartidas[Number(v)] : '') : null;
    if (t === 'inlineStr') { const is = c.interior.match(/<is(?:\s[^>]*)?>([\s\S]*?)<\/is>/); return is ? textoDe(is[1]) : null; }
    if (t === 'str' || t === 'e') return v != null ? desXml(v) : null;
    if (t === 'b') return v != null ? v.trim() === '1' : null;
    if (v != null && v.trim() !== '') { const n = Number(v); return isFinite(n) ? n : desXml(v); }
    return null;
  }

  // ═══════════════════════════════════════════════
  // PLANILLA ANUAL
  // ═══════════════════════════════════════════════
  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  // Columnas de la planilla, en el orden de los 14 valores de cada día (Programadas y Suspendidas de cada una)
  const COLUMNAS = [
    ['ADU', ['cir adulto', 'cirugia adulto', 'adulto', 'cirugia adultos', 'cir adultos']],
    ['INF', ['cir infantil', 'cirugia infantil', 'infantil']],
    ['URO', ['urologia']], ['OFT', ['oftalmologia']], ['GIN', ['ginecologia']], ['TRA', ['traumatologia']], ['DEN', ['dental']],
  ];
  const mesDeHoja = (nombre) => { const t = norm(nombre).split(' '); const i = MESES.findIndex(m => t.includes(m) || t.includes(m.slice(0, 3)) && t.length === 1); return i >= 0 ? i + 1 : null; };

  async function abrirLibro(bytes) {
    const entradas = leerZip(bytes);
    const porNombre = new Map(entradas.map(e => [e.nombre.replace(/^\/+/, '').toLowerCase(), e]));
    const texto = async (ruta) => { const e = porNombre.get(String(ruta).replace(/^\/+/, '').toLowerCase()); return e ? new TextDecoder().decode(await contenido(e)) : null; };
    const libro = await texto('xl/workbook.xml');
    if (!libro) throw new Error('El archivo no es un libro de Excel (.xlsx).');
    if (/<\w+:sheets\b/.test(libro)) throw new Error('Este Excel usa un formato interno que no puedo modificar sin riesgo (Strict OOXML). Guárdalo como "Libro de Excel (.xlsx)" y vuelve a cargarlo.');
    const relsXml = (await texto('xl/_rels/workbook.xml.rels')) || '';
    const rels = [...relsXml.matchAll(/<Relationship\b[^>]*>/g)].map(m => ({ id: atributo(m[0], 'Id'), tipo: atributo(m[0], 'Type') || '', destino: atributo(m[0], 'Target') || '', xml: m[0] }));
    const ruta = (t) => t.startsWith('/') ? t.slice(1) : 'xl/' + t.replace(/^\.\//, '');
    const hojas = [...libro.matchAll(/<sheet\b[^>]*>/g)].map((m, i) => {
      const id = atributo(m[0], 'r:id');
      const rel = rels.find(r => r.id === id);
      return { i, nombre: atributo(m[0], 'name') || '', oculta: /hidden/i.test(atributo(m[0], 'state') || ''), ruta: rel ? ruta(rel.destino) : null, mes: mesDeHoja(atributo(m[0], 'name')) };
    });
    return { entradas, porNombre, texto, libro, relsXml, rels, ruta, hojas };
  }

  // Hojas del libro y a qué mes corresponde cada una (para mostrar en la página antes de llenar)
  async function hojasDelLibro(bytes) {
    const L = await abrirLibro(bytes);
    return L.hojas.map(h => ({ nombre: h.nombre, mes: h.mes, oculta: h.oculta }));
  }

  /* op = { mes: 1..12, valores: { dia: [14 números: Programadas/Suspendidas de Adulto, Infantil, Urología, Oftalmología,
            Ginecología, Traumatología y Dental] }, hastaDia (opcional: no se escriben los días posteriores),
            notas: [[ref, valor, {negrita, grande}]], activar (default true: el libro abre en esa hoja) }
     → { bytes, hoja, filas: {dias: {primera, ultima}, total}, avisos } */
  async function completarHojaMes(bytes, op) {
    op = op || {};
    const avisos = [];
    const mes = Number(op.mes);
    if (!(mes >= 1 && mes <= 12)) throw new Error('Mes inválido.');
    const L = await abrirLibro(bytes);
    const candidatas = L.hojas.filter(h => h.mes === mes && h.ruta);
    const hoja = candidatas.find(h => norm(h.nombre) === MESES[mes - 1]) || candidatas[0];
    if (!hoja) {
      throw new Error(`No encontré la hoja de ${MESES[mes - 1][0].toUpperCase() + MESES[mes - 1].slice(1)} en la planilla (hojas: ${L.hojas.map(h => h.nombre.trim()).join(', ')}).`);
    }
    const xml = await L.texto(hoja.ruta);
    if (xml == null) throw new Error(`La hoja "${hoja.nombre.trim()}" está dañada o vacía.`);
    if (/<\w+:sheetData\b/.test(xml)) throw new Error('Este Excel usa un formato interno que no puedo modificar sin riesgo. Guárdalo como "Libro de Excel (.xlsx)" y vuelve a cargarlo.');
    const relSS = L.rels.find(r => /sharedStrings$/i.test(r.tipo));
    const ssXml = (await L.texto(relSS ? L.ruta(relSS.destino) : 'xl/sharedStrings.xml')) || '';
    const compartidas = [...ssXml.matchAll(/<si(?:\s[^>]*)?(?:\/>|>([\s\S]*?)<\/si>)/g)].map(m => (m[1] ? textoDe(m[1]) : ''));

    const iIni = xml.search(/<sheetData\b/);
    if (iIni < 0 || /<sheetData\s*\/>/.test(xml)) throw new Error(`La hoja "${hoja.nombre.trim()}" está vacía: no encontré la tabla de días.`);
    const iCuerpo = xml.indexOf('>', iIni) + 1, iFin = xml.indexOf('</sheetData>');
    const filas = leerFilas(xml.slice(iCuerpo, iFin));
    const porFila = new Map(filas.map(f => [f.r, f]));
    const celda = (r, c) => { const f = porFila.get(r); return f ? f.celdas.find(x => x.col === c) : null; };
    const valor = (r, c) => { const x = celda(r, c); return x ? valorCelda(x, compartidas) : null; };

    // 1) Rótulo "DIA", filas de los días (1, 2, 3…) y fila TOTAL
    let filaDia = null, colDia = null;
    for (const f of filas) { const c = f.celdas.find(x => norm(valorCelda(x, compartidas)) === 'dia'); if (c) { filaDia = f.r; colDia = c.col; break; } }
    if (!filaDia) throw new Error(`No encontré el rótulo "DIA" en la hoja "${hoja.nombre.trim()}".`);
    const filasDias = new Map();
    let filaTotal = null;
    for (const f of filas) {
      if (f.r <= filaDia) continue;
      const v = valor(f.r, colDia);
      if (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 31 && !filasDias.has(v) && !filaTotal) filasDias.set(v, f.r);
      else if (norm(v) === 'total' && filasDias.size) { filaTotal = f.r; break; }
    }
    if (!filasDias.size) throw new Error(`No encontré las filas de los días bajo "DIA" en la hoja "${hoja.nombre.trim()}".`);
    const nDias = new Date(Date.UTC(op.anio || 2026, mes, 0)).getUTCDate();
    if (filasDias.size < nDias) avisos.push(`La hoja "${hoja.nombre.trim()}" tiene ${filasDias.size} filas de días y el mes tiene ${nDias}: los días que faltan no se anotaron.`);
    const filasOrden = [...filasDias.values()].sort((a, b) => a - b);
    const primera = filasOrden[0], ultima = filasOrden[filasOrden.length - 1];
    if (!filaTotal) {
      avisos.push(`No encontré la fila TOTAL en la hoja "${hoja.nombre.trim()}": la agregué bajo el último día.`);
      filaTotal = ultima + 1;
      if (porFila.has(filaTotal)) throw new Error(`No encontré la fila TOTAL en la hoja "${hoja.nombre.trim()}" y la fila siguiente al último día está ocupada.`);
    }

    // 2) Columnas: por el rótulo de cada especialidad (fila de "DIA" o la siguiente); si no, la disposición de siempre
    const colTotal = (() => {
      for (const r of [filaDia, filaDia + 1]) { const f = porFila.get(r); const c = f && f.celdas.find(x => x.col !== colDia && norm(valorCelda(x, compartidas)) === 'total'); if (c) return c.col; }
      return null;
    })();
    const colEsp = COLUMNAS.map(([, alias]) => {
      for (const r of [filaDia, filaDia + 1]) { const f = porFila.get(r); const c = f && f.celdas.find(x => alias.includes(norm(valorCelda(x, compartidas)))); if (c) return c.col; }
      return null;
    });
    let cols;
    if (colTotal && colEsp.every(Boolean) && new Set(colEsp).size === colEsp.length) cols = { total: colTotal, esp: colEsp };
    else {
      cols = { total: colDia + 1, esp: COLUMNAS.map((_, k) => colDia + 3 + 2 * k) };
      avisos.push(`No reconocí todos los rótulos de especialidad en la hoja "${hoja.nombre.trim()}": usé el orden de siempre (TOTAL, Cir. Adulto, Cir. Infantil, Urología, Oftalmología, Ginecología, Traumatología, Dental).`);
    }

    // 3) Celdas a escribir
    const escribir = new Map(); // ref → {tipo: 'n'|'f'|'t', valor, formula, estilo}
    const ref = (r, c) => letraCol(c) + r;
    const numero = (v) => (typeof v === 'number' && isFinite(v) ? v : 0);
    const hasta = Math.min(Number(op.hastaDia) || 31, 31);
    const valores = op.valores || {};
    const filasEscritas = [];
    for (const [dia, r] of filasDias) {
      if (dia > hasta || dia > nDias) continue;
      const v = valores[dia] || valores[String(dia)];
      if (!v) continue;
      if (v.length !== 14) throw new Error(`Día ${dia}: se esperaban 14 valores y llegaron ${v.length}.`);
      COLUMNAS.forEach((_, k) => {
        escribir.set(ref(r, cols.esp[k]), { tipo: 'n', valor: numero(v[2 * k]) });
        escribir.set(ref(r, cols.esp[k] + 1), { tipo: 'n', valor: numero(v[2 * k + 1]) });
      });
      const sumP = cols.esp.reduce((s, c, k) => s + numero(v[2 * k]), 0), sumS = cols.esp.reduce((s, c, k) => s + numero(v[2 * k + 1]), 0);
      escribir.set(ref(r, cols.total), { tipo: 'f', formula: cols.esp.map(c => ref(r, c)).join('+'), valor: sumP });
      escribir.set(ref(r, cols.total + 1), { tipo: 'f', formula: cols.esp.map(c => ref(r, c + 1)).join('+'), valor: sumS });
      filasEscritas.push(r);
    }
    for (const dia of Object.keys(valores)) if (!filasDias.has(Number(dia)) && Number(dia) <= hasta) avisos.push(`El día ${dia} no tiene fila en la hoja: no se anotó.`);
    // Fila TOTAL: suma de todas las filas de días (con el valor ya calculado)
    const valorFinal = (r, c) => { const w = escribir.get(ref(r, c)); return w ? w.valor : numero(valor(r, c)); };
    for (const c of [cols.total, cols.total + 1, ...cols.esp.flatMap(x => [x, x + 1])]) {
      const suma = filasOrden.reduce((s, r) => s + valorFinal(r, c), 0);
      escribir.set(ref(filaTotal, c), { tipo: 'f', formula: `SUM(${ref(primera, c)}:${ref(ultima, c)})`, valor: suma });
    }
    // Notas
    let estiloNegrita = null, estiloGrande = null;
    for (const [r0, v, o] of op.notas || []) {
      if (!partirRef(String(r0))) throw new Error('Celda de nota inválida: ' + r0);
      escribir.set(String(r0), { tipo: typeof v === 'number' ? 'n' : 't', valor: typeof v === 'number' ? v : String(v == null ? '' : v), nota: o || {} });
    }

    // 4) Fórmulas compartidas que tocan celdas que se reescriben: cada celda del grupo pasa a tener su propia fórmula
    const maestras = new Map(); // si → {ref, fila, col, formula}
    for (const f of filas) for (const c of f.celdas) {
      const fm = c.interior.match(/<f\b([^>]*?)(?:\/>|>([\s\S]*?)<\/f>)/);
      if (!fm || atributo('<f' + fm[1] + '>', 't') !== 'shared') continue;
      c.si = atributo('<f' + fm[1] + '>', 'si');
      if (atributo('<f' + fm[1] + '>', 'ref') != null && fm[2] != null) maestras.set(c.si, { fila: c.fila, col: c.col, formula: desXml(fm[2]) });
    }
    const gruposTocados = new Set();
    for (const f of filas) for (const c of f.celdas) if (c.si != null && escribir.has(c.ref)) gruposTocados.add(c.si);
    for (const f of filas) for (const c of f.celdas) {
      if (c.si == null || !gruposTocados.has(c.si) || escribir.has(c.ref)) continue;
      const m = maestras.get(c.si);
      if (!m) throw new Error(`La hoja tiene una fórmula compartida sin su celda principal (${c.ref}): no puedo modificarla sin riesgo.`);
      const propia = desplazarFormula(m.formula, c.fila - m.fila, c.col - m.col);
      c.interior = c.interior.replace(/<f\b[^>]*?(?:\/>|>[\s\S]*?<\/f>)/, `<f>${esc(propia)}</f>`);
      c.xml = c.abre + c.interior + '</c>';
      f.cambiada = true;
    }

    // 5) Estilos de las notas (negrita) y de las celdas nuevas (el de la misma columna en otro día)
    let estilosXml = null;
    const relSt = L.rels.find(r => /styles$/i.test(r.tipo));
    const rutaEstilos = relSt ? L.ruta(relSt.destino) : 'xl/styles.xml';
    const necesitaEstilo = [...escribir.values()].some(w => w.nota && (w.nota.negrita || w.nota.grande));
    if (necesitaEstilo) {
      estilosXml = await L.texto(rutaEstilos);
      const agregar = (fuente) => {
        if (!estilosXml || !/<fonts\b[^>]*>[\s\S]*?<\/fonts>/.test(estilosXml) || !/<cellXfs\b[^>]*>[\s\S]*?<\/cellXfs>/.test(estilosXml)) return null;
        const nFuentes = (estilosXml.match(/<fonts\b[^>]*>([\s\S]*?)<\/fonts>/)[1].match(/<font\b[^>]*?(?:\/>|>[\s\S]*?<\/font>)/g) || []).length;
        estilosXml = estilosXml.replace(/(<fonts\b[^>]*>)([\s\S]*?)(<\/fonts>)/, (m, a, b, c) => a.replace(/count="\d+"/, `count="${nFuentes + 1}"`) + b + fuente + c);
        const nXf = (estilosXml.match(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/)[1].match(/<xf\b[^>]*?(?:\/>|>[\s\S]*?<\/xf>)/g) || []).length;
        estilosXml = estilosXml.replace(/(<cellXfs\b[^>]*>)([\s\S]*?)(<\/cellXfs>)/, (m, a, b, c) =>
          a.replace(/count="\d+"/, `count="${nXf + 1}"`) + b + `<xf numFmtId="0" fontId="${nFuentes}" fillId="0" borderId="0" xfId="0" applyFont="1"/>` + c);
        return nXf;
      };
      estiloNegrita = agregar('<font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font>');
      estiloGrande = agregar('<font><b/><sz val="14"/><name val="Calibri"/><family val="2"/></font>');
    }
    // (solo celdas originales: las recién creadas no traen etiqueta propia)
    const estiloDe = (r, c) => {
      const x = celda(r, c);
      if (x && x.abre) return atributo(x.abre, 's');
      for (const r2 of filasOrden) { const y = celda(r2, c); if (y && y.abre && atributo(y.abre, 's') != null) return atributo(y.abre, 's'); }
      return null;
    };

    // 6) Reescritura de las filas tocadas
    const nuevaCelda = (refC, w, estilo) => {
      const s = estilo != null ? ` s="${estilo}"` : '';
      if (w.tipo === 'n') return `<c r="${refC}"${s}><v>${w.valor}</v></c>`;
      if (w.tipo === 'f') return `<c r="${refC}"${s}><f>${esc(w.formula)}</f><v>${w.valor}</v></c>`;
      return `<c r="${refC}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(w.valor).replace(/_(x[0-9A-Fa-f]{4}_)/g, '_x005F_$1')}</t></is></c>`;
    };
    const porFilaEscribir = new Map();
    for (const [refC, w] of escribir) { const p = partirRef(refC); if (!porFilaEscribir.has(p.fila)) porFilaEscribir.set(p.fila, []); porFilaEscribir.get(p.fila).push(Object.assign({ ref: refC, col: p.col }, w)); }
    for (const [r, lista] of porFilaEscribir) {
      let f = porFila.get(r);
      if (!f) { f = { r, abre: `<row r="${r}">`, celdas: [], xml: '', cambiada: true }; filas.push(f); porFila.set(r, f); }
      for (const w of lista) {
        const previa = f.celdas.find(x => x.col === w.col);
        const estilo = w.nota && w.nota.grande && estiloGrande != null ? estiloGrande
          : w.nota && w.nota.negrita && estiloNegrita != null ? estiloNegrita
          : previa ? atributo(previa.abre, 's') : (w.nota ? null : estiloDe(r, w.col));
        const xmlC = nuevaCelda(w.ref, w, estilo);
        if (previa) Object.assign(previa, { xml: xmlC, si: null });
        else f.celdas.push({ ref: w.ref, col: w.col, fila: r, xml: xmlC });
      }
      f.cambiada = true;
    }
    filas.sort((a, b) => a.r - b.r);
    const cuerpo = filas.map(f => {
      if (!f.cambiada) return f.xml;
      f.celdas.sort((a, b) => a.col - b.col);
      return f.abre.replace(/\s+spans="[^"]*"/, '') + f.celdas.map(c => c.xml).join('') + '</row>';
    }).join('');
    let hojaNueva = xml.slice(0, iCuerpo) + cuerpo + xml.slice(iFin);
    // Dimensión de la hoja: debe abarcar las celdas nuevas
    const maxFila = Math.max(...filas.map(f => f.r)), maxCol = Math.max(...filas.flatMap(f => f.celdas.map(c => c.col)));
    hojaNueva = hojaNueva.replace(/<dimension\s+ref="([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?"\s*\/>/, (m, c1, r1, c2, r2) => {
      const colFin = Math.max(numCol(c2 || c1), maxCol), filaFin = Math.max(Number(r2 || r1), maxFila);
      return `<dimension ref="${c1}${r1}:${letraCol(colFin)}${filaFin}"/>`;
    });

    // 7) Libro: recalcular al abrir, sin calcChain; abre en la hoja del mes
    const cambios = new Map(); // ruta (minúsculas) → texto nuevo
    cambios.set(hoja.ruta.toLowerCase(), hojaNueva);
    if (estilosXml) cambios.set(rutaEstilos.toLowerCase(), estilosXml);
    let libro = L.libro;
    if (/<calcPr\b/.test(libro)) {
      libro = libro.replace(/<calcPr\b([^>]*?)(\/?)>/, (m, a, cierre) => '<calcPr' + a.replace(/\s+fullCalcOnLoad="[^"]*"/, '') + ' fullCalcOnLoad="1"' + cierre + '>');
    } else if (/<\/definedNames>/.test(libro)) libro = libro.replace('</definedNames>', '</definedNames><calcPr fullCalcOnLoad="1"/>');
    else libro = libro.replace('</sheets>', '</sheets><calcPr fullCalcOnLoad="1"/>');
    const activar = op.activar !== false && !hoja.oculta;
    if (activar) {
      libro = libro.replace(/<workbookView\b[^>]*?\/?>/, (m) => /\sactiveTab="/.test(m) ? m.replace(/\sactiveTab="\d+"/, ` activeTab="${hoja.i}"`) : m.replace(/(\/?>)$/, ` activeTab="${hoja.i}"$1`));
      if (/\sfirstSheet="(\d+)"/.test(libro) && Number(libro.match(/\sfirstSheet="(\d+)"/)[1]) > hoja.i) libro = libro.replace(/\sfirstSheet="\d+"/, '');
      for (const h of L.hojas) {
        if (!h.ruta) continue;
        let x = h === hoja ? hojaNueva : await L.texto(h.ruta);
        if (x == null) continue;
        const antes = x;
        if (h === hoja) x = x.replace(/<sheetView\b([^>]*?)(\/?)>/, (m, a, cierre) => /\stabSelected="/.test(a) ? '<sheetView' + a.replace(/\stabSelected="[^"]*"/, ' tabSelected="1"') + cierre + '>' : '<sheetView tabSelected="1"' + a + cierre + '>');
        else x = x.replace(/(<sheetView\b[^>]*?)\s+tabSelected="(?:1|true)"/g, '$1');
        if (x !== antes) cambios.set(h.ruta.toLowerCase(), x);
      }
    }
    cambios.set('xl/workbook.xml', libro);
    const quitar = new Set();
    const relCalc = L.rels.find(r => /calcChain$/i.test(r.tipo));
    if (relCalc) {
      quitar.add(L.ruta(relCalc.destino).toLowerCase());
      cambios.set('xl/_rels/workbook.xml.rels', L.relsXml.replace(relCalc.xml, ''));
      const tipos = await L.texto('[Content_Types].xml');
      if (tipos != null) cambios.set('[content_types].xml', tipos.replace(/<Override\b[^>]*PartName="\/xl\/calcChain\.xml"[^>]*\/>/i, ''));
    }

    // 8) Nuevo ZIP: partes cambiadas sin comprimir; el resto, copiadas tal cual
    const enc = new TextEncoder();
    const crc32 = X.crc32;
    const salida = [];
    for (const e of L.entradas) {
      const clave = e.nombre.replace(/^\/+/, '').toLowerCase();
      if (quitar.has(clave)) continue;
      if (cambios.has(clave)) {
        const datos = enc.encode(cambios.get(clave));
        salida.push({ nombre: e.nombre, metodo: 0, crc: crc32(datos), tam: datos.length, datos, flags: 0, hora: e.hora, fecha: e.fecha });
      } else salida.push(e);
    }
    return {
      bytes: escribirZip(salida), hoja: hoja.nombre.trim(), avisos,
      filas: { encabezado: filaDia, dias: { primera, ultima, n: filasDias.size }, total: filaTotal, escritas: filasEscritas.length },
    };
  }

  const api = { completarHojaMes, hojasDelLibro, desplazarFormula, mesDeHoja, leerZip, escribirZip };
  root.PLANILLA_MENSUAL = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
