# Informe mensual por especialidad — cirugía mayor electiva directa

Llena la **planilla anual "Suspensiones &lt;año&gt; Especialidad"** (una hoja por mes): por **día** y por **especialidad**,
cirugías mayores electivas directas **programadas** y **suspendidas** (Cir. Adulto, Cir. Infantil, Urología,
Oftalmología, Ginecología, Traumatología y Dental), con las columnas TOTAL y la fila TOTAL.

Dos formas de usarla, sin depender de Claude:

- **Archivo portátil** `dist/Informe_Mensual.html`: se abre con doble clic en Chrome o Edge, **sin internet y sin servidor**.
  Se descarga desde GitHub (botón "Download raw file"), desde la página web (botón "⬇ VERSIÓN PORTÁTIL", ruta `/mensual/portable`)
  o se arma con `python3 ugcq_portable.py --mensual dist/Informe_Mensual.html` (hay una prueba que avisa si quedó desactualizado).
- **Página web** `/mensual` del servidor CancelOS (enlaces "▸ INFORME MENSUAL" en la Torre de Control y en el Cierre diario UGCQ).

> Los archivos se leen **solo en el navegador**: ningún dato de pacientes llega a un servidor.
> En pantalla y en las descargas **no van nombres ni RUN**: cada registro se ubica por archivo y fila del export.

## Uso mensual (≈ 5 minutos)

1. Exportar desde SITGEQ, **del mes completo**:
   - **Registro de intervenciones** (export Excel de encuentros quirúrgicos): trae códigos, edad, cirujano y tiempo en horario hábil.
   - **Informe de suspensiones** (Excel), con causal y código de la intervención propuesta.
   - Opcional: **tabla quirúrgica del período** (PDF de varios días). Aporta edades y avisa de programados sin cirugía ni
     suspensión, y de observaciones que hablan de una suspensión que no está en el informe. **No sirve para contar
     programados**: es una foto al momento de descargarla y ya no trae a los suspendidos.
2. Arrastrarlos a la página junto con la **planilla anual** (Excel). Cada archivo se reconoce solo.
   Si dos archivos del mismo tipo cubren un mismo día, para ese día se usa el último cargado (no se suman).
3. Mirar **Para revisar**: casos en que la especialidad por prestación difiere del equipo del cirujano o falta la edad.
   Confirmar la propuesta o elegir otra especialidad (o "No contar", si es un error de registro). Lo decidido a mano queda marcado.
4. **"Llenar &lt;Mes&gt; en la planilla anual"**: descarga la misma planilla con la hoja del mes llena; todo lo demás queda igual.
   Alternativa: "Copiar días" deja las 14 columnas de especialidades listas para pegar en la celda D6 de la hoja del mes.
5. Opcional: **"Respaldo del mes (Excel)"**: hoja del mes con la disposición de la planilla, resumen, detalle de lo contado
   (con la regla que asignó la especialidad), lo que no se contó y por qué, programados sin registro y criterios.

## Reglas de conteo

| Qué | Cómo se cuenta |
|---|---|
| **Programadas** | realizadas + suspendidas, por día y especialidad |
| **Realizadas** | Registro de intervenciones: *Cirugía Mayor* (lo que dice SITGEQ) con tipo de cirugía *Electivo Normal*. Un paciente cuenta 1 vez por día. Urgencias, menores y procedimientos no se cuentan |
| Condicionales | Solo en **Oftalmología** los *Electivo Condicional* cuentan como programados: los realizados, también en horario inhábil; los suspendidos, solo en día y horario hábil |
| **Suspendidas** | Informe de suspensiones: *Cirugía Mayor* con agendamiento **directo** (en oftalmología también el condicional), en **día hábil** y dentro del horario institucional (por defecto, programada antes de las 17:00 de lunes a jueves y de las 16:00 el viernes, según la hora de la tabla cargada; si el paciente no figura en ella, se asume horario hábil y se avisa cuántas). Se cuentan aunque el paciente ya no esté en la tabla. 1 por paciente y día |
| Suspendido y operado el mismo día | Si la cirugía fue electiva, cuenta como **realizada**; si fue de urgencia, sigue contando como **suspendida** |
| Nota de oftalmología | Operados de oftalmología en horario inhábil (directos y condicionales), en S6:S8 de la hoja del mes |

**Especialidad por prestación** (no por el servicio): se toma el **código principal** del acto — el primero que no es
anestesia (grupo 22), imagen (04), laboratorio (07) ni un procedimiento que acompaña a la cirugía (monitoreo, cistoscopía…) —
y su grupo del arancel. En las suspensiones, el código de la intervención propuesta.

| Grupo | Especialidad |
|---|---|
| 12 | Oftalmología |
| 19 | Urología |
| 20 | Ginecología |
| 21 | Traumatología |
| 27 | Dental |
| 11, 13 a 18 | Cir. Adulto |

- **Menores de 15 años** → Cir. Infantil cuando la prestación es de Cir. Adulto o Urología (no en oftalmología, ginecología, traumatología ni dental).
- **Circuncisión**: menor de 15 años, Cir. Infantil; desde los 15, Urología.
- **Amputaciones** de extremidades (grupo 21), menores y mayores: Cir. Adulto. (La "amputación del cuello uterino" es ginecología).
- Si el código no basta, se usa el **equipo del cirujano**: la especialidad más frecuente de sus actos del mes.
- Todo es editable en *Reglas y configuración*: edad de corte, grupos, homologaciones por código, códigos acompañantes,
  horario hábil y feriados (los mismos del Cierre diario). Se guarda en el navegador.

## La planilla anual

- La hoja del mes se busca por **nombre** ("Enero ", "OCTUBRE"…: sin importar tildes, mayúsculas ni espacios); las filas de
  los días y la fila TOTAL, por **contenido** (columna "DIA"); las columnas, por el **rótulo** de cada especialidad.
- Se escriben las Programadas y Suspendidas de cada especialidad (D a Q) y, como **fórmulas con su valor ya calculado**,
  TOTAL Programadas = D+F+H+J+L+N+P, TOTAL Suspendidas = E+G+I+K+M+O+Q y la fila TOTAL = suma de los días.
  Así se corrigen fórmulas que venían mal en la plantilla (sumas que incluían las suspendidas o que no llegaban al día 31).
- Se conserva el formato de cada celda. Las fórmulas compartidas que tocan esas celdas se convierten en fórmulas propias,
  igual que lo haría Excel. El resto del libro (otras hojas, estilos, impresión) se copia byte a byte.
- Si el mes está en curso, se anotan solo los días que ya tienen datos.
- Excel recalcula todo al abrir el archivo (se quita la cadena de cálculo, como hace Excel al cambiar fórmulas).

Se verificó con la planilla real 2026: los 12 meses llenados en cadena y recalculados con LibreOffice, sin diferencias
entre los valores guardados y los recalculados, y con octubre igual al conteo revisado a mano.

## Archivos

- `mensual.html` — interfaz.
- `mensual_core.js` — motor del informe (sin DOM; se usa en el navegador y en las pruebas).
- `planilla_mensual.js` — llena la hoja del mes en la planilla anual (lectura y escritura del .xlsx sin librerías).
- Usa también `ugcq_core.js` (lectores de SITGEQ y de la tabla PDF, que ahora lee tablas de varios días),
  `ugcq_xlsx.js` y `vendor/pdfjs/`.
- `tests/mensual.test.js` y `tests/planilla_mensual.test.js` — pruebas con datos ficticios: `node --test tests/*.test.js`.
