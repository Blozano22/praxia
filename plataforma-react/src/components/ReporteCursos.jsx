import { useEffect, useMemo, useRef, useState } from 'react'
import { api, apiArchivo } from '../lib/api.js'
import { norm } from './matriz-aula/util.js'
import { IcoTabla, IcoDescarga, IcoBuscar, IcoUnidad, IcoTema, IcoSubtema, IcoRecurso, IcoActividad, IcoEntregable, IcoEvaluacion } from './matriz-aula/iconos.jsx'
import './matriz-aula.css'
import './matriz-aula/tablero.css'
import './sustento.css'
import './reporte-cursos.css'

// «Reporte de cursos»: todos los cursos de Praxia en una tabla y en un solo Excel. Las cifras son las de «Matriz del aula» (se leen los
// Google Docs de cada curso, por eso la tabla se va llenando); el libro lo arma el servidor (/reporte-cursos/excel).
const A_LA_VEZ = 3
const CIFRAS = [
  ['unidades', 'Unidades', IcoUnidad, 'nav'], ['temas', 'Temas', IcoTema, 'verde'], ['subtemas', 'Subtemas', IcoSubtema, 'rosa'], ['recursos', 'Recursos', IcoRecurso, 'azul'],
  ['actividades', 'Actividades', IcoActividad, 'naranja'], ['entregables', 'Entregables', IcoEntregable, 'agua'], ['evaluaciones', 'Evaluaciones', IcoEvaluacion, 'ambar']
]
const num = new Intl.NumberFormat('es-CO')

const base = (s) => ({ curso: s.nombre, programa: s.programa, nivel: '', responsable: s.responsable, carpeta: s.carpeta || '', observacion: s.carpeta ? '' : 'El curso no tiene carpeta de Drive en Praxia' })

async function filaDe(s) {
  try {
    const d = await api('GET', '/reporte-cursos/cursos/' + encodeURIComponent(s.clave))
    return { ...base(s), ...d, curso: d.curso || s.nombre, programa: d.programa || s.programa }
  } catch (e) { return { ...base(s), observacion: 'No se pudieron leer las cifras: ' + e.message } }
}

export default function ReporteCursos() {
  const [items, setItems] = useState(null)
  const [filas, setFilas] = useState({}) // clave → fila ya leída
  const [q, setQ] = useState('')
  const [error, setError] = useState('')
  const [bajando, setBajando] = useState(false)
  const [intento, setIntento] = useState(0)
  const vivo = useRef(0)

  useEffect(() => {
    const yo = ++vivo.current // otra carga (o salir de la pantalla) detiene esta
    setError(''); setItems(null); setFilas({})
    ;(async () => {
      const cursos = (await api('GET', '/reporte-cursos/cursos')).items || []
      if (vivo.current !== yo) return
      setItems(cursos)
      let sig = 0
      const trabajar = async () => {
        while (vivo.current === yo && sig < cursos.length) {
          const s = cursos[sig++]
          const f = await filaDe(s)
          if (vivo.current === yo) setFilas((v) => ({ ...v, [s.clave]: f }))
        }
      }
      await Promise.all(Array.from({ length: A_LA_VEZ }, trabajar))
    })().catch((e) => { if (vivo.current === yo) { setItems([]); setError(e.message) } })
    return () => { vivo.current++ }
  }, [intento])

  const total = items ? items.length : 0
  const van = Object.keys(filas).length
  const listo = total > 0 && van === total
  const visibles = useMemo(() => (items || []).filter((s) => norm([s.nombre, filas[s.clave]?.curso, filas[s.clave]?.programa || s.programa, s.responsable].join(' ')).includes(norm(q).trim())), [items, filas, q])

  const descargar = async () => {
    setError(''); setBajando(true)
    try {
      const libro = await apiArchivo('/reporte-cursos/excel', { filas: items.map((s) => filas[s.clave]) })
      const url = URL.createObjectURL(new Blob([libro], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
      const a = Object.assign(document.createElement('a'), { href: url, download: 'Reporte de cursos.xlsx' })
      document.body.appendChild(a); a.click(); a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 10000)
    } catch (e) { setError(e.message) } finally { setBajando(false) }
  }

  const sumas = useMemo(() => {
    const t = {}
    visibles.forEach((s) => CIFRAS.forEach(([k]) => { const v = filas[s.clave]?.[k]; if (v != null) t[k] = (t[k] || 0) + v }))
    return t
  }, [visibles, filas])
  const cargando = items === null || (total > 0 && !listo)

  return (
    <div className="wrapx fade">
      <div className="ma rc">
        {error && <div className="msg bad" role="alert">{error} <button type="button" className="rc-sec" onClick={() => setIntento((n) => n + 1)}>Reintentar</button></div>}
        <header className="ma-hero">
          <div className="ma-hero-tx">
            <h2 className="ma-hero-et"><IcoTabla /><span>Reporte de cursos</span></h2>
            <p className="ma-hero-curso">{items === null ? 'Cargando cursos…' : num.format(total) + (total === 1 ? ' curso en Praxia' : ' cursos en Praxia')}</p>
            <p className="ma-hero-sub" aria-live="polite">{total > 0 && !listo ? 'Leyendo cifras: ' + van + ' de ' + total + '. El Excel se habilita al terminar.' : 'Cifras y carpeta de cada curso, listas para descargar.'}</p>
            {total > 0 && !listo && <div className="rc-avance" role="progressbar" aria-label="Cursos leídos" aria-valuemin="0" aria-valuemax={total} aria-valuenow={van}><i style={{ width: (van / total) * 100 + '%' }} /></div>}
          </div>
          <div className="ma-hero-ctl">
            <button type="button" className="ma-bajar" onClick={descargar} disabled={!listo || bajando} aria-busy={bajando}>
              {bajando ? <><span className="bib-spin bib-spin-s" aria-hidden="true" /> Generando…</> : <><IcoDescarga /> Descargar Excel (todos)</>}
            </button>
          </div>
        </header>

        <div className="ma-grid">
          {CIFRAS.map(([k, t, Ico, tono]) => (
            <div key={k} className={'ma-card ma-k ma-c3 rc-kpi ma-t-' + tono}>
              <span className="ma-ico"><Ico /></span>
              <b className="ma-k-n">{sumas[k] == null ? '—' : num.format(sumas[k])}</b>
              <span className="ma-k-l">{t}</span>
            </div>
          ))}
          <div className="ma-card ma-k ma-c3 rc-kpi ma-t-nav">
            <span className="ma-ico"><IcoTabla /></span>
            <b className="ma-k-n">{items === null ? '—' : num.format(visibles.length)}</b>
            <span className="ma-k-l">Cursos en la tabla</span>
          </div>
        </div>

        <section className="ma-card rc-panel" aria-label="Cursos">
          <div className="rc-barra">
            <div className="rc-buscar">
              <IcoBuscar />
              <input type="search" aria-label="Buscar curso" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por curso, programa o responsable" />
            </div>
            <p className="rc-cuenta" role="status">{q.trim() ? visibles.length + ' de ' + total + ' · las cifras suman lo que ve' : 'Las cifras suman los cursos de la tabla'}</p>
            <button type="button" className="rc-sec" onClick={() => setIntento((n) => n + 1)} disabled={cargando}>Actualizar</button>
          </div>
          <div className="rc-scroll">
            <table className="tabla">
              <thead>
                <tr><th scope="col">Curso</th><th scope="col">Nivel</th><th scope="col">Responsable</th><th scope="col">Carpeta</th>{CIFRAS.map(([k, t]) => <th key={k} scope="col" className="num">{t}</th>)}<th scope="col">Observación</th></tr>
              </thead>
              <tbody>
                {visibles.map((s) => {
                  const f = filas[s.clave] || base(s)
                  return (
                    <tr key={s.clave}>
                      <th scope="row">{f.curso}<small>{f.programa || 'Sin programa'}</small></th>
                      <td>{f.nivel ? <span className="rc-nivel ma-t-nav">{f.nivel}</span> : '—'}</td>
                      <td>{f.responsable || '—'}</td>
                      <td>{/^https:\/\/(drive|docs)\.google\.com\//.test(f.carpeta) ? <a className="rc-abrir" href={f.carpeta} target="_blank" rel="noopener noreferrer" aria-label={'Abrir la carpeta de ' + f.curso}>Abrir ↗</a> : '—'}</td>
                      {CIFRAS.map(([k]) => <td key={k} className="num">{f[k] ?? (filas[s.clave] ? '—' : <span className="rc-esq" aria-label="Leyendo" />)}</td>)}
                      <td>{f.observacion && <span className="rc-obs">{f.observacion}</span>}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {items !== null && !visibles.length && <p className="rc-vacio">{total ? 'Ningún curso coincide con la búsqueda.' : 'Todavía no hay cursos en Praxia.'}</p>}
          </div>
        </section>
      </div>
    </div>
  )
}
