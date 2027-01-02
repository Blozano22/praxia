import CargaRecurso from './CargaRecurso.jsx'
import { estadoVideo, etiquetaActividad, nombreActividad } from '../lib/actividad-video.js'
import './actividad-video.css'

// Lo que distingue la actividad de un video en la lista de recursos y en el editor. Nada de esto lleva al video: solo dice en qué va.

export const IconoVideo = ({ tam = 13 }) => <svg className="av-ico" width={tam} height={tam} viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="4.5" stroke="currentColor" strokeWidth="2.4" /><path d="M10 8.4v7.2l6-3.6z" fill="currentColor" /></svg>

export const EtiquetaVideo = ({ r }) => <span className="av-et" title="Es la actividad de un video. Aquí solo se trabaja la actividad; el video se hace en «Generación de videos».">{etiquetaActividad(r)}</span>

export function ChipVideo({ r }) {
  const v = estadoVideo(r.video)
  return <span className={'av-est ' + v.tono} title={v.ayuda || undefined}><i aria-hidden="true" />{v.texto}</span>
}

// Lista del editor: una sola línea, como «Con actividad · Con bibliografía» de los demás recursos, para que la fila mida lo mismo. Al pasar el ratón sale completo.
export function LineaVideo({ r }) {
  const v = estadoVideo(r.video)
  return <small className="er-rec-partes av-linea" title={etiquetaActividad(r) + '\n' + v.texto + (v.ayuda ? '. ' + v.ayuda : '')}>{r.actividadEntregable ? 'Entregable' : 'Actividad'} · <span className={'av-v ' + v.tono}><i aria-hidden="true" />{v.corto}</span></small>
}

// Pantalla del editor cuando la actividad del video aún no existe (o falló): lo único que hay para mostrar es en qué va cada cosa y el botón para pedirla.
// onGenerar, onQuitar y onElegir llegan solo si la persona puede hacerlo; onElegir, además, solo en los cursos que pasan sin plantillas (lib/sin-plantillas.js).
export function SinActividadVideo({ r, ocupado, onGenerar, onQuitar, onElegir }) {
  const enCola = !!r.enColaRegenerar
  const haciendo = !enCola && r.estado === 'EN_PROCESO' && !r.sinRespuesta
  const mal = !enCola && !haciendo && (r.estado === 'ERROR' || !!r.sinRespuesta)
  const espera = !enCola && !haciendo && !!r.sinPlantilla // se genera al elegirle plantilla
  const nombre = nombreActividad(r)
  return (
    <div className="er-estado av-sin">
      {enCola || haciendo ? <CargaRecurso tam="grande" /> : <span className={'av-cuadro' + (mal ? ' mal' : '')} aria-hidden="true"><IconoVideo tam={30} /></span>}
      <div className="av-fila"><EtiquetaVideo r={r} /><ChipVideo r={r} /></div>
      <b>{enCola ? 'La actividad de este video está en cola' : haciendo ? 'La actividad de este video se está generando' : mal ? 'No se pudo generar la actividad de este video' : espera ? 'La actividad de este video todavía no tiene plantilla' : 'La actividad de este video todavía no se ha generado'}</b>
      {nombre && <span>{nombre}</span>}
      {!enCola && !haciendo && r.observaciones && <span>{r.observaciones}</span>}
      {!enCola && !haciendo && r.sinRespuesta && <span>Empezó a generarse y no ha habido más avisos: puede haberse interrumpido.</span>}
      <span>{enCola ? 'Empieza apenas termine lo que se está generando.' : haciendo ? 'Cuando termine, aparecerá en la lista como «Por revisar» y podrá abrirla para corregir sus textos.' : espera ? 'El guion del video está en esta misma pantalla. ' + (onElegir ? 'Al elegirle una, la actividad se genera con él' : 'Cuando se le elija una, la actividad se generará con él') + ', aunque el video aún no esté hecho.' : 'Se genera con el guion del video y se publica en su propio archivo, aunque el video aún no esté hecho.'}</span>
      {enCola
        ? onQuitar && <button type="button" className="er-b" disabled={ocupado} onClick={onQuitar}>Quitar de la cola</button>
        : !haciendo && <div className="er-estado-acc">
            {onGenerar && !espera && <button type="button" className="er-b pri" disabled={ocupado || !!(r.correccion && r.correccion.estado === 'abierta')} onClick={onGenerar}>{ocupado ? 'Enviando…' : mal ? 'Volver a generar la actividad' : 'Generar la actividad'}</button>}
            {onElegir && <button type="button" className={'er-b' + (espera ? ' pri' : '')} disabled={ocupado || !!(r.correccion && r.correccion.estado === 'abierta')} onClick={onElegir}>{espera ? 'Elegir plantilla' : 'Cambiar plantilla'}</button>}
          </div>}
    </div>
  )
}
