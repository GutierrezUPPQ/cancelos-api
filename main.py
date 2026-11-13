"""
CancelOS IA v4 - API Python + Torre de Control
"""
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, Response
from fastapi.staticfiles import StaticFiles
from datetime import date, datetime, timedelta
import os, json, threading, urllib.request

app = FastAPI(title="CancelOS IA v4 API", version="4.0.0")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

# ═══════════════════════════════════════════════
# SERVIR TORRE DE CONTROL
# ═══════════════════════════════════════════════
def _html(nombre, fallback):
    path = os.path.join(os.path.dirname(__file__), nombre)
    if os.path.exists(path):
        with open(path, "r", encoding="utf-8") as f:
            contenido = f.read()
    else:
        contenido = fallback
    # no-store: el navegador siempre pide la version vigente tras cada deploy
    return HTMLResponse(contenido, headers={"Cache-Control": "no-store"})

@app.get("/torre", response_class=HTMLResponse)
def torre():
    return _html("index.html", "<h1>Torre de Control - archivo index.html no encontrado</h1>")

@app.get("/cma-app", response_class=HTMLResponse)
def cma_app():
    return _html("cma.html", "<h1>Modulo CMA - archivo cma.html no encontrado</h1>")

@app.get("/encuesta", response_class=HTMLResponse)
def encuesta():
    return _html("encuesta.html", "<h1>Encuesta CMA - archivo encuesta.html no encontrado</h1>")

@app.get("/alta", response_class=HTMLResponse)
def hoja_alta():
    return _html("alta.html", "<h1>Hoja de alta - archivo alta.html no encontrado</h1>")

@app.get("/ugcq", response_class=HTMLResponse)
def cierre_ugcq():
    return _html("ugcq.html", "<h1>Cierre UGCQ - archivo ugcq.html no encontrado</h1>")

@app.get("/mensual", response_class=HTMLResponse)
def informe_mensual():
    return _html("mensual.html", "<h1>Informe mensual - archivo mensual.html no encontrado</h1>")

def _js(nombre, cache="no-store"):
    with open(os.path.join(os.path.dirname(__file__), *nombre.split("/")), "rb") as f:
        return Response(f.read(), media_type="text/javascript", headers={"Cache-Control": cache})

# Motor de cotejo y lector de Excel: corren en el navegador, los archivos de pacientes nunca llegan al servidor
@app.get("/ugcq_core.js")
def ugcq_core():
    return _js("ugcq_core.js")

@app.get("/ugcq_xlsx.js")
def ugcq_xlsx():
    return _js("ugcq_xlsx.js")

@app.get("/mensual_core.js")
def mensual_core():
    return _js("mensual_core.js")

@app.get("/planilla_mensual.js")
def planilla_mensual():
    return _js("planilla_mensual.js")

@app.get("/vendor/pdfjs/{archivo}")
def pdfjs(archivo: str):
    if archivo not in ("pdf.min.mjs", "pdf.worker.min.mjs"):
        raise HTTPException(404, "No encontrado")
    return _js("vendor/pdfjs/" + archivo, "public, max-age=604800")

@app.get("/ugcq/portable")
def ugcq_portable_descarga():
    # Un solo archivo HTML para usar con doble clic, sin internet ni servidor
    from ugcq_portable import armar
    return Response(armar(), media_type="text/html",
                    headers={"Cache-Control": "no-store", "Content-Disposition": 'attachment; filename="Cierre_UGCQ.html"'})

@app.get("/mensual/portable")
def mensual_portable_descarga():
    # Informe mensual por especialidad en un solo archivo HTML (sin internet ni servidor)
    from ugcq_portable import armar
    return Response(armar("mensual"), media_type="text/html",
                    headers={"Cache-Control": "no-store", "Content-Disposition": 'attachment; filename="Informe_Mensual.html"'})

# ═══════════════════════════════════════════════
# MOTOR DE CALCULO
# ═══════════════════════════════════════════════
def cap(s): return min(float(s), 100.0)
def nivel(s):
    s = float(s)
    if s >= 80: return "CRITICO"
    if s >= 56: return "ALTO"
    if s >= 26: return "MEDIO"
    return "BAJO"
def anemia(hb):
    if not hb or float(hb) <= 0: return ""
    hb = float(hb)
    if hb < 8:  return "SEVERA"
    if hb < 10: return "MODERADA"
    if hb < 13: return "LEVE"
    return "SIN ANEMIA"

def score_caso(d):
    s = 0
    asa = str(d.get("asa","ASA II"))
    edad = int(d.get("edad", 0))
    mall = str(d.get("mallampati","Clase I"))
    sb   = int(d.get("stop_bang", 0))
    anti = bool(d.get("anticoag", False))
    hb   = float(d.get("hb_preop", 0) or 0)
    g72  = str(d.get("gate_72h","PASA"))
    g24  = str(d.get("gate_24h","PASA"))
    comp = str(d.get("complejidad","")).lower()
    tipo = str(d.get("tipo_cx","")).lower()
    asa_pts = {"ASA I":0,"ASA II":8,"ASA III":18,"ASA IV":30,"ASA V":40}
    s += asa_pts.get(asa, 0)
    if edad > 79: s += 15
    elif edad > 74: s += 10
    elif edad > 64: s += 6
    mall_pts = {"Clase I":0,"Clase II":4,"Clase III":8,"Clase IV":12}
    s += mall_pts.get(mall, 0)
    if sb >= 5: s += 8
    elif sb >= 3: s += 4
    if anti: s += 15
    if g72 == "NO PASA": s += 15
    if g24 == "NO PASA": s += 20
    if hb > 0:
        if hb < 8: s += 15
        elif hb < 10: s += 10
    if any(x in comp for x in ["alta","mayor","3"]): s += 12
    elif any(x in comp for x in ["media","2"]): s += 6
    if any(x in tipo for x in ["cardiaca","vascular","toracica"]): s += 15
    elif any(x in tipo for x in ["abdominal","ortopedica"]): s += 8
    riesgo = cap(s)
    niv = nivel(riesgo)
    acciones = {
        "CRITICO": "SUSPENDER: reagendar con evaluacion completa",
        "ALTO":    "LLAMAR HOY: cirujano + pabellon + UCI + anticoag",
        "MEDIO":   "REVISAR 24-48h: examenes + consentimiento + gates",
        "BAJO":    "CHECKLIST ESTANDAR: NPO + consentimiento + insumos"
    }
    prioridad = "URGENTE" if asa in ["ASA IV","ASA V"] else "PREFERENTE" if asa == "ASA III" else "ELECTIVA"
    return {"id_caso":d.get("id_caso",""),"riesgo_ia":riesgo,"nivel_riesgo":niv,"accion_ia":acciones[niv],"prioridad":prioridad,"anemia_grado":anemia(hb)}

def score_prediccion(d):
    asa_n = int(d.get("asa_num", 2))
    edad  = int(d.get("edad", 0))
    imc   = float(d.get("imc", 25) or 25)
    mall  = str(d.get("mallampati","Clase I"))
    sb    = int(d.get("stop_bang", 0))
    cardi = bool(d.get("cardiopatia", False))
    dm    = bool(d.get("dm", False))
    erc   = bool(d.get("erc", False))
    anti  = bool(d.get("anticoag", False))
    hb    = float(d.get("hb_preop", 0) or 0)
    anest = str(d.get("tipo_anestesia","General IOT"))
    dur   = int(d.get("duracion_min", 0))
    nvpo=0
    if sb>=3: nvpo+=20
    if cardi: nvpo+=15
    if dm: nvpo+=10
    if asa_n>=3: nvpo+=15
    if "IOT" in anest: nvpo+=20
    elif "LMA" in anest: nvpo+=15
    if dur>180: nvpo+=10
    nvpo=cap(nvpo)
    hipot=0
    if asa_n>=3: hipot+=20
    if edad>=75: hipot+=15
    if cardi: hipot+=20
    if imc>=35: hipot+=10
    if anti: hipot+=10
    if "Raquidea" in anest: hipot+=25
    elif "Epidural" in anest: hipot+=15
    hipot=cap(hipot)
    uci=0
    if asa_n==4: uci+=40
    elif asa_n==3: uci+=20
    if edad>=80: uci+=15
    if cardi: uci+=20
    if erc: uci+=15
    if dur>240: uci+=15
    if hb>0 and hb<8: uci+=10
    uci=cap(uci)
    rein=0
    if mall=="Clase IV": rein+=30
    elif mall=="Clase III": rein+=15
    if sb>=5: rein+=20
    if asa_n==4: rein+=20
    if cardi: rein+=10
    rein=cap(rein)
    delir=0
    if edad>=80: delir+=30
    elif edad>=70: delir+=15
    if dm: delir+=20
    if erc: delir+=15
    if asa_n>=3: delir+=10
    if dur>240: delir+=10
    delir=cap(delir)
    sang=0
    if anti: sang+=25
    if hb>0 and hb<10: sang+=15
    if dur>180: sang+=20
    if erc: sang+=10
    if asa_n>=3: sang+=10
    sang=cap(sang)
    def lvl(v,h=60,m=30): return "ALTO" if v>=h else "MODERADO" if v>=m else "BAJO"
    return {"id_caso":d.get("id_caso",""),"scores":{"nvpo":nvpo,"hipotension":hipot,"uci":uci,"reintubacion":rein,"delirium":delir,"sangrado":sang},"niveles":{"nvpo":lvl(nvpo),"hipotension":lvl(hipot),"uci":lvl(uci,40,20),"reintubacion":lvl(rein,40,20),"delirium":lvl(delir,40,20),"sangrado":lvl(sang)},"planes":{"profilaxis_nvpo":"Ondansetron+Dexametasona+Droperidol+TIVA" if nvpo>=60 else "Ondansetron+Dexametasona" if nvpo>=30 else "Sin profilaxis rutinaria","plan_hemodinamico":"Linea arterial+vasopresor PRE induccion" if hipot>=60 else "Precarga 500mL+efedrina disponible" if hipot>=30 else "Manejo estandar","plan_via_aerea":"VIDEOLARINGOSCOPIO+FIBROSCOPIO obligatorios" if mall=="Clase IV" else "Videolaringoscopio disponible" if mall=="Clase III" else "Manejo estandar","umbral_transfusion":"Hb <8 cardiaco" if cardi else "Hb <8" if asa_n>=3 else "Hb <7"}}

def score_anticoag(d):
    farm=str(d.get("farmaco",""))
    fecha=str(d.get("fecha_cx",str(date.today())))
    crcl=float(d.get("crcl",999) or 999)
    riesgo_te=str(d.get("riesgo_te",""))
    dias_map={"Warfarina":5,"Acenocumarol":4,"Clopidogrel":5,"Ticagrelor":5,"Prasugrel":7,"AAS":7}
    noac={"Apixaban","Rivaroxaban","Dabigatran"}
    dias=4 if farm in noac and crcl<50 else 2 if farm in noac else dias_map.get(farm,1)
    try:
        fecha_dt=date.fromisoformat(fecha)
        susp=(fecha_dt-timedelta(days=dias)).isoformat()
    except:
        susp="Calcular manualmente"
    return {"id_caso":d.get("id_caso",""),"farmaco":farm,"dias_suspension":dias,"fecha_suspension":susp,"bridging_indicado":"Alto" in riesgo_te,"alerta":f"Suspender {farm} el {susp} ({dias} dias antes)"}

def score_pbm(d):
    hb=float(d.get("hb_basal",0) or 0)
    peso=float(d.get("peso_kg",70) or 70)
    perdida=float(d.get("perdida_estimada_ml",0) or 0)
    u_est=int(d.get("unidades_estimadas",0) or 0)
    u_real=int(d.get("unidades_reales",0) or 0)
    volemia=peso*70
    perdida_pct=round(perdida/volemia*100,1) if volemia>0 else 0
    ahorradas=max(0,u_est-u_real)
    grado=anemia(hb)
    return {"id_caso":d.get("id_caso",""),"grado_anemia":grado,"volemia_estimada_ml":round(volemia),"perdida_pct":perdida_pct,"unidades_ahorradas":ahorradas,"ahorro_clp":ahorradas*250000,"recomendacion":{"SEVERA":"Optimizacion urgente: Fe IV + EPO + considerar posponer","MODERADA":"Fe IV + EPO si >4 semanas. Acido tranexamico intraop.","LEVE":"Fe oral/IV segun ferritina. Evaluar posponer si Hb<10 en cx mayor.","SIN ANEMIA":"Sin anemia. Acido tranexamico segun tipo de cirugia.","":"Sin datos de hemoglobina"}.get(grado,"")}

# ═══════════════════════════════════════════════
# MODULO CMA - CIRUGIA MAYOR AMBULATORIA
# Motor digital de la serie PSQ-CMA 00-04 v2.0 (agosto 2026)
# Semaforo de 4 dimensiones · matriz SAHOS · CASO LISTO (9.5.8)
# Gate 0 · Aldrete/PADSS · Apfel · QoR-15E · Etapa 9 (mejora)
# Apoya la decision clinica, no la reemplaza. Ver PROTOCOLO_CMA.md
# ═══════════════════════════════════════════════
def _h(lista, color, motivo): lista.append({"color": color, "motivo": motivo})
def _color_dim(h):
    colores = [x["color"] for x in h]
    return "ROJO" if "ROJO" in colores else "AMARILLO" if "AMARILLO" in colores else "VERDE"

def cma_matriz_sahos(d):
    # Matriz SAHOS 9.4.4: cinco dominios; el puntaje aislado no excluye
    sb    = int(d.get("stop_bang", 0) or 0)
    cpap  = str(d.get("cpap","no_aplica")).lower()          # adherente / variable / sin_cpap / no_aplica
    opio  = str(d.get("opioide_esperado","bajo")).lower()   # ninguno / bajo / moderado_alto
    anest = str(d.get("tipo_anestesia_cma","general_breve")).lower()  # local_regional / general_breve / general_prolongada
    vigil = str(d.get("vigilancia_postop","prevista")).lower()        # prevista / reforzada / insuficiente
    dom = {
        "stop_bang":  "VERDE" if sb <= 2 else "AMARILLO" if sb <= 4 else "ROJO",
        "cpap":       {"adherente":"VERDE","no_aplica":"VERDE","variable":"AMARILLO"}.get(cpap,"ROJO"),
        "opioide":    {"ninguno":"VERDE","bajo":"AMARILLO"}.get(opio,"ROJO"),
        "anestesia":  {"local_regional":"VERDE","general_breve":"AMARILLO"}.get(anest,"ROJO"),
        "vigilancia": {"prevista":"VERDE","reforzada":"AMARILLO"}.get(vigil,"ROJO"),
    }
    colores = list(dom.values())
    if "ROJO" in colores:
        res, cond = "ROJO", "Prevalece el rojo: Policlinico + validacion de vigilancia/rescate; otra modalidad si no se asegura alta segura"
    elif "AMARILLO" in colores:
        res, cond = "AMARILLO", "CMA condicionada solo tras evaluacion resolutiva del Policlinico, con mitigaciones y CPAP cuando corresponda"
    else:
        res, cond = "VERDE", "CMA estandar"
    return {"dominios": dom, "resultado": res, "conducta": cond}

def cma_dim_clinica(d):
    h = []
    asa  = str(d.get("asa","")).upper().replace("ASA","").strip()
    edad = int(d.get("edad", 0) or 0)
    if asa in ("IV","V"):
        _h(h,"ROJO",f"ASA {asa}: fuera de CMA electiva, salvo procedimiento menor con recursos verificados y decision documentada")
    elif asa == "III" and bool(d.get("descompensacion_aguda", False)):
        _h(h,"ROJO","ASA III inestable o descompensacion aguda: contraindicado")
    elif asa == "III" and bool(d.get("asa3_estable", False)) and bool(d.get("asa3_plan_escrito", False)):
        _h(h,"VERDE","ASA III estable, compensado y con plan escrito")
    elif asa == "III":
        _h(h,"AMARILLO","ASA III con duda, cambio reciente o sin plan escrito: nota resolutiva del Policlinico (G-D)")
    cfs = d.get("cfs", None)
    if cfs is None:
        if edad >= 65: _h(h,"AMARILLO","CFS no registrado: obligatorio en >=65 anos (Anexo B)")
    else:
        cfs = int(cfs)
        if cfs >= 6:   _h(h,"ROJO","CFS >=6: no apto CMA (excepcion institucional declarada, por capacidad local)")
        elif cfs == 5: _h(h,"AMARILLO","CFS 5: Policlinico + revision multidisciplinaria; prehabilitacion segun riesgo")
        elif cfs == 4: _h(h,"AMARILLO","CFS 4 vulnerable: evaluacion resolutiva del Policlinico; considerar prehabilitacion")
    imc = float(d.get("imc", 0) or 0)
    if imc >= 50:   _h(h,"ROJO","IMC >=50: fuera de la ruta CMA electiva local (excepcion institucional declarada)")
    elif imc >= 40: _h(h,"AMARILLO","IMC 40-50 ALTO RIESGO: nota resolutiva + ruta SAHOS + capacidad verificada por sede")
    elif imc >= 35: _h(h,"AMARILLO","IMC 35-40: nota resolutiva del Policlinico; cruzar via aerea, SAHOS, opioide y vigilancia")
    hba1c = float(d.get("hba1c", 0) or 0)
    if hba1c >= 9:  _h(h,"AMARILLO","HbA1c >=9%: evaluacion prioritaria (no contraindica ni clasifica ASA por si sola)")
    elif hba1c >= 8:_h(h,"AMARILLO","HbA1c 8-8,9%: revision y optimizacion sin diferimiento automatico")
    if bool(d.get("anticoag", False)) or bool(d.get("doble_antiagregacion", False)):
        _h(h,"AMARILLO","Anticoagulacion o doble antiagregacion: sin plan individual concordante el caso permanece NO LISTO")
    glp1r = str(d.get("glp1_riesgo","")).lower()
    if bool(d.get("glp1", False)) or glp1r:
        if glp1r in ("intermedio","alto"):
            _h(h,"AMARILLO",f"GLP-1 riesgo {glp1r}: plan del Policlinico; considerar dieta liquida 24 h" + ("; diferir electiva si persisten sintomas" if glp1r=="alto" else ""))
        else:
            _h(h,"VERDE","GLP-1 riesgo bajo: continuar por defecto, plan de ayuno individual")
    if bool(d.get("embarazo", False)): _h(h,"AMARILLO","Embarazo: evaluacion individual y decision documentada")
    epm = d.get("edad_postmenstrual_sem", None)
    if epm is not None and int(epm) < 60:
        _h(h,"AMARILLO","Ex prematuro <60 semanas postmenstruales: evaluacion pediatrico-anestesica resolutiva y capacidad verificada")
    sahos = None
    if int(d.get("stop_bang", 0) or 0) >= 3 or str(d.get("cpap","no_aplica")).lower() not in ("no_aplica",""):
        sahos = cma_matriz_sahos(d)
        if sahos["resultado"] == "ROJO":
            _h(h,"AMARILLO","Matriz SAHOS con componente ROJO: " + sahos["conducta"])
        elif sahos["resultado"] == "AMARILLO":
            _h(h,"AMARILLO","Matriz SAHOS amarilla: " + sahos["conducta"])
    return h, sahos

def cma_dim_quirurgica(d):
    h = []
    if not bool(d.get("en_cartera_activa", True)):
        _h(h,"ROJO","Procedimiento fuera de cartera ACTIVA: no se ofrece CMA (la continuidad historica no habilita)")
    dur = int(d.get("duracion_min", 0) or 0)
    if dur > 120: _h(h,"AMARILLO","Duracion esperada >120 min: exige paquete y franja horaria adecuadas (no es exclusion automatica)")
    if bool(d.get("riesgo_sangrado_dolor", False)):   _h(h,"AMARILLO","Riesgo de sangrado o dolor que exige plan especifico")
    if bool(d.get("implante_condiciona_alta", False)):_h(h,"AMARILLO","Implante o dispositivo que condiciona el alta")
    if bool(d.get("riesgo_via_aerea_postop", False)): _h(h,"ROJO","Riesgo de compromiso de via aerea posoperatorio")
    if bool(d.get("cuidados_exceden_sede", False)):   _h(h,"ROJO","Cuidados que la sede no puede entregar")
    return h

def cma_dim_social(d):
    h = []
    acomp = str(d.get("acompanante_24h","confirmado")).lower()
    if acomp in ("no","false","0"): _h(h,"ROJO","Sin adulto responsable por 24 h: requisito social irrenunciable")
    elif acomp == "sin_confirmar":  _h(h,"AMARILLO","Acompanante identificado pero sin confirmar")
    if not bool(d.get("transporte_seguro", True)): _h(h,"ROJO","Sin transporte seguro asegurado")
    if not bool(d.get("telefono_operativo", True)): _h(h,"ROJO","Sin telefono operativo: sin forma de contacto para seguimiento")
    compr = str(d.get("comprension","ok")).lower()
    if compr == "imposible": _h(h,"ROJO","Imposibilidad de comprender o cumplir el plan, aun con apoyo")
    elif compr == "con_apoyo": _h(h,"AMARILLO","Barrera idiomatica o comunicacional con apoyo disponible: habilitar interprete/apoyo")
    if bool(d.get("domicilio_distante", False)): _h(h,"AMARILLO","Domicilio distante: plan de contingencia compatible con el mapa de rescate")
    return h

def cma_dim_logistica(d):
    h = []
    if bool(d.get("falta_recurso_critico", False)):        _h(h,"ROJO","Falta un recurso critico")
    if bool(d.get("termino_fuera_horario_seguro", False)): _h(h,"ROJO","Termino proyectado fuera del horario seguro sin cama confirmada y aceptada")
    if not bool(d.get("red_rescate_operativa", True)):     _h(h,"ROJO","Sin cama de rescate ni acuerdo de traslado")
    if not bool(d.get("capacidad_fase_1_2", True)):        _h(h,"ROJO","Sin capacidad de Fase I y II en la jornada")
    if not bool(d.get("insumos_confirmados", True)):       _h(h,"AMARILLO","Recurso pendiente: requiere dueno y plazo antes de H4")
    if bool(d.get("capacidad_ajustada", False)):           _h(h,"AMARILLO","Capacidad ajustada que exige reordenar la tabla")
    return h

def score_cma_elegibilidad(d):
    clin, sahos = cma_dim_clinica(d)
    quir, soc, log = cma_dim_quirurgica(d), cma_dim_social(d), cma_dim_logistica(d)
    dims = {
        "clinico_anestesica": {"color": _color_dim(clin), "hallazgos": clin},
        "quirurgica":         {"color": _color_dim(quir), "hallazgos": quir},
        "social":             {"color": _color_dim(soc), "hallazgos": soc},
        "logistica":          {"color": _color_dim(log), "hallazgos": log},
    }
    colores = [v["color"] for v in dims.values()]
    if "ROJO" in colores:
        disp, accion = "NO ES CMA ELECTIVA", "Corta estadia u hospitalizacion desde el inicio. No se resuelve el dia de la cirugia"
    elif dims["clinico_anestesica"]["color"] == "AMARILLO":
        disp, accion = "ZONA AMARILLA CLINICO-ANESTESICA", "Derivar al Policlinico de Anestesiologia (G-D). El caso queda NO LISTO hasta nota resolutiva: apto, apto condicionado, diferir u otra modalidad"
    elif "AMARILLO" in colores:
        disp, accion = "AMARILLO NO CLINICO", "Resolver por el dueno RACI de cada dimension, con mitigacion y capacidad real documentadas"
    else:
        disp, accion = "AVANZA", "Declarar modalidad CMA y avanzar a preparacion (Etapa 3, compuertas H2-H4)"
    out = {
        "id_caso":     d.get("id_caso",""),
        "dimensiones": dims,
        "disposicion": disp,
        "accion":      accion,
        "regla":       "Ningun valor aislado decide por si solo: deciden la combinacion y la capacidad verificada de la sede. Una roja saca de la ruta; una amarilla detiene hasta nota resolutiva o mitigacion del dueno RACI"
    }
    if sahos: out["matriz_sahos"] = sahos
    return out

ELEMENTOS_CASO_LISTO = {  # seccion 9.5.8 - fuente unica: los once elementos
    "indicacion_modalidad":       "1. Indicacion quirurgica corroborada y modalidad definida",
    "criterios_cma":              "2. Cuatro dimensiones resueltas, sin roja ni amarilla clinico-anestesica abierta",
    "epa_nota_resolutiva":        "3. EPA vigente y nota resolutiva del Policlinico presente cuando hubo zona amarilla",
    "optimizacion_pbm":           "4. Optimizacion ejecutada, incluida compuerta PBM cuando aplique",
    "plan_farmacologico":         "5. Plan farmacologico individual documentado, unico y entregado por escrito",
    "examenes_interpretados":     "6. Examenes indicados revisados e interpretados, sin pendientes que cambien conducta",
    "consentimiento_cma":         "7. Consentimiento con intencion de alta el mismo dia y posibilidad de conversion",
    "acompanante_transporte":     "8. Acompanante adulto responsable 24 h confirmado y transporte seguro",
    "educacion_teachback":        "9. Educacion entregada con teach-back documentado",
    "logistica_paquete":          "10. Requisitos logisticos del paquete confirmados (Anexo L)",
    "red_rescate":                "11. Red de rescate de la jornada verificada (Anexos K y M.6)",
}

def score_caso_listo(d):
    faltantes = [desc for k, desc in ELEMENTOS_CASO_LISTO.items() if not bool(d.get(k, False))]
    listo = not faltantes
    return {
        "id_caso":   d.get("id_caso",""),
        "estado":    "CASO LISTO" if listo else "NO LISTO",
        "faltantes": faltantes,
        "accion":    "Declarar CASO LISTO con fecha, autor y vigencia; puede pasar a tabla definitiva" if listo
                     else "NO pasa a tabla definitiva: falta UN elemento = NO LISTO (seccion 9.5.8)",
        "nota":      "Cualquier cambio clinico posterior invalida la declaracion hasta nueva verificacion"
    }

def score_gate0(d):
    # Etapa 4 / H5: confirmacion, no reevaluacion (9.6.1 y 9.6.3)
    checks = {
        "identidad_sitio_consentimiento": "Identidad, procedimiento, sitio, lateralidad, consentimiento y marcacion",
        "ayuno_plan_individual":          "Ayuno cumplido segun plan individual (6 h / 2 h), ultima dosis registrada",
        "sin_cambio_clinico":             "Sin cambio clinico, farmacologico ni social desde el dia -1",
        "caso_listo_vigente":             "CASO LISTO vigente; ninguna duda antigua sin nota resolutiva",
        "acompanante_confirmado":         "Acompanante presente o con llegada segura confirmada; transporte asegurado",
        "capacidad_rescate":              "Capacidad de Fase I y II y red de rescate de la jornada confirmadas",
        "sign_in":                        "Sign-IN de la lista OMS ejecutado (Anexo F)",
    }
    bloqueadores = [desc for k, desc in checks.items() if not bool(d.get(k, False))]
    if not bloqueadores:
        return {"id_caso": d.get("id_caso",""), "resultado": "GATE 0 CERRADO", "bloqueadores": [],
                "accion": "Traslado a pabellon"}
    nuevo = bool(d.get("hallazgo_nuevo", False))
    return {
        "id_caso":      d.get("id_caso",""),
        "resultado":    "PAUSA CMA",
        "bloqueadores": bloqueadores,
        "decide":       "Anestesiologo del caso: proceder, mitigar, diferir o cambiar de modalidad (hallazgo nuevo del dia 0)" if nuevo
                        else "El caso permanece NO LISTO: Gate 0 no reemplaza al Policlinico. Suspension con causa codificada",
        "accion":       "No se induce anestesia con un bloqueador critico abierto. Registrar causa, hora y responsable (G-C)"
    }

def score_aldrete(d):
    # Fase I (9.8.2): transito a Fase II con >=9 sostenido 15 min y ningun parametro en 0
    def item(k): return max(0, min(2, int(d.get(k, 0) or 0)))
    items = {k: item(k) for k in ("actividad","respiracion","circulacion","conciencia","spo2")}
    total = sum(items.values())
    sostenido = bool(d.get("sostenido_15min", False))
    en_cero = [k for k, v in items.items() if v == 0]
    pasa = total >= 9 and not en_cero and sostenido
    motivo = [] if pasa else (
        ([f"dominio en 0: {', '.join(en_cero)}"] if en_cero else []) +
        (["total < 9"] if total < 9 else []) +
        ([] if sostenido or total < 9 or en_cero else ["falta sostener >= 15 min"])
    )
    return {"id_caso": d.get("id_caso",""), "aldrete": items, "total": total,
            "pasa_fase_2": pasa, "motivo_no_avance": motivo,
            "accion": "Transito a Fase II" if pasa else "No avanza: manejar dolor/NVPO/estabilidad y reevaluar; deterioro activa rescate"}

def score_padss(d):
    # Fase II (9.8.3): alta con PADSS >= 9/10, signos vitales = 2 y ningun dominio en 0
    def item(k): return max(0, min(2, int(d.get(k, 0) or 0)))
    items = {k: item(k) for k in ("signos_vitales","deambulacion","nvpo","dolor","sangrado")}
    total = sum(items.values())
    ped = bool(d.get("pediatrico", False))
    acomp = bool(d.get("acompanante_presente", False))
    bloqueos = []
    if total < 9: bloqueos.append("PADSS < 9")
    if items["signos_vitales"] < 2: bloqueos.append("signos vitales < 2")
    en_cero = [k for k, v in items.items() if v == 0]
    if en_cero: bloqueos.append("dominio en 0: " + ", ".join(en_cero))
    if not acomp: bloqueos.append("acompanante adulto no presente")
    apto = not bloqueos
    return {
        "id_caso": d.get("id_caso",""), "escala": "Ped-PADSS" if ped else "PADSS",
        "padss": items, "total": total, "apto_alta": apto, "bloqueos": bloqueos,
        "accion": "Cumple criterios objetivos: verificar los 8 deberes del alta (9.9.3) y ejecutar alta dentro del paquete" if apto
                  else "Bloqueo de alta: revision presencial por dominio (Anestesiologia: dolor/NVPO/sedacion/via aerea; Cirugia: sangrado/herida/dispositivos). Si persiste: observacion, conversion o rescate"
    }

def score_apfel(d):
    factores = {k: bool(d.get(k, False)) for k in ("sexo_femenino","no_fumador","antecedente_nvpo","opioides_postop")}
    p = sum(factores.values())
    riesgo = {0: "~10%", 1: "~21%", 2: "~39%", 3: "~61%", 4: "~79%"}[p]
    if p >= 3:   prof = "ALTO: tres o mas intervenciones de clases diferentes; considerar TIVA y tecnicas regionales; minimizar opioides"
    elif p == 2: prof = "INTERMEDIO: al menos dos intervenciones de clases diferentes; considerar una tercera y reducir riesgo basal"
    elif p == 1: prof = "BAJO: al menos dos intervenciones de clases diferentes; individualizar contraindicaciones"
    else:        prof = "BAJO: reducir riesgo basal; profilaxis segun procedimiento y consecuencias clinicas"
    return {"id_caso": d.get("id_caso",""), "apfel": p, "factores": factores, "riesgo_nvpo": riesgo,
            "profilaxis": prof, "nota": "El rescate debe usar una clase distinta de la profilaxis reciente"}

def score_qor15(d):
    # QoR-15E (Anexo D): 0-150, PASS >= 118, MCID = 6. Basal preop y a 24 h en adultos
    items = d.get("items", None)
    if items and len(items) == 15:
        total = sum(max(0, min(10, int(x or 0))) for x in items)
    else:
        total = max(0, min(150, int(d.get("total", 0) or 0)))
    basal = d.get("basal", None)
    out = {"id_caso": d.get("id_caso",""), "total": total, "pass_118": total >= 118,
           "interpretacion": "Recuperacion aceptable (PASS >= 118)" if total >= 118 else "Bajo umbral PASS: revisar dominios descendidos"}
    if basal is not None:
        delta = total - int(basal)
        out["basal"] = int(basal); out["delta"] = delta
        out["deterioro_mcid"] = delta <= -6
        if delta <= -6: out["interpretacion"] = f"Deterioro clinicamente importante (delta {delta} <= -6): evaluar y escalar segun senales de alarma"
    return out

# ── Etapa 9: mejora continua ──
# Cada caso deja un dato y cada falla deja un aprendizaje.
# Registro en memoria (se reinicia con cada deploy): la ficha clinica es la
# fuente primaria; para analisis historico usar /cma/mejora con el lote completo.
TIPOS_EVENTO_CMA = ["caso_cma","alta_mismo_dia","pernoctacion_no_planificada","conversion_hospitalizacion",
                    "suspension_dia0","pausa_cma","rescate_activado","evento_adverso",
                    "reconsulta_7d","readmision_30d","reoperacion_30d",
                    "seguimiento_24h_ok","seguimiento_24h_fallido","qor15_deterioro","alerta_cerrada"]
CAPAS_FALLA = ["seleccion","proceso","no_prevenible"]  # 9.11.1: toda pernoctacion no planificada se clasifica en 3 capas

# Persistencia: cada evento se anexa a disco (sobrevive reinicios; un redeploy
# de Railway borra el disco, por eso el respaldo opcional a Google Sheets via
# CMA_SHEETS_WEBHOOK). La ficha clinica sigue siendo la fuente primaria (O.5).
EVENTOS_FILE = os.path.join(os.path.dirname(__file__), "eventos_cma.jsonl")
_ev_lock = threading.Lock()

def _cargar_eventos():
    evs = []
    try:
        with open(EVENTOS_FILE, encoding="utf-8") as f:
            for linea in f:
                linea = linea.strip()
                if linea:
                    try: evs.append(json.loads(linea))
                    except Exception: pass
    except FileNotFoundError:
        pass
    return evs

def _guardar_evento(e):
    try:
        with _ev_lock, open(EVENTOS_FILE, "a", encoding="utf-8") as f:
            f.write(json.dumps(e, ensure_ascii=False) + "\n")
        return True
    except Exception:
        return False

def _enviar_sheets(e, hoja="EVENTOS_CMA"):
    # Respaldo durable en la planilla del equipo (Apps Script doPost, ver PROTOCOLO_CMA.md).
    # "hoja" le dice al script en que pestana anexar la fila (eventos, encuestas o registros).
    url = os.environ.get("CMA_SHEETS_WEBHOOK", "")
    if not url: return None
    try:
        carga = dict(e); carga["hoja"] = hoja
        req = urllib.request.Request(url, data=json.dumps(carga, ensure_ascii=False).encode("utf-8"),
                                     headers={"Content-Type": "application/json", "User-Agent": "CancelOS/4.3"})
        with urllib.request.urlopen(req, timeout=8) as r: r.read()
        return True
    except Exception:
        return False

EVENTOS_CMA = _cargar_eventos()

# ── Encuestas al paciente: QoR-15E basal y 24 h + control dia 7 ──
# El enlace lleva solo el id de episodio (seudonimizado, Anexo O.5): sin nombre ni RUT.
# Puntaje QoR-15E: items 1-10 directos, 11-15 invertidos (10 - respuesta del paciente).
# Prioridad segun reglas de la plataforma de seguimiento: P1 alarma explicita ·
# P2 QoR<118, caida >=6, solicita llamada o hallazgo no vital · P3 completa sin
# gatillos · GRIS incompleta (nunca equivale a evolucion normal). Cierre humano.
ENCUESTAS_FILE = os.path.join(os.path.dirname(__file__), "encuestas_cma.jsonl")
MOMENTOS_ENCUESTA = ("basal", "h24", "d7")

def _cargar_encuestas():
    encs = []
    try:
        with open(ENCUESTAS_FILE, encoding="utf-8") as f:
            for linea in f:
                linea = linea.strip()
                if linea:
                    try: encs.append(json.loads(linea))
                    except Exception: pass
    except FileNotFoundError:
        pass
    return encs

def _guardar_encuesta(e):
    try:
        with _ev_lock, open(ENCUESTAS_FILE, "a", encoding="utf-8") as f:
            f.write(json.dumps(e, ensure_ascii=False) + "\n")
        return True
    except Exception:
        return False

ENCUESTAS_CMA = _cargar_encuestas()

def _puntaje_qor(respuestas):
    if not isinstance(respuestas, list) or len(respuestas) != 15:
        return None
    total = 0
    for i, r in enumerate(respuestas):
        try: v = int(r)
        except (TypeError, ValueError): return None
        if v < 0 or v > 10: return None
        total += v if i < 10 else 10 - v
    return total

def _basal_de(id_caso):
    if not id_caso: return None
    for e in reversed(ENCUESTAS_CMA):
        if e.get("id_caso") == id_caso and e.get("momento") == "basal" and e.get("total") is not None:
            return e["total"]
    return None

def registrar_encuesta(d):
    momento = str(d.get("momento", ""))
    if momento not in MOMENTOS_ENCUESTA:
        return {"error": f"momento invalido: '{momento}'", "momentos_validos": list(MOMENTOS_ENCUESTA)}
    ahora = datetime.now()
    id_caso = str(d.get("id_caso", "")).strip()[:40]
    alarma = bool(d.get("alarma", False))
    llamada = bool(d.get("quiere_llamada", False))
    total = _puntaje_qor(d.get("respuestas")) if momento in ("basal", "h24") else None
    delta = None
    if momento == "h24" and total is not None:
        basal = _basal_de(id_caso)
        if basal is not None: delta = total - basal
    extra = {}
    if momento == "d7":
        try: extra["dolor_eva"] = max(0, min(10, int(d.get("dolor_eva")))) if d.get("dolor_eva") is not None else None
        except (TypeError, ValueError): extra["dolor_eva"] = None
        extra["herida_problema"] = bool(d.get("herida_problema", False))
        extra["reconsulta"] = bool(d.get("reconsulta", False))
        extra["actividad"] = str(d.get("actividad", ""))[:20]

    gatillos = []
    if momento == "h24":
        if total is None: gatillos = None  # GRIS
        else:
            if total < 118: gatillos.append("QoR bajo 118")
            if delta is not None and delta <= -6: gatillos.append("caida de 6 o mas vs basal")
    elif momento == "basal":
        if total is None: gatillos = None
    elif momento == "d7":
        if extra.get("reconsulta"): gatillos.append("consulto en urgencia")
        if extra.get("herida_problema"): gatillos.append("problema de herida")
        if extra.get("dolor_eva") is not None and extra["dolor_eva"] > 4: gatillos.append("dolor sobre 4 (EVA)")
    if llamada and gatillos is not None: gatillos.append("solicita llamada")
    if not id_caso and gatillos is not None: gatillos.append("sin id de episodio: conciliar")

    if alarma:
        prioridad, motivo = "P1", "Sintoma de alarma declarado: revision humana inmediata (la alarma prevalece sobre todo)"
    elif gatillos is None:
        prioridad, motivo = "GRIS", "Encuesta incompleta o sin puntaje: nunca se interpreta como evolucion normal"
    elif gatillos:
        prioridad, motivo = "P2", " · ".join(gatillos)
    else:
        prioridad, motivo = "P3", "Completa y sin gatillos"

    reg = {"id_caso": id_caso, "momento": momento, "fecha": str(ahora.date()), "hora": ahora.strftime("%H:%M:%S"),
           "total": total, "delta": delta, "prioridad": prioridad, "motivo": motivo,
           "alarma": alarma, "quiere_llamada": llamada,
           "comentario": str(d.get("comentario", ""))[:500], **extra}
    ENCUESTAS_CMA.append(reg)
    _guardar_encuesta(reg)
    _enviar_sheets({"tipo_registro": "encuesta", **reg})
    return {"registrado": True, "prioridad": prioridad,
            "mensaje": ("Gracias. Sus respuestas indican que el equipo debe contactarle: si ahora mismo se siente mal, "
                        "llame a Urgencia o al 131 (SAMU) sin esperar." if prioridad in ("P1", "P2")
                        else "¡Gracias! Sus respuestas quedaron registradas y el equipo las revisara.")}

# Referencias externas (BADS/GIRFT): comparativas, NUNCA metas locales automaticas (Anexo I).
# Solo el ingreso/pernoctacion no planificado <2% es estandar publicado (BADS/GIRFT);
# el resto son referencias institucionales provisorias informadas por literatura
# observacional, hasta contar con linea base local (Anexo I).
REFERENCIAS_CMA = {
    "pernoctacion_no_planificada": {"ref_pct": 2.0,  "fuente": "BADS/GIRFT (estandar publicado)"},
    "suspension_dia0":             {"ref_pct": 2.0,  "fuente": "referencia institucional provisoria"},
    "reconsulta_7d":               {"ref_pct": 3.0,  "fuente": "referencia institucional provisoria"},
    "readmision_30d":              {"ref_pct": 2.0,  "fuente": "referencia institucional provisoria"},
    "reoperacion_30d":             {"ref_pct": 1.0,  "fuente": "referencia institucional provisoria"},
    "conversion_hospitalizacion":  {"ref_pct": 2.0,  "fuente": "referencia institucional provisoria"},
}
ACCIONES_MEJORA = {
    "pernoctacion_no_planificada": "Clasificar cada caso en sus 3 capas (seleccion/proceso/no prevenible) y asignar una accion concreta con responsable y plazo (9.11.1)",
    "suspension_dia0":             "Auditar causa codificada por caso; reforzar compuertas H2-H4 y contacto del dia -1; revisar K7 y evitabilidad colegiada",
    "reconsulta_7d":               "Revisar educacion y teach-back, plan analgesico al alta y llamada de 24-48 h (K16)",
    "readmision_30d":              "Revision individual de cada evento aunque no genere senal estadistica (O.4); evaluar seleccion y paquete del procedimiento",
    "reoperacion_30d":             "Revision individual obligatoria; evaluar hemostasia, plan antitrombotico y criterios del paquete",
    "conversion_hospitalizacion":  "Auditar si la probabilidad de alta segura era adecuada al programar; ajustar seleccion o cartera si se repite",
}

def indicadores_cma(eventos, total_override=0):
    conteo = {t: 0 for t in TIPOS_EVENTO_CMA}
    pernoc_sin_capa, pernoc_capas = 0, {c: 0 for c in CAPAS_FALLA}
    for e in eventos:
        t = str(e.get("tipo_evento",""))
        if t in conteo: conteo[t] += 1
        if t == "pernoctacion_no_planificada":
            capa = str(e.get("capa",""))
            if capa in pernoc_capas: pernoc_capas[capa] += 1
            else: pernoc_sin_capa += 1
    total = int(total_override) or conteo["caso_cma"]
    indicadores, fuera_de_referencia = {}, []
    for t, ref in REFERENCIAS_CMA.items():
        if total <= 0:
            indicadores[t] = {"casos": conteo[t], "tasa_pct": None, "estado": "SIN DATOS",
                              "nota": "Un dato ausente nunca se interpreta como cero (Anexo I)"}
            continue
        tasa = round(conteo[t] / total * 100, 1)
        dentro = tasa <= ref["ref_pct"]
        indicadores[t] = {"casos": conteo[t], "tasa_pct": tasa,
                          "referencia_pct": ref["ref_pct"], "referencia_fuente": ref["fuente"],
                          "estado": "DENTRO DE REFERENCIA" if dentro else "SOBRE REFERENCIA",
                          "nota": "Referencia comparativa, no meta local automatica"}
        if not dentro: fuera_de_referencia.append(t)
    seg_total = conteo["seguimiento_24h_ok"] + conteo["seguimiento_24h_fallido"]
    k18 = {"contacto_efectivo": conteo["seguimiento_24h_ok"], "fallidos": conteo["seguimiento_24h_fallido"],
           "cobertura_pct": round(conteo["seguimiento_24h_ok"] / seg_total * 100, 1) if seg_total else None}
    plan = [{"indicador": t, "accion": ACCIONES_MEJORA[t]} for t in fuera_de_referencia]
    if pernoc_sin_capa:
        plan.append({"indicador": "pernoctacion_no_planificada",
                     "accion": f"{pernoc_sin_capa} pernoctacion(es) sin clasificar en 3 capas: clasificar antes de la revision semanal"})
    return {
        "total_casos_cma":       total if total > 0 else None,
        "indicadores":           indicadores,
        "alta_mismo_dia_k2":     {"casos": conteo["alta_mismo_dia"],
                                  "tasa_pct": round(conteo["alta_mismo_dia"] / total * 100, 1) if total > 0 else None},
        "seguridad_k13":         {"eventos_adversos": conteo["evento_adverso"], "rescates": conteo["rescate_activado"],
                                  "pausas_cma": conteo["pausa_cma"],
                                  "nota": "Todo evento grave tiene revision individual aunque no genere senal estadistica"},
        "continuidad_24h_k18":   k18,
        "qor15_deterioros_k19":  conteo["qor15_deterioro"],
        "analisis_falla_9111":   {"clasificadas": pernoc_capas, "sin_clasificar": pernoc_sin_capa},
        "fuera_de_referencia":   fuera_de_referencia,
        "plan_de_accion":        plan,
        "ciclo":                 "ACTUAR: cada falla genera una accion concreta con responsable y plazo; revisar en Comite CMA" if plan
                                 else ("VERIFICAR: dentro de referencias; mantener vigilancia diaria/semanal/mensual (O.3)" if total > 0
                                       else "SIN DATOS: registrar casos y eventos para construir linea base (>=10 puntos, O.4)")
    }

# ═══════════════════════════════════════════════
# ENDPOINTS
# ═══════════════════════════════════════════════
@app.get("/")
def root():
    return {"sistema":"CancelOS IA v4 API","hospital":"Hospital de Quilpue","version":"4.6.0","status":"operativo","torre":"/torre","cma_app":"/cma-app","hoja_alta":"/alta","cierre_ugcq":"/ugcq","informe_mensual":"/mensual","docs":"/docs","protocolo_cma":"serie PSQ-CMA 00-04 v2.0","endpoints":["/caso/score","/prediccion","/anticoag","/pbm","/caso/completo","/cma/elegibilidad","/cma/caso-listo","/cma/gate0","/cma/aldrete","/cma/padss","/cma/apfel","/cma/qor15","/cma/evento","/cma/indicadores","/cma/mejora","/cma/encuesta","/cma/encuestas","/cma/registro","/cma/episodio","/cma/pasada","/cma/exportar.csv","/encuesta"]}

@app.post("/caso/score")
def endpoint_score(body: dict):
    try: return score_caso(body)
    except Exception as e: raise Exception(str(e))

@app.post("/prediccion")
def endpoint_prediccion(body: dict):
    try: return score_prediccion(body)
    except Exception as e: raise Exception(str(e))

@app.post("/anticoag")
def endpoint_anticoag(body: dict):
    try: return score_anticoag(body)
    except Exception as e: raise Exception(str(e))

@app.post("/pbm")
def endpoint_pbm(body: dict):
    try: return score_pbm(body)
    except Exception as e: raise Exception(str(e))

@app.post("/caso/completo")
def endpoint_completo(body: dict):
    try:
        sc=score_caso(body)
        asa_n={"ASA I":1,"ASA II":2,"ASA III":3,"ASA IV":4,"ASA V":5}.get(str(body.get("asa","")),2)
        pred=score_prediccion({**body,"asa_num":asa_n})
        return {"id_caso":body.get("id_caso",""),"score":sc,"prediccion":pred}
    except Exception as e: raise Exception(str(e))

@app.post("/cma/elegibilidad")
def endpoint_cma_elegibilidad(body: dict):
    try:
        r = score_cma_elegibilidad(body)
        todo_verde = all(v.get("color") == "VERDE" for v in r.get("dimensiones", {}).values())
        r["via_verde"] = bool(todo_verde and r.get("disposicion") == "AVANZA")
        if r["via_verde"]:
            r["via_verde_nota"] = ("Cumple criterios de via verde (9.4.7, v2.1 propuesta): no requiere nota resolutiva "
                                   "del Policlinico. Mantiene H3, H4, Gate 0 y CASO LISTO; el anestesiologo del caso conserva "
                                   "la autoridad de detener el dia 0. Sujeta a aprobacion del comite.")
        return r
    except Exception as e: raise Exception(str(e))

@app.post("/cma/caso-listo")
def endpoint_cma_caso_listo(body: dict):
    try: return score_caso_listo(body)
    except Exception as e: raise Exception(str(e))

@app.post("/cma/gate0")
def endpoint_cma_gate0(body: dict):
    try: return score_gate0(body)
    except Exception as e: raise Exception(str(e))

@app.post("/cma/aldrete")
def endpoint_cma_aldrete(body: dict):
    try: return score_aldrete(body)
    except Exception as e: raise Exception(str(e))

@app.post("/cma/padss")
def endpoint_cma_padss(body: dict):
    try: return score_padss(body)
    except Exception as e: raise Exception(str(e))

@app.post("/cma/alta")  # alias historico de /cma/padss
def endpoint_cma_alta(body: dict):
    try: return score_padss(body)
    except Exception as e: raise Exception(str(e))

@app.post("/cma/apfel")
def endpoint_cma_apfel(body: dict):
    try: return score_apfel(body)
    except Exception as e: raise Exception(str(e))

@app.post("/cma/qor15")
def endpoint_cma_qor15(body: dict):
    try: return score_qor15(body)
    except Exception as e: raise Exception(str(e))

@app.post("/cma/evento")
def endpoint_cma_evento(body: dict):
    pin = os.environ.get("CMA_PIN", "")
    if pin and str(body.get("pin","")) != pin:
        return {"error": "PIN del equipo CMA requerido o incorrecto", "pin_requerido": True}
    tipo = str(body.get("tipo_evento",""))
    if tipo not in TIPOS_EVENTO_CMA:
        return {"error": f"tipo_evento invalido: '{tipo}'", "tipos_validos": TIPOS_EVENTO_CMA}
    ahora = datetime.now()
    evento = {"id_caso": body.get("id_caso",""), "tipo_evento": tipo, "detalle": str(body.get("detalle","")),
              "autor": str(body.get("autor","")), "fecha": str(ahora.date()), "hora": ahora.strftime("%H:%M:%S")}
    if tipo == "pernoctacion_no_planificada":
        evento["capa"] = str(body.get("capa",""))       # seleccion / proceso / no_prevenible
        evento["accion"] = str(body.get("accion",""))   # accion concreta con responsable y plazo
    EVENTOS_CMA.append(evento)
    out = {"registrado": evento, "eventos_registrados": len(EVENTOS_CMA), "persistido_en_disco": _guardar_evento(evento)}
    sheets = _enviar_sheets(evento)
    if sheets is not None: out["respaldado_en_sheets"] = sheets
    return out

@app.post("/cma/encuesta")
def endpoint_cma_encuesta(body: dict):
    # Publico: lo contesta el paciente desde el enlace. Solo id de episodio, sin datos personales.
    try:
        r = registrar_encuesta(body)
        if r.get("registrado") and ENCUESTAS_CMA:
            sheets = _enviar_sheets(ENCUESTAS_CMA[-1], "ENCUESTAS_CMA")
            if sheets is not None: r["respaldado_en_sheets"] = sheets
        return r
    except Exception as e: raise Exception(str(e))

@app.get("/cma/encuestas")
def endpoint_cma_encuestas(id_caso: str = ""):
    encs = [e for e in ENCUESTAS_CMA if not id_caso or e.get("id_caso") == id_caso]
    encs = list(reversed(encs))[:500]
    abiertas = {"P1": 0, "P2": 0, "GRIS": 0}
    for e in encs:
        if e.get("prioridad") in abiertas: abiertas[e["prioridad"]] += 1
    return {"total": len(encs), "colas": abiertas, "encuestas": encs,
            "nota": "Prioridad determinística y versionada; el cierre de cada alerta es humano. GRIS nunca equivale a evolucion normal."}

@app.get("/cma/indicadores")
def endpoint_cma_indicadores(total_casos: int = 0):
    try: return indicadores_cma(EVENTOS_CMA, total_casos)
    except Exception as e: raise Exception(str(e))

@app.post("/cma/mejora")
def endpoint_cma_mejora(body: dict):
    # Version sin estado del loop: recibe el lote completo (ej. exportado de la planilla del mes)
    try: return indicadores_cma(body.get("eventos", []) or [], int(body.get("total_casos", 0) or 0))
    except Exception as e: raise Exception(str(e))


# ── Episodio CMA: un solo hilo por paciente ──
# Cada herramienta puede dejar su resultado en el episodio (registro de etapa). El episodio
# junta registros + eventos + encuestas por id_caso y deriva lo que esta pendiente: la
# llamada de 24-48 h, las encuestas de 24 h y dia 7, las alarmas P1/P2 sin cierre humano y el
# cierre a 30 dias con causa (etapa 8 del protocolo). Sigue sin nombre ni RUT (O.5).
ETAPAS_REGISTRO = ["elegibilidad","caso_listo","gate0","aldrete","padss","alta","cierre_30d"]
CAUSAS_CIERRE_30D = ["sin_eventos","reconsulta","readmision","reoperacion","evento_adverso","incontactable","otro"]
REGISTROS_FILE = os.path.join(os.path.dirname(__file__), "registros_cma.jsonl")

def _cargar_registros():
    regs = []
    try:
        with open(REGISTROS_FILE, encoding="utf-8") as f:
            for linea in f:
                linea = linea.strip()
                if linea:
                    try: regs.append(json.loads(linea))
                    except Exception: pass
    except FileNotFoundError:
        pass
    return regs

def _guardar_registro(r):
    try:
        with _ev_lock, open(REGISTROS_FILE, "a", encoding="utf-8") as f:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
        return True
    except Exception:
        return False

REGISTROS_CMA = _cargar_registros()

def _ts(x):
    # "fecha hora" -> datetime; tolera registros antiguos sin hora
    try: return datetime.strptime(f"{x.get('fecha','')} {x.get('hora','00:00:00')}", "%Y-%m-%d %H:%M:%S")
    except Exception:
        try: return datetime.strptime(str(x.get("fecha","")), "%Y-%m-%d")
        except Exception: return None

def _linea_de_tiempo(id_caso):
    items = []
    for r in REGISTROS_CMA:
        if r.get("id_caso") == id_caso:
            items.append({"clase":"registro","tipo":r.get("etapa"),"resumen":r.get("resumen",""),
                          "autor":r.get("autor",""),"fecha":r.get("fecha"),"hora":r.get("hora"),"detalle":r.get("detalle")})
    for e in EVENTOS_CMA:
        if e.get("id_caso") == id_caso:
            items.append({"clase":"evento","tipo":e.get("tipo_evento"),"resumen":e.get("detalle",""),
                          "autor":e.get("autor",""),"fecha":e.get("fecha"),"hora":e.get("hora"),
                          "detalle":{k:e[k] for k in ("capa","accion") if k in e} or None})
    for q in ENCUESTAS_CMA:
        if q.get("id_caso") == id_caso:
            res = f"QoR-15E {q['total']}/150" if q.get("total") is not None else "sin puntaje"
            if q.get("delta") is not None: res += f" · cambio {q['delta']}"
            items.append({"clase":"encuesta","tipo":f"encuesta_{q.get('momento')}","resumen":res,
                          "autor":"paciente","fecha":q.get("fecha"),"hora":q.get("hora"),
                          "detalle":{"prioridad":q.get("prioridad"),"motivo":q.get("motivo"),
                                     "alarma":q.get("alarma"),"quiere_llamada":q.get("quiere_llamada")}})
    items.sort(key=lambda x: _ts(x) or datetime.min)
    return items

def _pendientes(id_caso, linea, ahora=None):
    ahora = ahora or datetime.now()
    alta = next((_ts(x) for x in linea if (x["clase"]=="registro" and x["tipo"]=="alta")
                 or (x["clase"]=="evento" and x["tipo"]=="alta_mismo_dia")), None)
    tipos_ev = [x["tipo"] for x in linea if x["clase"]=="evento"]
    etapas   = [x["tipo"] for x in linea if x["clase"]=="registro"]
    pend = []
    # Alarmas P1/P2 sin cierre humano posterior
    ult_cierre = max([_ts(x) for x in linea if x["clase"]=="evento" and x["tipo"]=="alerta_cerrada"] or [None], key=lambda d: d or datetime.min)
    for x in linea:
        if x["clase"]=="encuesta" and (x["detalle"] or {}).get("prioridad") in ("P1","P2"):
            t = _ts(x)
            if not ult_cierre or (t and t > ult_cierre):
                pend.append({"que": f"alarma_{x['detalle']['prioridad']}", "urgencia": 1 if x['detalle']['prioridad']=="P1" else 2,
                             "texto": f"Encuesta {x['tipo'].replace('encuesta_','')} con prioridad {x['detalle']['prioridad']}: llamar y cerrar la alerta"})
    if alta:
        horas = (ahora - alta).total_seconds() / 3600
        if horas >= 24 and not any(t in ("seguimiento_24h_ok","seguimiento_24h_fallido") for t in tipos_ev):
            pend.append({"que":"llamada_24_48h","urgencia": 2 if horas > 48 else 3,
                         "texto": "Llamada de 24-48 h no registrada" + (" (vencida)" if horas > 48 else "")})
        contest = {x["tipo"] for x in linea if x["clase"]=="encuesta" and (x["detalle"] or {}).get("prioridad") != "GRIS"}
        if horas >= 24 and "encuesta_h24" not in contest:
            pend.append({"que":"encuesta_24h","urgencia":3,"texto":"Encuesta de 24 h sin respuesta completa (reenviar enlace; incontactable no es evolucion normal)"})
        if horas >= 24*7 and "encuesta_d7" not in contest:
            pend.append({"que":"encuesta_d7","urgencia":4,"texto":"Encuesta del dia 7 sin respuesta"})
        if horas >= 24*30 and "cierre_30d" not in etapas:
            pend.append({"que":"cierre_30d","urgencia":4,"texto":"Episodio sin cierre a 30 dias con causa codificada"})
    if not alta and "gate0" in etapas and "padss" not in etapas and "alta" not in etapas:
        t0 = next((_ts(x) for x in linea if x["clase"]=="registro" and x["tipo"]=="gate0"), None)
        if t0 and (ahora - t0).total_seconds() > 24*3600:
            pend.append({"que":"sin_alta_registrada","urgencia":3,"texto":"Gate 0 cerrado hace mas de 24 h y sin alta ni pernoctacion registradas"})
    pend.sort(key=lambda x: x["urgencia"])
    return alta, pend

def episodio_cma(id_caso):
    linea = _linea_de_tiempo(id_caso)
    alta, pend = _pendientes(id_caso, linea)
    etapas = [x["tipo"] for x in linea if x["clase"]=="registro"]
    return {"id_caso": id_caso, "n_items": len(linea),
            "ultima_etapa": etapas[-1] if etapas else None,
            "alta": alta.strftime("%Y-%m-%d %H:%M") if alta else None,
            "cerrado_30d": "cierre_30d" in etapas,
            "pendientes": pend, "linea_de_tiempo": linea,
            "nota": "El episodio junta registros, eventos y encuestas por codigo de caso. La ficha clinica sigue siendo la fuente primaria."}

def pasada_del_dia(dias=45):
    ahora = datetime.now()
    ids = []
    for coleccion in (REGISTROS_CMA, EVENTOS_CMA, ENCUESTAS_CMA):
        for x in coleccion:
            i = x.get("id_caso")
            if i and i not in ids:
                t = _ts(x)
                if t and (ahora - t).days <= dias: ids.append(i)
    filas, resumen = [], {"P1":0,"P2":0,"llamadas_pendientes":0,"encuestas_sin_respuesta":0,"cierres_pendientes":0,"episodios":0}
    for i in ids:
        linea = _linea_de_tiempo(i)
        alta, pend = _pendientes(i, linea, ahora)
        etapas = [x["tipo"] for x in linea if x["clase"]=="registro"]
        if "cierre_30d" in etapas and not pend: continue
        ques = [p["que"] for p in pend]
        resumen["episodios"] += 1
        resumen["P1"] += "alarma_P1" in ques; resumen["P2"] += "alarma_P2" in ques
        resumen["llamadas_pendientes"] += "llamada_24_48h" in ques
        resumen["encuestas_sin_respuesta"] += ("encuesta_24h" in ques) + ("encuesta_d7" in ques)
        resumen["cierres_pendientes"] += "cierre_30d" in ques
        ult = linea[-1] if linea else None
        filas.append({"id_caso": i, "ultima_etapa": etapas[-1] if etapas else None,
                      "ultimo_movimiento": f"{ult['fecha']} {ult['hora'] or ''}".strip() if ult else None,
                      "alta": alta.strftime("%Y-%m-%d") if alta else None,
                      "pendientes": pend, "urgencia": min([p["urgencia"] for p in pend] or [9])})
    filas.sort(key=lambda f: (f["urgencia"], f["ultimo_movimiento"] or ""))
    return {"fecha": str(ahora.date()), "resumen": resumen, "episodios": filas,
            "orden": "P1 primero, luego P2, llamadas vencidas, encuestas y cierres; el cierre de cada alerta es humano."}

@app.post("/cma/registro")
def endpoint_cma_registro(body: dict):
    pin = os.environ.get("CMA_PIN", "")
    if pin and str(body.get("pin","")) != pin:
        return {"error": "PIN del equipo CMA requerido o incorrecto", "pin_requerido": True}
    etapa = str(body.get("etapa",""))
    if etapa not in ETAPAS_REGISTRO:
        return {"error": f"etapa invalida: '{etapa}'", "etapas_validas": ETAPAS_REGISTRO}
    id_caso = str(body.get("id_caso","")).strip()
    if not id_caso:
        return {"error": "id_caso requerido: el episodio se identifica solo por su codigo (sin nombre ni RUT)"}
    detalle = body.get("detalle") if isinstance(body.get("detalle"), dict) else {}
    if etapa == "cierre_30d" and str(detalle.get("causa","")) not in CAUSAS_CIERRE_30D:
        return {"error": "cierre_30d requiere detalle.causa", "causas_validas": CAUSAS_CIERRE_30D}
    ahora = datetime.now()
    reg = {"id_caso": id_caso, "etapa": etapa, "resumen": str(body.get("resumen",""))[:300],
           "detalle": detalle, "autor": str(body.get("autor","")), "fecha": str(ahora.date()), "hora": ahora.strftime("%H:%M:%S")}
    REGISTROS_CMA.append(reg)
    out = {"registrado": reg, "registros": len(REGISTROS_CMA), "persistido_en_disco": _guardar_registro(reg)}
    sheets = _enviar_sheets({k: (json.dumps(v, ensure_ascii=False) if isinstance(v, dict) else v) for k, v in reg.items()}, "REGISTROS_CMA")
    if sheets is not None: out["respaldado_en_sheets"] = sheets
    out["episodio"] = episodio_cma(id_caso)
    return out

@app.get("/cma/episodio")
def endpoint_cma_episodio(id_caso: str = ""):
    if not id_caso.strip(): return {"error": "id_caso requerido"}
    return episodio_cma(id_caso.strip())

@app.get("/cma/pasada")
def endpoint_cma_pasada(dias: int = 45):
    return pasada_del_dia(max(1, min(int(dias), 365)))

@app.get("/cma/exportar.csv")
def endpoint_cma_exportar(que: str = "eventos"):
    # Puente de nivel 1 con el sistema oficial: planilla plana, solo con codigo de caso.
    import csv, io
    from fastapi.responses import Response
    fuentes = {"eventos": EVENTOS_CMA, "encuestas": ENCUESTAS_CMA, "registros": REGISTROS_CMA}
    if que not in fuentes: return {"error": "que debe ser eventos, encuestas o registros"}
    filas = fuentes[que]
    columnas = []
    for f in filas:
        for k in f:
            if k not in columnas and k != "respuestas": columnas.append(k)
    buf = io.StringIO(); w = csv.DictWriter(buf, fieldnames=columnas, extrasaction="ignore"); w.writeheader()
    for f in filas:
        w.writerow({k: (json.dumps(v, ensure_ascii=False) if isinstance(v, (dict, list)) else v) for k, v in f.items()})
    return Response(content="﻿" + buf.getvalue(), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="cma_{que}_{date.today()}.csv"'})

# ═══════════════════════════════════════════════
# PROXY ENDPOINT — Railway llama a Google Sheets
# El browser llama a Railway, no a Google directamente
# ═══════════════════════════════════════════════
import urllib.request

SHEETS_URL = "https://script.google.com/macros/s/AKfycbzpAeHGzppGEByyobGkQLLIbtKAjVzWPK2Jp3lE-7aLLBCM3Wav6c6ZHXzvKkcqVPwF/exec"

@app.get("/casos")
def get_casos():
    try:
        req = urllib.request.Request(SHEETS_URL, headers={"User-Agent": "CancelOS/4.0"})
        with urllib.request.urlopen(req, timeout=15) as r:
            data = json.loads(r.read().decode())
            return data
    except Exception as e:
        return {"casos": [], "error": str(e), "timestamp": str(date.today()), "hospital": "Hospital de Quilpue"}
