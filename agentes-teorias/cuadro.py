import json, re
from docx import Document
from docx.shared import Pt, Cm
from docx.enum.section import WD_ORIENT
from docx.oxml.ns import qn
from docx.oxml import OxmlElement
D=r'C:\Users\Brayan Lozano\AppData\Local\Temp\claude\9896105a726a5fe4\fb9b83be-1b9d-42cf-8adb-61e12488ef8c\scratchpad\prof2'
OUT=r'C:\Users\Brayan Lozano\Desktop\Desarrollo\Recursos html diepo\cuadro-comparativo-teorias-vs-guiones.docx'
TEMAS={(1,1):'Administración y gestión del servicio público',(1,2):'Proceso administrativo aplicado al servicio',(1,3):'Organización institucional y enfoques administrativos',(1,4):'Recursos para la prestación del servicio de Policía',(2,1):'Diagnóstico estratégico y gestión del cambio',(2,2):'Actores clave y su impacto en la administración estratégica',(2,3):'Diseño y desarrollo de estrategias organizacionales',(2,4):'Seguridad y administración en contextos institucionales'}
COL={'alta':'C6E0B4','media':'FFE699','baja':'F8CBAD','ninguna':'D9D9D9'}
def norm(s): return re.sub(r'[^a-z0-9]+',' ',s.lower()).strip()
def shade(cell,hexc):
    tc=cell._tc.get_or_add_tcPr(); sh=OxmlElement('w:shd'); sh.set(qn('w:val'),'clear'); sh.set(qn('w:fill'),hexc); tc.append(sh)
doc=Document(); s=doc.sections[0]; s.orientation=WD_ORIENT.LANDSCAPE; s.page_width,s.page_height=s.page_height,s.page_width
for m in ('left_margin','right_margin','top_margin','bottom_margin'): setattr(s,m,Cm(1.5))
doc.styles['Normal'].font.name='Calibri'; doc.styles['Normal'].font.size=Pt(9)
def cell(c,t,bold=False,size=None):
    c.text=''; r=c.paragraphs[0].add_run(t); r.bold=bold
    if size: r.font.size=Pt(size)
rows=[];res={}
for (u,t),n in TEMAS.items():
    cur=json.load(open(f'{D}\\cur_U{u}_T{t}.json',encoding='utf8'))
    gui={norm(g['teoria']):g for g in json.load(open(f'{D}\\gui_U{u}_T{t}.json',encoding='utf8'))}
    for sb in cur['subtemas']:
        for x in sb['teorias']:
            g=gui.get(norm(x['teoria'])) or next((v for k,v in gui.items() if k[:25]==norm(x['teoria'])[:25]),None)
            if not g: continue
            rows.append((u,t,sb['subtema'],x['teoria'],x.get('autores',''),g)); res.setdefault((u,t),{}).setdefault(g['nivel'],0); res[(u,t)][g['nivel']]+=1
doc.add_heading('Cuadro comparativo: teorías vs. guiones — Fundamentos de Administración',0)
doc.add_paragraph('Nivel de desarrollo de cada teoría en el guion de su tema: alta (explica o aplica la idea central), media (parcial), baja (tangencial), ninguna. Juicio de modelo (Haiku); las evidencias son citas literales del guion, verificadas por script.').italic=True
doc.add_heading('1. Resumen por tema',1)
t=doc.add_table(rows=1,cols=7); t.style='Table Grid'
for i,h in enumerate(['Tema','Teorías','Alta','Media','Baja','Ninguna','% alta+media']): cell(t.rows[0].cells[i],h,True)
tot={k:0 for k in COL}
for (u,tm),n in TEMAS.items():
    r=res[(u,tm)]; N=sum(r.values()); rc=t.add_row().cells
    cell(rc[0],f'U{u}-T{tm} {n}'); cell(rc[1],str(N))
    for i,k in enumerate(['alta','media','baja','ninguna']):
        cell(rc[2+i],str(r.get(k,0))); shade(rc[2+i],COL[k]) if r.get(k,0) else None; tot[k]+=r.get(k,0)
    cell(rc[6],f"{round(100*(r.get('alta',0)+r.get('media',0))/N)}%")
rc=t.add_row().cells; N=sum(tot.values()); cell(rc[0],'Total',True); cell(rc[1],str(N),True)
for i,k in enumerate(['alta','media','baja','ninguna']): cell(rc[2+i],str(tot[k]),True)
cell(rc[6],f"{round(100*(tot['alta']+tot['media'])/N)}%",True)
doc.add_heading('2. Detalle por teoría',1)
ult=None
for u,tm,sub,teo,aut,g in rows:
    if (u,tm)!=ult:
        doc.add_heading(f'U{u}-T{tm} {TEMAS[(u,tm)]}',2); ult=(u,tm)
        tb=doc.add_table(rows=1,cols=6); tb.style='Table Grid'
        for i,h in enumerate(['Subtema','Teoría','Autores','Nivel','Evidencia en el guion (literal)','Nota']): cell(tb.rows[0].cells[i],h,True)
        for i,w in enumerate([4,4.5,3.5,1.7,7.5,5.5]):
            for r_ in tb.rows: r_.cells[i].width=Cm(w)
    rc=tb.add_row().cells
    cell(rc[0],sub); cell(rc[1],teo,True); cell(rc[2],aut); cell(rc[3],g['nivel']); shade(rc[3],COL[g['nivel']])
    cell(rc[4],('«'+g['evidencia']+'»') if g.get('evidencia') else '—'); cell(rc[5],g.get('nota',''))
doc.add_paragraph('Casi ningún guion nombra autores o teorías (solo «proceso administrativo» en U1-T2); el cruce es por contenido.').italic=True
doc.save(OUT); print('OK',len(rows),tot)
