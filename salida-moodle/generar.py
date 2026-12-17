"""Convierte cada HTML de esta carpeta en un TXT para una etiqueta Moodle."""
from pathlib import Path
import json, re, html, base64
marco = '<div class="diepo-pieza-v1" style="width:100%;min-width:0">\n<p>Si la presentación no aparece, informe al docente para revisar la ejecución de JavaScript.</p>\n<script>\n(function(){\n const script=document.currentScript;\n const caja=script && script.closest(\'.diepo-pieza-v1\');\n if(!caja || caja.querySelector(\'iframe\'))return;\n const datos="__BASE64__";\n const html=new TextDecoder().decode(Uint8Array.from(atob(datos),c=>c.charCodeAt(0)));\n const marco=document.createElement(\'iframe\');\n marco.title=__TITULO__;\n marco.setAttribute(\'sandbox\',\'allow-scripts\');\n marco.style.cssText=\'display:block;width:100%;height:760px;border:0\';\n function ajustar(e){\n   if(!caja.isConnected){window.removeEventListener(\'message\',ajustar);return;}\n   if(e.source!==marco.contentWindow || !e.data || e.data.tipo!==\'diepo-altura-v1\')return;\n   const h=e.data.alto;\n   if(Number.isInteger(h) && h>90 && h<10000)marco.style.height=h+\'px\';\n }\n window.addEventListener(\'message\',ajustar);\n marco.srcdoc=html;\n caja.replaceChildren(marco);\n})();\n</script>\n</div>'
for ruta in sorted(Path(__file__).resolve().parent.glob("*.html")):
    fuente = ruta.read_text(encoding="utf-8-sig")
    titulo = re.search(r"<title>(.+?)</title>", fuente, re.I|re.S)
    if not titulo or "diepo-altura-v1" not in fuente or re.search(r"fonts[.](googleapis|gstatic)[.]com",fuente,re.I):
        raise SystemExit(f"Revisar título, ajuste de altura o fuentes de Google en {ruta.name}")
    nombre = json.dumps(html.unescape(titulo[1].strip())).replace("<",r"\u003c")
    salida = marco.replace("__BASE64__",base64.b64encode(fuente.encode()).decode()).replace("__TITULO__",nombre)
    destino = ruta.with_name(ruta.stem+"_Moodle.txt")
    destino.write_text(salida,encoding="utf-8")
    print(destino.name)
