// Informe mensual por especialidad (datos SINTÉTICOS: nombres, RUN y médicos inventados). Ejecutar con: node --test tests/*.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers/sitgeq_sintetico.js');
const M = require('../mensual_core.js');
const { U, run } = H;

// ───────── Reglas de especialidad ─────────
test('Mensual: especialidad por prestación (grupo del arancel, edad, circuncisión, amputaciones)', () => {
  const e = (c, d, edad, r) => { const x = M.especialidadPorPrestacion(c, d, edad, r); return x && x.esp; };
  assert.equal(e('1802003', 'COLECISTECTOMIA', 50), 'ADU');
  assert.equal(e('1802003', 'COLECISTECTOMIA', 8), 'INF');
  assert.equal(e('1902005', 'NEFRECTOMIA', 40), 'URO');
  assert.equal(e('1902005', 'NEFRECTOMIA', 12), 'INF');
  assert.equal(e('1202023', 'FACOERESIS', 7), 'OFT', 'oftalmología no pasa a infantil');
  assert.equal(e('2104001', 'OSTEOSINTESIS', 10), 'TRA');
  assert.equal(e('2003007', 'HISTERECTOMIA', 45), 'GIN');
  assert.equal(e('2701001', 'EXODONCIA', 6), 'DEN');
  assert.equal(e('1902082', 'CIRCUNCISION', 14), 'INF');
  assert.equal(e('1902082', 'CIRCUNCISION', 15), 'URO');
  assert.equal(e('1999999', 'CIRCUNCISION', 40), 'URO', 'también por el texto');
  assert.equal(M.especialidadPorPrestacion('1902082', 'CIRCUNCISION', null), null, 'sin edad no se decide');
  assert.equal(e('2104149', 'AMPUTACION DE DEDO', 70), 'ADU');
  assert.equal(e('2003005', 'CONIZACION Y/O AMPUTACION DEL CUELLO UTERINO', 40), 'GIN', 'la regla de amputaciones es solo del grupo 21');
  assert.equal(M.especialidadPorPrestacion('0000000', 'X', 40), null);
  assert.equal(e('1202005', 'TUMOR PARPADO', 60, { porCodigo: { '1202005': 'ADU' } }), 'ADU');
  assert.equal(e('1802003', 'X', 12, { edadInfantil: 10 }), 'ADU');
});

test('Mensual: código principal salta anestesia, imágenes y procedimientos acompañantes', () => {
  assert.equal(M.codigoPrincipal(['2201001', '1802003'], '').codigo, '1802003');
  assert.equal(M.codigoPrincipal(['1901003', '1902005', '2201001'], '').codigo, '1902005', 'cistoscopía acompaña');
  assert.equal(M.codigoPrincipal(['0401009', '1701009', '1702001'], '').codigo, '1702001');
  assert.equal(M.codigoPrincipal(['2201001', '1701009'], '').codigo, '1701009', 'si solo hay acompañantes, el primero que no es anestesia');
  const p = M.codigoPrincipal(['1802003', '2201001'], '[1802003] COLECISTECTOMIA VIDEOLAPAROSCOPICA + [2201001] ANESTESIA');
  assert.equal(p.descripcion, 'COLECISTECTOMIA VIDEOLAPAROSCOPICA');
});

// ───────── Un mes completo con todos los casos ─────────
const P = Array.from({ length: 30 }, (_, i) => ({ nombre: 'PACIENTE ' + String.fromCharCode(65 + (i % 26)) + ' PRUEBA ' + i, run: run(String(11000000 + i * 7919)) }));
const enc = (i, o) => Object.assign({ nombre: P[i].nombre, run: P[i].run, pab: 'Pabellón 2', hora: '09:00', tipoCx: 'Electivo Normal', tipo: 'Cirugía Mayor', edad: 50, minHabil: 60 }, o);
const sus = (i, o) => Object.assign({ nombre: P[i].nombre, run: P[i].run, cat: 'Paciente', desc: 'No se presenta' }, o);
const cod = (c, d) => ({ codigos: c + '\n2201001', interv: `[${c}] ${d} + [2201001] ANESTESIA` });

const ENC = [
  enc(1, Object.assign({ fecha: '01-10-2026', cirujano: 'DR ADULTO' }, cod('1802003', 'COLECISTECTOMIA'))),
  enc(2, Object.assign({ fecha: '01-10-2026', cirujano: 'DR INFANTIL', edad: 8 }, cod('1802003', 'HERNIOPLASTIA'))),
  enc(3, Object.assign({ fecha: '02-10-2026', cirujano: 'DR INFANTIL', edad: 10 }, cod('1902082', 'CIRCUNCISION'))),
  enc(4, Object.assign({ fecha: '02-10-2026', cirujano: 'DR URO', edad: 30 }, cod('1902082', 'CIRCUNCISION'))),
  enc(5, Object.assign({ fecha: '03-10-2026', cirujano: 'DR OFT', tipoCx: 'Electivo Condicional', minHabil: 0, pab: 'Pabellón 3' }, cod('1202023', 'FACOERESIS'))),
  enc(6, Object.assign({ fecha: '03-10-2026', cirujano: 'DR OFT', minHabil: 0, pab: 'Pabellón 3' }, cod('1202023', 'FACOERESIS'))),
  enc(7, Object.assign({ fecha: '05-10-2026', cirujano: 'DR ADULTO', tipoCx: 'Electivo Condicional' }, cod('1802003', 'COLECISTECTOMIA'))),
  enc(8, Object.assign({ fecha: '05-10-2026', cirujano: 'DR ADULTO', tipo: 'Cirugía Menor' }, cod('1101009', 'EXTIRPACION LESION'))),
  enc(9, Object.assign({ fecha: '06-10-2026', cirujano: 'DR ADULTO', edad: 70 }, cod('2104149', 'AMPUTACION DE DEDO'))),
  enc(10, Object.assign({ fecha: '06-10-2026', cirujano: 'DR GINE' }, cod('2003005', 'CONIZACION Y/O AMPUTACION DEL CUELLO UTERINO'))),
  enc(11, Object.assign({ fecha: '07-10-2026', cirujano: 'DR DENTAL', edad: 6 }, cod('2701001', 'EXODONCIA'))),
  enc(12, Object.assign({ fecha: '07-10-2026', cirujano: 'DR ADULTO', hora: '09:00' }, cod('1802003', 'COLECISTECTOMIA'))),
  enc(12, Object.assign({ fecha: '07-10-2026', cirujano: 'DR ADULTO', hora: '12:00', propuesta: 'OTRA' }, cod('1802010', 'HERNIOPLASTIA'))),
  enc(14, Object.assign({ fecha: '14-10-2026', cirujano: 'DR ADULTO' }, cod('1802003', 'COLECISTECTOMIA'))),
  enc(15, Object.assign({ fecha: '15-10-2026', cirujano: 'DR ADULTO', tipoCx: 'Urgencia', hora: '20:00', minHabil: 0 }, cod('1802003', 'APENDICECTOMIA'))),
  enc(16, Object.assign({ fecha: '21-10-2026', cirujano: 'DR TRAUMA' }, cod('2104001', 'OSTEOSINTESIS'))),
  enc(17, Object.assign({ fecha: '22-10-2026', cirujano: 'DR ADULTO' }, cod('1202005', 'TUMOR DE PARPADO'))),
  enc(18, Object.assign({ fecha: '30-09-2026', cirujano: 'DR ADULTO' }, cod('1802003', 'COLECISTECTOMIA'))), // otro mes
];
const SUS = [
  sus(20, { fecha: '08-10-2026', codigo: '1802003', interv: 'COLECISTECTOMIA' }),
  sus(21, { fecha: '09-10-2026', codigo: '1802003', agend: 'CONDICIONAL' }),
  sus(22, { fecha: '10-10-2026', codigo: '1802003' }),
  sus(23, { fecha: '12-10-2026', codigo: '1802003' }), // feriado
  sus(24, { fecha: '13-10-2026', codigo: '1101009', clase: 'Cirugía Menor' }),
  sus(14, { fecha: '14-10-2026', codigo: '1802003' }), // se operó electiva el mismo día
  sus(15, { fecha: '15-10-2026', codigo: '1802003', cat: 'Equipo Quirúrgico', desc: 'Falta de Técnico de enfermería' }), // después urgencia: sigue suspendido
  sus(25, { fecha: '16-10-2026', codigo: '1902082', interv: 'CIRCUNCISION' }), // edad desconocida
  sus(25, { fecha: '16-10-2026', codigo: '1902082', interv: 'CIRCUNCISION', desc: 'Otra causal' }), // repetida
  sus(16, { fecha: '19-10-2026', codigo: '' }), // sin código: equipo del cirujano que lo operó otro día
  sus(26, { fecha: '20-10-2026', codigo: '1802003' }), // en tabla a las 18:30
  sus(27, { fecha: '21-10-2026', codigo: '1802003' }), // niño: edad desde la tabla
  sus(28, { fecha: '24-10-2026', codigo: '1202023', interv: 'FACOERESIS' }), // sábado, oftalmología
];
const ft = (i, o) => Object.assign(H.filaTabla(Object.assign({ nombre: P[i].nombre, run: P[i].run }, o)), { edad: o.edad == null ? null : o.edad, cirujano: 'DR X' });
const TABLA = [
  ft(1, { fecha: '2026-10-01' }),
  ft(26, { fecha: '2026-10-20', hora: '18:30' }),
  ft(27, { fecha: '2026-10-21', edad: 9 }),
  ft(29, { fecha: '2026-10-22', obs: 'SUSPENDIDO POR FALTA DE CAMA' }), // sin cirugía ni suspensión
  ft(1, { fecha: '2026-10-23', agend: 'CONDICIONAL', obs: 'CMA // SUSPENDIDO 15/10/2' }), // suspensión de octubre que no está en el informe
  ft(2, { fecha: '2026-10-23', agend: 'CONDICIONAL', obs: 'SUSPENDIDO 28-09-26 // REPROGRAMADO' }), // de septiembre: no corresponde
  ft(0, { fecha: '2026-10-24' }), // sábado: no se revisa
];
const fuentes = () => ({
  encuentros: U.leerEncuentros([H.ENC_HDR, ...ENC.map(H.filaEnc)], 'enc.xlsx'),
  suspensiones: U.leerSuspensiones([H.SUS_HDR, ...SUS.map(H.filaSus)], 'sus.xlsx'),
  tabla: TABLA,
});
const tot = (r) => Object.fromEntries(M.IDS.map(k => [k, `${r.totales[k].prog}/${r.totales[k].susp}`]));

test('Mensual: programadas = realizadas + suspendidas, por especialidad', () => {
  const r = M.calcularMes(2026, 10, fuentes());
  assert.deepEqual(tot(r), { ADU: '6/2', INF: '3/1', URO: '2/1', OFT: '3/0', GIN: '1/0', TRA: '2/1', DEN: '1/0' });
  assert.deepEqual([r.total.prog, r.total.real, r.total.susp], [18, 13, 5]);
  assert.deepEqual([r.totalSinOft.prog, r.totalSinOft.susp], [15, 5]);
  assert.equal(r.pct(r.total), 27.8);
  assert.ok(r.controles.every(c => c.ok), JSON.stringify(r.controles));
  assert.equal(r.totales.SIN.prog, 0);
  // Por día
  assert.deepEqual([r.dias[1].ADU, r.dias[1].INF].map(c => [c.prog, c.susp]), [[1, 0], [1, 0]]);
  assert.deepEqual([r.dias[2].INF.prog, r.dias[2].URO.prog], [1, 1], 'circuncisión según edad');
  assert.equal(r.dias[3].OFT.prog, 2, 'oftalmología cuenta también los condicionales');
  assert.deepEqual([r.dias[6].ADU.prog, r.dias[6].GIN.prog], [1, 1], 'amputación de extremidad → adulto; conización → ginecología');
  assert.equal(r.dias[7].ADU.prog, 1, 'dos actos electivos del mismo paciente el mismo día cuentan 1');
  assert.deepEqual([r.dias[15].ADU.prog, r.dias[15].ADU.susp], [1, 1], 'suspendido y después urgencia: cuenta la suspensión');
  assert.deepEqual([r.dias[19].TRA.prog, r.dias[19].TRA.susp], [1, 1], 'sin código: equipo del cirujano');
  assert.deepEqual([r.dias[21].INF.susp, r.dias[21].TRA.prog], [1, 1], 'edad del niño tomada de la tabla');
  assert.equal(r.dias[30].ADU.prog, 0, 'septiembre no entra');
});

test('Mensual: lo que no se cuenta queda explicado', () => {
  const r = M.calcularMes(2026, 10, fuentes());
  const motivos = r.noCuentan.map(x => `${x.fecha.slice(8)} ${x.tipo[0]} ${x.motivo}`).sort();
  assert.deepEqual(motivos, [
    '05 R Electivo condicional (solo cuenta en oftalmología)',
    '07 R Segundo acto electivo del mismo paciente el mismo día',
    '09 S Agendamiento CONDICIONAL (no directo)',
    '10 S Día no hábil (fin de semana o feriado)',
    '12 S Día no hábil (fin de semana o feriado)',
    '13 S No es cirugía mayor (Cirugía Menor)',
    '14 S Se operó de forma electiva ese mismo día: cuenta como realizada',
    '16 S Segunda suspensión del mismo paciente el mismo día',
    '20 S Programado fuera de horario institucional (18:30)',
    '24 S Día no hábil (fin de semana o feriado)',
  ]);
});

test('Mensual: casos para revisar, oftalmología inhábil, tabla sin registro y avisos', () => {
  const r = M.calcularMes(2026, 10, fuentes());
  const rev = r.eventos.filter(e => e.revisar).map(e => `${e.fecha.slice(8)} ${e.esp} ${e.motivoRevisar}`).sort();
  assert.deepEqual(rev, ['16 URO edad desconocida', '22 OFT el equipo del cirujano sería Cir. Adulto']);
  assert.deepEqual([r.oftalmo.operadosInhabil, r.oftalmo.directos, r.oftalmo.condicionales, r.oftalmo.suspendidosInhabil], [2, 1, 1, 1]);
  assert.deepEqual(r.oftalmo.porDia, { '2026-10-03': { directos: 1, condicionales: 1 } });
  assert.deepEqual(r.sinRegistro.map(t => t.fecha), ['2026-10-22']);
  const obs = r.avisos.filter(a => a.includes('la observación'));
  assert.deepEqual(obs, [
    'Tabla del 22-10-2026 (Pabellón 2 08:00): la observación menciona una suspensión (sin fecha; puede ser de un mes anterior) que no está en el informe de suspensiones.',
    'Tabla del 23-10-2026 (Pabellón 2 08:00): la observación dice que se suspendió el 15-10 y esa suspensión no está en el informe de suspensiones.',
  ]);
  assert.ok(r.avisos.some(a => a.includes('llega hasta el 22')));
  assert.equal(r.ultimoDiaDatos, 24);
  // Los eventos no llevan nombres ni RUN
  assert.ok(r.eventos.concat(r.noCuentan, r.sinRegistro).every(e => !('nombre' in e) && !('run' in e)));
  assert.ok(!JSON.stringify(r).includes(P[1].run) && !JSON.stringify(r).includes(P[1].nombre));
});

test('Mensual: especialidad elegida a mano, registros excluidos y homologación por código', () => {
  const base = M.calcularMes(2026, 10, fuentes());
  const tumor = base.eventos.find(e => e.codigo === '1202005');
  const s8 = base.eventos.find(e => e.tipo === 'SUSPENDIDA' && e.fecha === '2026-10-08');
  const r = M.calcularMes(2026, 10, fuentes(), { esp: { [tumor.id]: 'ADU' }, excluir: { [s8.id]: true } });
  assert.deepEqual(tot(r), { ADU: '6/1', INF: '3/1', URO: '2/1', OFT: '2/0', GIN: '1/0', TRA: '2/1', DEN: '1/0' });
  const t2 = r.eventos.find(e => e.id === tumor.id);
  assert.equal(t2.regla, 'elegida a mano');
  assert.equal(t2.espAuto, 'OFT');
  const h = M.calcularMes(2026, 10, fuentes(), {}, { porCodigo: { '1202005': 'ADU' } });
  const t3 = h.eventos.find(e => e.id === tumor.id);
  assert.equal(t3.esp, 'ADU');
  assert.ok(!t3.revisar, 'con la homologación ya no difiere del equipo del cirujano');
  const nino = M.calcularMes(2026, 10, fuentes(), {}, { edadInfantil: 9 });
  assert.equal(nino.dias[2].URO.prog, 2, 'con corte a los 9 años, la circuncisión de 10 años es urología');
});

test('Mensual: meses disponibles, valores y hoja de la planilla', () => {
  const f = fuentes();
  assert.deepEqual(M.mesesDisponibles(f).map(m => [m.anio, m.mes]), [[2026, 9], [2026, 10]]);
  const r = M.calcularMes(2026, 10, f);
  const v = M.valoresPlanilla(r);
  assert.equal(Object.keys(v).length, 31);
  assert.deepEqual(v[1], [1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(v[19], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 0]);
  const notas = M.notasPlanilla(r);
  assert.deepEqual(notas.map(n => [n[0], n[1]]), [['S6', 'PACIENTES DE OFTALMOLOGÍA OPERADOS EN HORARIO INHABIL'], ['S7', 2], ['S8', '(1 directos y 1 condicionales)']]);
  const hoja = M.hojaMes(r, 'HOSPITAL X');
  assert.equal(hoja.length, 5 + 31 + 1);
  assert.deepEqual(hoja[5].slice(0, 5), [1, 2, 0, 1, 0]);
  assert.deepEqual(hoja[36].slice(0, 3), ['TOTAL', 18, 5]);
  assert.equal(hoja[6][18], 2);
});

test('Mensual: suspensión de oftalmología en Electivo Condicional cuenta si fue en día y horario hábil', () => {
  const f = {
    encuentros: U.leerEncuentros([H.ENC_HDR, ...[enc(1, Object.assign({ fecha: '03-11-2026', cirujano: 'DR OFT', tipoCx: 'Electivo Condicional', minHabil: 0 }, cod('1202023', 'FACOERESIS')))].map(H.filaEnc)], 'e.xlsx'),
    suspensiones: U.leerSuspensiones([H.SUS_HDR, ...[
      sus(2, { fecha: '04-11-2026', codigo: '1202023', interv: 'FACOERESIS', agend: 'CONDICIONAL' }),   // miércoles: cuenta
      sus(3, { fecha: '07-11-2026', codigo: '1202023', interv: 'FACOERESIS', agend: 'CONDICIONAL' }),   // sábado: no
      sus(4, { fecha: '04-11-2026', codigo: '1802003', interv: 'COLECISTECTOMIA', agend: 'CONDICIONAL' }), // otra especialidad: no
    ].map(H.filaSus)], 's.xlsx'),
  };
  const r = M.calcularMes(2026, 11, f);
  assert.deepEqual([r.totales.OFT.prog, r.totales.OFT.susp, r.totales.ADU.susp], [2, 1, 0]);
  assert.equal(r.eventos.find(e => e.tipo === 'SUSPENDIDA').condicional, true);
  assert.deepEqual(r.noCuentan.filter(x => x.tipo === 'SUSPENDIDA').map(x => x.fecha.slice(8) + ' ' + x.motivo).sort(),
    ['04 Agendamiento CONDICIONAL (no directo)', '07 Día no hábil (fin de semana o feriado)']);
});

test('Mensual: suspensión condicional sin código legible usa el equipo del cirujano; código con puntos; aviso de horas desconocidas', () => {
  const f = {
    encuentros: U.leerEncuentros([H.ENC_HDR, ...[enc(1, Object.assign({ fecha: '03-11-2026', cirujano: 'DR OFT' }, cod('1202023', 'FACOERESIS')))].map(H.filaEnc)], 'e.xlsx'),
    suspensiones: U.leerSuspensiones([H.SUS_HDR, ...[
      sus(1, { fecha: '10-11-2026', codigo: '', interv: 'FACOERESIS', agend: 'CONDICIONAL' }),        // sin código: equipo del cirujano (oftalmología)
      sus(2, { fecha: '11-11-2026', codigo: '12.02.023', interv: 'FACOERESIS', agend: 'CONDICIONAL' }), // código con puntos
      sus(3, { fecha: '12-11-2026', codigo: '', interv: 'CIRUGIA', agend: 'CONDICIONAL' }),            // sin nada: no se cuenta y se explica
    ].map(H.filaSus)], 's.xlsx'),
  };
  const r = M.calcularMes(2026, 11, f);
  assert.deepEqual([r.totales.OFT.prog, r.totales.OFT.susp], [3, 2]);
  assert.deepEqual(r.eventos.filter(e => e.tipo === 'SUSPENDIDA').map(e => e.regla).sort(),
    ['código 1202023 (grupo 12) (código propuesto)', 'equipo del cirujano que lo operó otro día']);
  assert.deepEqual(r.noCuentan.map(x => x.motivo), ['Agendamiento CONDICIONAL (no directo; sin especialidad reconocible: si era de oftalmología, revisa)']);
  assert.ok(r.avisos.some(a => a.startsWith('2 suspensiones contadas sin hora programada conocida')), JSON.stringify(r.avisos));
});
