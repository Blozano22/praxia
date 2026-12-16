import { useContext } from 'react'
import { CtxColores } from './paleta.js'
import { IcoEnlace } from './iconos.jsx'
import { txt } from './util.js'

const CLASES = { recurso: 'Recurso', actividad: 'Actividad', entregable: 'Entregable', intro: 'Introducción', banner: 'Banner', presentacion: 'Presentación', rubrica: 'Rúbrica' }

// Celda del Excel: con pendiente va en amarillo (#FFF2CC) y, si está vacía, lo dice con texto sutil.
export function Celda({ et, pend, children, tipo }) {
  const vacia = children == null || children === ''
  return (
    <div role="cell" data-et={et} className={'ma-c' + (tipo ? ' ' + tipo : '') + (pend ? ' pend' : '') + (vacia && !pend ? ' sin' : '')}>
      {vacia ? (pend ? <em className="ma-porcom">Por completar</em> : <span aria-hidden="true">—</span>) : children}
    </div>
  )
}

function Enlace({ v }) {
  const s = txt(v).trim()
  if (!/^https?:\/\//i.test(s)) return s
  let corto = s
  try { const u = new URL(s); corto = u.hostname.replace(/^www\./, '') + (u.pathname.length > 1 ? u.pathname : '') } catch { /* se deja completo */ }
  return <a className="ma-enlace" href={s} target="_blank" rel="noopener noreferrer" title={s}><IcoEnlace /><span>{corto}</span></a>
}

export function CabTabla() {
  return (
    <div role="row" className="ma-fila ma-cab">
      <div role="columnheader">Recurso / Título</div>
      <div role="columnheader">Tipo de recurso</div>
      <div role="columnheader">Configuración</div>
      <div role="columnheader">Formato</div>
      <div role="columnheader">Enlace / archivo</div>
    </div>
  )
}

// Una fila de la matriz. «clase» decide la etiqueta; el resto son los campos literales del Excel.
export default function Fila({ clase, codigo, titulo, tipo, formato, archivo, pendiente, calificable, configuracion, porcentaje }) {
  const color = useContext(CtxColores)
  const p = !!pendiente
  return (
    <div role="row" className={'ma-fila ma-f-' + clase + (p ? ' tiene-pend' : '')}>
      <Celda et="Recurso / Título" pend={p && !titulo} tipo="ma-c-tit">
        {(titulo || codigo || clase === 'rubrica') ? (
          <>
            <span className={'ma-clase ma-clase-' + clase}>{CLASES[clase] || clase}</span>
            {codigo ? <code className="ma-codigo">{codigo}</code> : null}
            {titulo ? <span className="ma-titulo">{titulo}</span> : null}
            {calificable ? <span className="ma-clase ma-clase-calificable">Calificable{porcentaje ? ' · ' + porcentaje : ''}</span> : null}
          </>
        ) : null}
      </Celda>
      <Celda et="Tipo de recurso" pend={p && !tipo}>{tipo ? <span className="ma-tipo"><i style={{ background: color(formato) }} aria-hidden="true" />{tipo}</span> : null}</Celda>
      <Celda et="Configuración">{configuracion ? <span className="ma-fmt">{configuracion}</span> : null}</Celda>
      <Celda et="Formato" pend={p && !formato}>{formato ? <span className="ma-fmt">{formato}</span> : null}</Celda>
      <Celda et="Enlace / archivo">{archivo ? <Enlace v={archivo} /> : null}</Celda>
    </div>
  )
}
