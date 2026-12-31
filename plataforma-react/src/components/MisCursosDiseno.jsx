import { useEffect, useState } from 'react'
import { api } from '../lib/api.js'
import Titulo from './Titulo.jsx'
import DisenoCurso from './DisenoCurso.jsx'
import BuscarCurso, { coincideCurso } from './BuscarCurso.jsx'
import { Avance, colorAv, iniciales } from './AsignacionDiseno.jsx'
import { BarraTemas, ICO_SITUACION } from './EstadoAuditoria.jsx'
import { GRUPOS, ordenar, situacion } from '../lib/estado-diseno.js'
import { leerHash, ponerHash } from '../lib/hashEstado.js'
import { useAlCambiarMensajes, useAlNotificar } from '../lib/notificaciones.js'
import Silenciar, { claseSilencio, useSilencios } from './Silenciar.jsx'
import './asignacion-diseno.css'
import './mis-cursos-diseno.css'

const ico = (d, t = 14) => <svg width={t} height={t} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
const IcoCarpeta = ({ size = 16 }) => ico(<path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z" />, size)
const VACIO = { devuelto: 'No tiene cursos devueltos', diseno: 'No tiene cursos en diseño', revision: 'No tiene cursos en revisión', aprobado: 'Todavía no hay cursos aprobados' }

// Inicio del diseñador: los cursos que la coordinación le asignó; cada uno abre su vista de diseño (matrices y H5P).
// Cada curso dice en qué está (devuelto, en diseño, en revisión o aprobado) y las tarjetas de arriba filtran por eso; primero va lo que tiene que corregir.

export default function MisCursosDiseno({ pestanas }) {
  const [filas, setFilas] = useState(null)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [grupo, setGrupo] = useState('')
  // El curso abierto queda en la dirección (?p=<dueño>&c=<curso>): al recargar la página se vuelve a abrir (y DisenoCurso/MatricesH5P restauran el editor).
  const [abierto, setAbierto] = useState(() => (leerHash('p') && leerHash('c') ? { propietario_id: leerHash('p'), proyecto_id: leerHash('c') } : null))
  // Solo con esta pantalla en la dirección: al recargar «Generación de videos» se monta un instante y borraba su ?p=.
  useEffect(() => { if (location.hash.startsWith('#/mis-cursos-diseno')) ponerHash(abierto ? { p: abierto.propietario_id, c: abierto.proyecto_id } : { p: '', c: '', r: '', parte: '' }) }, [abierto])
  const cargar = () => api('GET', '/diseno/mios').then(setFilas).catch((e) => setError(e.message || 'No se pudo cargar.'))
  useEffect(() => { if (!abierto) cargar() }, [abierto]) // también al volver de un curso: pudo devolver lo que le pidieron
  useAlNotificar((n) => { if (n.para === 'disenador') cargar() })
  useAlCambiarMensajes(() => { if (!abierto) cargar() }) // también lo que pasa en un curso silenciado
  const silencios = useSilencios('disenador')
  if (abierto) return <DisenoCurso propietario={abierto.propietario_id} proyecto={abierto.proyecto_id} onVolver={() => setAbierto(null)} />
  const lista = ordenar(filas || []).map((f) => ({ ...f, s: situacion(f) }))
  const cuantos = (g) => lista.filter((f) => f.s.grupo === g).length
  const visibles = lista.filter((f) => (!grupo || f.s.grupo === grupo) && coincideCurso(f, q))
  return (
    <div className="wrapx fade">
      <Titulo icono="inicio">
        <h1>Cursos asignados a mí</h1>
        <p className="lead">Cursos que la coordinación le asignó para diseñar. Primero aparecen los que le devolvieron.</p>
      </Titulo>
      {pestanas}
      {error && <div className="msg err" role="alert">{error}</div>}
      {filas && filas.length > 0 && (
        <div className="asd-resumen mcd-resumen" role="group" aria-label="Filtrar los cursos por estado">
          {GRUPOS.map(({ id, uno, titulo }) => {
            const n = cuantos(id)
            return (
              <button type="button" className={'asd-cifra mcd-c-' + id + (n ? '' : ' cero')} key={id} aria-pressed={grupo === id} disabled={!n && grupo !== id} onClick={() => setGrupo(grupo === id ? '' : id)}>
                <span className="asd-cifra-ico" aria-hidden="true">{ico(ICO_SITUACION[id], 22)}</span>
                <span className="asd-cifra-txt"><b>{n}</b> <span>{n === 1 ? uno : titulo}</span></span>
              </button>
            )
          })}
        </div>
      )}
      {filas === null && !error && (
        <div className="asd-sk" role="status">
          <span className="asd-sk-voz">Cargando…</span>
          {[0, 1, 2].map((i) => (
            <div className="asd-sk-fila" key={i} aria-hidden="true">
              <span className="pl-sk asd-sk-av" />
              <span className="asd-sk-col"><span className="pl-sk asd-sk-nom" /><span className="pl-sk asd-sk-sub" /></span>
              <span className="pl-sk asd-sk-pill" />
              <span className="pl-sk asd-sk-btn" />
            </div>
          ))}
        </div>
      )}
      {filas && filas.length === 0 && (
        <div className="asd-vacio mcd-vacio">
          <svg className="asd-vacio-arte" width="160" height="112" viewBox="0 0 160 112" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <ellipse className="asd-arte-fondo" cx="80" cy="60" rx="72" ry="48" />
            <rect className="asd-arte-hoja atras" x="46" y="18" width="62" height="74" rx="9" transform="rotate(-8 77 55)" />
            <rect className="asd-arte-hoja" x="52" y="20" width="62" height="74" rx="9" />
            <path className="asd-arte-linea" d="M64 38h38M64 50h38M64 62h22" />
            <circle className="asd-arte-sello" cx="112" cy="80" r="17" />
            <path className="asd-arte-check" d="m104 80 6 6 11-12" />
            <path className="asd-arte-chispa" d="M28 30v10M23 35h10M136 30v8M132 34h8" />
          </svg>
          <h2>Aún no tiene cursos asignados</h2>
          <p>Cuando la coordinación le asigne un curso, aparecerá aquí.</p>
        </div>
      )}
      {filas && filas.length > 0 && <div className="asd-buscar mcd-buscar"><BuscarCurso valor={q} onCambiar={setQ} n={visibles.length} />{grupo && <button type="button" className="mcd-todos" onClick={() => setGrupo('')}>Ver todos los cursos ({filas.length})</button>}</div>}
      {filas && filas.length > 0 && visibles.length === 0 && (
        <div className="asd-vacio">
          <b>{q.trim() ? 'Ningún curso' + (grupo ? ' de este grupo' : '') + ' coincide con «' + q.trim() + '»' : VACIO[grupo]}</b>
          <span>{q.trim() ? 'Pruebe con otra palabra del nombre.' : 'Puede ver los demás cursos.'}</span>
          <button type="button" className="btn sec sm" onClick={() => { setQ(''); setGrupo('') }}>Ver todos los cursos</button>
        </div>
      )}
      {visibles.length > 0 && (
        <div className="asd-lista" role="list">
          <div className="asd-fila mcd-fila asd-cab" aria-hidden="true"><span>Curso</span><span>Docente</span><span>Estado</span><span>Avance</span><span>Acciones</span></div>
          {visibles.map((f, idx) => {
            const { s } = f, devuelto = s.grupo === 'devuelto'
            const nombreCurso = f.curso || f.proyecto_id
            return (
              <div className={'asd-fila mcd-fila mcd-s-' + s.grupo + claseSilencio(silencios, f)} role="listitem" style={{ '--i': Math.min(idx, 10) }} key={f.propietario_id + '/' + f.proyecto_id}>
                <div className="asd-nom"><b>{nombreCurso}</b>{f.programa && <small>{f.programa}</small>}</div>
                <div className="asd-doc"><span className="asd-lbl">Docente</span><span className="asd-doc-in"><span className="asd-av" style={colorAv(f.docente)} aria-hidden="true">{iniciales(f.docente)}</span><span>{f.docente}</span></span></div>
                <div className="asd-est mcd-est">
                  <span className="asd-lbl">Estado</span>
                  <span className="mcd-sit" title={s.detalle.join(' · ') || undefined}>{ico(ICO_SITUACION[s.grupo], 15)}{s.texto}</span>
                  {s.porSubir > 0 && <span className="mcd-det ambar" title={'El auditor no ' + (s.porSubir === 1 ? 'lo puede abrir hasta que lo publique' : 'los puede abrir hasta que los publique')}>Falta publicar {s.porSubir === 1 ? '1 recurso' : s.porSubir + ' recursos'}</span>}
                  {f.correcciones_listas > 0 && <span className="mcd-det azul">{f.correcciones_listas === 1 ? '1 guion ya corregido por el docente' : f.correcciones_listas + ' guiones ya corregidos por el docente'}</span>}
                  {s.temas.total > s.temas.sin && <BarraTemas temas={s.temas} />}
                </div>
                <Avance f={f} />
                <div className="mcd-acc">
                  {f.carpeta && <a className="btn sec sm" href={f.carpeta} target="_blank" rel="noreferrer"><IcoCarpeta />Carpeta de Drive</a>}
                  <button type="button" className="btn sm mcd-abrir" aria-label={(devuelto ? 'Corregir ' : 'Abrir ') + nombreCurso} onClick={() => setAbierto(f)}>{devuelto ? 'Corregir' : 'Abrir'}{ico(<path d="M5 12h14M13 6l6 6-6 6" />, 16)}</button>
                </div>
                <Silenciar f={f} silencios={silencios} />
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
