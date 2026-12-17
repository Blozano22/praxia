"""Sustento epistemológico ligero por unidad (formato corto para el guion).

Uso: python sustento.py <carpeta_datos> <salida.docx>
Lee temas.json y cur3_U#_T#.json (selección sin Opus) y deja, por subtema, UNA teoría
(la mejor puntuada, sin repetir dentro de la unidad si hay alternativa) con su cita APA.
"""
import json, re, sys
from docx import Document
from docx.shared import Pt, RGBColor

D, SALIDA = sys.argv[1], sys.argv[2]

# Redactados a mano a partir de las teorías elegidas y los indicadores de logro; ajustar por curso.
UNIDADES = {
    1: ('Administración pública y servicio de Policía',
        'Enfoque clásico-burocrático y sistémico de la administración pública, complementado por la '
        'perspectiva del valor público y de las relaciones humanas.'),
    2: ('Administración estratégica en el contexto institucional',
        'Enfoque estratégico y contingencial de la administración, con aportes de la teoría de los '
        'grupos de interés y de la gestión del riesgo en contextos de seguridad.'),
}


def puntaje(x):
    return (x.get('fuente') == 'ambas') * 2 + bool(x.get('verificada_en_web'))


def cita(ref):
    """«Apellido, I., & Apellido2, I. (2001). ...» -> «Apellido y Apellido2, 2001»."""
    m = re.match(r'(.+?)\s\((\d{4})', ref)
    if not m:
        return ref.split('.')[0]
    autores, anio = m.groups()
    apellidos = re.findall(r"([^\s,&][^,&]*?),\s(?:[A-Z]\.\s?(?:[A-Z]\.\s?)*)", autores)
    apellidos = [a.strip().removeprefix('y ').strip() for a in apellidos] or [autores.rstrip('.')]
    if len(apellidos) == 1:
        nombre = apellidos[0]
    elif len(apellidos) == 2:
        nombre = f'{apellidos[0]} y {apellidos[1]}'
    else:
        nombre = f'{apellidos[0]} et al.'
    return f'{nombre}, {anio}'


def elegir(teorias, usadas):
    orden = sorted(teorias, key=puntaje, reverse=True)
    libres = [x for x in orden if cita(x['referencia_apa']) not in usadas]
    return (libres or orden)[0]


temas = json.load(open(f'{D}/temas.json', encoding='utf8'))
doc = Document()
doc.styles['Normal'].font.name = 'Calibri'
doc.styles['Normal'].font.size = Pt(11)
AZUL = RGBColor(0x1F, 0x3A, 0x68)

for u in sorted({e['u'] for e in temas}):
    nombre, enfoque = UNIDADES.get(u, ('[Nombre de la unidad]', '[Enfoque]'))
    h = doc.add_paragraph()
    r = h.add_run(f'Sustento epistemológico - Unidad {u}: {nombre}')
    r.bold, r.font.size, r.font.color.rgb = True, Pt(13), AZUL

    p = doc.add_paragraph(style='List Bullet')
    p.add_run('Enfoque epistemológico: ').bold = True
    p.add_run(enfoque)
    doc.add_paragraph(style='List Bullet').add_run('Articulación con los contenidos:').bold = True

    usadas, refs = set(), {}  # clave: «Autor, año», para no repetir la misma obra con otra redacción
    for e in [e for e in temas if e['u'] == u]:
        cur = json.load(open(f"{D}/cur3_U{u}_T{e['t']}.json", encoding='utf8'))
        doc.add_paragraph(style='List Bullet 2').add_run(f"Tema {u}.{e['t']} {e['tema']}").bold = True
        for i, s in enumerate(cur['subtemas'], 1):
            if not s['teorias']:
                continue
            x = elegir(s['teorias'], usadas)
            clave = cita(x['referencia_apa'])
            usadas.add(clave)
            refs.setdefault(clave, x['referencia_apa'])
            q = doc.add_paragraph(style='List Bullet 3')
            q.add_run(f"Subtema {u}.{e['t']}.{i}: ").bold = True
            q.add_run(f"se sustenta en {x['teoria']} ({clave}).")

    doc.add_paragraph(style='List Bullet').add_run('Referencias base (APA 7):').bold = True
    for ref in sorted(refs.values(), key=str.lower):
        doc.add_paragraph(ref, style='List Bullet 2')
    doc.add_paragraph()

doc.save(SALIDA)
print('ok', SALIDA)
