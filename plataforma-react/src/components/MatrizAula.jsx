import { useEffect, useMemo, useRef, useState } from 'react'
import { api, RUTA_API } from '../lib/api.js'
import Hero from './matriz-aula/Hero.jsx'
import { Tablero, TableroEsqueleto } from './matriz-aula/Tablero.jsx'
import Estructura from './matriz-aula/Estructura.jsx'
import Graficas from './matriz-aula/Graficas.jsx'
import PorCompletar from './matriz-aula/PorCompletar.jsx'
import { IcoOk, IcoAlerta, IcoDescarga, IcoTabla, IcoCandado, IcoLista, IcoGrafica } from './matriz-aula/iconos.jsx'
import { CtxColores, mapaColores } from './matriz-aula/paleta.js'
import { aviso, reintentable, estadisticasDe, num, txt } from './matriz-aula/util.js'
import './matriz-aula.css'
import './matriz-aula/tablero.css'
import './matriz-aula/estructura.css'
import './matriz-aula/graficas.css'

const TABS = [['estructura', 'Estructura', IcoTabla], ['graficas', 'Gráficas', IcoGrafica], ['completar', 'Por completar', IcoLista]]
const ruta = (id, fin) => '/matriz-aula/proyectos/' + encodeURIComponent(id) + '/' + fin
const falla = (e) => ({ estado: e?.estado, texto: e?.estado ? aviso(e.estado) : (e?.message || aviso(0)), otra: reintentable(e?.estado) })

const CLAVE_USO = 'ma-ultimo-syllabus'
const leerUltimo = () => { try { return sessionStorage.getItem(CLAVE_USO) || '' } catch { return '' } }
const guardarUltimo = (v) => { try { sessionStorage.setItem(CLAVE_USO, v) } catch { /* sin almacenamiento */ } }

function Esqueleto() {
  return (
    <div className="ma-esq-todo" aria-hidden="true">
      <TableroEsqueleto />
      <div className="ma-esq ma-esq-tabs"><i /><i /><i /></div>
      {[0, 1, 2].map((i) => <div key={i} className="ma-esq ma-esq-un"><i style={{ width: 70 }} /><i style={{ width: '40%' }} /></div>)}
    </div>
  )
}

export default function MatrizAula({ lista }) {
  const [id, setId] = useState('')
  const [res, setRes] = useState(null)
  const [est, setEst] = useState(null)
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState(null)
  const [parcial, setParcial] = useState('')
  const [bajando, setBajando] = useState(false)
  const [hecho, setHecho] = useState('')
  const [intento, setIntento] = useState(0)
  const [tab, setTab] = useState('estructura')
  const refTabs = useRef([])
  const [cat, setCat] = useState({ estado: 'cargando', items: [], todos: true, error: '' })
  const [intentoCat, setIntentoCat] = useState(0)
  const respaldo = useMemo(() => (lista || []).map((p) => ({ clave: p.id, nombre: p.curso, programa: p.programa || '', responsable: '', guiones: null, unidades: null })), [lista])
  const usaRespaldo = cat.estado === 'error'
  const items = usaRespaldo ? respaldo : cat.items
  const sel = items.find((p) => p.clave === id)

  useEffect(() => {
    const ac = new AbortController()
    setCat((c) => ({ ...c, estado: 'cargando', error: '' }))
    api('GET', '/matriz-aula/syllabus').then((d) => {
      if (ac.signal.aborted) return
      const its = (Array.isArray(d?.items) ? d.items : []).filter((x) => x && x.clave)
      setCat({ estado: 'ok', items: its, todos: d?.todos !== false, error: '' })
      const u = leerUltimo()
      if (u && its.some((x) => x.clave === u)) setId((a) => a || u)
    }).catch((e) => {
      if (ac.signal.aborted) return
      setCat({ estado: 'error', items: [], todos: false, error: 'No se pudo cargar la lista completa de syllabus. ' + (e?.estado ? aviso(e.estado) : (e?.message || aviso(0))) + ' Se muestran solo los propios.' })
    })
    return () => ac.abort()
  }, [intentoCat])
  const elegir = (clave) => { setId(clave); guardarUltimo(clave) }

  useEffect(() => {
    setRes(null); setEst(null); setError(null); setParcial(''); setHecho(''); setCargando(false)
    if (!id) return undefined
    const ac = new AbortController()
    setCargando(true)
    Promise.allSettled([api('GET', ruta(id, 'resumen')), api('GET', ruta(id, 'estructura'))]).then(([r, s]) => {
      if (ac.signal.aborted) return
      if (r.status === 'rejected' && s.status === 'rejected') { setError(falla(r.reason)); return }
      if (r.status === 'fulfilled') setRes(r.value)
      if (s.status === 'fulfilled') setEst(s.value)
      setTab(s.status === 'fulfilled' ? 'estructura' : 'completar')
      if (s.status === 'rejected') setParcial('No se pudo cargar la estructura completa. ' + falla(s.reason).texto + ' Se muestra solo el resumen.')
      else if (r.status === 'rejected') setParcial('No se pudo cargar el resumen de pendientes. ' + falla(r.reason).texto + ' Se muestra la estructura.')
    }).finally(() => !ac.signal.aborted && setCargando(false))
    return () => ac.abort()
  }, [id, intento])

  const descargar = async () => {
    if (bajando || !id) return
    setError(null); setHecho(''); setBajando(true)
    try {
      const r = await fetch(RUTA_API + ruta(id, 'descargar'), { credentials: 'same-origin', headers: { 'x-ova': '1' }, cache: 'no-store' })
      if (!r.ok) { const d = await r.json().catch(() => null); const e = new Error((d && d.error) || aviso(r.status)); e.estado = r.status; throw e }
      const cd = r.headers.get('content-disposition') || ''
      const m = /filename\*=UTF-8''([^;]+)/i.exec(cd) || /filename="?([^";]+)"?/i.exec(cd)
      let nombre = 'Arquitectura del aula - ' + (sel?.nombre || 'curso') + '.xlsx'
      if (m) { try { nombre = decodeURIComponent(m[1]) } catch { nombre = m[1] } }
      const url = URL.createObjectURL(await r.blob())
      const a = Object.assign(document.createElement('a'), { href: url, download: nombre })
      document.body.appendChild(a); a.click(); a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 10000)
      setHecho(nombre)
    } catch (e) { const sinRed = e instanceof TypeError; setError({ texto: sinRed ? 'No hay conexión con Praxia. Revise su internet e inténtelo de nuevo.' : e.message, otra: false, descarga: sinRed || reintentable(e.estado) }) } finally { setBajando(false) }
  }

  const stats = useMemo(() => estadisticasDe(est), [est])
  const colorDe = useMemo(() => mapaColores(stats?.porFormato), [stats])
  const totales = stats?.totales || res?.conteo || null
  const comp = stats?.completitud || null
  const amarillas = num(res?.conteo?.amarillas)
  const pendTotal = comp ? comp.porCompletar : Array.isArray(res?.pendientes) ? res.pendientes.length : 0
  const hayDatos = !!(res || est)
  const asignatura = txt(est?.asignatura) || txt(est?.nombre) || txt(res?.nombre) || txt(sel?.nombre)
  const programa = txt(est?.programa) || txt(sel?.programa)
  const nivel = txt(est?.nivel)
  const estado = cargando ? 'Leyendo el syllabus…' : bajando ? 'Generando la matriz…' : hecho ? 'Descargada: ' + hecho : ''
  const listo = !!hecho && !cargando && !bajando

  const irA = (k) => {
    setTab(k)
    const reducido = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    requestAnimationFrame(() => document.getElementById('ma-detalle')?.scrollIntoView({ behavior: reducido ? 'auto' : 'smooth', block: 'start' }))
  }
  const puedeBajar = !!id && hayDatos
  const teclas = (e) => {
    const i = TABS.findIndex(([k]) => k === tab)
    const j = e.key === 'ArrowRight' ? (i + 1) % TABS.length : e.key === 'ArrowLeft' ? (i + TABS.length - 1) % TABS.length : e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : -1
    if (j < 0) return
    e.preventDefault(); setTab(TABS[j][0]); refTabs.current[j]?.focus()
  }
  const sinEstructura = (
    <div className="ma-vacio ma-sin-res"><div><h3>La estructura no está disponible</h3><p>Puede ver los pendientes en la pestaña «Por completar» o intentarlo de nuevo.</p><button type="button" className="btn sec sm ma-btn-t" onClick={() => setIntento((n) => n + 1)}>Reintentar</button></div></div>
  )

  return (
    <div className="wrapx fade ma">
      <Hero
        curso={asignatura} programa={programa} nivel={nivel} onDescargar={descargar} bajando={bajando} puedeBajar={puedeBajar}
        selector={{ items, valor: id, onElegir: elegir, cargando: cat.estado === 'cargando', error: cat.error, onReintentar: () => setIntentoCat((n) => n + 1), deshabilitado: bajando, todos: cat.todos, respaldo: usaRespaldo }}
      />

      <div className="ma-estado" aria-live="polite">
        {estado && <p className={listo ? 'ma-hecho' : 'ma-leyendo'}>{listo ? <IcoOk /> : <span className="bib-spin bib-spin-s" aria-hidden="true" />}{estado}</p>}
      </div>

      {error && (
        <div className={'msg err ma-error' + (error.estado === 403 ? ' ma-permiso' : '')} role="alert">
          {error.estado === 403 && <IcoCandado />}
          <span>{error.texto}</span>
          {(error.otra || error.descarga) && <button type="button" className="btn sm ma-reintento" onClick={error.otra ? () => setIntento((n) => n + 1) : descargar}>Reintentar</button>}
        </div>
      )}

      {!id && (
        <div className="ma-vacio">
          <span className="ma-vacio-ico"><IcoTabla /></span>
          <div>
            <h3>Aún no eligió un syllabus</h3>
            <p>Selecciónelo arriba: verá la matriz completa (unidades, temas, subtemas, recursos y evaluaciones), sus gráficas y lo que falta por completar.</p>
          </div>
        </div>
      )}

      {cargando && <Esqueleto />}

      {hayDatos && !cargando && (
        <>
          {parcial && (
            <div className="ma-parcial" role="status">
              <IcoAlerta /><span>{parcial}</span>
              <button type="button" className="btn sec sm ma-btn-t" onClick={() => setIntento((n) => n + 1)}>Reintentar</button>
            </div>
          )}

          <Tablero est={est} stats={stats} res={res} totales={totales} comp={comp} pendTotal={pendTotal} onTab={irA} onDescargar={descargar} bajando={bajando} puedeBajar={puedeBajar} />

          <section id="ma-detalle" className="ma-detalle" aria-labelledby="ma-det-t">
            <h3 id="ma-det-t" className="ma-det-t">Detalle de la matriz</h3>
          <div className="ma-tabs" role="tablist" aria-label="Secciones de la matriz" onKeyDown={teclas}>
            {TABS.map(([k, t, Ico], i) => (
              <button key={k} type="button" role="tab" id={'ma-tab-' + k} aria-selected={tab === k} aria-controls={'ma-pan-' + k} tabIndex={tab === k ? 0 : -1}
                ref={(el) => { refTabs.current[i] = el }} className={'ma-tab' + (tab === k ? ' on' : '')} onClick={() => setTab(k)}>
                <Ico />{t}{k === 'completar' && pendTotal > 0 ? <span className="ma-n">{pendTotal}</span> : null}
              </button>
            ))}
          </div>

          <div role="tabpanel" id={'ma-pan-' + tab} aria-labelledby={'ma-tab-' + tab} className="ma-panel">
            {tab === 'estructura' && (est ? <CtxColores.Provider value={colorDe}><Estructura est={est} pendTotal={pendTotal} /></CtxColores.Provider> : sinEstructura)}
            {tab === 'graficas' && (stats ? <Graficas stats={stats} colorDe={colorDe} /> : sinEstructura)}
            {tab === 'completar' && <PorCompletar res={res} amarillas={amarillas} porUnidad={stats?.porUnidad || []} />}
          </div>
          </section>
        </>
      )}
    </div>
  )
}
