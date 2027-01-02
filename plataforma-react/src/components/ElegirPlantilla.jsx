import { useEffect, useState } from 'react'
import { mensajeDelCurso } from '../lib/agrupacion.js'
import { Variantes, Ventana } from './CambiarVariante.jsx'

// «Elegir plantilla» en un curso que pasa sin plantillas (lib/sin-plantillas.js): a este recurso nadie le ha repartido una. Se elige entre las de su tipo y, al elegirla, se genera con
// su guion; si lleva actividad, se elige ahí mismo y salen juntos. Con deActividad se elige solo la de su actividad: la de un video, o la de un recurso que se generó sin ella.
// pide: el tipo de actividad que dice el guion ('' si no lo dice).
export default function ElegirPlantilla({ proyecto, recurso, deActividad = false, pide = '', api, onCerrar, onHecho }) {
  const codigoAct = String(recurso.codigo).replace(/-R(\d+)$/, '-A$1')
  const [d, setD] = useState(null)
  const [act, setAct] = useState(null) // las de la actividad que sale con el recurso
  const [sel, setSel] = useState('')
  const [selAct, setSelAct] = useState('')
  const [error, setError] = useState('')
  const [enviando, setEnviando] = useState(false)
  const ruta = '/proyectos/' + encodeURIComponent(proyecto) + '/pipeline/variantes/'
  useEffect(() => {
    let vivo = true
    const leer = (codigo) => api('GET', ruta + encodeURIComponent(codigo))
    Promise.all([leer(deActividad ? codigoAct : recurso.codigo), !deActividad && recurso.conActividad ? leer(codigoAct).catch(() => null) : null]).then(([x, y]) => {
      if (!vivo) return
      const libres = x.opciones.filter((o) => !o.usadaPor && !o.actual), puesta = x.opciones.find((o) => o.porGenerar) || (libres.length === 1 && libres[0])
      setD(x); setAct(y); setSelAct((y && y.plantillaActual) || '')
      if (puesta && !x.bloqueo) setSel(puesta.plantilla) // la que ya se había elegido, o la única que hay
    }).catch((e) => { if (vivo) setError(e.message || 'No se pudieron cargar las plantillas.') })
    return () => { vivo = false }
  }, [recurso.codigo]) // eslint-disable-line react-hooks/exhaustive-deps
  const elegir = async () => {
    if (!sel || enviando) return
    setEnviando(true); setError('')
    try {
      if (act && act.conSuRecurso && selAct && selAct !== act.plantillaActual) await api('POST', ruta + 'cambiar', { codigo: codigoAct, plantilla: selAct }) // primero: así sale en la misma orden que el recurso
      onHecho(await api('POST', ruta + 'cambiar', { codigo: deActividad ? codigoAct : recurso.codigo, plantilla: sel }))
    } catch (e) { setError(mensajeDelCurso(e.message) || 'No se pudo elegir la plantilla.') } finally { setEnviando(false) }
  }
  const nada = !!d && d.opciones.length === 0
  const clase = d && (deActividad ? 'actividad' : d.categoriaNombre + ' (' + d.categoria + ')')
  const aprobada = d && d.modoPruebas ? 'Después' : 'Cuando esté aprobada'
  const titulo = (deActividad && !recurso.actividadVideo ? 'Elegir actividad' : 'Elegir plantilla') + ' · ' + recurso.codigo
  return (
    <Ventana etiqueta={titulo} titulo={titulo} ocupado={enviando} onCerrar={onCerrar}>
      {!d && !error && <p className="er-var-nota">Cargando plantillas…</p>}
      {nada && (
        <p className="er-var-nota">{d.motivo === 'sin_variantes_aprobadas'
          ? <>Las plantillas de <b>{clase}</b> para {d.sinPlantillas} están sin aprobar. Cuando se apruebe una en «Plantillas HTML», vuelva aquí y elíjala.</>
          : d.motivo === 'categoria_no_es_de_la_formacion'
            ? <>La categoría <b>{clase}</b> no está marcada para {d.sinPlantillas}. Quien administra las categorías la marca en «Plantillas HTML», en la pestaña «Categorías para n8n».</>
            : <>Todavía no hay plantillas de <b>{clase}</b> para {d.sinPlantillas}. Súbala en «Plantillas HTML», con «Subir variante», {deActividad ? 'en la categoría de la actividad y con' : 'en esa categoría y con'} esa formación. {aprobada}, vuelva aquí y elíjala.</>}</p>
      )}
      {d && !nada && (
        <>
          <p className="er-var-nota">{deActividad ? <>{pide && <>El guion pide: <b>{pide}</b>. </>}Al elegirla se genera solo la actividad{recurso.actividadVideo ? ', aunque el video todavía no esté hecho' : '; el recurso no cambia'}.</> : <>Tipo de recurso: <b>{clase}</b>. Al elegirla, el recurso se genera con su guion.</>}{d.opciones.some((o) => o.usadaPor) && ' Las que ya usa otro recurso de la unidad no se pueden elegir.'}</p>
          {d.bloqueo && <p className="er-var-mal" role="alert">{mensajeDelCurso(d.bloqueo.mensaje)}</p>}
          <Variantes opciones={d.opciones} sel={sel} onSel={setSel} bloqueado={!!d.bloqueo} />
          {act && (
            <div className="er-var-act">
              <label htmlFor="er-var-act">Su actividad</label>
              {act.opciones.length > 0 && (
                <select id="er-var-act" value={selAct} disabled={enviando} onChange={(e) => setSelAct(e.target.value)}>
                  {!act.plantillaActual && <option value="">Elegirla después</option>}
                  {act.opciones.map((o) => <option key={o.plantilla} value={o.plantilla}>{o.tipo} · {o.calificable ? 'calificable' : 'de práctica'} · {o.plantilla.toUpperCase()}</option>)}
                </select>
              )}
              <p>{pide && <>El guion pide: <b>{pide}</b>. </>}{act.opciones.length === 0 ? 'Todavía no hay plantillas de actividad para ' + act.sinPlantillas + ': el recurso se genera sin ella y podrá elegirla después.' : selAct ? 'Sale junto con el recurso.' : 'Si la deja para después, el recurso se genera sin ella.'}</p>
            </div>
          )}
        </>
      )}
      {error && <p className="er-var-mal" role="alert">{error}</p>}
      <div className="er-var-acc">
        <button type="button" className={'er-b' + (nada || (error && !d) ? ' pri' : '')} onClick={onCerrar} disabled={enviando}>{nada || (error && !d) ? 'Cerrar' : 'Cancelar'}</button>
        {!nada && !(error && !d) && <button type="button" className="er-b pri" onClick={elegir} disabled={!sel || enviando || !!(d && d.bloqueo)}>{enviando ? 'Enviando…' : d && d.conSuRecurso ? 'Elegir' : 'Elegir y generar'}</button>}
      </div>
    </Ventana>
  )
}
