"""Aplica juez_out.json sobre los cur2_*.json: deja solo las elegidas (orden del juez) usando las fichas fusionadas completas."""
import json, re, unicodedata, sys, glob
D = sys.argv[1] if len(sys.argv) > 1 else '.'
def n(s): return re.sub(r'[^a-z0-9 ]+', ' ', unicodedata.normalize('NFKD', s or '').encode('ascii', 'ignore').decode().lower()).strip()
juez = {(j['u'], j['t']): j for j in json.load(open(f'{D}/juez_out.json', encoding='utf8'))}
for u in (1, 2):
    for t in (1, 2, 3, 4):
        # las fichas completas salen de TODAS las candidatas, no solo del top 4: se rehacen con curar_sin_opus en modo completo
        todas = json.load(open(f'{D}/cand_U{u}_T{t}.json', encoding='utf8'))
        out = {'u': u, 't': t, 'subtemas': []}
        for s in juez[(u, t)]['subtemas']:
            por = {n(x['teoria']): x for x in todas if x['subtema'] == s['subtema']}
            sel = []
            for nombre in s['elegidas']:
                x = por.get(n(nombre)) or next((v for k, v in por.items() if k[:25] == n(nombre)[:25]), None)
                if x: sel.append(x)
                else: print('NO ENCONTRADA', u, t, nombre)
            out['subtemas'].append({'subtema': s['subtema'], 'descartadas': '; '.join(f"{d['teoria']} ({d['motivo']})" for d in s['descartadas']), 'teorias': sel})
        json.dump(out, open(f'{D}/cur3_U{u}_T{t}.json', 'w', encoding='utf8'), ensure_ascii=False, indent=1)
        print(f'U{u}-T{t}', [len(s['teorias']) for s in out['subtemas']])
