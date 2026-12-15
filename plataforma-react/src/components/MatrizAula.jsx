import { useEffect, useMemo, useRef, useState } from 'react'
import { api, RUTA_API } from '../lib/api.js'
import Titulo from './Titulo.jsx'
import { Kpis, KpisEsqueleto } from './matriz-aula/Kpis.jsx'
import Estructura from './matriz-aula/Estructura.jsx'
import Graficas from './matriz-aula/Graficas.jsx'
import PorCompletar from './matriz-aula/PorCompletar.jsx'
import { IcoOk, IcoAlerta, IcoDescarga, IcoTabla, IcoCandado, IcoLista, IcoGrafica } from './matriz-aula/iconos.jsx'
import { CtxColores, mapaColores } from './matriz-aula/paleta.js'
import { aviso, reintentable, estadisticasDe, num, txt } from './matriz-aula/util.js'
import './matriz-aula.css'
import './matriz-aula/estructura.css'
import './matriz-aula/graficas.css'

const TABS = [['estructura', 'Estructura', IcoTabla], ['graficas', 'Gráficas', IcoGrafica], ['completar', 'Por completar', IcoLista]]
const ruta = (id, fin) => '/matriz-aula/proyectos/' + encodeURIComponent(id) + '/' + fin
const falla = (e) => ({ estado: e?.estado, texto: e?.estado ? aviso(e.estado) : (e?.message || aviso(0)), otra: reintentable(e?.estado) })

function Esqueleto() {
  return (
    <div className="ma-esq-todo" aria-hidden="true">
      <div className="ma-ident ma-esq"><i style={{ width: 160, height: 14 }} /><i style={{ width: 120, height: 14 }} /><i style={{ width: 90, height: 14 }} /></div>
      <KpisEsqueleto />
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
  const sel = lista.find((p) => p.id === id)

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
      let nombre = 'Arquitectura del aula - ' + (sel?.curso || 'curso') + '.xlsx'
      if (m) { try { nombre = decodeURIComponent(m[1]) } catch { nombre = m[1] } }
      const url = URL.createObjectURL(await r.blob())
      const a = Object.assign(document.createElement('a'), { href: url, download: nombre })
      document.body.appendChild(a); a.click(); a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 10000)
      setHecho(nombre)
    } catch (e) { setError({ texto: e.message, otra: false, descarga: reintentable(e.estado) }) } finally { setBajando(false) }
  }

  const stats = useMemo(() => estadisticasDe(est), [est])
  const colorDe = useMemo(() => mapaColores(stats?.porFormato), [stats])
  const totales = stats?.totales || res?.conteo || null
  const comp = stats?.completitud || null
  const amarillas = num(res?.conteo?.amarillas)
  const pendTotal = comp ? comp.porCompletar : Array.isArray(res?.pendientes) ? res.pendientes.length : 0
  const hayDatos = !!(res || est)
  const asignatura = txt(est?.asignatura) || txt(est?.nombre) || txt(res?.nombre) || txt(sel?.curso)
  const programa = txt(est?.programa) || txt(sel?.programa)
  const nivel = txt(est?.nivel)
  const estado = cargando ? 'Leyendo el syllabus…' : bajando ? 'Generando la matriz…' : hecho ? 'Descargada: ' + hecho : ''
  const listo = !!hecho && !cargando && !bajando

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
      <Titulo icono="seguimiento" className="ma-tit">
        <h2>Matriz del aula</h2>
        <p>La arquitectura de su curso, tal como saldrá en el Excel «Arquitectura del aula».</p>
      </Titulo>

      <div className="ma-barra">
        <label className="ma-campo">
          <span>Syllabus</span>
          <select value={id} disabled={bajando} onChange={(e) => setId(e.target.value)}>
            <option value="">Seleccione un syllabus…</option>
            {lista.map((p) => <option key={p.id} value={p.id}>{p.curso}{p.programa ? ' · ' + p.programa : ''}</option>)}
          </select>
        </label>
        <button type="button" className="btn ma-bajar" onClick={descargar} disabled={!id || bajando || !hayDatos} aria-busy={bajando}>
          {bajando ? <><span className="bib-spin bib-spin-s" aria-hidden="true" /> Generando…</> : <><IcoDescarga /> Descargar matriz</>}
        </button>
      </div>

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

          {(asignatura || programa || nivel) && (
            <dl className="ma-ident">
              {asignatura && <div><dt>Asignatura</dt><dd>{asignatura}</dd></div>}
              {programa && <div><dt>Programa</dt><dd>{programa}</dd></div>}
              {nivel && <div><dt>Nivel</dt><dd>{nivel}</dd></div>}
            </dl>
          )}

          <Kpis totales={totales} comp={comp} />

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
        </>
      )}
    </div>
  )
}
