import { useEffect, useRef, useState } from 'react'
import { mensajeDelCurso } from '../lib/agrupacion.js'
import { useFocoDialogo } from '../lib/foco.js'

// Por qué la categoría no ofrece ninguna variante (según «motivo» del servidor).
const SIN_FORMACION = 'Esta categoría no tiene plantillas para la formación del curso. Suba una en «Plantillas HTML» y vuelva a abrir esta ventana.'
const SIN_OPCIONES = {
  sin_variantes_aprobadas: 'Las plantillas de esta categoría para la formación del curso están sin aprobar. Apruebe una en «Plantillas HTML» y vuelva a abrir esta ventana.',
  sin_variantes_de_la_formacion: SIN_FORMACION,
  categoria_sin_variantes: SIN_FORMACION
}

// La ventana y la lista de variantes, que también usa «Elegir plantilla» (ElegirPlantilla.jsx).
export function Ventana({ etiqueta, titulo, ocupado, onCerrar, children }) {
  const caja = useRef(null)
  useFocoDialogo(caja)
  return (
    <div className="er-var-fondo" role="dialog" aria-modal="true" aria-label={etiqueta} onMouseDown={(e) => { if (e.target === e.currentTarget && !ocupado) onCerrar() }} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (!ocupado) onCerrar() } }}>
      <div className="er-var-caja" ref={caja}>
        <h3 className="er-var-tit">{titulo}</h3>
        {children}
      </div>
    </div>
  )
}
// Las actividades de un curso sin plantillas salen de todos los tipos (o.tipo): ahí manda el tipo y el nombre de la plantilla va debajo.
export function Variantes({ opciones, sel, onSel, bloqueado }) {
  return (
    <ul className="er-var-lista">
      {opciones.map((o) => {
        const off = !!o.usadaPor || o.actual || bloqueado, nombre = o.plantilla.toUpperCase()
        return (
          <li key={o.plantilla}>
            <label className={'er-var-op' + (off ? ' off' : '') + (sel === o.plantilla ? ' on' : '')}>
              <input type="radio" name="er-var" value={o.plantilla} disabled={off} checked={sel === o.plantilla} onChange={() => onSel(o.plantilla)} />
              <span className="er-var-nom">{o.tipo ? <>{o.tipo}<small>{nombre} · {o.calificable ? 'calificable' : 'de práctica'}</small></> : nombre}</span>
              {o.actual && <em>actual</em>}
              {o.porGenerar && <em>elegida, falta generarla</em>}
              {!o.actual && !o.porGenerar && o.tambienEn && <em>también en {o.tambienEn}</em>}
              {o.usadaPor && <em>en uso por {o.usadaPor}</em>}
            </label>
          </li>
        )
      })}
    </ul>
  )
}

// «Cambiar variante» de un recurso: lista las variantes de su categoría elegibles para la formación del curso (las que ya usa otro recurso de la unidad salen
// deshabilitadas) y, tras confirmar, pide al servidor el cambio: el recurso se regenera COMPLETO con la plantilla nueva. Estilos mínimos con prefijo er-var- (el diseño fino queda para después).
// Con deActividad se cambia la de su ACTIVIDAD (U1-T1-R2 → U1-T1-A2): se regenera solo ella y sus variantes sí pueden repetirse en la unidad.
export default function CambiarVariante({ proyecto, recurso, deActividad = false, api, confirmar, onCerrar, onHecho }) {
  const codigo = deActividad ? String(recurso.codigo).replace(/-R(\d+)$/, '-A$1') : recurso.codigo
  const [d, setD] = useState(null)
  const [error, setError] = useState('')
  const [sel, setSel] = useState('')
  const [enviando, setEnviando] = useState(false)
  const ruta = '/proyectos/' + encodeURIComponent(proyecto) + '/pipeline/variantes/'
  useEffect(() => {
    let vivo = true
    api('GET', ruta + encodeURIComponent(codigo)).then((x) => {
      if (!vivo) return
      setD(x)
      const libres = x.opciones.filter((o) => !o.usadaPor && !o.actual)
      if (libres.length === 1 && !x.bloqueo) setSel(libres[0].plantilla) // una sola salida: ya viene marcada
    }).catch((e) => { if (vivo) setError(e.message || 'No se pudieron cargar las variantes.') })
    return () => { vivo = false }
  }, [recurso.codigo]) // eslint-disable-line react-hooks/exhaustive-deps
  const aplicar = async () => {
    if (!sel || enviando) return
    const generado = ['POR_REVISAR', 'GENERADO', 'ERROR'].includes(recurso.estado)
    const texto = deActividad
      ? 'Se generará de nuevo solo la actividad, con la plantilla ' + sel.toUpperCase() + '. Se pierden las ediciones hechas a mano en la actividad y sus imágenes; el recurso y la bibliografía no se tocan. Volverá a «Por revisar».'
      : generado
      ? 'Se regenerará el recurso completo con la plantilla ' + sel.toUpperCase() + '. Se pierden las ediciones hechas a mano, el texto y las imágenes actuales; volverá a «Por revisar».'
      : 'Se cambiará la variante de este recurso a ' + sel.toUpperCase() + '. Todavía no está generado: la hoja de la matriz conserva la anterior hasta que se regenere.'
    if (!(await confirmar({ titulo: '¿Cambiar la variante de ' + (deActividad ? 'la actividad de ' : '') + recurso.codigo + '?', texto, tono: 'peligro', textoConfirmar: generado ? 'Cambiar y regenerar' : 'Cambiar' }))) return
    setEnviando(true); setError('')
    try { onHecho(await api('POST', ruta + 'cambiar', { codigo, plantilla: sel })) } catch (e) { setError(e.message || 'No se pudo cambiar la variante.') } finally { setEnviando(false) }
  }
  // La plantilla que el recurso tiene de verdad: puede no ser la asignada (se eliminó, o la elegida aún no se generó).
  let actualTxt = d && d.plantillaActual ? d.plantillaActual.toUpperCase() : 'ninguna'
  if (d && deActividad && d.plantillaGenerada) {
    actualTxt = d.plantillaGenerada.toUpperCase() + (d.opciones.some((o) => o.plantilla === d.plantillaGenerada) ? '' : ' (ya no está disponible)')
  } else if (d && !deActividad && recurso.plantilla && (!d.plantillaActual || d.opciones.some((o) => o.porGenerar))) {
    const vigente = d.opciones.some((o) => o.plantilla === recurso.plantilla)
    actualTxt = recurso.plantilla.toUpperCase() + (vigente ? '' : ' (ya no está disponible)')
  }
  return (
    <Ventana etiqueta={'Cambiar la variante de ' + (deActividad ? 'la actividad de ' : '') + recurso.codigo} titulo={(deActividad ? 'Cambiar variante de la actividad' : 'Cambiar variante') + ' · ' + recurso.codigo} ocupado={enviando} onCerrar={onCerrar}>
      {!d && !error && <p className="er-var-nota">Cargando variantes…</p>}
      {d && (
        <>
          <p className="er-var-nota">{d.categoria ? 'Categoría ' + d.categoria + '. ' : ''}Actual: <b>{actualTxt}</b>. {!deActividad ? 'Las que ya usa otro recurso de la unidad no se pueden elegir.' : d.sinPlantillas ? 'Salen las de todos los tipos de actividad.' : 'Solo salen las del mismo tipo de actividad' + (d.calificable ? ', calificables.' : ', de práctica.')}</p>
          {d.bloqueo && <p className="er-var-mal" role="alert">{mensajeDelCurso(d.bloqueo.mensaje)}</p>}
          {d.opciones.length === 0 && <p className="er-var-nota">{SIN_OPCIONES[d.motivo] || 'No hay otras variantes disponibles para este curso en esa categoría.'}</p>}
          {d.opciones.length === 1 && d.opciones[0].actual && <p className="er-var-nota">Es la única variante disponible para este curso.</p>}
          <Variantes opciones={d.opciones} sel={sel} onSel={setSel} bloqueado={!!d.bloqueo} />
        </>
      )}
      {error && <p className="er-var-mal" role="alert">{error}</p>}
      <div className="er-var-acc">
        <button type="button" className="er-b" onClick={onCerrar} disabled={enviando}>Cancelar</button>
        <button type="button" className="er-b pri" onClick={aplicar} disabled={!sel || enviando || !!(d && d.bloqueo)}>{enviando ? 'Enviando…' : 'Cambiar variante'}</button>
      </div>
    </Ventana>
  )
}
