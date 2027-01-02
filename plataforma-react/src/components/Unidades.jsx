import { useState } from 'react'
import { adjetivoDelCurso } from '../lib/agrupacion.js'
import { descargar } from '../lib/render.js'
import { etiquetaTema } from '../lib/ubicar.js'
import { clone, uid } from '../lib/util.js'
import { Tarjeta } from './Galeria.jsx'
import Guiones from './Guiones.jsx'
import { descartarError, iniciarGuiones, sincronizar, useFallosGuiones, useUnidadesGenerando } from '../lib/trabajosGuiones.js'
import { useConfirmar } from './Confirmar.jsx'
import { guionAPendiente } from '../lib/guionJson.js'
import { mensajeDeError } from '../lib/syllabus.js'
import './unidades.css'

// Un tema existe si tiene recursos, si se guardó con nombre/información o si n8n lo devolvió dentro de la unidad.
export function temasDe(s, unidad) {
  const doc = s.syllabus.documentos.find((d) => d.unidad === unidad)
  const n = new Set()
  s.recursos.forEach((r) => { if (r.unidad === unidad && r.numTema != null) n.add(r.numTema) })
  Object.entries((s.temas || {})[unidad] || {}).forEach(([k, v]) => { if ((v && v.nombre && v.nombre.trim()) || (v && v.info && Object.values(v.info).some(Boolean))) n.add(Number(k)) })
  ;((doc && doc.temas) || []).forEach((t) => n.add(t.n))
  return [...n].sort((a, b) => a - b)
}

// Recursos de una unidad: los que traen sus guiones (los mismos que se cuentan en cada uno); sin guiones, los ya creados.
const contados = new WeakMap()
const recursosDelGuion = (a) => {
  if (!contados.has(a)) { let n = 0; try { n = guionAPendiente(a).recursos.length } catch (e) { /* guion sin contenido */ } contados.set(a, n) }
  return contados.get(a)
}
function recursosDeUnidad(s, unidad) {
  const archivos = ((s.guionesUnidad || {})[unidad] || {}).archivos || []
  return archivos.length ? archivos.reduce((n, a) => n + recursosDelGuion(a), 0) : s.recursos.filter((r) => r.unidad === unidad).length
}

// Estado de una unidad según sus guiones (los que generó n8n y se aprueban uno por uno):
// completa (todos aprobados), en curso (generando, o generados con aprobaciones pendientes) o pendiente (aún sin generar).
function estadoUnidad(s, d, generando, fallos) {
  const archivos = ((s.guionesUnidad || {})[d.unidad] || {}).archivos || []
  const aprob = archivos.filter((a) => a.aprobado).length
  const gen = generando.includes(d.unidad)
  const recursos = recursosDeUnidad(s, d.unidad)
  const fallo = fallos[d.unidad] || null
  const pct = archivos.length ? Math.round((aprob / archivos.length) * 100) : 0
  const ok = !gen && !fallo && archivos.length > 0 && aprob === archivos.length
  const k = ok ? 'ok' : gen || archivos.length > 0 ? 'en' : 'pe'
  const texto = fallo ? (fallo.pendiente ? 'Falta guardar' : 'Falló la generación') : ok ? 'Guiones aprobados' : gen ? 'Generando…' : k === 'en' ? 'Por aprobar' : 'Pendiente'
  return { k, texto, total: archivos.length, aprob, recursos, pct, generando: gen, fallo }
}

// Una tarjeta por cada unidad que devolvió n8n.
export function Unidades({ s, onAbrir, soloLectura = false }) {
  const docs = s.syllabus.documentos.slice().sort((a, b) => a.unidad - b.unidad)
  const generando = useUnidadesGenerando(s.id)
  const fallos = useFallosGuiones(s.id)
  const [confirmar, dialogo] = useConfirmar()
  const reintentar = async (d, e) => {
    if (e.fallo.pendiente) { sincronizar(); return }
    if (!d.url) { onAbrir(d.unidad); return }
    if (e.total && !(await confirmar({ titulo: '¿Generar de nuevo los guiones?', texto: 'La Unidad ' + d.unidad + ' ya tiene ' + e.total + (e.total === 1 ? ' guion' : ' guiones') + '. Los nuevos los reemplazan y tendrá que revisarlos y aprobarlos otra vez.', tono: 'aviso', textoConfirmar: 'Generar de nuevo' }))) return
    iniciarGuiones({ id: s.id, unidad: d.unidad, params: { unidadUrl: d.url, syllabusUrl: s.syllabusUrl, bibliografiaId: s.bibliografiaId, unidad: d.unidad } })
    if (!s.bibliografiaId) onAbrir(d.unidad) // dentro de la unidad se elige la lectura de bibliografía
  }
  return (
    <div>
      {dialogo}
      <div className="pj">
        <div style={{ flex: 1, minWidth: 260 }}>
          <h2 style={{ margin: 0 }}>Guiones por unidad de «{s.curso}»</h2>
          <p className="help" style={{ margin: '2px 0 0' }}>Abra una unidad para ver sus temas y cargar el guion de sus recursos.</p>
        </div>
      </div>
      {docs.length === 0 && <div className="msg warn" style={{ marginTop: 14 }}>Este syllabus no tiene unidades. Vuelva al paso 2 (Unidades) y genere o agregue los documentos por unidad.</div>}
      {docs.length > 0 && (() => {
        const est = docs.map((d) => estadoUnidad(s, d, generando, fallos))
        const listas = est.filter((e) => e.k === 'ok').length
        return (
          <div className="ud-resumen">
            <div className="ud-res-tx"><b>Avance de guiones</b><span>{listas} de {docs.length} unidades listas</span></div>
            <div className="ud-res-seg" aria-hidden="true">{est.map((e, i) => <i key={i} className={e.k + (e.generando ? ' gen' : '')} style={e.k === 'en' ? { '--p': Math.max(e.pct, 12) + '%' } : undefined} />)}</div>
            <ul className="ud-leyenda"><li className="ok">{adjetivoDelCurso('Completa')}</li><li className="en">En curso</li><li className="pe">Pendiente</li></ul>
          </div>
        )
      })()}
      <div className="grid ud-grid" style={{ marginTop: 14 }}>
        {docs.map((d) => {
          const e = estadoUnidad(s, d, generando, fallos)
          return (
            <div className={'card ud ud-' + e.k + ' fade'} key={d.unidad}>
              <div className="ud-cab">
                <span className="ud-num" aria-hidden="true">{e.k === 'ok' ? <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7" /></svg> : d.unidad}</span>
                <div className="ud-tt"><h3>{'Unidad\u00a0' + d.unidad}</h3><span className="ud-sub" title={d.nombre}>{d.nombre}{d.aprobado ? '' : ' · documento sin aprobar'}</span></div>
                <span className={'ud-est ' + (e.fallo ? (e.fallo.pendiente ? 'en' : 'mal') : e.k)}>{e.texto}</span>
              </div>
              <div className="ud-cifras">
                <div><b>{e.total}</b><span>{e.total === 1 ? 'guion generado' : 'guiones generados'}</span></div>
                <div className="g"><b>{e.aprob}/{e.total}</b><span>aprobados</span></div>
                <div><b>{e.recursos}</b><span>recursos</span></div>
              </div>
              {e.fallo && <p className="ud-fallo" role="alert">{e.fallo.pendiente ? e.fallo.error.message : mensajeDeError(e.fallo.error).split('\n')[0]}</p>}
              <div className="ud-prog">
                <div className="ud-prog-tx"><span>{e.k === 'ok' ? 'Todos los guiones están aprobados' : e.generando ? 'Generando los guiones…' : e.k === 'en' ? (e.total - e.aprob) + (e.total - e.aprob === 1 ? ' guion por aprobar' : ' guiones por aprobar') : 'Sin guiones todavía'}</span><b>{e.pct}%</b></div>
                <div className="ud-bar"><i style={{ width: e.pct + '%' }} /></div>
              </div>
              <div className="ud-acc">
                {e.fallo && !soloLectura
                  ? <button className="btn ud-main" onClick={() => reintentar(d, e)}>{e.fallo.pendiente ? 'Intentar ahora' : 'Reintentar'}</button>
                  : <button className={'btn ud-main ' + e.k} onClick={() => onAbrir(d.unidad)}>{e.k === 'ok' ? 'Ver guiones' : e.generando ? 'Ver avance' : e.k === 'en' ? 'Revisar y aprobar' : 'Empezar unidad'}{e.k !== 'ok' && <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>}</button>}
                {d.url && <a className="btn sec" style={{ textDecoration: 'none' }} href={d.url} target="_blank" rel="noopener noreferrer">Ver documento</a>}
              </div>
              {e.fallo && !soloLectura && (
                <div className="ud-fallo-mas">
                  <button type="button" className="lnk" onClick={() => onAbrir(d.unidad)}>Abrir la unidad</button>
                  {!e.fallo.pendiente && <button type="button" className="lnk" onClick={() => descartarError(s.id, d.unidad)}>Descartar aviso</button>}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

// Paso «Recursos»: unidades → temas → recursos (misma estructura que el paso «Unidades»).
// sel = { u: unidad | 'sin' | null, t: undefined (lista de temas) | null (introducción) | número de tema }
export function Recursos({ s, sel, setSel, onCambio, onEditar, aviso }) {
  const docs = s.syllabus.documentos.slice().sort((a, b) => a.unidad - b.unidad)
  const sinUnidad = s.recursos.some((r) => r.unidad == null)
  const { u, t } = sel
  const unidad = u
  const sin = u === 'sin'
  const doc = u == null || sin ? null : docs.find((d) => d.unidad === u)
  const enUnidad = u == null ? [] : s.recursos.filter((r) => (sin ? r.unidad == null : r.unidad === u))
  const temas = u == null || sin ? [] : temasDe(s, u)
  const info = (n) => (u == null ? null : ((s.temas || {})[u] || {})[n]) || { nombre: '', info: {} }
  const n8nNombre = (n) => ((doc && doc.temas) || []).find((x) => x.n === n)?.nombre || ''
  const nombreTema = (n) => info(n).nombre || n8nNombre(n) || ''
  const poner = (n, c) => onCambio((x) => ({ ...x, temas: { ...x.temas, [u]: { ...((x.temas || {})[u] || {}), [n]: { ...info(n), ...((x.temas || {})[u] || {})[n], ...c } } } }))
  const reemplazar = (id, fn) => onCambio((x) => ({ ...x, recursos: x.recursos.flatMap((r) => (r.id === id ? fn(r) : [r])) }))
  const [confirmar, dialogo] = useConfirmar()
  const eliminar = async (r) => {
    if (await confirmar({ titulo: '¿Eliminar este recurso?', texto: 'No se puede deshacer.', tono: 'peligro', textoConfirmar: 'Eliminar' })) reemplazar(r.id, () => [])
  }
  const ir = (nuevo) => { setSel(nuevo); window.scrollTo({ top: 0 }) }
  const Pills = ({ rs, n }) => <div className="row" style={{ margin: '6px 0' }}><span className="pill">{rs} {rs === 1 ? 'recurso' : 'recursos'}</span>{n != null && <span className="pill">{n} {n === 1 ? 'tema' : 'temas'}</span>}</div>

  // 1) Lista de unidades
  if (u == null) {
    return (
      <div>
        <div className="pj"><div style={{ flex: 1, minWidth: 260 }}>
          <h2 style={{ margin: 0 }}>Recursos de «{s.curso}»</h2>
          <p className="help" style={{ margin: '2px 0 0' }}>Abra una unidad para ver sus temas y los recursos de cada uno. Los recursos se crean en el paso «Unidades», al aprobar los guiones.</p>
        </div></div>
        {docs.length === 0 && <div className="msg warn" style={{ marginTop: 14 }}>Este syllabus no tiene unidades todavía.</div>}
        <div className="grid" style={{ marginTop: 14 }}>
          {docs.map((d) => {
            const rs = s.recursos.filter((r) => r.unidad === d.unidad)
            return (
              <div className="card ud fade" key={d.unidad}>
                <span className="tipo">Unidad {d.unidad}</span>
                <h3>{d.nombre}</h3>
                <Pills rs={rs.length} n={temasDe(s, d.unidad).length} />
                <div className="row" style={{ marginTop: 'auto', paddingTop: 10 }}>
                  <button data-nav className="btn sm" onClick={() => ir({ u: d.unidad, t: undefined })}>Abrir unidad</button>
                </div>
              </div>
            )
          })}
          {sinUnidad && (
            <div className="card ud fade">
              <span className="tipo">Sin unidad</span>
              <h3>Recursos sin unidad asignada</h3>
              <Pills rs={s.recursos.filter((r) => r.unidad == null).length} />
              <div className="row" style={{ marginTop: 'auto', paddingTop: 10 }}><button data-nav className="btn sm" onClick={() => ir({ u: 'sin', t: null })}>Abrir</button></div>
            </div>
          )}
        </div>
      </div>
    )
  }

  const tituloUnidad = sin ? 'Recursos sin unidad asignada' : 'Unidad ' + unidad + ' · ' + (doc ? doc.nombre : '')
  const crumbsBase = <><button data-nav className="lnk" onClick={() => ir({ u: null })}>Unidades</button> › </>

  // 3) Recursos de un tema (o de la introducción)
  if (t !== undefined) {
    const rs = enUnidad.filter((r) => (t == null ? r.numTema == null : r.numTema === t))
    const inf = t == null ? { nombre: '', info: {} } : info(t)
    return (
      <div className="fade">
        {dialogo}
        <div className="crumbs">{crumbsBase}{sin ? <b>Sin unidad</b> : <><button data-nav className="lnk" onClick={() => ir({ u, t: undefined })}>Unidad {unidad}</button> › <b>{t == null ? 'Introducción' : 'Tema ' + t}</b></>}</div>
        <div className="pj" style={{ marginTop: 6 }}>
          <div>
            <h2 style={{ margin: 0 }}>{sin ? tituloUnidad : (t == null ? 'Introducción de la unidad ' + unidad : 'Tema ' + t + (nombreTema(t) ? ' · ' + nombreTema(t) : ''))}</h2>
            <p className="help" style={{ margin: '2px 0 0' }}>{rs.length} {rs.length === 1 ? 'recurso' : 'recursos'}</p>
          </div>
        </div>
        {t != null && (
          <div className="row" style={{ margin: '12px 0' }}>
            <label className="help" htmlFor={'nt' + t}>Nombre del tema</label>
            <input id={'nt' + t} type="text" style={{ flex: 1, minWidth: 220, maxWidth: 520 }} placeholder={n8nNombre(t) || 'Nombre del tema (opcional)'} value={inf.nombre || ''} onChange={(e) => poner(t, { nombre: e.target.value })} />
          </div>
        )}
        {t != null && (inf.info?.indicadores || inf.info?.resultado || inf.info?.guion) && (
          <details className="dt" style={{ margin: '4px 0 12px' }}>
            <summary>Información del guion de este tema</summary>
            {inf.info.guion && <p className="help">Guion: {inf.info.guion}{inf.info.horas ? ' · ' + inf.info.horas + ' horas estimadas' : ''}</p>}
            {inf.info.resultado && <p style={{ fontSize: '.9rem' }}><b>Resultado de aprendizaje: </b>{inf.info.resultado}</p>}
            {inf.info.indicadores && <p style={{ fontSize: '.9rem' }}><b>Indicadores de logro: </b>{inf.info.indicadores}</p>}
          </details>
        )}
        {rs.length === 0 ? (
          <div className="msg info" style={{ marginTop: 12 }}>Este tema todavía no tiene recursos. Se crean desde «Unidades», al aprobar sus guiones.</div>
        ) : (
          <div className="grid" style={{ marginTop: 12 }}>
            {rs.map((r) => (
              <Tarjeta key={r.id} r={r}
                onAbrir={() => onEditar(r.id)}
                onDescargar={() => { descargar(r); aviso('Descargando…') }}
                onDuplicar={() => reemplazar(r.id, (x) => { const c = clone(x); c.id = uid(); c.datos.titulo += ' (copia)'; return [x, c] })}
                onEliminar={() => eliminar(r)} />
            ))}
          </div>
        )}
      </div>
    )
  }

  // 2) Temas de una unidad
  const intro = enUnidad.filter((r) => r.numTema == null)
  return (
    <div className="fade">
      <div className="crumbs">{crumbsBase}<b>Unidad {unidad}</b></div>
      <div className="pj" style={{ marginTop: 6 }}>
        <div>
          <h2 style={{ margin: 0 }}>{tituloUnidad}</h2>
          <p className="help" style={{ margin: '2px 0 0' }}>{enUnidad.length} recursos · {temas.length} {temas.length === 1 ? 'tema' : 'temas'}</p>
        </div>
      </div>
      {enUnidad.length === 0 && temas.length === 0 && <div className="msg info" style={{ marginTop: 14 }}>Aún no hay recursos en esta unidad. Se crean en el paso «Unidades», al aprobar los guiones.</div>}
      <div className="grid" style={{ marginTop: 14 }}>
        {intro.length > 0 && (
          <div className="card ud fade">
            <span className="tipo">Introducción</span>
            <h3>Presentación de la unidad</h3>
            <Pills rs={intro.length} />
            <div className="row" style={{ marginTop: 'auto', paddingTop: 10 }}><button data-nav className="btn sm" onClick={() => ir({ u, t: null })}>Ver recursos</button></div>
          </div>
        )}
        {temas.map((n) => {
          const rs = enUnidad.filter((r) => r.numTema === n)
          return (
            <div className="card ud fade" key={n}>
              <span className="tipo">Tema {n}</span>
              <h3>{nombreTema(n) || 'Tema sin nombre'}</h3>
              <Pills rs={rs.length} />
              <div className="row" style={{ marginTop: 'auto', paddingTop: 10 }}><button data-nav className="btn sm" onClick={() => ir({ u, t: n })}>Ver recursos</button></div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// Dentro de una unidad: se crean sus guiones, se aprueban y de ahí salen los recursos.
export function UnidadVista({ s, unidad, onCambio, onVolver, onCrearDeGuiones, soloLectura = false }) {
  const doc = s.syllabus.documentos.find((d) => d.unidad === unidad)
  const nRecursos = recursosDeUnidad(s, unidad)
  const temas = temasDe(s, unidad)
  return (
    <div className="fade">
      <div className="crumbs"><button data-nav className="lnk" onClick={onVolver}>Unidades</button> › <b>{'Unidad\u00a0' + unidad}</b></div>
      <div className="pj" style={{ marginTop: 6 }}>
        <div>
          <h2 style={{ margin: 0 }}>{'Unidad\u00a0' + unidad} · {doc ? doc.nombre : ''}</h2>
          <p className="help" style={{ margin: '2px 0 0' }}>{nRecursos} {nRecursos === 1 ? 'recurso' : 'recursos'} · {temas.length} {temas.length === 1 ? 'tema' : 'temas'}</p>
        </div>
        <div className="row">
          {doc && doc.url && <a className="btn sec sm" style={{ textDecoration: 'none' }} href={doc.url} target="_blank" rel="noopener noreferrer">Ver documento de la unidad</a>}        </div>
      </div>
      <Guiones s={s} unidad={unidad} doc={doc} onCambio={onCambio} onCrear={(a) => onCrearDeGuiones(unidad, a)} soloLectura={soloLectura} />
    </div>
  )
}
