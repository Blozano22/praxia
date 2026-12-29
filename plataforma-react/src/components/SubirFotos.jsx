// «Galería → Imágenes → Añadir fotos»: desde el computador (elegir, arrastrar o pegar) o desde una carpeta pública de Drive. La IA las describe,
// la persona revisa cada una y las guarda en el banco. Lo que no se guarda queda por revisar para otro día (useSubidaFotos).
import { useEffect, useRef, useState } from 'react'
import { api } from '../lib/api.js'
import { ACEPTA, MAX_MB, MAX_TANDA, alternarCarpeta, avisoRechazadas, eleccionInicial, leerSoltado, plural } from '../lib/fotosSubir.js'
import { olvidarCatalogoBanco } from '../lib/fotosBanco.js'
import { useConfirmar } from './Confirmar.jsx'
import { Etiquetas, Interruptor } from './GaleriaImagenes.jsx'

const Ico = ({ children, t = 20 }) => <svg width={t} height={t} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
const IcoSubir = <Ico t={26}><path d="M12 16V4m0 0L8 8m4-4l4 4" /><path d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2" /></Ico>
const IcoDrive = <Ico t={26}><path d="M8.5 3.5h7l6 10.5-3.5 6H6L2.5 14z" /><path d="M8.5 3.5L15 14.8M15.5 3.5L6 20M2.5 14h19" /></Ico>
const IcoAtras = <Ico t={16}><path d="M15 6l-6 6 6 6" /></Ico>
const IcoListo = <Ico t={16}><path d="M5 12.5l4.5 4.5L19 7" /></Ico>
const ESTADOS = { espera: 'Esperando turno', subiendo: 'Subiendo…', analizando: 'Analizando la foto…' }

// ---------- 1. Elegir ----------
function Computador({ archivos, hueco, encima }) {
  const campo = useRef(null)
  return (
    <div className={'sf-caja sf-zona' + (encima ? ' encima' : '')}>
      <span className="sf-ic">{IcoSubir}</span>
      <h3>{encima ? 'Suelte las fotos aquí' : 'Desde su computador'}</h3>
      <p>Arrastre las fotos o una carpeta completa, o péguelas con Ctrl + V.</p>
      <button type="button" className="pv-boton" disabled={!hueco} onClick={() => campo.current.click()}>Elegir fotos</button>
      <input ref={campo} type="file" accept={ACEPTA} multiple hidden onChange={(e) => { archivos([...e.target.files]); e.target.value = '' }} />
      <small>JPG, PNG, WebP o HEIC de iPhone, de hasta {MAX_MB} MB cada una.</small>
    </div>
  )
}
function Drive({ hueco, abrir }) {
  const [url, setUrl] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')
  const ver = async (e) => {
    e.preventDefault()
    if (ocupado || !url.trim()) return
    setOcupado(true); setError('')
    try {
      const d = await api('POST', '/banco-fotos/drive/explorar', { url: url.trim() }, { espera: 120000 })
      if (!d.total) setError('En esa carpeta no hay fotos JPG, PNG, WebP o HEIC' + (d.sinAbrir ? ', o están en subcarpetas que no son públicas.' : '.'))
      else { abrir(d); setUrl('') }
    } catch (x) { setError(x.message) } finally { setOcupado(false) }
  }
  return (
    <form className="sf-caja sf-drive" onSubmit={ver}>
      <span className="sf-ic">{IcoDrive}</span>
      <h3>Desde una carpeta de Drive</h3>
      <p>Trae las fotos de la carpeta y de sus subcarpetas. Usted elige cuáles.</p>
      <div className="sf-enlace">
        <input type="text" inputMode="url" value={url} onChange={(e) => { setUrl(e.target.value); setError('') }} placeholder="Pegue el enlace de la carpeta" aria-label="Enlace de la carpeta de Drive" aria-invalid={error ? true : undefined} />
        <button type="submit" className="pv-boton" disabled={ocupado || !url.trim() || !hueco}>{ocupado ? <><span className="pv-giro" />Buscando…</> : 'Ver fotos'}</button>
      </div>
      {error ? <div className="sf-error" role="alert">{error}</div> : <small>La carpeta debe estar compartida con «Cualquier persona con el enlace».</small>}
    </form>
  )
}

// Las fotos encontradas en Drive, por carpeta: todas marcadas, y se desmarcan las que no van.
function ElegirDeDrive({ d, hueco, traer, cerrar }) {
  const [elegidas, setElegidas] = useState(() => eleccionInicial(d.carpetas, hueco))
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')
  const caja = useRef(null)
  useEffect(() => { caja.current.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, [])
  const todas = d.carpetas.flatMap((c) => c.fotos), nuevas = todas.filter((f) => !f.ya).length, ya = todas.length - nuevas
  const alternar = (f) => setElegidas((s) => { const n = new Set(s); if (n.has(f.id)) n.delete(f.id); else if (n.size < hueco) n.add(f.id); return n })
  const enviar = async () => {
    setOcupado(true); setError('')
    try { await traer(todas.filter((f) => elegidas.has(f.id)).map(({ id, nombre }) => ({ id, nombre }))); cerrar() } catch (e) { setError(e.message); setOcupado(false) }
  }
  const notas = [
    nuevas > hueco && 'Se pueden revisar hasta ' + MAX_TANDA + ' a la vez: quedaron marcadas las primeras ' + hueco + '. Las demás las puede traer después.',
    ya > 0 && (ya === 1 ? '1 ya está en el banco y quedó sin marcar.' : ya + ' ya están en el banco y quedaron sin marcar.'),
    d.otros > 0 && (d.otros === 1 ? 'Hay 1 archivo que no es una foto y no se trae.' : 'Hay ' + d.otros + ' archivos que no son fotos y no se traen.'),
    d.sinAbrir > 0 && (d.sinAbrir === 1 ? 'Una subcarpeta no se pudo abrir: revise que también sea pública.' : d.sinAbrir + ' subcarpetas no se pudieron abrir: revise que también sean públicas.'),
    d.recortado && 'La carpeta es muy grande: se muestran las primeras ' + d.total + ' fotos.'
  ].filter(Boolean)
  return (
    <section className="sf-bloque sf-elegir" ref={caja} aria-label={'Fotos de la carpeta ' + d.nombre}>
      <header>
        <div><h3>{d.nombre}</h3><p>{plural(d.total, 'foto', 'fotos')}{d.carpetas.length > 1 ? ' en ' + d.carpetas.length + ' carpetas' : ''}. Desmarque las que no quiera traer.</p></div>
        <button type="button" className="pv-boton sec" onClick={cerrar} disabled={ocupado}>Cancelar</button>
      </header>
      {notas.length > 0 && <ul className="sf-notas">{notas.map((n) => <li key={n}>{n}</li>)}</ul>}
      {d.carpetas.map((c) => {
        const m = c.fotos.filter((f) => elegidas.has(f.id)).length
        return (
          <div className="sf-grupo" key={c.ruta}>
            <label className="sf-grupo-cab"><input type="checkbox" checked={m > 0 && m === c.fotos.length} ref={(el) => { if (el) el.indeterminate = m > 0 && m < c.fotos.length }} onChange={() => setElegidas((s) => alternarCarpeta(s, c.fotos, hueco))} /><b>{c.ruta || 'En la carpeta principal'}</b><span>{m} de {c.fotos.length}</span></label>
            <ul className="sf-minis">
              {c.fotos.map((f) => (
                <li key={f.id}><label className={elegidas.has(f.id) ? 'on' : ''} title={f.nombre}>
                  <input type="checkbox" checked={elegidas.has(f.id)} disabled={!elegidas.has(f.id) && elegidas.size >= hueco} onChange={() => alternar(f)} />
                  <span className="img"><span className="falta">{f.nombre}</span><img src={'https://drive.google.com/thumbnail?id=' + encodeURIComponent(f.id) + '&sz=w320'} alt={f.nombre} loading="lazy" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.style.display = 'none' }} /><i>{IcoListo}</i>{f.ya && <em>Ya está</em>}</span>
                </label></li>
              ))}
            </ul>
          </div>
        )
      })}
      {error && <div className="sf-error" role="alert">{error}</div>}
      <footer className="sf-pie"><span><b>{elegidas.size}</b> {elegidas.size === 1 ? 'foto marcada' : 'fotos marcadas'}</span><button type="button" className="pv-boton" disabled={!elegidas.size || ocupado} onClick={enviar}>{ocupado ? 'Enviando…' : 'Traer ' + plural(elegidas.size, 'foto', 'fotos')}</button></footer>
    </section>
  )
}

// ---------- 2. Revisar ----------
function Foto({ x, s, falta, avisar }) {
  const [texto, setTexto] = useState(x.descripcion || '')
  const [ocupado, setOcupado] = useState(false)
  useEffect(() => { setTexto(x.descripcion || '') }, [x.descripcion])
  const editar = (c) => s.editar(x.id, c).catch((e) => avisar(e.message))
  const hacer = async (fn) => { setOcupado(true); try { await fn() } catch (e) { avisar(e.message); setOcupado(false) } }
  const salirTexto = () => { const t = texto.replace(/\s+/g, ' ').trim(); if (t.length >= 3 && t !== x.descripcion) editar({ descripcion: t }) }
  const img = s.previa(x), en = ESTADOS[x.estado], rep = x.repetida || {}, corta = texto.trim().length < 3
  return (
    <li className={'sf-foto ' + x.estado + (falta && corta ? ' falta' : '')}>
      <div className="sf-img" style={img ? { '--foto': 'url("' + img + '")' } : undefined}>
        {img ? <img key={img} src={img} alt="" onError={(e) => { e.currentTarget.style.display = 'none' }} /> : <span className="sin">{(x.nombre.split('.').pop() || 'foto').slice(0, 5)}</span>}
        {en && <span className="velo"><span className="pv-giro" /></span>}
        {x.estado === 'lista' && x.calidad === 'baja' && <em className="calidad">Calidad baja</em>}
      </div>
      <div className="sf-datos">
        <div className="sf-nom"><span title={x.nombre}>{x.nombre}</span><button type="button" onClick={() => hacer(() => s.quitar([x.id]))} disabled={ocupado} aria-label={'Quitar ' + x.nombre} title="Quitar esta foto">×</button></div>
        {en && <div className="sf-espera" role="status"><b>{en}</b><i /><i /><i /></div>}
        {x.estado === 'error' && (
          <div className="sf-aviso mal"><b>No se pudo añadir</b><p>{x.error}</p>{s.puedeReintentar(x) && <button type="button" className="pv-boton sec chico" disabled={ocupado} onClick={() => hacer(() => s.reintentar(x))}>Intentar de nuevo</button>}</div>
        )}
        {x.estado === 'repetida' && (
          <div className="sf-aviso"><b>{rep.tanda ? 'Está dos veces en esta tanda' : 'Esta foto ya está en el banco'}</b><p>{rep.tanda ? 'Es la misma que «' + rep.nombre + '».' : rep.oculta ? 'Es ' + rep.id + ', que se quitó del banco. Se puede reponer desde «Quitadas».' : rep.id ? 'Es ' + rep.id + '. No hace falta subirla otra vez.' : 'No hace falta subirla otra vez.'}</p></div>
        )}
        {x.estado === 'lista' && (
          <>
            <label className="gi-campo"><span>Descripción</span><textarea rows={3} maxLength={600} value={texto} onChange={(e) => setTexto(e.target.value)} onBlur={salirTexto} aria-invalid={corta ? true : undefined} />{corta && <small className="mal">Escriba qué se ve en la foto.</small>}</label>
            <div className="gi-campo"><label htmlFor={'e-' + x.id}>Etiquetas</label><Etiquetas id={'e-' + x.id} valor={x.etiquetas || []} onCambio={(etiquetas) => editar({ etiquetas })} /></div>
            <Interruptor activo={x.uniformados} onCambio={(uniformados) => editar({ uniformados })}>Se ven policías o personal uniformado</Interruptor>
            {x.error && <p className="sf-aviso mal">{x.error}</p>}
          </>
        )}
      </div>
    </li>
  )
}

export default function SubirFotos({ s, volver, guardadas }) {
  const [encima, setEncima] = useState(false)
  const [aviso, setAviso] = useState(null) // { tipo: 'ok' | 'mal' | 'nota', texto }
  const [drive, setDrive] = useState(null)
  const [guardando, setGuardando] = useState(false)
  const [falta, setFalta] = useState(false)
  const [confirmar, dialogo] = useConfirmar()
  const profundidad = useRef(0)
  const revisar = useRef(null)
  const { items, hueco } = s
  const listas = items.filter((x) => x.estado === 'lista'), malas = items.filter((x) => x.estado === 'repetida' || x.estado === 'error')
  const enCurso = items.length - listas.length - malas.length
  const orden = malas.length ? [...items.filter((x) => !malas.includes(x)), ...malas] : items // las que no se pueden guardar, al final
  const archivos = (l) => {
    if (!l.length) return
    if (!hueco) { setAviso({ tipo: 'mal', texto: 'Ya tiene ' + MAX_TANDA + ' fotos por revisar, que es el máximo. Guarde o quite algunas antes de añadir más.' }); return }
    const r = s.agregar(l), t = avisoRechazadas(r.rechazadas)
    setAviso(t ? { tipo: 'nota', texto: t } : null)
  }
  const pegar = useRef(archivos); pegar.current = archivos
  useEffect(() => {
    const f = (e) => { const l = [...((e.clipboardData && e.clipboardData.files) || [])]; if (l.length) { e.preventDefault(); pegar.current(l) } }
    window.addEventListener('paste', f)
    return () => window.removeEventListener('paste', f)
  }, [])
  const traeArchivos = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files')
  const soltar = {
    onDragEnter: (e) => { if (traeArchivos(e)) { e.preventDefault(); profundidad.current++; setEncima(true) } },
    onDragOver: (e) => { if (traeArchivos(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy' } },
    onDragLeave: () => { profundidad.current = Math.max(0, profundidad.current - 1); if (!profundidad.current) setEncima(false) },
    onDrop: async (e) => { if (!traeArchivos(e)) return; e.preventDefault(); profundidad.current = 0; setEncima(false); archivos(await leerSoltado(e.dataTransfer)) }
  }
  const quitarVarias = async (lista, texto) => {
    if (texto && !(await confirmar({ titulo: '¿Quitar todas las fotos?', texto, tono: 'aviso', textoConfirmar: 'Quitar todas', enfocarCancelar: true }))) return
    try { await s.quitar(lista.map((x) => x.id)) } catch (e) { setAviso({ tipo: 'mal', texto: e.message }) }
  }
  const guardar = async () => {
    // Una caja de texto con el cursor dentro guarda su corrección al salir de ella.
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur()
    await new Promise((r) => setTimeout(r, 0))
    const vacia = revisar.current && [...revisar.current.querySelectorAll('.sf-foto.lista textarea')].find((t) => t.value.trim().length < 3)
    if (vacia) { setFalta(true); setAviso({ tipo: 'mal', texto: 'Hay una foto sin descripción. Escríbala o quite la foto.' }); vacia.focus(); return }
    setGuardando(true); setAviso(null); setFalta(false)
    try {
      const r = await s.guardar(listas.map((x) => x.id))
      olvidarCatalogoBanco(); guardadas()
      const p = [r.guardadas && (r.guardadas === 1 ? 'Se guardó 1 foto en el banco.' : 'Se guardaron ' + r.guardadas + ' fotos en el banco.'), r.repetidas && plural(r.repetidas, 'ya estaba y no se repitió.', 'ya estaban y no se repitieron.'), r.fallidas && plural(r.fallidas, 'no se pudo guardar', 'no se pudieron guardar') + ': sigue aquí para intentarlo de nuevo.'].filter(Boolean)
      setAviso({ tipo: r.fallidas ? 'mal' : 'ok', texto: p.join(' ') })
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (e) { setAviso({ tipo: 'mal', texto: e.message }); s.cargar() } finally { setGuardando(false) }
  }
  return (
    <section className="pg sf" aria-label="Añadir fotos al banco" {...soltar}>
      <header className="sf-cab">
        <button type="button" className="sf-atras" onClick={volver}>{IcoAtras}Volver a las imágenes</button>
        <h2>Añadir fotos al banco</h2>
        <p>La IA describe cada foto y usted la revisa antes de guardarla. Al guardarla queda disponible en internet para los recursos de los cursos: suba solo fotos que la DIEPO pueda usar.</p>
      </header>
      {aviso && <div className={'sf-msg ' + aviso.tipo} role={aviso.tipo === 'mal' ? 'alert' : 'status'}><span>{aviso.texto}</span>{aviso.tipo === 'ok' && !items.length && <button type="button" className="pv-boton chico" onClick={volver}>Verlas en la galería</button>}<button type="button" className="x" onClick={() => setAviso(null)} aria-label="Cerrar el aviso">×</button></div>}
      {drive
        ? <ElegirDeDrive d={drive} hueco={hueco} traer={s.traerDrive} cerrar={() => setDrive(null)} />
        : <div className={'sf-origen' + (items.length ? ' chica' : '')}><Computador archivos={archivos} hueco={hueco} encima={encima} /><Drive hueco={hueco} abrir={setDrive} /></div>}
      {!s.cargado && !s.fallo && <p className="pv-cargando"><span className="pv-giro" />Buscando fotos que dejó por revisar…</p>}
      {s.fallo && <div className="sf-msg mal" role="alert"><span>{s.fallo}</span><button type="button" className="pv-boton sec chico" onClick={s.cargar}>Intentar de nuevo</button></div>}
      {items.length > 0 && !drive && (
        <section className="sf-bloque" ref={revisar} aria-label="Fotos por revisar">
          <header>
            <div><h3>Revise y guarde</h3><p>{enCurso ? 'Listas ' + (items.length - enCurso) + ' de ' + items.length + '. Puede ir revisando las que ya están.' : 'Corrija lo que haga falta y quite las que no sirvan.'}</p></div>
            {malas.length > 0 && <button type="button" className="pv-boton sec" onClick={() => quitarVarias(malas)}>Quitar {malas.every((x) => x.estado === 'repetida') ? 'las repetidas' : 'las que no se pueden guardar'} ({malas.length})</button>}
          </header>
          {enCurso > 0 && <div className="sf-barra" role="progressbar" aria-label="Fotos analizadas" aria-valuemin={0} aria-valuemax={items.length} aria-valuenow={items.length - enCurso}><i style={{ width: Math.max(4, 100 * (items.length - enCurso) / items.length) + '%' }} /></div>}
          <ul className="sf-lista">{orden.map((x) => <Foto key={x.id} x={x} s={s} falta={falta} avisar={(texto) => setAviso({ tipo: 'mal', texto })} />)}</ul>
          <footer className="sf-pie">
            <span><b>{listas.length}</b> {listas.length === 1 ? 'foto lista' : 'fotos listas'}{enCurso > 0 && <small>{enCurso === 1 ? 'Falta 1 por analizar' : 'Faltan ' + enCurso + ' por analizar'}</small>}</span>
            <button type="button" className="pv-boton sec" disabled={guardando} onClick={() => quitarVarias(items, 'Se quitan ' + plural(items.length, 'foto', 'fotos') + ' que todavía no están en el banco. Las que ya guardó no cambian.')}>Quitar todas</button>
            <button type="button" className="pv-boton sf-guardar" disabled={!listas.length || guardando} onClick={guardar}>{guardando ? <><span className="pv-giro" />Guardando…</> : 'Guardar ' + (listas.length ? plural(listas.length, 'foto', 'fotos') : '') + ' en el banco'}</button>
          </footer>
        </section>
      )}
      {dialogo}
    </section>
  )
}
