import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import JSZip from 'jszip'
import { iconoPara } from './iconos.js'

export const NIVELES = [
  { id: 'tecnologico', nombre: 'Tecnológico' }, { id: 'profesional', nombre: 'Profesional' },
  { id: 'especializacion', nombre: 'Especialización' }, { id: 'doctorado', nombre: 'Doctorado' },
  { id: 'educacion-continua', nombre: 'Educación continua' }
]

const DIR = path.dirname(fileURLToPath(import.meta.url))
let plantillaCache = null
const fondosCache = new Map()
const escapar = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
const falta = (nombre) => `[FALTA: ${nombre}]`
const valor = (v, nombre, vistaPrevia) => v == null || v === '' ? (vistaPrevia ? falta(nombre) : '') : String(v)
const plantilla = () => plantillaCache ??= fs.readFileSync(path.join(DIR, 'plantilla.html'), 'utf8')
const textura = (nivel) => {
  if (!fondosCache.has(nivel)) fondosCache.set(nivel, fs.readFileSync(path.join(DIR, 'fondos', nivel + '.jpg')).toString('base64'))
  return fondosCache.get(nivel)
}

export const nombreBase = (tema) => `U${tema.unidad}_T${tema.tema}`

function iconoDistinto(texto, sal, usados) {
  let icono = iconoPara(texto, sal)
  for (let i = 0; usados.has(icono) && i < 32; i++) icono = iconoPara('', `${texto}|${sal}|${i}`)
  usados.add(icono)
  return icono
}

export function armarHtml(tema, nivelId, { vistaPrevia = false } = {}) {
  if (!NIVELES.some((n) => n.id === nivelId)) throw new Error('Nivel no válido')
  if (tema.estado === 'incompleto' && !vistaPrevia) throw new Error(`Tema incompleto: faltan ${(tema.faltan || []).join(', ')}`)
  const titulo = valor(tema.titulo, 'Título', vistaPrevia)
  const tarjetas = [0, 1].map((i) => tema.tarjetas?.[i] || {})
  const info = [0, 1].map((i) => tema.info?.[i] || {})
  const usados = new Set()
  const iconoTema = iconoDistinto(`${tema.titulo || ''} ${tema.intro || ''}`, 'tema', usados)
  const icono1 = iconoDistinto(tarjetas[0].frente || '', 't1', usados)
  const icono2 = iconoDistinto(tarjetas[1].frente || '', 't2', usados)
  const valores = {
    TITULO: escapar(`Tema ${tema.tema}: ${titulo}`), TEMA_NOMBRE: escapar(titulo), TEMA_NUM: escapar(`Tema ${tema.tema}`), ICONO_TEMA: iconoTema,
    INTRO: escapar(valor(tema.intro, 'Introducción', vistaPrevia)),
    T1_ICONO: icono1, T1_FRENTE: escapar(valor(tarjetas[0].frente, 'Tarjeta 1 (cara frontal)', vistaPrevia)),
    T1_RESULTADO: escapar(valor(tarjetas[0].resultado, 'Tarjeta 1 (resultado)', vistaPrevia)), T1_TEXTO: escapar(valor(tarjetas[0].texto, 'Tarjeta 1 (cara posterior)', vistaPrevia)),
    T2_ICONO: icono2, T2_FRENTE: escapar(valor(tarjetas[1].frente, 'Tarjeta 2 (cara frontal)', vistaPrevia)),
    T2_RESULTADO: escapar(valor(tarjetas[1].resultado, 'Tarjeta 2 (resultado)', vistaPrevia)), T2_TEXTO: escapar(valor(tarjetas[1].texto, 'Tarjeta 2 (cara posterior)', vistaPrevia)),
    ESTRATEGIAS: escapar(valor(tema.estrategias, 'Estrategias de aprendizaje', vistaPrevia)),
    INFO1_TITULO: escapar(valor(info[0].titulo, 'Información 1 (título)', vistaPrevia)), INFO1_TEXTO: escapar(valor(info[0].texto, 'Información 1 (texto)', vistaPrevia)),
    INFO2_TITULO: escapar(valor(info[1].titulo, 'Información 2 (título)', vistaPrevia)), INFO2_TEXTO: escapar(valor(info[1].texto, 'Información 2 (texto)', vistaPrevia)),
    SUBTEMAS: tema.subtemas?.length
      ? tema.subtemas.map((s, i) => `  <div class="vidrio fila"><i>${i + 1}</i><span>${escapar(s)}</span></div>`).join('\n')
      : (vistaPrevia ? `  <div class="vidrio fila"><i>1</i><span>${escapar(falta('Subtemas'))}</span></div>` : ''),
    TEXTURA: textura(nivelId)
  }
  const base = plantilla()
  for (const nombre of Object.keys(valores)) if (base.split(`{{${nombre}}}`).length !== 2) throw new Error(`Marca de plantilla no única: {{${nombre}}}`)
  // una sola pasada: un texto del documento que contenga «{{…}}» no se vuelve a reemplazar
  return base.replace(/\{\{([A-Z0-9_]+)\}\}/g, (m, k) => { if (!(k in valores)) throw new Error(`Marca desconocida en la plantilla: ${m}`); return valores[k] })
}

const MARCO = `<div class="diepo-pieza-v1" style="width:100%;min-width:0">
<p>Si la presentación no aparece, informe al docente para revisar la ejecución de JavaScript.</p>
<script>
(function(){
 const script=document.currentScript;
 const caja=script && script.closest('.diepo-pieza-v1');
 if(!caja || caja.querySelector('iframe'))return;
 const datos="__BASE64__";
 const html=new TextDecoder().decode(Uint8Array.from(atob(datos),c=>c.charCodeAt(0)));
 const marco=document.createElement('iframe');
 marco.title=__TITULO__;
 marco.setAttribute('sandbox','allow-scripts');
 marco.style.cssText='display:block;width:100%;height:760px;border:0';
 function ajustar(e){
   if(!caja.isConnected){window.removeEventListener('message',ajustar);return;}
   if(e.source!==marco.contentWindow || !e.data || e.data.tipo!=='diepo-altura-v1')return;
   const h=e.data.alto;
   if(Number.isInteger(h) && h>90 && h<10000)marco.style.height=h+'px';
 }
 window.addEventListener('message',ajustar);
 marco.srcdoc=html;
 caja.replaceChildren(marco);
})();
</script>
</div>`

const desescapar = (s) => s.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|#39);/gi, (m, e) => {
  if (e[0] === '#') return String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)))
  return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e.toLowerCase()] ?? "'"
})

export function armarMoodle(html) {
  const fuente = String(html)
  const titulo = /<title>(.+?)<\/title>/is.exec(fuente)
  if (!titulo || !fuente.includes('diepo-altura-v1') || /fonts[.](?:googleapis|gstatic)[.]com/i.test(fuente)) throw new Error('Revisar título, ajuste de altura o fuentes de Google')
  // como json.dumps de Python: no ASCII como \uXXXX (más seguro si el editor de Moodle cambia la codificación)
  const nombre = JSON.stringify(desescapar(titulo[1].trim())).replace(/[\u0080-\uffff]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')).replace(/</g, '\\u003c')
  return MARCO.split('__BASE64__').join(Buffer.from(fuente, 'utf8').toString('base64')).split('__TITULO__').join(nombre)
}

export async function armarZip(temas, nivelId) {
  if (!NIVELES.some((n) => n.id === nivelId)) throw new Error('Nivel no válido')
  const completos = temas.filter((t) => t.estado === 'completo')
  if (!completos.length) throw new Error('No hay temas completos para generar')
  const zip = new JSZip()
  for (const tema of completos) {
    const base = nombreBase(tema); const html = armarHtml(tema, nivelId)
    zip.file(base + '.html', html)
    zip.file(base + '_Moodle.txt', armarMoodle(html))
  }
  return zip.generateAsync({ type: 'nodebuffer' })
}
