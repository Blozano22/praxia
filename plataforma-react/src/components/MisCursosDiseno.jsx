import { useEffect, useState } from 'react'
import { api } from '../lib/api.js'
import Titulo from './Titulo.jsx'
import DisenoCurso from './DisenoCurso.jsx'
import BuscarCurso, { coincideCurso } from './BuscarCurso.jsx'
import { Avance, colorAv, iniciales, pasosDe } from './AsignacionDiseno.jsx'
import { leerHash, ponerHash } from '../lib/hashEstado.js'
import { useAlNotificar } from '../lib/notificaciones.js'
import './asignacion-diseno.css'
import './mis-cursos-diseno.css'

const ico = (d, t = 14) => <svg width={t} height={t} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
const IcoCarpeta = ({ size = 16 }) => ico(<path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z" />, size)
const ICO_ESTADO = {
  en_diseno: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  asignado: <><circle cx="12" cy="12" r="9" /><path d="m8 12 3 3 5-6" /></>,
  en_revision_docente: <><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>
}
const ICO_MAT = <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 10h18M9 10v10" /></>
const ICO_H5P = <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m10 9 5 3-5 3z" /></>
const ICO_APR = <><path d="M9 11l3 3 8-8" /><path d="M20 12v6a2 2 0 01-2 2H6a2 2 0 01-2-2V6a2 2 0 012-2h9" /></>
const ICO_LISTO = <><circle cx="12" cy="12" r="9" /><path d="m8 12 3 3 5-6" /></>
// Paso en que va cada curso (el mismo de la columna «Avance»): 0 Matrices, 1 H5P, 2 Aprobación, 3 terminado (todo aprobado o con el docente).
const pasoDe = (f) => pasosDe(f).actual
const ICO_CORR = <><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z" /></>

// Inicio del diseñador: los cursos que la coordinación le asignó; cada uno abre su vista de diseño (matrices y H5P).
const ESTADOS = { asignado: ['ok', 'Asignado'], en_revision_docente: ['info', 'En revisión del docente'], en_diseno: ['warn', 'Sin asignar'] }

export default function MisCursosDiseno({ pestanas }) {
  const [filas, setFilas] = useState(null)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  // El curso abierto queda en la dirección (?p=<dueño>&c=<curso>): al recargar la página se vuelve a abrir (y DisenoCurso/MatricesH5P restauran el editor).
  const [abierto, setAbierto] = useState(() => (leerHash('p') && leerHash('c') ? { propietario_id: leerHash('p'), proyecto_id: leerHash('c') } : null))
  // Solo con esta pantalla en la dirección: al recargar «Generación de videos» se monta un instante y borraba su ?p=.
  useEffect(() => { if (location.hash.startsWith('#/mis-cursos-diseno')) ponerHash(abierto ? { p: abierto.propietario_id, c: abierto.proyecto_id } : { p: '', c: '', r: '', parte: '' }) }, [abierto])
  const cargar = () => api('GET', '/diseno/mios').then(setFilas).catch((e) => setError(e.message || 'No se pudo cargar.'))
  useEffect(() => { cargar() }, [])
  useAlNotificar((n) => { if (n.para === 'disenador') cargar() })
  if (abierto) return <DisenoCurso propietario={abierto.propietario_id} proyecto={abierto.proyecto_id} onVolver={() => setAbierto(null)} />
  const visibles = (filas || []).filter((f) => coincideCurso(f, q))
  return (
    <div className="wrapx fade">
      <Titulo icono="inicio">
        <h1>Cursos asignados a mí</h1>
        <p className="lead">Cursos que la coordinación le asignó para diseñar.</p>
      </Titulo>
      {pestanas}
      {error && <div className="msg err" role="alert">{error}</div>}
      {filas && filas.length > 0 && (
        <div className="asd-resumen mcd-resumen">
          {[
            ['total', ICO_MAT, filas.filter((f) => pasoDe(f) === 0).length, 'en matrices'],
            ['warn', ICO_H5P, filas.filter((f) => pasoDe(f) === 1).length, 'en H5P'],
            ['info', ICO_APR, filas.filter((f) => pasoDe(f) === 2).length, 'por aprobar'],
            ['ok', ICO_LISTO, filas.filter((f) => pasoDe(f) === 3).length, 'terminados'],
            ['corr', ICO_CORR, filas.filter((f) => pasosDe(f).correcciones > 0 || f.correcciones_listas > 0 || f.correcciones_auditor > 0).length, 'con correcciones']
          ].map(([cls, dibujo, n, texto]) => {
            const pct = Math.round((n / filas.length) * 100)
            return (
              <div className={'asd-cifra ' + cls} key={cls}>
                <span className="asd-cifra-ico" aria-hidden="true">{ico(dibujo, 22)}</span>
                <div className="asd-cifra-txt"><b>{n}</b> <span>{texto}</span></div>
                <small className="asd-cifra-pct">{pct}%</small>
                <span className="asd-cifra-barra" aria-hidden="true"><i style={{ width: pct + '%' }} /></span>
              </div>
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
      {filas && filas.length > 0 && <div className="asd-buscar"><BuscarCurso valor={q} onCambiar={setQ} n={visibles.length} /></div>}
      {filas && filas.length > 0 && visibles.length === 0 && (
        <div className="asd-vacio">
          <b>Ningún curso coincide con «{q.trim()}»</b>
          <span>Pruebe con otra palabra del nombre.</span>
          <button type="button" className="btn sec sm" onClick={() => setQ('')}>Ver todos los cursos</button>
        </div>
      )}
      {visibles.length > 0 && (
        <div className="asd-lista" role="list">
          <div className="asd-fila mcd-fila asd-cab" aria-hidden="true"><span>Curso</span><span>Docente</span><span>Estado</span><span>Avance</span><span>Acciones</span></div>
          {visibles.map((f, idx) => {
            const [cls, txt] = ESTADOS[f.estado] || ['', f.estado]
            const nombreCurso = f.curso || f.proyecto_id
            return (
              <div className={'asd-fila mcd-fila asd-e-' + f.estado} role="listitem" style={{ '--i': Math.min(idx, 10) }} key={f.propietario_id + '/' + f.proyecto_id}>
                <div className="asd-nom"><b>{nombreCurso}</b>{f.programa && <small>{f.programa}</small>}</div>
                <div className="asd-doc"><span className="asd-lbl">Docente</span><span className="asd-doc-in"><span className="asd-av" style={colorAv(f.docente)} aria-hidden="true">{iniciales(f.docente)}</span><span>{f.docente}</span></span></div>
                <div className="asd-est mcd-est">
                  <span className="asd-lbl">Estado</span>
                  <span className={'pill ' + cls}>{ICO_ESTADO[f.estado] && ico(ICO_ESTADO[f.estado], 13)}{txt}</span>
                  {f.correcciones_listas > 0 && <span className="pill mcd-corr">{ico(ICO_CORR, 13)}{f.correcciones_listas} {f.correcciones_listas === 1 ? 'corrección lista' : 'correcciones listas'} para revisar</span>}
                  {f.correcciones_auditor > 0 && <span className="pill mcd-corr">{ico(ICO_CORR, 13)}{f.correcciones_auditor} {f.correcciones_auditor === 1 ? 'corrección' : 'correcciones'} del auditor</span>}
                </div>
                <Avance f={f} />
                <div className="mcd-acc">
                  {f.carpeta && <a className="btn sec sm" href={f.carpeta} target="_blank" rel="noreferrer"><IcoCarpeta />Carpeta de Drive</a>}
                  <button type="button" className="btn sm mcd-abrir" aria-label={'Abrir ' + nombreCurso} onClick={() => setAbierto(f)}>Abrir{ico(<path d="M5 12h14M13 6l6 6-6 6" />, 16)}</button>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
