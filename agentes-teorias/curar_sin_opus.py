"""Curaduría sin IA: fusiona haiku_*.json y codex_*.json y escribe cur2_U#_T#.json (mismo formato que cur_*.json).
Uso: python curar_sin_opus.py [carpeta]"""
import json, re, sys, difflib, unicodedata, os
D = sys.argv[1] if len(sys.argv) > 1 else '.'
TEMAS = json.load(open(f'{D}/temas.json', encoding='utf8'))
SEC = re.compile(r'wikipedia|openstax|sagepub\.com/doi/book|pressbooks|studylib|encyclop|scilit|bibbase|proquest|books\.google|researchgate', re.I)
RANGO_ENL = [(r'doi\.org', 0), (r'jstor|wiley|springer|sciencedirect|tandfonline|oup\.com|cambridge|routledge|hbr\.org|academic\.oup|aom\.org|journals\.', 1), (r'.', 2)]

def norm(s):
    s = unicodedata.normalize('NFKD', s or '').encode('ascii', 'ignore').decode().lower()
    return re.sub(r'[^a-z0-9 ]+', ' ', s).strip()

def apellido(x):
    m = re.match(r'\s*([^,(]+)', x.get('referencia_apa') or x.get('autores') or '')
    return norm(m.group(1)).split()[-1] if m and norm(m.group(1)) else norm(x.get('autores', '')).split()[-1]

def toks(x): return {w for w in norm(x['teoria']).split() if len(w) > 4}

def calidad_enlace(e):
    if not e: return 9
    if SEC.search(e): return 5
    return next(r for p, r in RANGO_ENL if re.search(p, e, re.I))

def rico(x): return len(x.get('desarrollo', '')) + 150 * len(x.get('conceptos_clave', [])) + len(x.get('criticas_limites', '')) + len(x.get('aplicacion_policia', ''))

def oraciones(t): return [s.strip() for s in re.split(r'(?<=[.!?])\s+', t or '') if s.strip()]

def unir_texto(a, b):
    base = oraciones(a); vistos = {norm(s) for s in base}
    for s in oraciones(b):
        if norm(s) not in vistos and not any(difflib.SequenceMatcher(None, norm(s), v).ratio() > .8 for v in vistos): base.append(s); vistos.add(norm(s))
    return ' '.join(base)

def fusionar(grupo):
    grupo = sorted(grupo, key=lambda x: -rico(x[1]))
    f = dict(grupo[0][1]); fuentes = {s for s, _ in grupo}
    for _, x in grupo[1:]:
        f['criticas_limites'] = unir_texto(f.get('criticas_limites'), x.get('criticas_limites'))
        f['aplicacion_policia'] = max([f.get('aplicacion_policia', ''), x.get('aplicacion_policia', '')], key=len)
        f['relacion_otras'] = unir_texto(f.get('relacion_otras'), x.get('relacion_otras'))
        if len(x.get('desarrollo', '')) > len(f.get('desarrollo', '')): f['desarrollo'] = x['desarrollo']
        vistos = {norm(c.get('termino', '')) for c in f.get('conceptos_clave', [])}
        f['conceptos_clave'] = f.get('conceptos_clave', []) + [c for c in x.get('conceptos_clave', []) if norm(c.get('termino', '')) not in vistos]
    mejor = min((x for _, x in grupo), key=lambda x: (calidad_enlace(x.get('enlace')), -bool(re.search(r'10\.\d{4}', x.get('referencia_apa', '')))))
    f['enlace'] = mejor.get('enlace', ''); f['referencia_apa'] = mejor.get('referencia_apa', f.get('referencia_apa', ''))
    f['verificada_en_web'] = bool(f['enlace']) and calidad_enlace(f['enlace']) < 5 and any(x.get('verificada_en_web') for _, x in grupo)
    f['fuente'] = 'ambas' if len(fuentes) == 2 else next(iter(fuentes))
    f['nota_curaduria'] = f"Fusión por script de {len(grupo)} ficha(s)."
    f['_k'] = (apellido(f), toks(f)); f['_pts'] = (2 if len(fuentes) == 2 else 0) + (1 if f['verificada_en_web'] else 0) + min(rico(f) / 3000, 1)
    return f

def subtema_mas_cercano(s, subs):
    return max(subs, key=lambda o: difflib.SequenceMatcher(None, norm(s), norm(o)).ratio())

# 1) fusionar por tema
porTema = {}
for T in TEMAS:
    u, t = T['u'], T['t']; cand = []
    for src in ('haiku', 'codex'):
        f = f'{D}/{src}_U{u}_T{t}.json'
        if os.path.exists(f):
            for x in json.load(open(f, encoding='utf8')):
                x['subtema'] = subtema_mas_cercano(x['subtema'], T['sub']); cand.append((src, x))
    grupos = []
    for src, x in cand:
        k, tk = apellido(x), toks(x)
        for g in grupos:
            if g['k'] == k and (g['tk'] & tk or g['tk'] == set() or not tk):
                g['m'].append((src, x)); g['tk'] |= tk; break
        else: grupos.append({'k': k, 'tk': set(tk), 'm': [(src, x)]})
    porTema[(u, t)] = [fusionar(g['m']) for g in grupos]

# 2) una teoría vive en un solo tema (donde puntúa más)
for (u, t), L in porTema.items():
    for x in L:
        for (u2, t2), L2 in porTema.items():
            if (u2, t2) == (u, t): continue
            for y in L2:
                if y['_k'][0] == x['_k'][0] and (y['_k'][1] & x['_k'][1]) and y['_pts'] > x['_pts']: x['_drop'] = True

# 2b) lista compacta para el juez de pertinencia (Haiku)
juez = [{'u': T['u'], 't': T['t'], 'tema': T['tema'], 'subtemas': [{'subtema': s, 'candidatas': [{'teoria': x['teoria'], 'autores': x['autores'], 'fuente': x['fuente'], 'idea': (x.get('contexto') or x.get('desarrollo', ''))[:220], 'pts': round(x['_pts'], 2)} for x in sorted([y for y in porTema[(T['u'], T['t'])] if y['subtema'] == s and not y.get('_drop')], key=lambda y: -y['_pts'])]} for s in T['sub']]} for T in TEMAS]
json.dump(juez, open(f'{D}/juez_in.json', 'w', encoding='utf8'), ensure_ascii=False, indent=1)
for (u, t), L in porTema.items():
    json.dump([{k: v for k, v in x.items() if k not in ('_k', '_pts', '_drop')} for x in L if not x.get('_drop')], open(f'{D}/cand_U{u}_T{t}.json', 'w', encoding='utf8'), ensure_ascii=False, indent=1)
# 3) elegir 3-4 por subtema
for T in TEMAS:
    u, t = T['u'], T['t']; out = {'u': u, 't': t, 'subtemas': []}
    for s in T['sub']:
        c = sorted([x for x in porTema[(u, t)] if x['subtema'] == s and not x.get('_drop')], key=lambda x: -x['_pts'])
        sel, resto = c[:4], c[4:]
        for x in sel: x.pop('_k', None); x.pop('_pts', None); x.pop('_drop', None)
        out['subtemas'].append({'subtema': s, 'descartadas': f'{len(resto)} ficha(s) fusionadas descartadas por puntaje bajo: ' + '; '.join(x['teoria'] for x in resto) if resto else '', 'teorias': sel})
    json.dump(out, open(f'{D}/cur2_U{u}_T{t}.json', 'w', encoding='utf8'), ensure_ascii=False, indent=1)
    print(f'U{u}-T{t}', [len(s['teorias']) for s in out['subtemas']])
