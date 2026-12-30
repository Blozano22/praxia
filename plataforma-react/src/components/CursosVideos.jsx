// Inicio del rol «Videos»: todos los cursos ya enviados a diseño que tienen videos en su matriz, sin que se los asignen. Primero, lo que lo espera a él.
import { useCallback, useEffect, useState } from 'react'
import { api } from '../lib/api.js'
import { GRUPOS_CURSO, etiquetasCurso, grupoCurso, ordenarCursos } from '../lib/auditoria-videos.js'
import { useAlNotificar } from '../lib/notificaciones.js'
import { useSondeo } from '../lib/sondeo.js'
import BuscarCurso, { coincideCurso } from './BuscarCurso.jsx'
import Titulo from './Titulo.jsx'
import './asignacion-diseno.css'
import './auditoria-unidades.css'
import './revision-video.css'

const Flecha = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>

export default function CursosVideos() {
  const [filas, setFilas] = useState(null)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [grupo, setGrupo] = useState('')
  const cargar = useCallback(async () => { try { setFilas(await api('GET', '/videos/cursos')); setError('') } catch (e) { setError(e.message || 'No se pudieron cargar los cursos.') } }, [])
  useSondeo(cargar, { activo: 'cursos-videos', cada: 30000 })
  useAlNotificar((n) => { if (/^video/.test(n.tipo)) cargar() })
  const abrir = (f) => window.dispatchEvent(new CustomEvent('praxia:videos', { detail: { id: f.proyecto_id, propietario: f.propietario_id, soloLectura: false } }))
  const buscados = ordenarCursos((filas || []).filter((f) => coincideCurso(f, q))), visibles = buscados.filter((f) => !grupo || grupoCurso(f) === grupo)
  return (
    <div className="wrapx fade">
      <Titulo icono="inicio">
        <h1>Cursos con videos</h1>
        <p className="lead">Los cursos enviados a diseño que tienen videos por hacer o ya hechos.</p>
      </Titulo>
      {error && <div className="msg err" role="alert">{error}</div>}
      {filas === null && !error && <p className="aud-cargando" role="status">Cargando…</p>}
      {filas && filas.length === 0 && <div className="asd-vacio"><b>Todavía no hay cursos con videos</b><span>Aparecerán aquí solos cuando un curso se envíe a diseño y su matriz tenga videos.</span></div>}
      {filas && filas.length > 0 && (
        <>
          <div className="asd-buscar aud-buscar"><BuscarCurso valor={q} onCambiar={setQ} n={visibles.length} /></div>
          <div className="asd-tabs cvi-tabs" role="group" aria-label="Filtrar cursos">
            {[['', 'Todos'], ...GRUPOS_CURSO].map(([k, t]) => <button key={k} type="button" className={grupo === k ? 'on' : ''} aria-pressed={grupo === k} onClick={() => setGrupo(k)}>{t} <span>{k ? buscados.filter((f) => grupoCurso(f) === k).length : buscados.length}</span></button>)}
          </div>
          {visibles.length === 0 && <div className="asd-vacio"><b>No hay cursos en esta lista</b><span>Pruebe con otra palabra o mire las otras pestañas.</span><button type="button" className="btn sec sm" onClick={() => { setQ(''); setGrupo('') }}>Ver todos los cursos</button></div>}
        </>
      )}
      {visibles.length > 0 && (
        <div className="asd-lista" role="list">
          <div className="asd-fila cvi-fila asd-cab" aria-hidden="true"><span>Curso</span><span>Docente</span><span>En qué van</span><span>Listos</span><span /></div>
          {visibles.map((f, i) => {
            const nombre = f.curso || f.proyecto_id, et = etiquetasCurso(f), v = f.videos
            return (
              <div className={'asd-fila cvi-fila cvi-g-' + grupoCurso(f)} role="listitem" style={{ '--i': Math.min(i, 10) }} key={f.propietario_id + '/' + f.proyecto_id}>
                <div className="asd-nom"><b>{nombre}</b>{f.programa && <small>{f.programa}</small>}</div>
                <div className="asd-doc"><span className="asd-lbl">Docente</span>{f.docente}</div>
                <div className="cvi-et">{et.length ? et.map(([c, t]) => <span key={t} className={'aud-chip ' + c}>{t}</span>) : <span className="aud-chip aprobado">Todos listos</span>}</div>
                <div className="cvi-av" style={{ '--p': (v.listos / v.total) * 100 + '%' }}><b>{v.listos}</b> de {v.total} {v.total === 1 ? 'video' : 'videos'}<i aria-hidden="true" /></div>
                <button type="button" className="btn sm" aria-label={'Abrir los videos de ' + nombre} onClick={() => abrir(f)}>Abrir{Flecha}</button>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
