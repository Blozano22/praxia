// «Comparar»: el documento que abre el enlace de hoy y el que está en el S3, lado a lado, con lo que Praxia pudo comprobar.
// El de hoy lo trae el servidor (los otros sitios no se dejan incrustar) y se ve como PDF en un marco propio; el del S3 se abre directo.
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { apiArchivo } from '../lib/api.js'
import { useFocoDialogo } from '../lib/foco.js'
import { corta, nombreCorto, partirReferencia, veredicto } from '../lib/cambioUrls.js'
import './comparar-enlaces.css'

const EN_MEMORIA = 4 // documentos guardados mientras la ventana está abierta: volver atrás no los baja otra vez
const VISTA = '#navpanes=0&view=FitH' // sin el panel de miniaturas y al ancho del marco
const VE_PDF = typeof navigator === 'undefined' || navigator.pdfViewerEnabled !== false // en el celular el navegador no los muestra dentro de la página
const claveDe = (f) => f.claveVieja + ' ' + f.claveNueva

const Ico = ({ children, t = 18 }) => <svg width={t} height={t} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
const IcoFuera = () => <Ico t={15}><path d="M14 4h6v6M20 4l-9 9M19 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V6a1 1 0 011-1h5" /></Ico>
const IcoOk = () => <Ico t={20}><path d="M5 12.5l4.5 4.5L19 7" /></Ico>
const IcoOjo = () => <Ico t={20}><path d="M1.5 12S5.5 5 12 5s10.5 7 10.5 7-4 7-10.5 7S1.5 12 1.5 12z" /><circle cx="12" cy="12" r="2.8" /></Ico>
const IcoMal = () => <Ico t={20}><path d="M12 8v5M12 16.5h.01" /><circle cx="12" cy="12" r="9" /></Ico>
const IcoHoja = () => <Ico t={34}><path d="M7 3h7l5 5v12a1 1 0 01-1 1H7a1 1 0 01-1-1V4a1 1 0 011-1z" /><path d="M14 3v5h5" /></Ico>

async function traer(f) {
  const { contenido, cabeceras } = await apiArchivo('/cambio-urls/comparar', { vieja: f.vieja, nueva: f.nueva }, { espera: 90000, conCabeceras: true })
  if (!/pdf/.test(cabeceras.get('content-type') || '')) return JSON.parse(new TextDecoder().decode(contenido))
  return { ...JSON.parse(decodeURIComponent(cabeceras.get('x-praxia-ficha'))), pdf: URL.createObjectURL(new Blob([contenido], { type: 'application/pdf' })) }
}

const Espera = ({ children }) => <div className="cc-nada" role="status"><span className="bib-spin" aria-hidden="true" /><p>{children}</p></div>
const Aparte = ({ url, titulo, children }) => (
  <div className="cc-nada"><IcoHoja /><b>{titulo}</b><p>{children}</p><a className="btn sec" href={url} target="_blank" rel="noopener noreferrer">Abrir en otra pestaña <IcoFuera /></a></div>
)
const MOTIVO = {
  word: ['Es un documento de Word', 'El navegador no lo muestra aquí.'],
  otro: ['No se puede ver aquí', 'El navegador lo descarga en vez de mostrarlo.'],
  grande: ['Pesa demasiado para traerlo aquí', 'Ábralo aparte para verlo.'],
  bloqueado: ['Este sitio solo se deja abrir en el navegador', 'Pide comprobar que no es un robot, y eso solo lo puede hacer usted.']
}

function DeHoy({ f, r }) {
  if (!r) return <Espera>Trayendo el documento… Algunos sitios tardan.</Espera>
  const { clase, titulo, texto, cortado, detalle } = r.hoy
  if (clase === 'pdf') return VE_PDF ? <iframe key={r.pdf} title="Documento que abre el enlace de la izquierda" src={r.pdf + VISTA} /> : <Aparte url={f.vieja} titulo="Este navegador no muestra PDF aquí">Ábralo aparte para verlo.</Aparte>
  if (clase === 'pagina') return (
    <div className="cc-lectura" tabIndex={0} role="region" aria-label="Texto de la página">
      <p className="cc-nota">Es una página web: aquí se ve solo su texto.</p>
      {titulo && <h3>{titulo}</h3>}
      {texto ? texto.split('\n').map((p, i) => <p key={i}>{p}</p>) : <p>La página no trae texto que se pueda leer.</p>}
      {cortado && <p className="cc-nota">El texto sigue en la página.</p>}
    </div>
  )
  if (clase === 'no_abre') return <Aparte url={f.vieja} titulo="El enlace no abrió">{detalle}</Aparte>
  if (clase === 'tarde') return <Aparte url={f.vieja} titulo="Tardó demasiado en responder">Ábralo aparte para compararlo.</Aparte>
  const [t, d] = MOTIVO[clase] || MOTIVO.otro
  return <Aparte url={f.vieja} titulo={t}>{d}</Aparte>
}

function DelS3({ f, r }) {
  const c = corta(f.nueva)
  const clase = r ? r.nuevo.clase : c.s3 && /\.pdf$/i.test(c.archivo) ? 'pdf' : '' // el PDF del S3 se muestra de una vez, sin esperar al otro
  if (!clase) return <Espera>Abriendo el documento nuevo…</Espera>
  if (clase === 'pdf' && c.s3 && VE_PDF) return <iframe key={f.nueva} title="Documento nuevo, guardado en el S3 de DIEPO" src={f.nueva + VISTA} />
  if (clase === 'no_abre') return <Aparte url={f.nueva} titulo="El enlace nuevo no abre">{r.nuevo.detalle}</Aparte>
  const [t, d] = clase === 'pagina' ? ['Es una página web', 'No se puede mostrar aquí.'] : clase === 'pdf' ? ['El PDF está en otro sitio', 'No se puede mostrar aquí.'] : MOTIVO[clase] || MOTIVO.otro
  return <Aparte url={f.nueva} titulo={t}>{d}</Aparte>
}

const Lado = ({ tono, rotulo, url, children }) => {
  const c = corta(url)
  return (
    <section className={'cc-lado ' + tono} aria-label={rotulo}>
      <div className="cc-rot"><b>{rotulo}</b><a href={url} target="_blank" rel="noopener noreferrer" title={url}><span>{c.sitio}{c.archivo && ' · ' + c.archivo}</span><IcoFuera /></a></div>
      <div className="cc-hoja">{children}</div>
    </section>
  )
}

// filas: las que se están viendo en la lista, en su orden. incluida(f) y onIncluir(f): la misma casilla de la lista.
export default function CompararEnlaces({ filas, inicio, referencia, incluida, onIncluir, onCambiar, puedeCambiar, onVisto, onCerrar }) {
  const [i, setI] = useState(inicio)
  const [r, setR] = useState(null)
  const [fallo, setFallo] = useState('')
  const [intento, setIntento] = useState(0)
  const [lado, setLado] = useState('hoy') // pantalla angosta: se ve uno a la vez
  const caja = useRef(null)
  const guardados = useRef(new Map())
  useFocoDialogo(caja)
  const f = filas[i]

  const soltar = (p) => p.then((x) => x.pdf && URL.revokeObjectURL(x.pdf)).catch(() => {})
  const pedir = useCallback((x) => {
    const m = guardados.current, k = claveDe(x)
    const p = m.get(k) || traer(x)
    p.then((d) => { if (d.hoy.clase === 'tarde') m.delete(k) }, () => m.delete(k)) // si falló o tardó, se puede volver a intentar
    m.delete(k); m.set(k, p) // el que se está viendo nunca es el más viejo
    while (m.size > EN_MEMORIA) { const [viejo, q] = m.entries().next().value; m.delete(viejo); soltar(q) }
    return p
  }, [])
  useEffect(() => () => { for (const p of guardados.current.values()) soltar(p); guardados.current.clear() }, [])
  useEffect(() => {
    let vivo = true
    setR(null); setFallo('')
    // Un instante antes de pedirlo: al pasar rápido de uno a otro no se baja lo que nadie alcanza a ver.
    const reloj = setTimeout(() => pedir(f).then((x) => {
      if (!vivo) return
      setR(x)
      if (x.hoy.clase !== 'tarde') onVisto(f, x)
      if (filas[i + 1]) pedir(filas[i + 1]).catch(() => {}) // se adelanta el siguiente para no esperar
    }).catch((e) => { if (vivo) setFallo(e.message) }), guardados.current.has(claveDe(f)) ? 0 : 250)
    return () => { vivo = false; clearTimeout(reloj) }
  }, [i, intento]) // eslint-disable-line react-hooks/exhaustive-deps

  const mover = (n) => { if (filas[i + n]) { setI(i + n); setLado('hoy') } }
  const tecla = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); onCerrar() }
    else if (!e.target.closest('input,[tabindex="0"]') && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { e.preventDefault(); mover(e.key === 'ArrowRight' ? 1 : -1) }
  }
  const { titulo, autor } = partirReferencia(referencia(f))
  const hecho = f.ver === 'ya_cambiada' // el guion ya tiene el nuevo
  const ultimo = i === filas.length - 1
  const v = r ? veredicto(r, f.ver) : fallo ? { tono: 'mal', titulo: 'No se pudo comparar', texto: fallo } : null

  return createPortal(
    <div className="cc-fondo" onMouseDown={(e) => { if (e.target === e.currentTarget) onCerrar() }}>
      <div className="cc" ref={caja} role="dialog" aria-modal="true" aria-labelledby="cc-t" onKeyDown={tecla}>
        <header className="cc-cab">
          <div className="cc-ref">
            <p className="cc-n">Comparando <b>{i + 1}</b> de {filas.length}</p>
            <h2 id="cc-t">{titulo || nombreCorto(f.nueva)}</h2>
            {autor && <p className="cc-autor">{autor}</p>}
          </div>
          <button type="button" className="cc-x" aria-label="Cerrar la comparación" onClick={onCerrar}><Ico t={20}><path d="M6 6l12 12M18 6L6 18" /></Ico></button>
        </header>
        <div className={'cc-dice ' + (v ? v.tono : 'espera')} role="status">
          {!v ? <><span className="bib-spin bib-spin-s" aria-hidden="true" /><p><b>Comparando…</b></p></> : <>
            {v.tono === 'ok' ? <IcoOk /> : v.tono === 'mal' ? <IcoMal /> : <IcoOjo />}<p><b>{v.titulo}.</b> {v.texto}</p>
            {(fallo || r.hoy.clase === 'tarde') && <button type="button" className="btn sec sm" onClick={() => setIntento((n) => n + 1)}>Volver a intentar</button>}
          </>}
        </div>
        <div className="cc-cual" role="group" aria-label="Documento que se ve">
          {[['hoy', hecho ? 'Antes' : 'Hoy'], ['nuevo', hecho ? 'Ahora' : 'Nuevo']].map(([k, n]) => <button key={k} type="button" aria-pressed={lado === k} className={lado === k ? 'on' : ''} onClick={() => setLado(k)}>{n}</button>)}
        </div>
        <div className={'cc-dos ve-' + lado}>
          <Lado tono="hoy" rotulo={hecho ? 'Antes' : 'Hoy en el guion'} url={f.vieja}>{fallo ? <Aparte url={f.vieja} titulo="No se pudo traer">Ábralo aparte para compararlo.</Aparte> : <DeHoy f={f} r={r} />}</Lado>
          <Lado tono="nuevo" rotulo={(hecho ? 'Ahora' : 'Nuevo') + (corta(f.nueva).s3 ? ', en el S3' : '')} url={f.nueva}><DelS3 f={f} r={r} /></Lado>
        </div>
        <footer className="cc-pie">
          {f.ver === 'lista' && (
            <div className="cc-ac">
              <label className="cc-inc"><input type="checkbox" checked={incluida(f)} onChange={() => onIncluir(f)} /> Incluirlo en el cambio</label>
              <button type="button" className="lnk" disabled={!puedeCambiar} onClick={() => onCambiar(f)}>Cambiar solo este</button>
            </div>
          )}
          <div className="cc-nav">
            {filas.length > 1 && <button type="button" className="btn sec" disabled={i === 0} onClick={() => mover(-1)}><Ico t={16}><path d="M19 12H5M11 18l-6-6 6-6" /></Ico> Anterior</button>}
            <button type="button" className="btn" autoFocus onClick={() => (ultimo ? onCerrar() : mover(1))}>{ultimo ? 'Terminar' : <>Siguiente <Ico t={16}><path d="M5 12h14M13 6l6 6-6 6" /></Ico></>}</button>
          </div>
        </footer>
      </div>
    </div>,
    document.body
  )
}
