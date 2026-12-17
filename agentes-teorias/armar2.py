import json, re, unicodedata, os
from docx import Document
from docx.shared import Pt

D = r'C:\Users\Brayan Lozano\AppData\Local\Temp\claude\9896105a726a5fe4\fb9b83be-1b9d-42cf-8adb-61e12488ef8c\scratchpad'
SALIDA = r'C:\Users\Brayan Lozano\Desktop\Desarrollo\Recursos html diepo\teorias-profundizadas-codex-haiku.docx'
TEMAS = {(1,1):'Administración y gestión del servicio público',(1,2):'Proceso administrativo aplicado al servicio',
 (1,3):'Organización institucional y enfoques administrativos',(1,4):'Recursos para la prestación del servicio de Policía',
 (2,1):'Diagnóstico estratégico y gestión del cambio',(2,2):'Actores clave y su impacto en la administración estratégica',
 (2,3):'Diseño y desarrollo de estrategias organizacionales',(2,4):'Seguridad y administración en contextos institucionales'}
UNIDAD = {1:'Unidad 1 — Fundamentos administrativos para la organización del servicio de Policía',2:'Unidad 2 — Administración estratégica'}
RANGO = {'alta':0,'media':1,'baja':2,'ninguna':3}

def norm(s):
    s = unicodedata.normalize('NFKD', s or '').encode('ascii','ignore').decode().lower()
    return re.sub(r'[^a-z0-9]+',' ',s).strip()

def textos(o):
    if isinstance(o,str): yield o
    elif isinstance(o,dict):
        for v in o.values(): yield from textos(v)
    elif isinstance(o,list):
        for v in o: yield from textos(v)

def guion_norm(u,t):
    raw = open(f'{D}\\Guion_U{u}_T{t}.txt',encoding='utf8',errors='ignore').read()
    try: raw = ' '.join(textos(json.loads(raw)))
    except Exception: pass
    return norm(raw)

doc = Document(); doc.styles['Normal'].font.name='Calibri'; doc.styles['Normal'].font.size=Pt(11)
def p(t,bold=False,italic=False):
    par=doc.add_paragraph(); r=par.add_run(t); r.bold=bold; r.italic=italic; return par
def campo(rot,txt):
    if txt:
        par=doc.add_paragraph(); par.add_run(rot+': ').bold=True; par.add_run(str(txt))

data=[]; faltan=[]
for (u,t),nombre in TEMAS.items():
    cur=json.load(open(f'{D}\\prof2\\cur_U{u}_T{t}.json',encoding='utf8'))
    gp=f'{D}\\prof2\\gui_U{u}_T{t}.json'
    gui={}
    if os.path.exists(gp):
        for g in json.load(open(gp,encoding='utf8')): gui[norm(g['teoria'])]=g
    else: faltan.append((u,t))
    gn=guion_norm(u,t)
    for s in cur['subtemas']:
        for x in s['teorias']:
            if re.search(r'wikipedia|openstax|sagepub|pressbooks|studylib|encyclop',x.get('enlace') or '',re.I): x['verificada_en_web']=False
            g=gui.get(norm(x['teoria']))
            if g is None:
                k=[v for kk,v in gui.items() if kk[:25]==norm(x['teoria'])[:25]]; g=k[0] if k else None
            x['_g']=g; x['_ok']=bool(g and (not g.get('evidencia') or norm(g['evidencia']) in gn))
    data.append((u,t,nombre,cur))

todas=[x for _,_,_,c in data for s in c['subtemas'] for x in s['teorias']]
verif=sum(1 for x in todas if x.get('verificada_en_web'))
con_g=[x for x in todas if x['_g']]
ev=[x for x in con_g if x['_g'].get('evidencia')]; evok=[x for x in ev if x['_ok']]
niv={}
for x in con_g: niv[x['_g']['nivel']]=niv.get(x['_g']['nivel'],0)+1
fuentes={}
for x in todas: fuentes[x.get('fuente','?')]=fuentes.get(x.get('fuente','?'),0)+1

doc.add_heading('Teorías de la administración por estructura del syllabus — versión profundizada',0)
p('Curso: Fundamentos de Administración · Tecnología en Gestión del Servicio de Policía',italic=True)

doc.add_heading('1. Propósito y método',1)
p('Para cada subtema del syllabus se buscaron teorías con fichas profundas: contexto, conceptos clave, desarrollo, aplicación al servicio de Policía, críticas y relación con otras teorías. '
  'Haiku (un agente por tema) y Codex (gpt-5.6-luna, con búsqueda web, una corrida por tema) buscaron de forma independiente; Opus curó y fusionó ambas búsquedas (3 a 4 teorías por subtema, descartando lo que no aterriza); '
  'y Haiku comparó cada tema con su guion. Cada teoría lleva tres marcas: «Búsqueda» (quién la encontró), «Web» (si la obra se confirmó) y «Guion» (nivel frente al guion del tema).')
p(f'Control: {len(todas)} teorías; búsqueda ' + ', '.join(f'{k}: {v}' for k,v in fuentes.items()) + f'; {verif} con obra confirmada en la web. '
  f'Comparadas con guion: {len(con_g)}; niveles ' + ', '.join(f'{k} {v}' for k,v in sorted(niv.items(),key=lambda a:RANGO.get(a[0],9))) + f'. Evidencias literales en el guion: {len(evok)} de {len(ev)}.')
if faltan: p('Sin comparación con guion por falta de resultado: ' + ', '.join(f'U{u}-T{t}' for u,t in faltan) + '.',italic=True)

doc.add_heading('2. Teorías por unidad, tema y subtema',1)
ult=None
for u,t,nombre,cur in data:
    if u!=ult: doc.add_heading(UNIDAD[u],1); ult=u
    doc.add_heading(f'Tema {t}: {nombre}',2)
    for s in cur['subtemas']:
        doc.add_heading(s['subtema'],3)
        for x in s['teorias']:
            doc.add_heading(x['teoria'],4)
            p(f"{x.get('autores','')}"+(f" · {x['anio_obra']}" if x.get('anio_obra') else ''),italic=True)
            campo('Contexto',x.get('contexto'))
            if x.get('conceptos_clave'):
                p('Conceptos clave',bold=True)
                for c in x['conceptos_clave']:
                    par=doc.add_paragraph(style='List Bullet'); par.add_run(c.get('termino','')+': ').bold=True; par.add_run(c.get('explicacion',''))
            if x.get('desarrollo'):
                p('Desarrollo',bold=True)
                for para in str(x['desarrollo']).split('\n\n'): doc.add_paragraph(para.strip())
            campo('Aplicación en el servicio de Policía',x.get('aplicacion_policia'))
            campo('Críticas y límites',x.get('criticas_limites'))
            campo('Relación con otras teorías',x.get('relacion_otras'))
            campo('Búsqueda',x.get('fuente'))
            campo('Web','confirmada' if x.get('verificada_en_web') else 'sin confirmar')
            g=x['_g']
            if g:
                campo(f'Guion U{u}-T{t}',g['nivel']+(' (nombra al autor o la teoría)' if g.get('nombra_autor_o_teoria') else '')+f" — {g.get('nota','')}")
                if g.get('evidencia'):
                    par=doc.add_paragraph(); par.paragraph_format.left_indent=Pt(18)
                    par.add_run('«'+g['evidencia']+'»'+('' if x['_ok'] else ' [no se halló literal]')).italic=True
            campo('Referencia',x.get('referencia_apa'))
            campo('Enlace',x.get('enlace') or 'sin enlace')
            campo('Nota de curaduría',x.get('nota_curaduria'))
        if s.get('descartadas'): campo('Descartadas en este subtema',s['descartadas'])

doc.add_heading('3. Lectura de conjunto frente a los guiones',1)
for u,t,nombre,cur in data:
    xs=[x for s in cur['subtemas'] for x in s['teorias'] if x['_g']]
    if not xs: continue
    c={}
    for x in xs: c[x['_g']['nivel']]=c.get(x['_g']['nivel'],0)+1
    ning=[x['teoria'] for x in xs if x['_g']['nivel']=='ninguna']
    p(f'U{u}-T{t} {nombre}: '+', '.join(f'{k} {v}' for k,v in sorted(c.items(),key=lambda a:RANGO.get(a[0],9)))+('. Sin relación con el guion: '+'; '.join(ning) if ning else '.'))
p('Ningún guion nombra autores o teorías (nombra_autor_o_teoria) salvo los casos marcados en cada ficha; las brechas indican teorías que el guion no desarrolla, no que estén mal.',italic=True)

doc.add_heading('4. Referencias (APA 7, alfabéticas)',1)
for r in sorted({(x.get('referencia_apa') or '').strip()+('' if x.get('verificada_en_web') else ' [sin confirmar]') for x in todas if x.get('referencia_apa')}):
    par=doc.add_paragraph(r); par.paragraph_format.left_indent=Pt(18); par.paragraph_format.first_line_indent=Pt(-18)

doc.add_heading('5. Limitaciones',1)
for l in ['Codex no pudo hacer la contrastación final de las referencias curadas: el espacio de trabajo se quedó sin créditos. Esa verificación queda pendiente; Codex sí hizo la búsqueda inicial por tema.',
 'Los agentes de la curaduría no abrieron los enlaces; los marcados como confirmados vienen de las búsquedas. Las fichas cuyo único enlace es secundario (Wikipedia, enciclopedias, índices) quedan «sin confirmar».',
 'Contexto histórico, críticas y ejemplos de Policía son síntesis de los modelos y no citan una fuente por afirmación; revisar contra las obras antes de publicar.',
 'Los niveles frente al guion son juicio de modelo; la verificación literal solo prueba que la cita existe en el guion.',
 'Se descartaron teorías repetidas entre temas (p. ej. Weber, Lawrence y Lorsch, Pressman y Wildavsky) para dejarlas en el tema donde mejor aterrizan.']:
    doc.add_paragraph(l,style='List Bullet')
doc.save(SALIDA)
print('OK',len(todas),verif,len(con_g),niv,len(evok),len(ev),faltan)
