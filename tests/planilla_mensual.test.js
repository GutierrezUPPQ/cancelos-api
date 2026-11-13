// Llenado de la planilla anual "Suspensiones <año> Especialidad" (libro SINTÉTICO armado a mano, con la forma del real)
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const X = require('../ugcq_xlsx.js');
const PM = require('../planilla_mensual.js');

const enc = new TextEncoder(), dec = new TextDecoder();
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const TEXTOS = ['Numero de suspensiones de tabla quirúrgica', 'DIA', 'TOTAL', 'Cir. Adulto', 'Cir. Infantil', 'UROLOGIA', 'OFTALMOLOGIA',
  'GINECOLOGIA', 'TRAUMATOLOGIA', 'DENTAL', 'Progra\r\nmadas', 'Suspen\r\ndidas', 'OCTUBRE', 'NOVIEMBRE', 'Nota del usuario'];
const ss = (t) => TEXTOS.indexOf(t);
const L = (n) => { let s = ''; for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };

// Hoja con la disposición de la planilla real: A1 título; fila 4 rótulos; fila 5 Programadas/Suspendidas; días desde la fila 6
function hojaMes(nDias, opciones = {}) {
  const filas = [];
  filas.push(`<row r="1" spans="1:17"><c r="A1" s="28" t="s"><v>${ss('Numero de suspensiones de tabla quirúrgica')}</v></c></row>`);
  filas.push(`<row r="2"><c r="K2" t="s"><v>${ss(opciones.mes || 'OCTUBRE')}</v></c></row>`);
  const rot = [['A', 'DIA'], ['B', 'TOTAL'], ['D', 'Cir. Adulto'], ['F', 'Cir. Infantil'], ['H', 'UROLOGIA'], ['J', 'OFTALMOLOGIA'], ['L', 'GINECOLOGIA'], ['N', 'TRAUMATOLOGIA'], ['P', 'DENTAL']];
  filas.push(`<row r="4">${rot.map(([c, t]) => `<c r="${c}4" s="36" t="s"><v>${ss(t)}</v></c>`).join('')}</row>`);
  filas.push(`<row r="5">${Array.from({ length: 16 }, (_, k) => `<c r="${L(k + 2)}5" s="38" t="s"><v>${ss(k % 2 ? 'Suspen\r\ndidas' : 'Progra\r\nmadas')}</v></c>`).join('')}</row>`);
  for (let d = 1; d <= nDias; d++) {
    const r = 5 + d;
    let celdas = d === 1 ? `<c r="A6" s="39"><v>1</v></c>` : d === 2 ? `<c r="A7" s="39"><f t="shared" ref="A7:A${5 + nDias}" si="0">+A6+1</f><v>2</v></c>` : `<c r="A${r}" s="39"><f t="shared" si="0"/><v>${d}</v></c>`;
    // B: fórmula compartida que suma mal (también las suspendidas), como en la planilla real; C sin fórmula
    celdas += d === 1 ? `<c r="B6" s="40"><f t="shared" ref="B6:B${5 + nDias}" si="1">SUM(D6:P6)</f><v>3</v></c>` : `<c r="B${r}" s="40"><f t="shared" si="1"/><v>0</v></c>`;
    celdas += `<c r="C${r}" s="40"><v>0</v></c>`;
    // El día 3 viene sin celdas de especialidades (hay que crearlas con el estilo de la columna)
    if (d !== 3) for (let c = 4; c <= 17; c++) celdas += `<c r="${L(c)}${r}" s="${c === 10 ? 41 : 40}"><v>${d === 1 && c === 4 ? 3 : 0}</v></c>`;
    // Fórmula compartida que nace en una celda que se reescribe (P) y sigue fuera de la zona (R)
    if (d === 4) { celdas = celdas.replace(`<c r="P9" s="40"><v>0</v></c>`, `<c r="P9" s="40"><f t="shared" ref="P9:R9" si="2">D9*2</f><v>0</v></c>`).replace(`<c r="Q9" s="40"><v>0</v></c>`, `<c r="Q9" s="40"><f t="shared" si="2"/><v>0</v></c>`); celdas += `<c r="R9"><f t="shared" si="2"/><v>0</v></c>`; }
    filas.push(`<row r="${r}" spans="1:17">${celdas}</row>`);
  }
  const t = 6 + nDias;
  filas.push(`<row r="${t}"><c r="A${t}" s="39" t="s"><v>${ss('TOTAL')}</v></c><c r="B${t}" s="40"><f t="shared" ref="B${t}:H${t}" si="3">SUM(B6:B${t - 1})</f><v>3</v></c>` +
    Array.from({ length: 6 }, (_, k) => `<c r="${L(k + 3)}${t}" s="43"><f t="shared" si="3"/><v>0</v></c>`).join('') +
    Array.from({ length: 9 }, (_, k) => `<c r="${L(k + 9)}${t}" s="43"><f>SUM(${L(k + 9)}6:${L(k + 9)}31)</f><v>0</v></c>`).join('') + '</row>');
  if (opciones.notaUsuario) filas.push(`<row r="${t + 3}"><c r="U${t + 3}" t="s"><v>${ss('Nota del usuario')}</v></c></row>`);
  return XML + `<worksheet ${NS}><dimension ref="A1:Q${t}"/><sheetViews><sheetView ${opciones.seleccionada ? 'tabSelected="1" ' : ''}workbookViewId="0"/></sheetViews><sheetData>${filas.join('')}</sheetData><mergeCells count="1"><mergeCell ref="A4:A5"/></mergeCells></worksheet>`;
}

function libroPrueba() {
  const partes = {
    '[Content_Types].xml': XML + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      [1, 2, 3].map(i => `<Override PartName="/xl/worksheets/sheet${i}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>' +
      '<Override PartName="/xl/calcChain.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.calcChain+xml"/></Types>',
    '_rels/.rels': XML + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml': XML + `<workbook ${NS}><bookViews><workbookView activeTab="0"/></bookViews><sheets><sheet name="Enero " sheetId="1" r:id="rId1"/><sheet name="OCTUBRE" sheetId="10" r:id="rId2"/><sheet name="Noviembre" sheetId="11" r:id="rId3"/></sheets><calcPr calcId="191029"/></workbook>`,
    'xl/_rels/workbook.xml.rels': XML + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>' +
      '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/>' +
      '<Relationship Id="rId7" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/calcChain" Target="calcChain.xml"/>' +
      '<Relationship Id="rId8" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      '<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml': hojaMes(31, { mes: 'OCTUBRE', seleccionada: true }),
    'xl/worksheets/sheet2.xml': hojaMes(31, { mes: 'OCTUBRE', notaUsuario: true }),
    'xl/worksheets/sheet3.xml': hojaMes(30, { mes: 'NOVIEMBRE' }),
    'xl/styles.xml': XML + `<styleSheet ${NS.split(' ')[0]}><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="1"><fill><patternFill patternType="none"/></fill></fills><borders count="1"><border/></borders><cellXfs count="44">` +
      Array.from({ length: 44 }, () => '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>').join('') + '</cellXfs></styleSheet>',
    'xl/sharedStrings.xml': XML + `<sst ${NS.split(' ')[0]} count="${TEXTOS.length}" uniqueCount="${TEXTOS.length}">${TEXTOS.map(t => `<si><t xml:space="preserve">${t.replace(/\r/g, '_x000D_')}</t></si>`).join('')}</sst>`,
    'xl/calcChain.xml': XML + `<calcChain ${NS.split(' ')[0]}><c r="B6" i="2"/><c r="A7"/></calcChain>`,
  };
  // Las hojas van comprimidas (como las guarda Excel), el resto sin comprimir
  const entradas = Object.entries(partes).map(([nombre, texto]) => {
    const datos = enc.encode(texto);
    const comprimir = nombre.startsWith('xl/worksheets/');
    const guardado = comprimir ? new Uint8Array(zlib.deflateRawSync(datos)) : datos;
    return { nombre, metodo: comprimir ? 8 : 0, crc: X.crc32(datos), tam: datos.length, datos: guardado, flags: 0, hora: 0, fecha: 0x5C21 };
  });
  return PM.escribirZip(entradas);
}

const parte = async (bytes, nombre) => {
  const e = PM.leerZip(bytes).find(x => x.nombre === nombre);
  if (!e) return null;
  return dec.decode(e.metodo === 8 ? zlib.inflateRawSync(e.datos) : e.datos);
};
const celdaXml = (xml, ref) => (xml.match(new RegExp(`<c r="${ref}"[^>]*?(?:/>|>[\\s\\S]*?</c>)`)) || [null])[0];
const valoresOct = () => {
  const v = {};
  for (let d = 1; d <= 31; d++) v[d] = Array.from({ length: 14 }, (_, k) => (k % 2 ? (d % 5 === 0 && k === 1 ? 1 : 0) : (d + k) % 3));
  return v;
};

test('Planilla anual: llena la hoja del mes y conserva el resto del libro', async () => {
  const libro = libroPrueba();
  const valores = valoresOct();
  const out = await PM.completarHojaMes(libro, { mes: 10, anio: 2026, valores, notas: [['S6', 'PACIENTES DE OFTALMOLOGÍA OPERADOS EN HORARIO INHABIL', { negrita: true }], ['S7', 7, { grande: true }], ['S8', '(3 directos y 4 condicionales)']] });
  assert.equal(out.hoja, 'OCTUBRE');
  assert.deepEqual(out.filas, { encabezado: 4, dias: { primera: 6, ultima: 36, n: 31 }, total: 37, escritas: 31 });
  assert.deepEqual(out.avisos, []);
  // Relectura con el lector de la herramienta
  const hojas = await X.leerPlanilla(out.bytes, 'p.xlsx');
  const oct = hojas.find(h => h.nombre === 'OCTUBRE').filas;
  for (const d of [1, 3, 10, 31]) {
    const v = valores[d];
    const prog = v.filter((_, k) => k % 2 === 0).reduce((a, b) => a + b, 0), susp = v.filter((_, k) => k % 2).reduce((a, b) => a + b, 0);
    assert.deepEqual(oct[4 + d].slice(0, 17), [d, prog, susp, ...v], 'día ' + d);
  }
  const suma = (k) => Object.values(valores).reduce((s, v) => s + v[k], 0);
  const totP = [0, 2, 4, 6, 8, 10, 12].reduce((s, k) => s + suma(k), 0), totS = [1, 3, 5, 7, 9, 11, 13].reduce((s, k) => s + suma(k), 0);
  assert.deepEqual(oct[36].slice(0, 17), ['TOTAL', totP, totS, ...Array.from({ length: 14 }, (_, k) => suma(k))]);
  assert.deepEqual([oct[5][18], oct[6][18], oct[7][18]], ['PACIENTES DE OFTALMOLOGÍA OPERADOS EN HORARIO INHABIL', 7, '(3 directos y 4 condicionales)']);

  const xml = await parte(out.bytes, 'xl/worksheets/sheet2.xml');
  // Fórmulas correctas con su valor calculado y el estilo de cada celda
  assert.equal(celdaXml(xml, 'B6'), `<c r="B6" s="40"><f>D6+F6+H6+J6+L6+N6+P6</f><v>${valores[1].filter((_, k) => k % 2 === 0).reduce((a, b) => a + b, 0)}</v></c>`);
  assert.match(celdaXml(xml, 'C6'), /^<c r="C6" s="40"><f>E6\+G6\+I6\+K6\+M6\+O6\+Q6<\/f><v>\d+<\/v><\/c>$/);
  assert.match(celdaXml(xml, 'Q37'), /^<c r="Q37" s="43"><f>SUM\(Q6:Q36\)<\/f><v>\d+<\/v><\/c>$/);
  assert.match(celdaXml(xml, 'J37'), /<f>SUM\(J6:J36\)<\/f>/, 'el rango malo J6:J31 se corrige');
  // Celdas que faltaban (día 3): se crean con el estilo de la misma columna en otro día
  assert.match(celdaXml(xml, 'D8'), /^<c r="D8" s="40"><v>\d+<\/v><\/c>$/);
  assert.match(celdaXml(xml, 'J8'), /^<c r="J8" s="41">/);
  // Fórmula compartida que nacía en P9 y seguía en R9: R9 queda con su propia fórmula
  assert.equal(celdaXml(xml, 'R9'), '<c r="R9"><f>F9*2</f><v>0</v></c>', 'P9 → R9: dos columnas a la derecha');
  assert.ok(!/t="shared" ref="P9:R9"|si="1"|si="2"|si="3"/.test(xml), 'no quedan grupos compartidos tocados');
  assert.match(celdaXml(xml, 'A7'), /<f t="shared" ref="A7:A36" si="0">\+A6\+1<\/f>/, 'la columna DIA no se toca');
  assert.ok(xml.includes('<c r="U40" t="s">'), 'la nota del usuario sigue ahí');
  assert.match(xml, /<dimension ref="A1:U40"\/>/);
  assert.ok(!/spans=/.test(xml.slice(xml.indexOf('<row r="6"'), xml.indexOf('<row r="7"'))), 'fila reescrita sin "spans"');
  // Notas en negrita (estilos nuevos al final de cellXfs)
  const estilos = await parte(out.bytes, 'xl/styles.xml');
  assert.match(estilos, /<fonts count="3">/);
  assert.match(estilos, /<cellXfs count="46">/);
  assert.match(celdaXml(xml, 'S6'), /^<c r="S6" s="44" t="inlineStr">/);
  assert.match(celdaXml(xml, 'S7'), /^<c r="S7" s="45"><v>7<\/v><\/c>$/);

  // Libro: sin calcChain, recalcula al abrir y abre en la hoja del mes (una sola pestaña seleccionada)
  const nombres = PM.leerZip(out.bytes).map(e => e.nombre);
  assert.ok(!nombres.includes('xl/calcChain.xml'));
  assert.ok(!(await parte(out.bytes, '[Content_Types].xml')).includes('calcChain'));
  assert.ok(!(await parte(out.bytes, 'xl/_rels/workbook.xml.rels')).includes('calcChain'));
  const wb = await parte(out.bytes, 'xl/workbook.xml');
  assert.match(wb, /<calcPr calcId="191029" fullCalcOnLoad="1"\/>/);
  assert.match(wb, /activeTab="1"/);
  assert.match(xml, /<sheetView tabSelected="1" workbookViewId="0"\/>/);
  assert.ok(!(await parte(out.bytes, 'xl/worksheets/sheet1.xml')).includes('tabSelected'));
  // Las demás partes se copian tal cual (comprimidas igual que antes)
  const antes = new Map(PM.leerZip(libro).map(e => [e.nombre, e]));
  const nov = PM.leerZip(out.bytes).find(e => e.nombre === 'xl/worksheets/sheet3.xml');
  assert.equal(nov.metodo, 8);
  assert.deepEqual(Buffer.from(nov.datos), Buffer.from(antes.get('xl/worksheets/sheet3.xml').datos));
  assert.deepEqual(Buffer.from(PM.leerZip(out.bytes).find(e => e.nombre === 'xl/sharedStrings.xml').datos), Buffer.from(antes.get('xl/sharedStrings.xml').datos));
});

test('Planilla anual: mes en curso (hasta un día), mes de 30 días y volver a llenar el libro ya llenado', async () => {
  const v = {};
  for (let d = 1; d <= 30; d++) v[d] = Array.from({ length: 14 }, (_, k) => (k === 0 ? 1 : 0));
  const out = await PM.completarHojaMes(libroPrueba(), { mes: 11, anio: 2026, valores: v, hastaDia: 13 });
  assert.equal(out.hoja, 'Noviembre');
  assert.equal(out.filas.total, 36);
  assert.equal(out.filas.escritas, 13);
  const nov = (await X.leerPlanilla(out.bytes, 'p.xlsx')).find(h => h.nombre === 'Noviembre').filas;
  assert.deepEqual(nov[4 + 13].slice(0, 4), [13, 1, 0, 1]);
  assert.deepEqual(nov[4 + 14].slice(0, 4), [14, 0, 0, 0], 'el día 14 no se toca');
  assert.equal(nov[35][1], 13, 'TOTAL suma lo anotado');
  const xml = await parte(out.bytes, 'xl/worksheets/sheet3.xml');
  assert.equal(celdaXml(xml, 'B20'), '<c r="B20" s="40"><f>SUM(D20:P20)</f><v>0</v></c>', 'la fórmula compartida del usuario sigue en los días no anotados');
  // Se puede volver a llenar el archivo que generó la herramienta (sin calcChain, partes sin comprimir)
  const otra = await PM.completarHojaMes(out.bytes, { mes: 10, valores: valoresOct() });
  const hojas = await X.leerPlanilla(otra.bytes, 'p.xlsx');
  assert.equal(hojas.find(h => h.nombre === 'Noviembre').filas[35][1], 13);
  assert.equal(hojas.find(h => h.nombre === 'OCTUBRE').filas[5][3], valoresOct()[1][0]);
});

test('Planilla anual: errores claros', async () => {
  await assert.rejects(PM.completarHojaMes(libroPrueba(), { mes: 3, valores: {} }), /No encontré la hoja de Marzo/);
  await assert.rejects(PM.completarHojaMes(enc.encode('no es un zip'), { mes: 10, valores: {} }), /no es un Excel/);
  await assert.rejects(PM.completarHojaMes(libroPrueba(), { mes: 10, valores: { 1: [1, 2] } }), /14 valores/);
  assert.deepEqual((await PM.hojasDelLibro(libroPrueba())).map(h => [h.nombre, h.mes]), [['Enero ', 1], ['OCTUBRE', 10], ['Noviembre', 11]]);
});

test('Planilla anual: traslado de fórmulas compartidas y nombre de hoja → mes', () => {
  assert.equal(PM.desplazarFormula('SUM(D7:P7)', 1, 0), 'SUM(D8:P8)');
  assert.equal(PM.desplazarFormula('$D$7+D7+D$7+$D7', 1, 1), '$D$7+E8+E$7+$D8');
  assert.equal(PM.desplazarFormula('"A1"&B2', 1, 1), '"A1"&C3', 'no toca textos');
  assert.equal(PM.desplazarFormula('LOG10(A1)+ATAN2(B1,C1)', 1, 0), 'LOG10(A2)+ATAN2(B2,C2)', 'no toca nombres de funciones');
  assert.equal(PM.desplazarFormula("'Hoja 1'!A1+Z9", 2, 1), "'Hoja 1'!B3+AA11");
  assert.equal(PM.mesDeHoja('Enero '), 1);
  assert.equal(PM.mesDeHoja('SEPTIEMBRE 2026'), 9);
  assert.equal(PM.mesDeHoja('Oct'), 10);
  assert.equal(PM.mesDeHoja('Oct - Resumen'), null);
  assert.equal(PM.mesDeHoja('Criterios y dudas'), null);
});
