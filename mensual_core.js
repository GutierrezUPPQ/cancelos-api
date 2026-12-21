/* CancelOS · Informe mensual por especialidad: cirugía mayor electiva directa programada y suspendida.
   Motor sin DOM (navegador y pruebas). Usa los lectores de ugcq_core.js (window.UGCQ).

   Reglas acordadas con la jefatura (noviembre 2026):
   - Programadas = cirugías mayores electivas directas REALIZADAS + SUSPENDIDAS, por día y especialidad.
   - Realizadas: registro de intervenciones de SITGEQ, Tipo "Cirugía Mayor" (manda SITGEQ) y Tipo de cirugía electiva
     directa. Oftalmología es la única especialidad en que también cuentan los "Electivo Condicional" (operativos).
   - Suspendidas: informe de suspensiones, CIRUGÍA MAYOR con agendamiento DIRECTO (en oftalmología también el condicional),
     en día hábil y horario institucional, aunque el paciente ya no figure en la tabla. Si ese mismo día se operó de forma
     electiva, cuenta como realizada. 1 por paciente y día.
   - Especialidad por PRESTACIÓN: código principal del acto (sin anestesia, imágenes ni procedimientos acompañantes),
     grupo del arancel → especialidad; menores de 15 años → Cir. Infantil; circuncisión según edad; amputaciones de
     extremidades → Cir. Adulto; homologaciones puntuales por código. Sin código: equipo del cirujano. */
(function (root) {
  'use strict';
  const U = root.UGCQ || (typeof require !== 'undefined' ? require('./ugcq_core.js') : null);

  const ESPECIALIDADES = [
    { id: 'ADU', nombre: 'Cir. Adulto' }, { id: 'INF', nombre: 'Cir. Infantil' }, { id: 'URO', nombre: 'Urología' },
    { id: 'OFT', nombre: 'Oftalmología' }, { id: 'GIN', nombre: 'Ginecología' }, { id: 'TRA', nombre: 'Traumatología' },
    { id: 'DEN', nombre: 'Dental' },
  ];
  const IDS = ESPECIALIDADES.map(e => e.id);
  const NOMBRE = Object.assign({ SIN: 'Sin especialidad' }, ...ESPECIALIDADES.map(e => ({ [e.id]: e.nombre })));
  const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

  const REGLAS_DEF = {
    edadInfantil: 15,
    // Grupo del arancel FONASA (2 primeros dígitos del código) → especialidad
    grupos: { '11': 'ADU', '12': 'OFT', '13': 'ADU', '14': 'ADU', '15': 'ADU', '16': 'ADU', '17': 'ADU', '18': 'ADU',
      '19': 'URO', '20': 'GIN', '21': 'TRA', '27': 'DEN' },
    // Con paciente menor de edadInfantil, estas especialidades pasan a Cir. Infantil
    pasaAInfantil: ['ADU', 'URO'],
    // Especialidades en que también cuentan los "Electivo Condicional" realizados
    condicionalesCuentan: ['OFT'],
    // Amputaciones de extremidades (grupo 21), menores y mayores
    amputacionesA: 'ADU',
    circuncision: { codigos: ['1902082'], menor: 'INF', mayor: 'URO' },
    // Códigos que acompañan a la cirugía y no la definen (además de los grupos 22 anestesia, 04 imágenes y 07 laboratorio)
    acompanantes: U.ACOMPANANTES_DEF.slice(),
    // Homologaciones puntuales que define el usuario: código → especialidad
    porCodigo: {},
  };
  const reglasCon = (r) => {
    const o = Object.assign({}, REGLAS_DEF, r || {});
    o.grupos = Object.assign({}, REGLAS_DEF.grupos, (r || {}).grupos || {});
    o.circuncision = Object.assign({}, REGLAS_DEF.circuncision, (r || {}).circuncision || {});
    o.porCodigo = Object.assign({}, (r || {}).porCodigo || {});
    return o;
  };

  const grupoDe = (codigo) => String(codigo || '').slice(0, 2);
  const conEdad = (edad) => edad != null && !isNaN(edad);

  // Código principal de un acto (ver ugcq_core.js), con los códigos acompañantes de las reglas del informe
  const codigoPrincipal = (codigos, texto, reglas) => U.codigoPrincipal(codigos, texto, reglasCon(reglas).acompanantes);

  // Especialidad de una prestación. Devuelve {esp, regla} o null si el código no basta (sin grupo, o circuncisión sin edad)
  function especialidadPorPrestacion(codigo, descripcion, edad, reglas) {
    const rg = reglasCon(reglas);
    const c = String(codigo || '');
    if (rg.porCodigo[c]) return { esp: rg.porCodigo[c], regla: `homologación del código ${c}` };
    if (/amputac/i.test(descripcion || '') && grupoDe(c) === '21') return { esp: rg.amputacionesA, regla: 'amputación de extremidad' };
    if (rg.circuncision.codigos.includes(c) || /circunc/i.test(descripcion || '')) {
      if (!conEdad(edad)) return null;
      return edad < rg.edadInfantil ? { esp: rg.circuncision.menor, regla: `circuncisión, < ${rg.edadInfantil} años` }
        : { esp: rg.circuncision.mayor, regla: `circuncisión, ≥ ${rg.edadInfantil} años` };
    }
    const base = rg.grupos[grupoDe(c)];
    if (!base) return null;
    if (rg.pasaAInfantil.includes(base) && conEdad(edad) && edad < rg.edadInfantil) return { esp: 'INF', regla: `código ${c}, < ${rg.edadInfantil} años` };
    return { esp: base, regla: `código ${c} (grupo ${grupoDe(c)})` };
  }

  const diasDelMes = (anio, mes) => new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  const clavePaciente = (run, nombre) => U.identidad(run, nombre).key;

  // Mes con más registros entre las fuentes cargadas: [{anio, mes, n}] ordenado por fecha
  function mesesDisponibles(fuentes) {
    const m = new Map();
    for (const r of [].concat((fuentes && fuentes.encuentros) || [], (fuentes && fuentes.suspensiones) || [])) {
      if (!r.fecha) continue;
      const k = r.fecha.slice(0, 7);
      m.set(k, (m.get(k) || 0) + 1);
    }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([k, n]) => ({ anio: Number(k.slice(0, 4)), mes: Number(k.slice(5, 7)), n }));
  }

  /* fuentes = { encuentros: registros de leerEncuentros, suspensiones: de leerSuspensiones, tabla: filas de parsearTablaPDF (opcional) }
     ajustes = { esp: {idEvento: 'ADU'|…}, excluir: {idEvento: true} }   reglas = ver REGLAS_DEF   opciones = horario y feriados (UGCQ) */
  function calcularMes(anio, mes, fuentes, ajustes, reglas, opciones) {
    const rg = reglasCon(reglas);
    const aj = Object.assign({ esp: {}, excluir: {} }, ajustes || {});
    const prefijo = `${anio}-${String(mes).padStart(2, '0')}-`;
    const nDias = diasDelMes(anio, mes);
    const encAll = ((fuentes && fuentes.encuentros) || []);
    const susAll = ((fuentes && fuentes.suspensiones) || []);
    const tablaAll = ((fuentes && fuentes.tabla) || []);
    const enc = encAll.filter(r => r.fecha && r.fecha.startsWith(prefijo));
    const sus = susAll.filter(s => s.fecha && s.fecha.startsWith(prefijo));
    const tabla = tablaAll.filter(t => t.fecha && t.fecha.startsWith(prefijo));
    const avisos = [];

    // Edad conocida de cada paciente (export o tabla de cualquier día)
    const edades = new Map();
    for (const r of encAll) if (conEdad(r.edad)) edades.set(clavePaciente(r.run, r.nombre), r.edad);
    for (const t of tablaAll) if (conEdad(t.edad) && !edades.has(clavePaciente(t.run, t.nombre))) edades.set(clavePaciente(t.run, t.nombre), t.edad);

    // 1) Especialidad automática de cada acto de cirugía mayor del mes
    const esMayor = (r) => r.interv === 'MAYOR' || r.interv === '?';
    const actos = enc.filter(esMayor).map(r => {
      const p = codigoPrincipal(r.codigos, r.realizadaTxt || r.intervencion, rg);
      const edad = conEdad(r.edad) ? r.edad : edades.get(clavePaciente(r.run, r.nombre));
      return { r, codigo: p.codigo, descripcion: p.descripcion || r.intervencion, edad, auto: especialidadPorPrestacion(p.codigo, p.descripcion || r.intervencion, edad, rg) };
    });
    // Equipo de cada cirujano: especialidad más frecuente de sus actos (para actos sin código y para revisar)
    const equipos = new Map();
    for (const a of actos) {
      if (!a.r.cirujano || !a.auto) continue;
      const k = U.norm(a.r.cirujano);
      const v = equipos.get(k) || {};
      v[a.auto.esp] = (v[a.auto.esp] || 0) + 1;
      equipos.set(k, v);
    }
    const equipoDe = (cirujano) => {
      const v = cirujano && equipos.get(U.norm(cirujano));
      if (!v) return null;
      const orden = Object.entries(v).sort((a, b) => b[1] - a[1]);
      return orden.length === 1 || orden[0][1] > orden[1][1] ? orden[0][0] : null;
    };

    const eventos = [], noCuentan = [];
    // "revisar" se decide con la especialidad automática: una decisión a mano no lo borra (queda como revisado)
    const evento = (base) => {
      const manual = aj.esp[base.id];
      const ev = Object.assign(base, { espAuto: base.esp, reglaAuto: base.regla, manual: !!manual });
      if (manual && NOMBRE[manual]) { ev.esp = manual; ev.regla = 'elegida a mano'; }
      if (aj.excluir[base.id]) { ev.excluido = true; }
      return ev;
    };

    // 2) Realizadas
    const vistos = new Set();
    const electivaDia = new Set();
    for (const a of actos.slice().sort((x, y) => (x.r.fecha + (x.r.hora || '')).localeCompare(y.r.fecha + (y.r.hora || '')))) {
      const r = a.r;
      let esp = a.auto ? a.auto.esp : null, regla = a.auto ? a.auto.regla : '';
      const eq = equipoDe(r.cirujano);
      if (!esp && eq) { esp = eq; regla = 'equipo del cirujano (el código no basta)'; }
      if (!esp) { esp = 'SIN'; regla = 'sin código reconocible ni cirujano conocido'; }
      const tipo = r.tipoCirugia;
      const electiva = tipo === 'ELECT' || tipo === 'AGREG' || tipo === 'COND';
      if (electiva) electivaDia.add(r.fecha + '|' + clavePaciente(r.run, r.nombre));
      const cuenta = tipo === 'ELECT' || tipo === 'AGREG' || (tipo === 'COND' && rg.condicionalesCuentan.includes(esp));
      const base = {
        fecha: r.fecha, dia: Number(r.fecha.slice(8, 10)), pabellon: r.pabellon, hora: r.hora, codigo: a.codigo,
        intervencion: a.descripcion, cirujano: r.cirujano, edad: a.edad, especialidadSitgeq: r.especialidad, tipoCirugia: r.tipoCirugiaTxt,
        inhabil: r.minHabil != null ? r.minHabil === 0 : !U.diaHabil(r.fecha, opciones),
        archivo: r.archivo, fila: r.filaArchivo, // para ubicar el registro en el export (sin nombres)
      };
      if (!cuenta) {
        if (tipo === 'COND') noCuentan.push(Object.assign({ id: r.id, tipo: 'REALIZADA', motivo: 'Electivo condicional (solo cuenta en oftalmología)' }, base, { esp }));
        continue;
      }
      const k = r.fecha + '|' + clavePaciente(r.run, r.nombre);
      if (vistos.has(k)) { noCuentan.push(Object.assign({ id: r.id, tipo: 'REALIZADA', motivo: 'Segundo acto electivo del mismo paciente el mismo día' }, base, { esp })); continue; }
      vistos.add(k);
      const ev = evento(Object.assign({ id: r.id, tipo: 'REALIZADA', esp, regla, condicional: tipo === 'COND' }, base));
      if (eq && eq !== esp) { ev.revisar = true; ev.motivoRevisar = `el equipo del cirujano sería ${NOMBRE[eq]}`; }
      if (esp === 'SIN') { ev.revisar = true; ev.motivoRevisar = 'sin especialidad: elegir a mano'; }
      if (r.interv === '?') ev.aviso = 'SITGEQ no indica si es cirugía mayor: se asumió mayor';
      eventos.push(ev);
    }
    if (enc.some(r => r.tipoCirugia === 'AGREG' && esMayor(r))) avisos.push('SITGEQ registra cirugías como "agregadas": se contaron como electivas directas.');

    // 3) Suspendidas
    const tablaDia = new Map();
    for (const t of tabla) tablaDia.set(t.fecha + '|' + clavePaciente(t.run, t.nombre), t);
    const susVistas = new Set();
    for (const s of sus) {
      const kp = clavePaciente(s.run, s.nombre);
      const k = s.fecha + '|' + kp;
      const edad = edades.get(kp);
      // Código propuesto (aunque venga escrito con puntos o guiones: "12.02.023")
      const codigos = U.codigosDeTexto(s.codigo);
      const codigo = codigos.find(U.defineEspecialidad) || codigos[0] || '';
      const auto = especialidadPorPrestacion(codigo, s.intervencion, edad, rg);
      // Especialidad: la del código propuesto; si no basta, el equipo del cirujano que lo operó otro día
      let esp, regla;
      if (auto) { esp = auto.esp; regla = auto.regla + ' (código propuesto)'; }
      else {
        const otro = enc.concat(encAll).find(r => clavePaciente(r.run, r.nombre) === kp && equipoDe(r.cirujano));
        const circ = rg.circuncision.codigos.includes(codigo) || /circunc/i.test(s.intervencion || '');
        if (otro) { esp = equipoDe(otro.cirujano); regla = 'equipo del cirujano que lo operó otro día'; }
        else if (circ) { esp = rg.circuncision.mayor; regla = 'circuncisión sin edad conocida: se asume adulto (revisar)'; }
        else { esp = 'SIN'; regla = 'sin código reconocible'; }
      }
      const base = { fecha: s.fecha, dia: Number(s.fecha.slice(8, 10)), codigo, intervencion: s.intervencion, edad,
        causal: [s.categoria, s.descripcion].filter(Boolean).join(' / '), agendamiento: s.agendamientoTxt, clase: s.intervTxt,
        archivo: s.archivo, fila: s.filaArchivo };
      const descartar = (motivo) => noCuentan.push(Object.assign({ id: s.id, tipo: 'SUSPENDIDA', motivo, esp }, base));
      if (s.interv !== 'MAYOR' && s.interv !== '?') { descartar(`No es cirugía mayor (${s.intervTxt || 'sin clase'})`); continue; }
      // Los "Electivo Condicional" de las especialidades en que cuentan (oftalmología) son programados: también al suspenderse
      const condComoDirecto = s.agend === 'CONDICIONAL' && rg.condicionalesCuentan.includes(esp);
      if (s.agend !== 'NORMAL' && !condComoDirecto) {
        descartar(`Agendamiento ${s.agendamientoTxt || '?'} (no directo${s.agend === 'CONDICIONAL' && esp === 'SIN' ? '; sin especialidad reconocible: si era de oftalmología, revisa' : ''})`);
        continue;
      }
      if (!U.diaHabil(s.fecha, opciones)) { descartar('Día no hábil (fin de semana o feriado)' + (s.descripcion ? '' : ', sin causal')); continue; }
      const t = tablaDia.get(k);
      if (t && t.hora && U.enHorarioHabil(s.fecha, t.hora, opciones) === false) { descartar(`Programado fuera de horario institucional (${t.hora})`); continue; }
      if (electivaDia.has(k)) { descartar('Se operó de forma electiva ese mismo día: cuenta como realizada'); continue; }
      if (susVistas.has(k)) { descartar('Segunda suspensión del mismo paciente el mismo día'); continue; }
      susVistas.add(k);
      const ev = evento(Object.assign({ id: s.id, tipo: 'SUSPENDIDA', esp, regla, condicional: s.agend === 'CONDICIONAL', horaDesconocida: !(t && t.hora) }, base));
      if (/revisar/.test(regla) || esp === 'SIN') { ev.revisar = true; ev.motivoRevisar = esp === 'SIN' ? 'sin especialidad: elegir a mano' : 'edad desconocida'; }
      eventos.push(ev);
    }

    // 4) Grilla por día y especialidad
    const vacio = () => Object.fromEntries(IDS.concat('SIN').map(e => [e, { prog: 0, susp: 0, real: 0 }]));
    const dias = {};
    for (let d = 1; d <= nDias; d++) dias[d] = vacio();
    for (const ev of eventos) {
      if (ev.excluido || !dias[ev.dia]) continue;
      const c = dias[ev.dia][ev.esp] || dias[ev.dia].SIN;
      c.prog++;
      if (ev.tipo === 'SUSPENDIDA') c.susp++; else c.real++;
    }
    const totales = vacio();
    for (let d = 1; d <= nDias; d++) for (const e of IDS.concat('SIN')) for (const k of ['prog', 'susp', 'real']) totales[e][k] += dias[d][e][k];
    const sumar = (lista) => lista.reduce((o, e) => ({ prog: o.prog + totales[e].prog, susp: o.susp + totales[e].susp, real: o.real + totales[e].real }), { prog: 0, susp: 0, real: 0 });
    const total = sumar(IDS), totalSinOft = sumar(IDS.filter(e => e !== 'OFT'));
    const pct = (c) => c.prog ? Math.round(c.susp * 1000 / c.prog) / 10 : 0;

    // 5) Oftalmología en horario inhábil (nota de la planilla)
    const oft = eventos.filter(ev => !ev.excluido && ev.tipo === 'REALIZADA' && ev.esp === 'OFT');
    const oftInhabil = oft.filter(ev => ev.inhabil);
    const porDiaOft = {};
    for (const ev of oftInhabil) { const o = porDiaOft[ev.fecha] || (porDiaOft[ev.fecha] = { directos: 0, condicionales: 0 }); o[ev.condicional ? 'condicionales' : 'directos']++; }
    const oftalmo = {
      operadosInhabil: oftInhabil.length,
      directos: oftInhabil.filter(ev => !ev.condicional).length,
      condicionales: oftInhabil.filter(ev => ev.condicional).length,
      porDia: porDiaOft,
      suspendidosInhabil: noCuentan.filter(x => x.tipo === 'SUSPENDIDA' && x.esp === 'OFT' && /no hábil|fuera de horario/.test(x.motivo)).length,
    };

    // 6) Programados de la tabla sin cirugía ni suspensión registrada (si se cargó la tabla)
    const conRegistro = new Set(enc.map(r => r.fecha + '|' + clavePaciente(r.run, r.nombre)).concat(sus.map(s => s.fecha + '|' + clavePaciente(s.run, s.nombre))));
    const sinRegistro = tabla.filter(t => t.agend === 'NORMAL' && U.diaHabil(t.fecha, opciones) && (t.run || t.nombre) && !conRegistro.has(t.fecha + '|' + clavePaciente(t.run, t.nombre)))
      .map(t => ({ fecha: t.fecha, pabellon: t.pabellon, hora: t.hora, operacion: t.operacion, cirujano: t.cirujano, edad: t.edad }));
    // Observaciones de la tabla que hablan de una suspensión que no está en el informe ("SUSPENDIDO 15/10", "SUSPENDIDO X 1").
    // Si la observación trae la fecha y es de un mes anterior, no corresponde a este informe.
    const suspInforme = new Set(susAll.map(s => clavePaciente(s.run, s.nombre)));
    for (const t of tabla) {
      const m = String(t.obs || '').match(/suspendid[oa]s?\b[^0-9/]{0,12}(\d{1,2})[-/.](\d{1,2})(?![0-9])/i);
      if (!/suspendid/i.test(t.obs || '') || suspInforme.has(clavePaciente(t.run, t.nombre))) continue;
      const donde = `Tabla del ${U.fmtFecha(t.fecha)} (${[t.pabellon, t.hora].filter(Boolean).join(' ') || 'pabellón ?'})`;
      if (m) {
        const dia = Number(m[1]), mesObs = Number(m[2]);
        if (mesObs !== mes || dia < 1 || dia > nDias) continue;
        avisos.push(`${donde}: la observación dice que se suspendió el ${String(dia).padStart(2, '0')}-${String(mes).padStart(2, '0')} y esa suspensión no está en el informe de suspensiones.`);
      } else avisos.push(`${donde}: la observación menciona una suspensión (sin fecha; puede ser de un mes anterior) que no está en el informe de suspensiones.`);
    }

    const sinHora = eventos.filter(ev => ev.tipo === 'SUSPENDIDA' && !ev.excluido && ev.horaDesconocida).length;
    if (sinHora) {
      avisos.push(`${sinHora} suspensi${sinHora > 1 ? 'ones contadas' : 'ón contada'} sin hora programada conocida (el paciente no figura en la tabla cargada): ` +
        'se asumió horario hábil. Si alguna era fuera de horario, márcala "No contar" en el detalle.');
    }
    if (!enc.length) avisos.push('No hay registro de intervenciones de este mes: las realizadas quedan en 0.');
    if (!sus.length) avisos.push('No hay suspensiones de este mes en los informes cargados: revisa que el informe cubra todo el mes.');
    // Último día del mes con datos (registro o suspensiones): la planilla se llena hasta ese día si el mes está en curso
    const ultimoDiaDatos = enc.concat(sus).reduce((m, x) => Math.max(m, Number(x.fecha.slice(8, 10))), 0);
    const fechasEnc = [...new Set(enc.map(r => r.fecha))].sort();
    const ultimoDia = fechasEnc.length ? Number(fechasEnc[fechasEnc.length - 1].slice(8, 10)) : 0;
    if (enc.length && ultimoDia < nDias - 3) avisos.push(`El registro de intervenciones llega hasta el ${ultimoDia}: ¿el mes está completo?`);
    const sinEsp = eventos.filter(ev => !ev.excluido && ev.esp === 'SIN').length;
    if (sinEsp) avisos.push(`${sinEsp} registro${sinEsp > 1 ? 's' : ''} sin especialidad: elige la especialidad a mano en "Para revisar".`);

    const controles = [
      { ok: total.prog === total.real + total.susp, texto: `Programadas (${total.prog}) = realizadas (${total.real}) + suspendidas (${total.susp})` },
      { ok: sinEsp === 0, texto: sinEsp ? `${sinEsp} registro(s) sin especialidad` : 'Todos los registros tienen especialidad' },
      { ok: totales.SIN.prog === 0, texto: 'Ningún registro fuera de las 7 especialidades' },
    ];

    return { anio, mes, nombreMes: MESES[mes - 1], nDias, dias, totales, total, totalSinOft, pct, eventos, noCuentan, sinRegistro, oftalmo, avisos, controles, ultimoDiaDatos };
  }

  // Valores D..Q de cada día para la planilla (Cir. Adulto, Cir. Infantil, Urología, Oftalmología, Ginecología, Traumatología, Dental)
  function valoresPlanilla(res) {
    const out = {};
    for (let d = 1; d <= res.nDias; d++) out[d] = [].concat(...IDS.map(e => [res.dias[d][e].prog, res.dias[d][e].susp]));
    return out;
  }
  function notasPlanilla(res) {
    const o = res.oftalmo;
    return [['S6', 'PACIENTES DE OFTALMOLOGÍA OPERADOS EN HORARIO INHABIL', { negrita: true }], ['S7', o.operadosInhabil, { grande: true }],
      ['S8', `(${o.directos} directos y ${o.condicionales} condicionales)`]];
  }

  // Hoja del mes con la misma disposición de la planilla (para pegar o usar suelta)
  function hojaMes(res, hospital) {
    const filas = [
      ['Numero de suspensiones de tabla quirúrgica de cirugía programadas (por cada especialidad) con horario institucional y pacientes institucionales y por especialidad'],
      [null, 'HOSPITAL :', null, null, hospital || '', null, null, null, null, null, 'MES :', res.nombreMes.toUpperCase()],
      [],
      ['DIA', 'TOTAL', null].concat(...ESPECIALIDADES.map(e => [e.nombre.toUpperCase(), null])),
      [null].concat(...Array(8).fill(['Programadas', 'Suspendidas'])),
    ];
    const v = valoresPlanilla(res);
    for (let d = 1; d <= res.nDias; d++) {
      const fila = v[d];
      const prog = fila.filter((_, i) => i % 2 === 0).reduce((a, b) => a + b, 0), susp = fila.filter((_, i) => i % 2 === 1).reduce((a, b) => a + b, 0);
      filas.push([d, prog, susp].concat(fila));
    }
    filas.push(['TOTAL', res.total.prog, res.total.susp].concat(...IDS.map(e => [res.totales[e].prog, res.totales[e].susp])));
    for (const [celda, valor] of notasPlanilla(res)) {
      const fila = Number(celda.slice(1)) - 1;
      while (filas.length <= fila) filas.push([]);
      filas[fila][18] = valor;
    }
    return filas;
  }

  const api = { ESPECIALIDADES, IDS, NOMBRE, MESES, REGLAS_DEF, reglasCon, codigoPrincipal, especialidadPorPrestacion,
    mesesDisponibles, calcularMes, valoresPlanilla, notasPlanilla, hojaMes, diasDelMes };
  root.MENSUAL = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
