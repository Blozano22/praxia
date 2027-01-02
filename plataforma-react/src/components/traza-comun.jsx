import { colorAv, iniciales } from './AsignacionDiseno.jsx'
import { conAgrupacion } from '../lib/agrupacion.js'
import { avanceFase, duracionFase, nombreDeFase } from '../lib/trazabilidad.js'
import './asignacion-diseno.css'
import './trazabilidad.css'

// Piezas que comparten la lista y el detalle de «Seguimiento».
const CHECK = <path d="M5 12.5l4.5 4.5L19 7" />
const LAPIZ = <><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z" /></>
const ESCUDO = <path d="M12 3l8 3v6c0 5-3.5 7.8-8 9-4.5-1.2-8-4-8-9V6z" />
const HOJA = <><path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8z" /><path d="M14 3v5h5M9 13h6M9 17h4" /></>
const LINEAS = <path d="M9 6h11M9 12h11M9 18h7M4 6h.01M4 12h.01M4 18h.01" />
const CAPAS = <><path d="M12 3l9 5-9 5-9-5z" /><path d="M3 13l9 5 9-5" /></>
export const ICONOS = {
  unidades: HOJA, guiones: LINEAS, diseno: CAPAS,
  pedagogica: <path d="M12 6.5C10 5 7 4.5 3 5v13c4-.5 7 0 9 1.5 2-1.5 5-2 9-1.5V5c-4-.5-7 0-9 1.5zM12 6.5v13" />,
  calidad: <>{ESCUDO}<path d="M8.5 12l2.5 2.5 4.5-5" /></>, aprobado: <path d="M5 21V4h12l-2.5 4L17 12H5" />,
  bajar: <path d="M12 4v11M7.5 11L12 15.5 16.5 11M5 20h14" />, check: CHECK, lapiz: LAPIZ, doc: HOJA, guion: LINEAS, recurso: CAPAS, sello: <>{ESCUDO}<path d="M8.5 12l2.5 2.5 4.5-5" /></>,
  chat: <path d="M4 5h16v11H9l-5 4z" />, enviar: <path d="M21 3L10 14M21 3l-7 18-4-7-7-4z" />, persona: <><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 3.6-6 8-6s8 2 8 6" /></>,
  tabla: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 10h18M9 10v9" /></>, video: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M10 9l5 3-5 3z" /></>,
  curso: <><path d="M2 9l10-5 10 5-10 5z" /><path d="M6 11.5V16c0 1.2 2.7 3 6 3s6-1.8 6-3v-4.5" /></>, volver: <path d="M4 5v5h5M4.6 10A8 8 0 1112 20a8 8 0 01-7.6-5.5" />,
  reloj: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>, flecha: <path d="M9 5l7 7-7 7" />, abajo: <path d="M6 9l6 6 6-6" />, abrir: <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5" />,
  pausa: <path d="M9 6v12M15 6v12" />, ojo: <><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>
}
export const Ico = ({ n, t = 18, g = 2 }) => <svg width={t} height={t} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={g} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONOS[n]}</svg>

export const Avatar = ({ nombre, t = 32 }) => <span className="asd-av tz-av" style={{ ...colorAv(nombre), width: t, height: t, fontSize: t > 34 ? '.86rem' : '.74rem' }} aria-hidden="true">{iniciales(nombre)}</span>
// Las caras encimadas y «+N» (nunca «+1»: se muestra la que falta); los nombres van siempre en texto al lado.
export const Caras = ({ personas, t = 32, max = 2 }) => {
  const n = personas.length <= max + 1 ? personas.length : max
  return (
  <span className="tz-caras" aria-hidden="true">
    {personas.slice(0, n).map((p) => <Avatar key={p.id || p.nombre} nombre={p.nombre} t={t} />)}
    {personas.length > n && <span className="asd-av tz-av tz-av-mas" style={{ width: t, height: t }}>+{personas.length - n}</span>}
  </span>
  )
}

// Estado de una revisión o aprobación: siempre icono y texto, nunca solo el color.
const PUNTOS = { aprobado: 'check', revision: 'reloj', por_aprobar: 'reloj', correccion: 'lapiz', corregido: 'check', cambio: 'volver', falta: null }
export const Punto = ({ estado }) => <span className={'tz-punto ' + estado} aria-hidden="true">{PUNTOS[estado] && <Ico n={PUNTOS[estado]} t={13} g={estado === 'aprobado' || estado === 'corregido' ? 3 : 2.4} />}</span>

// Las cinco fases en miniatura: cada tramo se llena según lo que lleva. El detalle va en el título y para lectores de pantalla.
export function Pista({ curso }) {
  const { fases } = curso
  const detalle = conAgrupacion(curso, () => fases.map((f) => nombreDeFase(f.clave) + ': ' + avanceFase(f) + (f.estado === 'pendiente' ? '' : ' (' + duracionFase(f) + ')')).join('\n'))
  return (
    <span className="tz-pista" title={detalle}>
      <span className="asd-sr">{detalle}</span>
      {fases.map((f) => {
        const p = f.estado === 'hecha' ? 100 : f.estado === 'pendiente' ? 0 : Math.max(12, Math.round((f.hechos / (f.total || 1)) * 100))
        return <i key={f.clave} className={f.estado + (f.sin_asignar ? ' sin' : '')} style={{ '--p': p + '%' }} aria-hidden="true" />
      })}
    </span>
  )
}

export const Selector = ({ etiqueta, valor, onCambiar, children, className = '' }) => (
  <span className={'tz-sel ' + className}>
    <select aria-label={etiqueta} value={valor} onChange={(e) => onCambiar(e.target.value)}>{children}</select>
    <Ico n="abajo" t={15} g={2.4} />
  </span>
)

// Los códigos de recurso (U1-T2-R1, U1-PRES) se resaltan dentro de una frase.
export const conCodigos = (t) => String(t).split(/(U\d+-[A-Z0-9]+(?:-[A-Z0-9]+)*)/).map((x, i) => (i % 2 ? <b key={i} className="tz-cod">{x}</b> : x))
