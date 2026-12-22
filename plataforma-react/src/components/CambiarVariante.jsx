import { useEffect, useRef, useState } from 'react'
import { useFocoDialogo } from '../lib/foco.js'

// Por qué la categoría no ofrece ninguna variante (según «motivo» del servidor).
const SIN_FORMACION = 'Esta categoría no tiene plantillas para la formación del curso. Suba una en «Plantillas HTML» y vuelva a abrir esta ventana.'
const SIN_OPCIONES = {
  sin_variantes_aprobadas: 'Las plantillas de esta categoría para la formación del curso están sin aprobar. Apruebe una en «Plantillas HTML» y vuelva a abrir esta ventana.',
  sin_variantes_de_la_formacion: SIN_FORMACION,
  categoria_sin_variantes: SIN_FORMACION
}

// «Cambiar variante» de un recurso: lista las variantes de su categoría elegibles para la formación del curso (las que ya usa otro recurso de la unidad salen
// deshabilitadas) y, tras confirmar, pide al servidor el cambio: el recurso se regenera COMPLETO con la plantilla nueva. Estilos mínimos con prefijo er-var- (el diseño fino queda para después).
export default function CambiarVariante({ proyecto, recurso, api, confirmar, onCerrar, onHecho }) {
  const [d, setD] = useState(null)
  const [error, setError] = useState('')
  const [sel, setSel] = useState('')
  const [enviando, setEnviando] = useState(false)
  const caja = useRef(null)
  useFocoDialogo(caja)
  const ruta = '/proyectos/' + encodeURIComponent(proyecto) + '/pipeline/variantes/'
  useEffect(() => {
    let vivo = true
    api('GET', ruta + encodeURIComponent(recurso.codigo)).then((x) => {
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
    const texto = generado
      ? 'Se regenerará el recurso completo con la plantilla ' + sel.toUpperCase() + '. Se pierden las ediciones hechas a mano, el texto y las imágenes actuales; volverá a «Por revisar».'
      : 'Se cambiará la variante de este recurso a ' + sel.toUpperCase() + '. Todavía no está generado: la hoja de la matriz conserva la anterior hasta que se regenere.'
    if (!(await confirmar({ titulo: '¿Cambiar la variante de ' + recurso.codigo + '?', texto, tono: 'peligro', textoConfirmar: generado ? 'Cambiar y regenerar' : 'Cambiar' }))) return
    setEnviando(true); setError('')
    try { onHecho(await api('POST', ruta + 'cambiar', { codigo: recurso.codigo, plantilla: sel })) } catch (e) { setError(e.message || 'No se pudo cambiar la variante.') } finally { setEnviando(false) }
  }
  // La plantilla que el recurso tiene de verdad: puede no ser la asignada (se eliminó, o la elegida aún no se generó).
  let actualTxt = d && d.plantillaActual ? d.plantillaActual.toUpperCase() : 'ninguna'
  if (d && recurso.plantilla && (!d.plantillaActual || d.opciones.some((o) => o.porGenerar))) {
    const vigente = d.opciones.some((o) => o.plantilla === recurso.plantilla)
    actualTxt = recurso.plantilla.toUpperCase() + (vigente ? '' : ' (ya no está disponible)')
  }
  return (
    <div className="er-var-fondo" role="dialog" aria-modal="true" aria-label={'Cambiar la variante de ' + recurso.codigo} onMouseDown={(e) => { if (e.target === e.currentTarget && !enviando) onCerrar() }} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (!enviando) onCerrar() } }}>
      <div className="er-var-caja" ref={caja}>
        <h3 className="er-var-tit">Cambiar variante · {recurso.codigo}</h3>
        {!d && !error && <p className="er-var-nota">Cargando variantes…</p>}
        {d && (
          <>
            <p className="er-var-nota">Categoría {d.categoria}. Actual: <b>{actualTxt}</b>. Las que ya usa otro recurso de la unidad no se pueden elegir.</p>
            {d.bloqueo && <p className="er-var-mal" role="alert">{d.bloqueo.mensaje}</p>}
            {d.opciones.length === 0 && <p className="er-var-nota">{SIN_OPCIONES[d.motivo] || 'No hay otras variantes disponibles para este curso en esa categoría.'}</p>}
            <ul className="er-var-lista">
              {d.opciones.map((o) => {
                const off = !!o.usadaPor || o.actual || !!d.bloqueo
                return (
                  <li key={o.plantilla}>
                    <label className={'er-var-op' + (off ? ' off' : '') + (sel === o.plantilla ? ' on' : '')}>
                      <input type="radio" name="er-var" value={o.plantilla} disabled={off} checked={sel === o.plantilla} onChange={() => setSel(o.plantilla)} />
                      <span className="er-var-nom">{o.plantilla.toUpperCase()}</span>
                      {o.actual && <em>actual</em>}
                      {o.porGenerar && <em>elegida, falta generarla</em>}
                      {o.usadaPor && <em>en uso por {o.usadaPor}</em>}
                    </label>
                  </li>
                )
              })}
            </ul>
          </>
        )}
        {error && <p className="er-var-mal" role="alert">{error}</p>}
        <div className="er-var-acc">
          <button type="button" className="er-b" onClick={onCerrar} disabled={enviando}>Cancelar</button>
          <button type="button" className="er-b pri" onClick={aplicar} disabled={!sel || enviando || !!(d && d.bloqueo)}>{enviando ? 'Enviando…' : 'Cambiar variante'}</button>
        </div>
      </div>
    </div>
  )
}
