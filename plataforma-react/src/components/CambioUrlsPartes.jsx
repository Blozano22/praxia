// Las piezas de «Cambio de URL»: elegir el curso, traer la matriz, la fila de un enlace, lo que se acaba de cambiar y el historial.
// Solo pintan: lo que se lee, se decide y se cambia está en CambioUrls.jsx.
import { Fragment, useState } from 'react'
import BuscarCurso from './BuscarCurso.jsx'
import { agruparHistorial, corta, cuantos, nombreCorto, partirReferencia, repartir } from '../lib/cambioUrls.js'
import { norm } from './matriz-aula/util.js'

const Ico = ({ children, t = 18 }) => <svg width={t} height={t} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
const IcoFuera = () => <Ico t={14}><path d="M14 4h6v6M20 4l-9 9M19 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V6a1 1 0 011-1h5" /></Ico>
const IcoIr = () => <Ico t={18}><path d="M9 6l6 6-6 6" /></Ico>
export const IcoBaja = () => <Ico t={18}><path d="M6 9l6 6 6-6" /></Ico>
const IcoSube = () => <Ico><path d="M12 16V5M7.5 9.5L12 5l4.5 4.5M5 19h14" /></Ico>
const IcoDos = () => <Ico><rect x="3" y="4.5" width="7.5" height="15" rx="1.5" /><rect x="13.5" y="4.5" width="7.5" height="15" rx="1.5" /></Ico>
const IcoOk = ({ t = 18 }) => <Ico t={t}><path d="M5 12.5l4.5 4.5L19 7" /></Ico>
const IcoOjo = () => <Ico><path d="M12 3.5l9 15.5H3z" /><path d="M12 10v4M12 17h.01" /></Ico>

const esWeb = (u) => /^https?:\/\//i.test(u || '')
const fechaHora = (iso) => { const f = new Date(iso); return isNaN(f) ? '' : f.toLocaleString('es-CO', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }) }

// Un enlace en corto (sitio y archivo); completo, al pasar por encima.
export function Direccion({ url, rotulo, tono = '' }) {
  const c = corta(url)
  const dentro = <>{rotulo && <i>{rotulo}</i>}<span><b>{c.sitio}</b>{c.archivo && <em>{c.archivo}</em>}</span></>
  return esWeb(url) ? <a className={'cu-dir ' + tono} href={url} target="_blank" rel="noopener noreferrer" title={url}>{dentro}<IcoFuera /></a> : <span className={'cu-dir ' + tono}>{rotulo && <i>{rotulo}</i>}<span><em>{url || '—'}</em></span></span>
}

const Guion = ({ url, nombre, veces, curso }) => (
  <li><a href={url} target="_blank" rel="noopener noreferrer" title={'Abrir el guion' + (curso ? ' de ' + curso : '')}>{curso && <small>{curso} · </small>}{nombre}{veces > 1 && <b>{veces} veces</b>}</a></li>
)

// En qué guiones está: una etiqueta por guion, con cuántas veces lo tiene.
export function Lugares({ apariciones, conCurso }) {
  const m = new Map()
  for (const a of apariciones) { const k = a.claveSyllabus + '|' + a.documentoId; if (m.has(k)) m.get(k).veces++; else m.set(k, { ...a, veces: 1 }) }
  if (!m.size) return null
  return (
    <ul className="cu-lugares" aria-label="Guiones donde está">
      {[...m.values()].map((a) => <Guion key={a.claveSyllabus + a.documentoId} url={a.guion.url} nombre={a.guion.nombre || 'Guion'} veces={a.veces} curso={conCurso ? a.syllabus : ''} />)}
    </ul>
  )
}

export function ElegirCurso({ cursos, responsable, onResponsable, onElegir, todos }) {
  const [q, setQ] = useState('')
  const responsables = [...new Set((cursos || []).map((c) => c.responsable).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'))
  const suyos = (cursos || []).filter((c) => !responsable || c.responsable === responsable)
  const palabras = norm(q).trim().split(/\s+/)
  const lista = suyos.filter((c) => { const donde = norm([c.nombre, c.programa, c.responsable].join(' ')); return palabras.every((p) => donde.includes(p)) })
  if (cursos === null) return <p className="cu-espera" role="status"><span className="bib-spin bib-spin-s" aria-hidden="true" />Cargando los cursos…</p>
  if (!cursos.length) return <p className="cu-vacio">Todavía no hay cursos con guiones.</p>
  return (
    <div className="cu-elegir">
      <div className="cu-filtros">
        <BuscarCurso valor={q} onCambiar={setQ} n={lista.length} />
        {responsables.length > 1 && (
          <label className="cu-sel"><span className="cu-vh">Responsable del curso</span>
            <select value={responsable} onChange={(e) => onResponsable(e.target.value)}>
              <option value="">Todas las personas</option>
              {responsables.map((r) => <option key={r} value={r}>{r}</option>)}
            </select><IcoBaja />
          </label>
        )}
      </div>
      {lista.length ? (
        <ul className="cu-cursos">
          {lista.map((c) => (
            <li key={c.clave}><button type="button" onClick={() => onElegir(c.clave)}><span><b>{c.nombre}</b><small>{[c.programa, c.responsable].filter(Boolean).join(' · ')}</small></span><IcoIr /></button></li>
          ))}
        </ul>
      ) : <p className="cu-vacio">Ningún curso coincide con la búsqueda.</p>}
      {suyos.length > 1 && !q && <button type="button" className="lnk cu-todos" onClick={() => onElegir(todos)}>Revisar {responsable ? 'los ' + suyos.length + ' de ' + responsable : 'los ' + suyos.length + ' cursos'} a la vez</button>}
    </div>
  )
}

export function CargarMatriz({ ocupado, enlace, onEnlace, onHoja, onArchivo }) {
  const elegirTodo = (e) => { const campo = e.target; setTimeout(() => campo.select(), 0) } // trae el último enlace: al pegar otro, lo reemplaza
  return (
    <>
      <div className="cu-vias">
        <form className="cu-via" onSubmit={(e) => { e.preventDefault(); if (enlace.trim()) onHoja(enlace.trim()) }} noValidate>
          <label htmlFor="cu-hoja">Pegue el enlace de la hoja de Google</label>
          <div className="cu-pegar">
            <input id="cu-hoja" type="url" autoComplete="off" placeholder="https://docs.google.com/spreadsheets/…" value={enlace} onChange={(e) => onEnlace(e.target.value)} onFocus={elegirTodo} disabled={ocupado} aria-describedby="cu-hoja-ay" />
            <button type="submit" className="btn" disabled={ocupado || !enlace.trim()}>Leer la hoja</button>
          </div>
          <p id="cu-hoja-ay">Debe estar compartida con «Cualquier persona con el enlace».</p>
        </form>
        <span className="cu-o" aria-hidden="true">o</span>
        <div className="cu-via">
          <span className="cu-via-t">Suba el archivo</span>
          <label className={'btn sec cu-subir' + (ocupado ? ' cu-off' : '')}><IcoSube /> Elegir el archivo<input type="file" accept=".csv,.xlsx" aria-label="Elegir el archivo de la matriz" onChange={onArchivo} disabled={ocupado} /></label>
          <p>Excel (.xlsx) o .csv, de 5 MB como máximo.</p>
        </div>
      </div>
      <details className="cu-ayuda">
        <summary>¿Qué columnas debe tener? <IcoBaja /></summary>
        <ul>
          <li><b>Syllabus (lectura)</b>: el nombre del curso, igual al que tiene en Praxia.</li>
          <li><b>Enlace</b>: el que está hoy en los guiones.</li>
          <li><b>DIEPO S3</b>: el que lo va a reemplazar. Si está vacío, ese enlace no se toca.</li>
        </ul>
        <p>Las demás columnas («Montado por», «Responsable»…) no se usan: puede cambiarlas o quitarlas. Si la hoja tiene varias pestañas, se usa la primera que tenga esas columnas. También sirve un archivo con <b>url_vieja</b> y <b>url_nueva</b>.</p>
      </details>
    </>
  )
}

// Una fuente: qué es, el enlace de hoy y el nuevo, y qué se puede hacer con ella.
export function FilaEnlace({ referencia, hoy, nuevo, hecha, lugares, conCurso, marca, aviso, visto, onComparar, onCambiar, onDeshacer, ocupado, bloqueo }) {
  const r = partirReferencia(referencia)
  const titulo = r.titulo || nombreCorto(nuevo || hoy)
  return (
    <li className={'cu-fila' + (marca && !marca.puesta ? ' fuera' : '') + (marca ? '' : ' quieta')}>
      {marca && <label className="cu-marca"><input type="checkbox" checked={marca.puesta} onChange={marca.alternar} disabled={ocupado} /><span className="cu-vh">Incluir «{titulo}»</span></label>}
      <div className="cu-que">
        <b title={referencia || undefined}>{titulo}</b>
        {r.autor && <small>{r.autor}</small>}
        {aviso && <p className={'cu-dice ' + aviso.tono}>{aviso.texto}</p>}
        <Lugares apariciones={lugares} conCurso={conCurso} />
      </div>
      <div className="cu-dos">
        <Direccion url={hoy} rotulo={nuevo ? (hecha ? 'Antes' : 'Hoy') : ''} tono="hoy" />
        {nuevo && <Direccion url={nuevo} rotulo={hecha ? 'Ahora' : 'Nuevo'} tono="nuevo" />}
      </div>
      {(onComparar || onCambiar || onDeshacer) && (
        <div className="cu-hacer">
          {onComparar && <button type="button" className="btn sec" onClick={onComparar}><IcoDos /> Comparar</button>}
          {visto && <span className={'cu-visto ' + visto.tono}>{visto.tono === 'ok' && <IcoOk t={14} />}{visto.texto}</span>}
          {onCambiar && <button type="button" className="lnk" disabled={!!bloqueo || ocupado} title={bloqueo || undefined} onClick={onCambiar}>Cambiar solo este</button>}
          {onDeshacer && <button type="button" className="lnk" disabled={!!bloqueo || ocupado} title={bloqueo || undefined} onClick={onDeshacer}>Deshacer</button>}
        </div>
      )}
    </li>
  )
}

// Lo que Praxia comprobó sola de toda la lista, y qué queda por mirar.
export function Comprobacion({ total, avance, iguales, porVer, sinVer, onComprobar, onComparar }) {
  if (avance) return <div className="cu-tira lisa" role="status"><span className="bib-spin bib-spin-s" aria-hidden="true" /><p>Mirando si cada copia es el mismo archivo: <b>{avance.van} de {avance.total}</b>. Puede seguir mientras tanto.</p></div>
  if (sinVer) return <div className="cu-tira"><IcoDos /><p>Praxia puede mirar por usted si cada copia es el mismo archivo.</p><button type="button" className="btn sec sm" onClick={onComprobar}>{sinVer === total ? 'Mirar ' + cuantos(total, 'enlace', 'enlaces') : 'Mirar los que faltan (' + sinVer + ')'}</button></div>
  if (iguales === total) return <div className="cu-tira lisa ok" role="status"><IcoOk t={20} /><p><b>{total === 1 ? 'Es el mismo archivo' : 'Los ' + total + ' son el mismo archivo'}</b> que abre hoy el guion. {total === 1 ? 'Puede cambiarlo.' : 'Puede cambiarlos.'}</p></div>
  return (
    <div className={'cu-tira' + (porVer ? ' ojo' : ' lisa ok')} role="status">{porVer ? <IcoOjo /> : <IcoOk t={20} />}
      <p>{iguales > 0 && <><b>{iguales} de {total}</b> {iguales === 1 ? 'es el mismo archivo' : 'son el mismo archivo'}. </>}{porVer ? (iguales > 0 ? (porVer === 1 ? 'Falta que usted compare 1.' : 'Falta que usted compare ' + porVer + '.') : 'Praxia no pudo confirmar ' + (total === 1 ? 'si es el mismo archivo' : 'si son el mismo archivo') + ': ' + (porVer === 1 ? 'compárelo usted.' : 'compárelos usted.')) : total - iguales === 1 ? 'El otro ya lo vio usted.' : 'Los demás ya los vio usted.'}</p>
      {porVer > 0 && <button type="button" className="btn sec sm" onClick={onComparar}>{porVer === 1 ? 'Compararlo' : 'Comparar los ' + porVer}</button>}
    </div>
  )
}

const MAL = { sin_cambios: 'No cambió', revisar: 'Revíselo', sin_verificar: 'Sin comprobar', sin_saber: 'Sin respuesta', omitido: 'No se cambió', error: 'No se pudo', pendiente: 'Pendiente' }

// Lo que no salió, por motivo: el mismo problema en varios guiones se dice una sola vez.
function Motivos({ mal }) {
  const m = new Map()
  for (const h of mal) { const k = [h.resultado, h.detalle, h.resultado === 'omitido' ? h.nueva : ''].join('|'); if (!m.has(k)) m.set(k, { ...h, donde: new Map() }); m.get(k).donde.set(h.enlace || h.guion, h) }
  return <ul>{[...m].map(([k, h]) => <li key={k}><b>{MAL[h.resultado] || h.resultado}</b>{h.resultado === 'omitido' && ' ' + corta(h.nueva).archivo} en {[...h.donde.values()].map((d, i) => <Fragment key={d.enlace || d.guion}>{i > 0 && ', '}{d.enlace ? <a href={d.enlace} target="_blank" rel="noopener noreferrer">{d.guion}</a> : d.guion}</Fragment>)}. {h.detalle}</li>)}</ul>
}

// Lo que se acaba de cambiar o de deshacer, comprobado en cada guion. Lo que pudo quedar hecho va aparte de lo que no se hizo.
export function Resultado({ hechos, deshizo, onCerrar, onReleer, ocupado }) {
  const { bien, duda, no } = repartir(hechos)
  const enlaces = new Set(bien.map((h) => h.vieja)).size, guiones = new Set(bien.map((h) => h.enlace || h.guion)).size, veces = bien.reduce((n, h) => n + (h.apariciones || 1), 0)
  const ninguno = !bien.length && !duda.length
  return (
    <div className={'cu-listo' + (duda.length + no.length ? ' ojo' : '')} role="status">
      <span className="cu-listo-ico">{duda.length + no.length ? <IcoOjo /> : <IcoOk t={22} />}</span>
      <div>
        {bien.length > 0 && deshizo && <p><b>Listo: {bien.length === 1 ? 'se deshizo el cambio' : 'se deshicieron ' + bien.length + ' cambios'}.</b> {guiones === 1 ? 'El guion volvió' : 'Los guiones volvieron'} a tener el enlace de antes. Praxia lo comprobó en Google Docs.</p>}
        {bien.length > 0 && !deshizo && <p><b>Listo: {cuantos(enlaces, 'enlace cambiado', 'enlaces cambiados')}</b> en {cuantos(veces, 'lugar', 'lugares')} de {cuantos(guiones, 'guion', 'guiones')}. Praxia volvió a abrir {guiones === 1 ? 'el guion' : 'cada guion'} y comprobó que solo cambió eso.</p>}
        {duda.length > 0 && <><p><b>{duda.length === 1 ? 'Hay 1 cambio por revisar.' : 'Hay ' + duda.length + ' cambios por revisar.'}</b> Pudo quedar hecho:</p><Motivos mal={duda} /></>}
        {no.length > 0 && <><p><b>{deshizo ? (ninguno ? 'No se pudo deshacer' : cuantos(no.length, 'cambio no se pudo deshacer', 'cambios no se pudieron deshacer')) : ninguno ? 'No quedó hecho ningún cambio' : cuantos(no.length, 'cambio no quedó hecho', 'cambios no quedaron hechos')}.</b> Esto pasó:</p><Motivos mal={no} /></>}
        {duda.some((h) => h.resultado === 'sin_saber') && <button type="button" className="btn sec sm" disabled={ocupado} onClick={onReleer}>Volver a leer</button>}
      </div>
      <button type="button" className="cu-x" aria-label="Cerrar este aviso" onClick={onCerrar}><Ico t={16}><path d="M6 6l12 12M18 6L6 18" /></Ico></button>
    </div>
  )
}

// El historial por tandas. Cada enlace, o la tanda entera, se puede devolver a como estaba.
export function Historial({ items, nombreDelGuion, ocupado, bloqueo, onDeshacer }) {
  const [cuantas, setCuantas] = useState(10)
  const tandas = agruparHistorial(items)
  const devueltos = new Set(items.filter((h) => h.deshace && h.resultado === 'aplicado').map((h) => h.deshace))
  if (!tandas.length) return <p className="cu-vacio">Todavía no se ha cambiado ningún enlace.</p>
  return (
    <>
      <ul className="cu-tandas">
        {tandas.slice(0, cuantas).map((t, i) => {
          const bien = t.filas.filter((h) => h.resultado === 'aplicado'), igual = t.filas.filter((h) => h.resultado === 'sin_cambios').length, mal = t.filas.length - bien.length - igual
          const n = new Set(bien.map((h) => h.vieja + ' ' + h.nueva)).size, guiones = new Set(bien.map((h) => h.documentoId)).size
          const sePueden = t.filas.filter((h) => h.puedeDeshacer)
          const deshacer = (las, texto) => <button type="button" className="btn sec sm" disabled={!!bloqueo || ocupado} title={bloqueo || undefined} onClick={() => onDeshacer(las)}>{texto}</button>
          return (
            <li key={t.id}>
              <details open={i === 0 && sePueden.length > 0}>
                <summary>
                  <span className="cu-t-que"><b>{!n && mal ? 'Se intentó ' + (t.deshizo ? 'deshacer el cambio de ' : 'cambiar ') + cuantos(t.enlaces.length, 'enlace', 'enlaces') : !n ? (t.deshizo ? 'No se pudo deshacer' : 'No quedó ningún cambio') : (t.deshizo ? 'Se deshizo el cambio de ' : n === 1 ? 'Se cambió ' : 'Se cambiaron ') + cuantos(n, 'enlace', 'enlaces') + ' en ' + cuantos(guiones, 'guion', 'guiones')}</b><small>{t.curso || 'Curso quitado de Praxia'}</small></span>
                  {mal > 0 && <span className="cu-sello mal">{mal} por revisar</span>}
                  {igual > 0 && n > 0 && <span className="cu-sello">{igual} sin cambiar</span>}
                  <span className="cu-t-quien"><b>{t.quien || 'Sin nombre'}</b><small>{fechaHora(t.creado)}</small></span><IcoBaja />
                </summary>
                {t.enlaces.length > 1 && sePueden.length > 0 && <div className="cu-t-todo"><p>Puede devolver un enlace o todo lo de esta vez.</p>{deshacer(sePueden, 'Deshacer todo')}</div>}
                <ul className="cu-t-filas">
                  {t.enlaces.map((e) => {
                    const suyos = e.filas.filter((h) => h.puedeDeshacer), quietos = e.filas.filter((h) => h.resultado === 'aplicado' && !h.puedeDeshacer && !devueltos.has(h.id))
                    return (
                      <li key={e.vieja + e.nueva}>
                        <div className="cu-dos"><Direccion url={e.vieja} rotulo="Antes" tono="hoy" /><Direccion url={e.nueva} rotulo="Quedó" tono="nuevo" /></div>
                        <div>
                          <ul className="cu-lugares" aria-label="Guiones donde se cambió">{e.filas.map((h, j) => <Guion key={h.id} url={'https://docs.google.com/document/d/' + h.documentoId + '/edit'} nombre={nombreDelGuion(h.documentoId) || 'Guion ' + (j + 1)} veces={h.apariciones} />)}</ul>
                          {e.filas.filter((h) => h.resultado !== 'aplicado').map((h) => <p key={h.id} className="cu-dice ojo"><b>{nombreDelGuion(h.documentoId) || MAL[h.resultado]}:</b> {h.detalle || 'No ha terminado, o se interrumpió. Abra el guion y mire si cambió.'}</p>)}
                        </div>
                        <div className="cu-t-fin">{suyos.length > 0 ? deshacer(suyos, 'Deshacer') : !t.deshizo && (quietos.length ? <small title="El enlace nuevo ya estaba en el guion. Use el historial de versiones de Google Docs.">No se puede deshacer desde aquí</small> : e.filas.some((h) => devueltos.has(h.id)) && <small>Ya se deshizo</small>)}</div>
                      </li>
                    )
                  })}
                </ul>
              </details>
            </li>
          )
        })}
      </ul>
      {tandas.length > cuantas && <div className="cu-mas-b"><button type="button" className="btn sec" onClick={() => setCuantas((n) => n + 20)}>Ver más</button></div>}
    </>
  )
}
