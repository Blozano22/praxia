// «Agente de diseño»: la coordinación publica la última versión de AGENTE-DIEPO y el Claude de cada diseñador la toma solo al empezar (servidor: src/agente/versiones.js).
import { useEffect, useRef, useState } from 'react'
import { api, apiSubir } from '../lib/api.js'
import { useConfirmar } from './Confirmar.jsx'
import Titulo from './Titulo.jsx'
import './agente-diseno.css'

const MAX_MB = 25, MIN = 5, MAX = 600
const plural = (n, uno, varios) => n.toLocaleString('es-CO') + ' ' + (n === 1 ? uno : varios)
const fecha = (f) => new Date(f).toLocaleString('es-CO', { day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' })
const Svg = ({ children, t = 24 }) => <svg width={t} height={t} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>

export default function AgenteDiseno() {
  const [lista, setLista] = useState(null) // null: cargando
  const [falla, setFalla] = useState('')
  const [archivo, setArchivo] = useState(null)
  const [previa, setPrevia] = useState(null) // { cambios, actual }
  const [notas, setNotas] = useState('')
  const [paso, setPaso] = useState('') // 'revisando' | 'publicando'
  const [error, setError] = useState('')
  const [hecha, setHecha] = useState(0)
  const [encima, setEncima] = useState(false)
  const [confirmar, dialogo] = useConfirmar()
  const campo = useRef(null)
  const vez = useRef(0) // la respuesta de un archivo que ya se cambió no cuenta

  const cargar = () => { setFalla(''); api('GET', '/agente/versiones').then((d) => setLista(d.versiones)).catch((e) => { setFalla(e.message); setLista((l) => l || []) }) }
  useEffect(cargar, [])

  const quitar = () => { vez.current++; setArchivo(null); setPrevia(null); setError(''); setPaso('') }
  const elegir = async (f) => {
    if (!f || paso === 'publicando') return
    quitar(); setHecha(0)
    if (!/\.zip$/i.test(f.name)) { setError('Ese archivo no es un .zip.'); return }
    if (f.size > MAX_MB * 1024 * 1024) { setError('El archivo pesa más de ' + MAX_MB + ' MB.'); return }
    const mia = vez.current
    setArchivo(f); setPaso('revisando')
    try { const d = await apiSubir('/agente/version/archivo?revisar=1', f, f.name); if (mia === vez.current) { setPrevia(d); setPaso('') } } catch (e) { if (mia === vez.current) { quitar(); setError(e.message) } }
  }
  const nota = notas.replace(/\s+/g, ' ').trim()
  const publicar = async () => {
    if (paso || nota.length < MIN) return
    const n = previa.actual + 1
    if (!(await confirmar({ titulo: '¿Publicar la versión ' + n + '?', texto: 'El Claude de cada diseñador la instalará solo la próxima vez que empiece a trabajar.', items: [nota], textoConfirmar: 'Publicar' }))) return
    setPaso('publicando'); setError('')
    try { const d = await apiSubir('/agente/version/archivo', archivo, archivo.name, { cabeceras: { 'x-notas': encodeURIComponent(nota) } }); quitar(); setNotas(''); setHecha(d.numero); cargar() } catch (e) { setError(e.message); setPaso('') }
  }
  const actual = lista && lista[0], c = previa && previa.cambios

  return (
    <div className="wrapx ag">
      <Titulo icono="codigo"><h1>Agente de diseño</h1><p className="lead">Publique aquí la última versión de AGENTE-DIEPO. El Claude de cada diseñador la toma solo al empezar a trabajar, sin descargar nada.</p></Titulo>
      {hecha > 0 && <div className="msg ok ag-aviso" role="status">La versión {hecha} quedó publicada.</div>}
      {falla && <div className="msg bad ag-aviso" role="alert">{falla} <button type="button" className="lnk" onClick={cargar}>Intentar de nuevo</button></div>}
      <div className="ag-dos">
        <section className="card ag-actual" aria-labelledby="ag-1">
          <h2 id="ag-1">Versión publicada</h2>
          {!lista ? <p className="ag-nada" role="status">Cargando…</p> : actual ? (
            <>
              <strong className="ag-num">{actual.numero}</strong>
              <p className="ag-nota">{actual.notas}</p>
              <p className="ag-dato">{actual.por}<br />{fecha(actual.desde)}<br />{plural(actual.archivos, 'archivo', 'archivos')}</p>
            </>
          ) : !falla && <p className="ag-nada">Todavía no hay ninguna. Hasta que publique la primera, cada diseñador trabaja con la que tiene instalada.</p>}
        </section>
        <section className="card ag-nueva" aria-labelledby="ag-2">
          <h2 id="ag-2">Publicar una versión nueva</h2>
          {!archivo ? (
            <div className={'ag-zona' + (encima ? ' encima' : '')} onDragOver={(e) => { e.preventDefault(); setEncima(true) }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setEncima(false) }} onDrop={(e) => { e.preventDefault(); setEncima(false); elegir(e.dataTransfer.files[0]) }}>
              <span className="ag-ico"><Svg t={26}><path d="M12 16V4m0 0L8 8m4-4l4 4" /><path d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2" /></Svg></span>
              <b>{encima ? 'Suelte el .zip aquí' : 'Arrastre aquí el .zip del agente'}</b>
              <p>En GitHub, abra AGENTE-DIEPO, pulse el botón verde «Code» y luego «Download ZIP».</p>
              <button type="button" className="btn" onClick={() => campo.current.click()}>Elegir archivo</button>
            </div>
          ) : (
            <div className="ag-listo">
              <div className="ag-arch"><span className="ag-ico chico"><Svg t={20}><path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8l-5-5z" /><path d="M14 3v5h5" /></Svg></span><span className="ag-nombre" title={archivo.name}>{archivo.name}</span><button type="button" className="btn sec sm" disabled={paso === 'publicando'} onClick={quitar}>Cambiar</button></div>
              {paso === 'revisando' && <p className="ag-dato" role="status">Revisando el archivo…</p>}
              {c && (
                <>
                  <p className="ag-res">{previa.actual ? <>Respecto a la versión {previa.actual}: <b>{plural(c.cambian, 'archivo cambia', 'archivos cambian')}</b>, <b>{plural(c.nuevos, 'es nuevo', 'son nuevos')}</b> y <b>{plural(c.salen, 'ya no va', 'ya no van')}</b>.</> : <>Será la primera versión: <b>{plural(c.total, 'archivo', 'archivos')}</b>.</>}</p>
                  <label className="ag-campo"><span>¿Qué cambió?</span><textarea rows={3} maxLength={MAX} value={notas} readOnly={paso === 'publicando'} onChange={(e) => setNotas(e.target.value)} placeholder="Por ejemplo: nuevo modelo de infografía y corrección de las fotos en celular." /></label>
                  <div className="ag-pie"><small>Los diseñadores no pierden lo que hayan cambiado: su Claude guarda una copia.</small><button type="button" className="btn" disabled={!!paso || nota.length < MIN} onClick={publicar}>{paso === 'publicando' ? 'Publicando…' : 'Publicar versión ' + (previa.actual + 1)}</button></div>
                </>
              )}
            </div>
          )}
          <input ref={campo} type="file" accept=".zip,application/zip" hidden onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; elegir(f) }} />
          {error && <div className="msg bad ag-error" role="alert">{error}</div>}
        </section>
      </div>
      {lista && lista.length > 1 && (
        <section className="card ag-antes" aria-labelledby="ag-3">
          <h2 id="ag-3">Versiones anteriores</h2>
          <ol>{lista.slice(1).map((v) => <li key={v.numero}><span className="ag-chip">{v.numero}</span><div><p>{v.notas}</p><small>{v.por} · {fecha(v.desde)}</small></div></li>)}</ol>
        </section>
      )}
      {dialogo}
    </div>
  )
}
