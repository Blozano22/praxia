// «Videos por revisar» en la pantalla de cada auditor (nivel 1: pedagógico; 2: calidad): los videos que le mandaron y, recogidos, los que ya revisó o están corrigiendo.
import { useCallback, useEffect, useState } from 'react'
import { api } from '../lib/api.js'
import { chipVideo } from '../lib/auditoria-videos.js'
import { leerHash, ponerHash } from '../lib/hashEstado.js'
import { hace, useAlNotificar } from '../lib/notificaciones.js'
import { AuditarVideo } from './RevisionVideo.jsx'

const Flecha = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>

export default function VideosPorRevisar({ nivel, onAsignado }) {
  const [d, setD] = useState(null)
  const [error, setError] = useState('')
  const [abierto, setAbierto] = useState(() => leerHash('video'))
  const [otros, setOtros] = useState(false)
  const [asignando, setAsignando] = useState('')
  const cargar = useCallback(async () => {
    try { setD(await api('GET', '/videos/auditoria/' + nivel + '/mias')); setError('') } catch (e) { if (![403, 404, 503].includes(e.estado)) setError(e.message || 'No se pudieron cargar los videos por revisar.') } // sin la migración no hay videos en auditoría
  }, [nivel])
  useEffect(() => { if (!abierto) cargar() }, [abierto, cargar])
  useEffect(() => { ponerHash({ video: abierto }) }, [abierto])
  useAlNotificar((n) => { if (/^video/.test(n.tipo)) cargar() })
  const asignarmelo = async (v) => {
    setAsignando(v.id)
    try { await api('POST', '/auditoria-unidades/general/asignar', { propietarioId: v.propietario_id, proyectoId: v.proyecto_id, agregar: [d.yo], quitar: [] }); if (onAsignado) onAsignado(); setAbierto(v.id) } catch (e) { setError(e.message || 'No se pudo asignar.') } finally { setAsignando('') }
  }
  const fila = (v) => {
    const chip = chipVideo(v, nivel)
    return (
      <div className={'asd-fila vpr-fila' + (v.turno ? ' pend' : '')} role="listitem" key={v.id}>
        <div className="asd-nom"><b>{v.titulo || v.codigo}</b><small>{[v.codigo, v.formato].filter(Boolean).join(' · ')}</small></div>
        <div className="vpr-dato">{v.curso || v.proyecto_id}{v.programa && <small>{v.programa}</small>}</div>
        <div className="vpr-dato">{v.turno ? <>{v.enviado_por || 'Equipo de videos'}<small>Lo envió {hace(v.enviado_en)}</small></> : <span className={'aud-chip ' + chip[0]}>{chip[1]}</span>}</div>
        <div className="vpr-acc">
          {v.mio ? <button type="button" className={'btn sm' + (v.turno ? '' : ' sec')} aria-label={(v.turno ? 'Revisar ' : 'Ver ') + (v.titulo || v.codigo)} onClick={() => setAbierto(v.id)}>{v.turno ? 'Revisar' : 'Ver'}{Flecha}</button>
            : <><span className="vpr-dato"><small>{v.auditores.length ? 'A cargo de ' + v.auditores.map((x) => x.nombre).join(', ') : 'Curso sin asignar'}</small></span><button type="button" className="btn sm" disabled={!!asignando} title="Le asigna el curso y abre el video" onClick={() => asignarmelo(v)}>{asignando === v.id ? 'Asignando…' : 'Asignármelo'}</button></>}
        </div>
      </div>
    )
  }
  const mios = d ? d.videos.filter((v) => v.turno) : [], resto = d ? d.videos.filter((v) => !v.turno) : []
  return (
    <>
      {error && <div className="msg err" role="alert">{error}</div>}
      {d && d.videos.length > 0 && (
        <section className="vpr" aria-label="Videos por revisar">
          <h2>Videos por revisar <span>{mios.length}</span></h2>
          {mios.length > 0 ? <div className="asd-lista" role="list">{mios.map(fila)}</div> : <p className="rvv-nada">No tiene videos esperando su revisión.</p>}
          {resto.length > 0 && <button type="button" className="btn sm sec vpr-otros" aria-expanded={otros} onClick={() => setOtros(!otros)}>{otros ? 'Ocultar los que ya revisó' : 'Ver los que ya revisó (' + resto.length + ')'}</button>}
          {otros && resto.length > 0 && <div className="asd-lista vpr-otros" role="list">{resto.map(fila)}</div>}
        </section>
      )}
      {abierto && <AuditarVideo key={abierto} nivel={nivel} id={abierto} onVolver={() => setAbierto('')} />}
    </>
  )
}
