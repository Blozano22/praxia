import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { api, apiArchivo } from '../lib/api.js'
import { corta, cuantos, marcaDe, nombreCorto, partirReferencia } from '../lib/cambioUrls.js'
import { norm } from './matriz-aula/util.js'
import Confirmar, { IconoAviso } from './Confirmar.jsx'
import CompararEnlaces from './CompararEnlaces.jsx'
import { CargarMatriz, Comprobacion, ElegirCurso, FilaEnlace, Historial, IcoBaja, Resultado } from './CambioUrlsPartes.jsx'
import './cambio-urls.css'

// «Cambio de URL», en tres pasos: 1) el curso, del que se leen sus guiones; 2) la matriz (hoja de Google o archivo) con el enlace de hoy y el nuevo;
// 3) revisar, comparar y cambiar: Praxia mira sola si cada copia es el mismo archivo y la persona compara las demás. El servidor vuelve a leer cada guion antes y después de cambiarlo. Debajo: todos los enlaces del curso y el historial.
const TODOS = '*'
const MAX_FILAS_VISTA = 400
const SOLA = 60 // hasta estos enlaces la comprobación empieza sola; con más (todos los cursos), se pide con un botón
const HOJA = 'cu-hoja' // el último enlace de la hoja, para no pegarlo cada vez
const guardar = (v) => { try { localStorage.setItem(HOJA, v) } catch { /* sin almacenamiento */ } }
const guardada = () => { try { return localStorage.getItem(HOJA) || '' } catch { return '' } }
// Por qué un enlace de la matriz no se cambia, y qué hacer. Primero lo que hay que corregir.
const QUIETO = [
  ['sin_respuesta', 'El enlace nuevo no abre', 'Corríjalo en la matriz y vuelva a leerla.', true], ['conflicto', 'La matriz se contradice', 'Corríjala y vuelva a leerla.', true],
  ['invalida', 'El enlace está mal escrito en la matriz', 'Corríjalo y vuelva a leerla.', true], ['no_encontrada', 'Los guiones no los usan', 'No hay nada que cambiar.'],
  ['igual', 'El enlace nuevo es el mismo de hoy', 'No hay nada que cambiar.']
]
const PENDIENTE = new Set(QUIETO.filter(([, , , mal]) => mal).map(([e]) => e))
// Sin respuesta (se cortó la conexión, o Praxia falló a mitad de camino) el cambio pudo quedar hecho: nunca se dice que no.
const alFallar = (e) => (!e.estado || e.estado >= 500 ? { resultado: 'sin_saber', detalle: 'Se cortó la conexión antes de saber el resultado. Espere un minuto y vuelva a leer: el historial de cambios, abajo, dirá si se hizo.' } : { resultado: 'error', detalle: e.message })
const llave = (f) => f.claveVieja + ' ' + f.claveNueva
const aBase64 = (archivo) => new Promise((ok, mal) => { const l = new FileReader(); l.onload = () => ok(String(l.result).split(',')[1] || ''); l.onerror = () => mal(new Error('No se pudo leer el archivo.')); l.readAsDataURL(archivo) })

export default function CambioUrls() {
  const [cursos, setCursos] = useState(null)
  const [hayN8n, setHayN8n] = useState(false)
  const [elegido, setElegido] = useState('')
  const [responsable, setResponsable] = useState('') // limita la lista de cursos (y «todos») a una persona
  const [datos, setDatos] = useState({}) // clave del curso → { guiones, urls } | { error }
  const [leidos, setLeidos] = useState(0)
  const [enlace, setEnlace] = useState(guardada)
  const [fuente, setFuente] = useState(null) // { enlace } | { nombre, contenido }: se vuelve a leer al cambiar de curso
  const [matriz, setMatriz] = useState(null) // { nombre, filas, sinNueva, syllabus… }
  const [quitadas, setQuitadas] = useState(() => new Set()) // enlaces que la persona dejó fuera
  const [vista, setVista] = useState('lista') // 'lista' | 'hechas' | 'quietas'
  const [vistos, setVistos] = useState({}) // lo que ya se comparó: llave → { tono, texto, abierto }. abierto: lo miró la persona
  const [comprueba, setComprueba] = useState(null) // { van, total }: Praxia está mirando si son el mismo archivo
  const [comparar, setComparar] = useState(null) // { filas, inicio }
  const [q, setQ] = useState('')
  const [error, setError] = useState(null) // { en, texto }: se muestra en la parte de la pantalla donde pasó
  const [ocupado, setOcupado] = useState('') // 'matriz' | 'excel' | 'aplicar' | 'deshacer'
  const [avance, setAvance] = useState(null) // { van, total }
  const [hechos, setHechos] = useState(null) // { desde: 'lista' | 'historial', deshizo?, salida }: cómo salió lo último que se cambió o se deshizo
  const [historial, setHistorial] = useState([])
  const [pregunta, setPregunta] = useState(null)
  const [vuelta, setVuelta] = useState(0)
  const vivo = useRef(0)
  const leido = useRef(null)
  const turno = useRef(0)
  const paso3 = useRef(null)

  const verHistorial = () => api('GET', '/cambio-urls/historial').then((r) => setHistorial(r.items || [])).catch(() => {})
  useEffect(() => {
    api('GET', '/cambio-urls/syllabus').then((r) => { setCursos(r.items || []); setHayN8n(!!r.n8n) }).catch((e) => { setCursos([]); setError({ en: 'cursos', texto: e.message }) })
    verHistorial()
  }, [])

  const alcance = useMemo(() => (!elegido ? [] : (cursos || []).filter((c) => (elegido === TODOS ? !responsable || c.responsable === responsable : c.clave === elegido))), [cursos, responsable, elegido])

  // Lee los guiones de cada curso elegido, de a dos. Al volver a leer el mismo curso, lo que se ve sigue ahí hasta que llega lo nuevo.
  useEffect(() => {
    const yo = ++vivo.current
    if (leido.current !== alcance) { leido.current = alcance; setDatos({}) }
    setLeidos(0)
    let sig = 0
    const trabajar = async () => {
      while (vivo.current === yo && sig < alcance.length) {
        const c = alcance[sig++]
        let r
        try { r = await api('GET', '/cambio-urls/syllabus/' + encodeURIComponent(c.clave) + '/urls', undefined, { espera: 5 * 60000 }) } catch (e) { r = { error: e.message, guiones: [], urls: [] } }
        if (vivo.current === yo) { setDatos((v) => ({ ...v, [c.clave]: r })); setLeidos((n) => n + 1) }
      }
    }
    trabajar(); trabajar()
    return () => { vivo.current++ }
  }, [alcance, vuelta])

  const listo = alcance.length > 0 && leidos === alcance.length // leído del todo: se puede cambiar
  const seVe = alcance.length > 0 && alcance.every((c) => datos[c.clave])

  // Todas las direcciones del alcance: una por enlace, con dónde está.
  const urls = useMemo(() => {
    const m = new Map()
    for (const c of alcance) {
      const d = datos[c.clave]
      if (!d) continue
      const guion = new Map(d.guiones.map((g) => [g.documentoId, g]))
      for (const u of d.urls) {
        if (!m.has(u.clave)) m.set(u.clave, { clave: u.clave, url: u.url, apariciones: [] })
        if (u.referencia) m.get(u.clave).referencia = u.referencia
        for (const a of u.apariciones) m.get(u.clave).apariciones.push({ ...a, syllabus: c.nombre, responsable: c.responsable, claveSyllabus: c.clave, guion: guion.get(a.documentoId) || {} })
      }
    }
    return [...m.values()]
  }, [alcance, datos])
  const porClave = useMemo(() => new Map(urls.map((u) => [u.clave, u])), [urls])
  const guiones = useMemo(() => new Map(alcance.flatMap((c) => (datos[c.clave]?.guiones || []).map((g) => [g.documentoId, g.nombre]))), [alcance, datos])
  const sinLeer = alcance.filter((c) => datos[c.clave]?.error) // cursos que no se pudieron leer
  const ilegibles = useMemo(() => alcance.flatMap((c) => { // esos cursos y los guiones que no abren
    const d = datos[c.clave]
    if (!d) return []
    if (d.error) return [{ syllabus: c.nombre, url: '', nombre: '', error: d.error }]
    return d.guiones.filter((g) => g.error).map((g) => ({ syllabus: c.nombre, ...g }))
  }), [alcance, datos])
  const noAbren = [sinLeer.length && cuantos(sinLeer.length, 'curso', 'cursos'), ilegibles.length > sinLeer.length && cuantos(ilegibles.length - sinLeer.length, 'guion', 'guiones')].filter(Boolean).join(' y ')
  const textoDe = (u) => (u ? u.referencia || (u.apariciones.find((a) => a.bibliografia) || u.apariciones[0] || {}).referencia || '' : '')

  const filas = useMemo(() => (matriz ? matriz.filas.map((f) => {
    const hoy = porClave.get(f.claveVieja), nuevo = porClave.get(f.claveNueva)
    const hecha = !hoy?.apariciones.length && !!nuevo?.apariciones.length // el de hoy ya no está y el nuevo sí
    const ver = f.estado === 'lista' && !hoy?.apariciones.length ? (hecha ? 'ya_cambiada' : 'no_encontrada') : f.estado
    return { ...f, usa: !!(hoy?.apariciones.length || nuevo?.apariciones.length), donde: hoy ? hoy.apariciones : [], lugares: ver === 'ya_cambiada' ? nuevo.apariciones : hoy ? hoy.apariciones : [], referencia: textoDe(hoy) || textoDe(nuevo), ver }
  }) : []), [matriz, porClave])
  const grupos = useMemo(() => ({ lista: filas.filter((f) => f.ver === 'lista'), hechas: filas.filter((f) => f.ver === 'ya_cambiada'), quietas: QUIETO.flatMap(([e]) => filas.filter((f) => f.ver === e)) }), [filas])
  const porCorregir = grupos.quietas.filter((f) => f.usa && PENDIENTE.has(f.ver)).length // están en los guiones, pero la matriz no deja cambiarlos
  const elegidas = grupos.lista.filter((f) => !quitadas.has(f.claveVieja))
  const alcanceDe = (l) => { const a = l.flatMap((f) => f.donde); return cuantos(a.length, 'lugar', 'lugares') + ' de ' + cuantos(new Set(a.map((x) => x.documentoId)).size, 'guion', 'guiones') }
  // Lo que Praxia ya cambió (según el historial) y sigue vigente: sin los cambios que después se deshicieron.
  const cambiadas = useMemo(() => {
    const deshechos = new Set(historial.filter((h) => h.deshace && h.resultado === 'aplicado').map((h) => h.deshace))
    return historial.filter((h) => h.resultado === 'aplicado' && !h.deshace && !deshechos.has(h.id))
  }, [historial])
  // Lo del historial que devuelve este enlace a como estaba, en los guiones donde está hoy.
  const paraDeshacer = (f) => historial.filter((h) => h.puedeDeshacer && h.vieja === f.vieja && h.nueva === f.nueva && f.lugares.some((a) => a.documentoId === h.documentoId))
  const cambioDe = (u) => cambiadas.find((h) => (h.nueva === u.url || h.nueva === u.clave) && u.apariciones.some((a) => a.documentoId === h.documentoId))
  const visibles = useMemo(() => { const p = norm(q).trim().split(/\s+/); return urls.filter((u) => { const donde = norm([u.url, u.referencia || '', ...u.apariciones.map((a) => a.referencia + ' ' + (a.guion.nombre || '') + ' ' + a.syllabus)].join(' ')); return p.every((x) => donde.includes(x)) }) }, [urls, q])

  const empezar = () => { setError(null); setHechos(null); setMatriz(null); setQuitadas(new Set()); setVistos({}); setVista('lista') }
  const releer = () => { setHechos(null); verHistorial(); setVuelta((n) => n + 1) }
  const subir = async (e) => {
    const f = e.target.files[0]
    e.target.value = ''
    if (!f) return
    empezar(); setFuente(null)
    if (f.size > 5 * 1024 * 1024) { setError({ en: 'matriz', texto: 'El archivo pasa de 5 MB.' }); return }
    try { setFuente({ nombre: f.name, contenido: await aBase64(f) }) } catch (x) { setError({ en: 'matriz', texto: x.message }) }
  }
  const nombreUno = elegido && elegido !== TODOS ? alcance[0]?.nombre || '' : ''
  useEffect(() => {
    if (!fuente || !elegido) return undefined
    let vigente = true
    empezar(); setOcupado('matriz')
    api('POST', '/cambio-urls/comparativa', { ...fuente, ...(nombreUno ? { syllabus: nombreUno } : {}) }, { espera: 5 * 60000 })
      .then((r) => { if (vigente) { setMatriz({ ...r, nombre: r.nombre || fuente.nombre }); if (fuente.enlace) guardar(fuente.enlace) } })
      .catch((x) => { if (vigente) { setError({ en: 'matriz', texto: x.message }); setFuente(null) } })
      .finally(() => { if (vigente) setOcupado('') })
    return () => { vigente = false; setOcupado((o) => (o === 'matriz' ? '' : o)) }
  }, [fuente, nombreUno, elegido === TODOS]) // eslint-disable-line react-hooks/exhaustive-deps

  const descargar = async () => {
    setError(null); setOcupado('excel')
    try {
      const filasExcel = urls.flatMap((u) => (u.apariciones.length ? u.apariciones : [{ syllabus: '', referencia: u.referencia, guion: {}, sinGuion: true }]).map((a) => ({ syllabus: a.syllabus, referencia: a.referencia, guion: a.guion.nombre || '', ubicacion: a.sinGuion ? 'No está en los guiones' : a.bibliografia ? 'Bibliografía' : 'Otra parte', url_vieja: u.url, url_nueva: '', guion_url: a.guion.url || '' })))
      const libro = await apiArchivo('/cambio-urls/excel', { filas: filasExcel })
      const url = URL.createObjectURL(new Blob([libro], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
      const a = Object.assign(document.createElement('a'), { href: url, download: 'URL de los guiones.xlsx' })
      document.body.appendChild(a); a.click(); a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 10000)
    } catch (e) { setError({ en: 'enlaces', texto: e.message }) } finally { setOcupado('') }
  }

  const aplicar = async (las) => {
    setPregunta(null); setComparar(null); setError(null); setHechos(null); setOcupado('aplicar')
    paso3.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
    const seleccion = las.map((f) => f.claveVieja)
    const cambios = matriz.filas.filter((f) => f.estado === 'lista' || f.estado === 'conflicto').map(({ vieja, nueva }) => ({ vieja, nueva }))
    const docs = new Map() // un guion compartido por dos versiones del curso se cambia una sola vez
    for (const f of las) for (const a of f.donde) { if (!docs.has(a.documentoId)) docs.set(a.documentoId, { clave: a.claveSyllabus, guion: a.guion, filas: new Set() }); docs.get(a.documentoId).filas.add(f) }
    const salida = []
    let van = 0
    setAvance({ van, total: docs.size })
    for (const [documentoId, d] of docs) {
      const linea = (f, r) => ({ guion: d.guion.nombre || 'Guion', enlace: d.guion.url || '', vieja: f.vieja, nueva: f.nueva, ...r })
      try {
        const r = await api('POST', '/cambio-urls/aplicar', { clave: d.clave, documentoId, cambios, seleccion, confirmar: true }, { espera: 5 * 60000 })
        // Cada enlace confirmado dice cómo le fue, también el que ya no estaba (alguien cambió el guion entretanto).
        for (const f of d.filas) salida.push(linea(f, r.cambios.find((c) => c.vieja === f.vieja) || { resultado: 'sin_cambios', detalle: 'El enlace ya no estaba en el guion.' }))
      } catch (e) { for (const f of d.filas) salida.push(linea(f, alFallar(e))) }
      setAvance({ van: ++van, total: docs.size })
    }
    terminar({ desde: 'lista', salida })
  }
  const terminar = (x) => { releer(); setHechos(x); setAvance(null); setOcupado('') }

  const deshacer = async (las, desde) => {
    setPregunta(null); setError(null); setHechos(null); setOcupado('deshacer')
    const salida = []
    let van = 0
    setAvance({ van, total: las.length })
    for (const h of las) {
      let r
      try { r = await api('POST', '/cambio-urls/deshacer', { id: h.id, confirmar: true }, { espera: 5 * 60000 }) } catch (e) { r = alFallar(e) }
      salida.push({ ...r, vieja: h.vieja, nueva: h.nueva, guion: guiones.get(h.documentoId) || 'un guion', enlace: 'https://docs.google.com/document/d/' + h.documentoId + '/edit' })
      setAvance({ van: ++van, total: las.length })
    }
    terminar({ desde, deshizo: true, salida })
  }

  const uno = elegido && elegido !== TODOS ? alcance[0] : null // el curso al que se limita el cambio
  const ajena = !!(matriz && matriz.porSyllabus && !matriz.syllabus) // la matriz no trae este curso
  const bloqueo = !hayN8n ? 'Falta la dirección «Reemplazar URL en los guiones» en «Conexión n8n».' : !listo ? 'Espere a que termine la lectura de los guiones.' : ''
  const deQuien = uno ? '«' + uno.nombre + '»' : 'los ' + alcance.length + ' cursos' + (responsable ? ' de ' + responsable : '')
  const alternar = (f) => setQuitadas((v) => { const s = new Set(v); if (!s.delete(f.claveVieja)) s.add(f.claveVieja); return s })
  const todas = elegidas.length === grupos.lista.length
  const cambiarDeCurso = () => { empezar(); setElegido(''); setComparar(null) } // la matriz se recuerda: con el curso nuevo se lee otra vez
  const p1 = seVe && sinLeer.length < alcance.length, p2 = p1 && !!matriz && !ajena
  // El paso 3 dice «todo cambiado» solo si no quedó ningún enlace sin poder cambiarse ni guion sin abrir.
  const [titulo3, texto3] = !p2 ? ['Revise y cambie', 'Aquí verá cada enlace con el que lo reemplaza.']
    : grupos.lista.length ? [cuantos(grupos.lista.length, 'enlace por cambiar', 'enlaces por cambiar'), 'Solo cambia la dirección del enlace: el texto y el formato del guion quedan igual, y se puede deshacer.']
      : porCorregir ? [cuantos(porCorregir, 'enlace no se puede cambiar todavía', 'enlaces no se pueden cambiar todavía'), 'En «No se cambian» dice qué hay que corregir en la matriz.']
        : ilegibles.length ? ['Falta abrir ' + noAbren, 'En los demás no queda nada por cambiar. El paso 1 dice ' + (ilegibles.length === 1 ? 'cuál es' : 'cuáles son') + ' y por qué.']
          : grupos.hechas.length ? ['Todo cambiado', 'Los guiones ya tienen los enlaces nuevos de la matriz.']
            : ['No hay nada que cambiar', filas.length ? 'Los guiones no usan los enlaces de la matriz.' : 'La matriz no trae enlaces nuevos para este curso.']
  const completo = p2 && !grupos.lista.length && !porCorregir && !ilegibles.length

  // ¿La copia es el mismo archivo que abre hoy el guion? De a dos: el servidor atiende tres, y queda uno libre para «Comparar».
  const anotar = (f, r, abierto) => setVistos((v) => ({ ...v, [llave(f)]: { ...(r ? marcaDe(r) : { tono: 'ojo', texto: 'Compárelo usted' }), abierto: abierto || !!v[llave(f)]?.abierto } }))
  const mirar = async (las) => {
    const yo = ++turno.current, cola = [...las]
    let van = 0
    setComprueba({ van, total: las.length })
    const seguir = async () => {
      while (turno.current === yo && cola.length) {
        const f = cola.shift()
        let r = null
        try { r = await api('POST', '/cambio-urls/comparar', { vieja: f.vieja, nueva: f.nueva, ver: false }, { espera: 90000 }) } catch { /* queda para compararlo a mano */ }
        if (turno.current !== yo) return
        anotar(f, r, false); setComprueba({ van: ++van, total: las.length })
      }
    }
    await Promise.all([seguir(), seguir()])
    if (turno.current === yo) setComprueba(null)
  }
  const sinMirar = (l) => l.filter((f) => !vistos[llave(f)])
  const porVer = (l) => l.filter((f) => { const m = vistos[llave(f)]; return m && (m.tono === 'mal' || (m.tono === 'ojo' && !m.abierto)) })
  useEffect(() => {
    const faltan = p2 ? sinMirar(grupos.lista) : []
    if (faltan.length && faltan.length <= SOLA) mirar(faltan)
    return () => { turno.current++; setComprueba(null) }
  }, [matriz, p2]) // eslint-disable-line react-hooks/exhaustive-deps
  // Cuando ya no queda nada en la vista abierta, se pasa a donde quedaron los enlaces.
  useEffect(() => { setVista((v) => (v === 'lista' && !grupos.lista.length ? (grupos.hechas.length ? 'hechas' : grupos.quietas.length ? 'quietas' : v) : v === 'hechas' && !grupos.hechas.length ? 'lista' : v)) }, [grupos])
  const bola = (ok, act, n) => <span className={'ps-bola' + (ok ? ' ok' : act ? ' act' : '')} aria-hidden="true">{ok ? '✓' : n}</span>
  const VISTAS = [['lista', 'Por cambiar', grupos.lista.length], ['hechas', 'Ya cambiados', grupos.hechas.length], ['quietas', 'No se cambian', grupos.quietas.length + (matriz ? matriz.sinNueva : 0)]]
  const enVista = grupos[vista]
  const ver = (las, f) => { const l = las.filter((x) => x.claveVieja && x.claveNueva); setComparar({ filas: l, inicio: f ? l.indexOf(f) : 0 }) }
  const marca = (f) => { const m = vistos[llave(f)]; return !m ? (comprueba && vista === 'lista' ? { tono: 'espera', texto: 'Mirando…' } : null) : m.abierto && m.tono === 'ojo' ? { tono: '', texto: 'Ya lo vio' } : m }
  const bloques = vista === 'quietas' ? QUIETO.map(([e, titulo, hacer, mal]) => [grupos.quietas.filter((f) => f.ver === e), titulo, e === 'conflicto' && !uno ? 'Elija un solo curso: así se usa solo su parte de la matriz.' : hacer, mal]).filter(([l]) => l.length) : [[enVista]]
  const salio = (en) => hechos?.desde === en && <Resultado hechos={hechos.salida} deshizo={hechos.deshizo} onCerrar={() => setHechos(null)} onReleer={releer} ocupado={!!ocupado} />
  const falla = (en) => error?.en === en && <div className="msg bad" role="alert">{error.texto}</div>
  const sinComparar = pregunta?.tipo === 'aplicar' ? sinMirar(pregunta.filas).length + porVer(pregunta.filas).length : 0

  return (
    <div className="cu">
      <section className={'card ps-paso' + (p1 ? ' hecho' : ' activo')} aria-labelledby="cu-t1">
        <div className="ps-cab">
          {bola(p1, !p1, 1)}
          <div className="ps-tit">
            <h2 id="cu-t1">{!elegido ? 'Elija el curso' : uno ? uno.nombre : 'Todos los cursos' + (responsable ? ' de ' + responsable : '')}</h2>
            <small aria-live="polite">{!elegido ? 'Se leen sus guiones para saber qué enlaces tienen hoy.' : !seVe ? (alcance.length > 1 ? 'Leyendo los guiones: ' + leidos + ' de ' + alcance.length + ' cursos…' : 'Leyendo los guiones…') : !p1 ? 'No se pudieron leer los guiones.' : (uno ? [uno.responsable, cuantos(guiones.size, 'guion', 'guiones')] : [cuantos(alcance.length, 'curso', 'cursos'), cuantos(guiones.size, 'guion', 'guiones')]).filter(Boolean).join(' · ') + (listo ? '' : ' · actualizando…')}</small>
          </div>
          {elegido && (
            <div className="cu-cab-b">
              {seVe && <button type="button" className="btn sec sm" disabled={!listo || !!ocupado} onClick={releer}>Volver a leer</button>}
              <button type="button" className="btn sec sm" disabled={ocupado === 'aplicar' || ocupado === 'deshacer'} onClick={cambiarDeCurso}>Cambiar de curso</button>
            </div>
          )}
        </div>
        {falla('cursos')}
        {!elegido && <ElegirCurso cursos={cursos} responsable={responsable} onResponsable={setResponsable} onElegir={(c) => { setElegido(c); setHechos(null) }} todos={TODOS} />}
        {elegido && !seVe && <div className="cu-avance" aria-hidden="true"><i className={alcance.length > 1 ? '' : 'sigue'} style={alcance.length > 1 ? { width: (leidos / alcance.length) * 100 + '%' } : undefined} /></div>}
        {seVe && !p1 && <div className="msg bad" role="alert">{sinLeer[0]?.nombre && !uno ? sinLeer[0].nombre + ': ' : ''}{datos[sinLeer[0].clave].error}</div>}
        {p1 && ilegibles.length > 0 && (
          <details className="cu-aviso">
            <summary>{noAbren} {ilegibles.length === 1 ? 'no se pudo abrir' : 'no se pudieron abrir'}: sus enlaces no salen aquí ni se cambian. <IcoBaja /></summary>
            <ul>{ilegibles.map((g, i) => <li key={i}>{g.url ? <a href={g.url} target="_blank" rel="noopener noreferrer">{g.nombre || 'Guion'}</a> : <b>{g.syllabus}</b>}. {g.error}</li>)}</ul>
          </details>
        )}
      </section>

      <section className={'card ps-paso' + (p2 ? ' hecho' : p1 ? ' activo' : ' espera')} aria-labelledby="cu-t2">
        <div className="ps-cab">
          {bola(p2, p1, 2)}
          <div className="ps-tit">
            <h2 id="cu-t2">{matriz ? matriz.nombre : 'Traiga la matriz'}</h2>
            <small aria-live="polite">{ocupado === 'matriz' ? 'Leyendo la matriz y probando que los enlaces nuevos abran…' : !matriz ? (p1 ? 'La hoja o el Excel que dice qué enlace va en lugar de cuál. Leerla no cambia nada.' : fuente ? 'Se usará la misma cuando ' + (elegido ? 'se lean los guiones.' : 'elija el curso.') : elegido ? 'Cuando se lean los guiones.' : 'Primero elija el curso.')
              : ajena ? 'Este curso no está en la matriz.' : cuantos(filas.length + matriz.sinNueva, 'enlace', 'enlaces') + (uno && matriz.porSyllabus ? ' de este curso' : '')}</small>
          </div>
          {matriz && (
            <div className="cu-cab-b">
              {fuente?.enlace && <button type="button" className="btn sec sm" disabled={!!ocupado} onClick={() => setFuente({ ...fuente })}>Volver a leer</button>}
              <button type="button" className="btn sec sm" disabled={!!ocupado} onClick={() => { empezar(); setFuente(null) }}>Usar otra</button>
            </div>
          )}
        </div>
        {ocupado === 'matriz' && <div className="cu-avance" aria-hidden="true"><i className="sigue" /></div>}
        {falla('matriz')}
        {p1 && !matriz && ocupado !== 'matriz' && <CargarMatriz ocupado={!!ocupado} enlace={enlace} onEnlace={setEnlace} onHoja={(u) => setFuente({ enlace: u })} onArchivo={subir} />}
        {ajena && (
          <div className="cu-falta">
            {matriz.parecidos?.length ? <p>La matriz trae {matriz.parecidos.length} cursos con ese nombre y no se puede saber cuál es: {matriz.parecidos.map((n) => '«' + n + '»').join(' y ')}.</p>
              : <p>En la columna «Syllabus (lectura)» debe decir lo mismo que aquí: <b>{nombreUno}</b>.</p>}
            {!matriz.parecidos?.length && matriz.nombres?.length > 0 && <details className="cu-ayuda"><summary>Ver los cursos que trae la matriz ({matriz.nombres.length}) <IcoBaja /></summary><ul>{matriz.nombres.map((n) => <li key={n}>{n}</li>)}</ul></details>}
          </div>
        )}
      </section>

      <section ref={paso3} className={'card ps-paso cu-p3' + (p2 ? ' activo' : ' espera')} aria-labelledby="cu-t3">
        <div className="ps-cab">
          {bola(completo, p2, 3)}
          <div className="ps-tit">
            <h2 id="cu-t3">{titulo3}</h2>
            <small>{texto3}</small>
          </div>
        </div>
        {salio('lista')}
        {p2 && (
          <>
            <div className="cu-vistas">
              <div className="cu-tabs" role="group" aria-label="Enlaces de la matriz">
                {VISTAS.map(([k, n, c]) => <button key={k} type="button" aria-pressed={vista === k} className={vista === k ? 'on' : ''} onClick={() => setVista(k)}>{n} <b>{c}</b></button>)}
              </div>
              {vista === 'lista' && grupos.lista.length > 1 && <label className="cu-marcar"><input type="checkbox" checked={todas} ref={(el) => { if (el) el.indeterminate = !todas && elegidas.length > 0 }} disabled={!!ocupado} onChange={() => setQuitadas(todas ? new Set(grupos.lista.map((f) => f.claveVieja)) : new Set())} /> Elegir todos</label>}
            </div>
            {vista === 'lista' && grupos.lista.length > 0 && <Comprobacion total={grupos.lista.length} avance={comprueba} iguales={grupos.lista.filter((f) => vistos[llave(f)]?.tono === 'ok').length} porVer={porVer(grupos.lista).length} sinVer={sinMirar(grupos.lista).length} onComprobar={() => mirar(sinMirar(grupos.lista))} onComparar={() => ver(porVer(grupos.lista))} />}
            {bloques.map(([l, titulo, hacer, mal]) => l.length > 0 && (
              <Fragment key={titulo || vista}>
                {titulo && <div className={'cu-grupo' + (mal ? ' mal' : '')}><h3>{titulo} <b>{l.length}</b></h3><p>{hacer}</p></div>}
                <ul className="cu-filas">
                  {l.slice(0, MAX_FILAS_VISTA).map((f) => (
                    <FilaEnlace key={f.n} referencia={f.referencia} hoy={f.vieja} nuevo={f.nueva} hecha={vista === 'hechas'} lugares={f.lugares} conCurso={!uno}
                      marca={vista === 'lista' ? { puesta: !quitadas.has(f.claveVieja), alternar: () => alternar(f) } : null}
                      aviso={mal && f.detalle ? { texto: f.detalle, tono: 'mal' } : null} visto={marca(f)} onComparar={f.claveVieja && f.claveNueva ? () => ver(enVista, f) : null}
                      onCambiar={vista === 'lista' ? () => setPregunta({ tipo: 'aplicar', filas: [f] }) : null}
                      onDeshacer={vista === 'hechas' && paraDeshacer(f).length ? () => setPregunta({ tipo: 'deshacer', las: paraDeshacer(f), desde: 'lista' }) : null} ocupado={!!ocupado} bloqueo={bloqueo} />
                  ))}
                </ul>
                {l.length > MAX_FILAS_VISTA && <p className="cu-nota">Se muestran {MAX_FILAS_VISTA} de {l.length}{vista === 'lista' ? '; al cambiar cuentan todos los marcados.' : '.'}</p>}
              </Fragment>
            ))}
            {vista === 'quietas' && matriz.sinNueva > 0 && <div className="cu-grupo"><h3>La matriz no les puso enlace nuevo <b>{matriz.sinNueva}</b></h3><p>Se quedan como están.</p></div>}
            {!enVista.length && !(vista === 'quietas' && matriz.sinNueva) && <p className="cu-vacio">{vista === 'lista' ? 'No queda ninguno por cambiar.' : vista === 'hechas' ? 'Todavía no se ha cambiado ninguno.' : 'Todos los enlaces de la matriz se pueden cambiar.'}</p>}
            {vista === 'lista' && grupos.lista.length > 0 && !avance && (
              <div className="cu-barra">
                <p>{elegidas.length ? <><b>{elegidas.length} de {grupos.lista.length}</b> {elegidas.length === 1 ? 'elegido' : 'elegidos'}, en {alcanceDe(elegidas)}</> : 'Marque los que quiere cambiar.'}{bloqueo && <small>{bloqueo}</small>}</p>
                <button type="button" className="btn" disabled={!elegidas.length || !!bloqueo || !!ocupado} onClick={() => setPregunta({ tipo: 'aplicar', filas: elegidas })}>{elegidas.length === 1 ? 'Cambiar 1 enlace' : 'Cambiar ' + elegidas.length + ' enlaces'}</button>
              </div>
            )}
          </>
        )}
      </section>

      {p1 && (
        <details className="cu-mas">
          <summary><span><b>Todos los enlaces del curso</b><small>{cuantos(urls.length, 'enlace', 'enlaces')} que hoy tienen los guiones y la bibliografía</small></span><IcoBaja /></summary>
          <div className="cu-mas-cab">
            <label className="cu-buscar"><span className="cu-vh">Buscar un enlace</span><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por título, autor, enlace o guion" /></label>
            <button type="button" className="btn sec" disabled={!listo || !urls.length || !!ocupado} onClick={descargar}>{ocupado === 'excel' ? 'Preparando…' : 'Descargar en Excel'}</button>
          </div>
          {falla('enlaces')}
          <ul className="cu-filas">
            {visibles.slice(0, MAX_FILAS_VISTA).map((u) => {
              const c = cambioDe(u)
              return <FilaEnlace key={u.clave} referencia={textoDe(u)} hoy={u.url} lugares={u.apariciones} conCurso={!uno} aviso={c ? { texto: 'Ya se cambió. Antes: ' + corta(c.vieja).sitio + '.', tono: 'ok' } : u.apariciones.length ? null : { texto: 'Está en la bibliografía leída, pero no en los guiones.', tono: '' }} />
            })}
          </ul>
          {!visibles.length && <p className="cu-vacio">{urls.length ? 'Nada coincide con la búsqueda.' : 'Los guiones no tienen enlaces.'}</p>}
          {visibles.length > MAX_FILAS_VISTA && <p className="cu-nota">Se muestran {MAX_FILAS_VISTA} de {visibles.length}: use el buscador o descargue el Excel.</p>}
        </details>
      )}

      <details className="cu-mas">
        <summary><span><b>Historial de cambios</b><small>Quién cambió qué y cuándo. Desde aquí se deshace.</small></span><IcoBaja /></summary>
        {salio('historial')}
        <Historial items={historial} nombreDelGuion={(id) => guiones.get(id)} ocupado={!!ocupado} bloqueo={hayN8n ? '' : bloqueo} onDeshacer={(las) => setPregunta({ tipo: 'deshacer', las, desde: 'historial' })} />
      </details>

      {avance && (
        <div className="cu-barra cu-fija">
          <div className="cu-va" role="status"><b>{ocupado === 'deshacer' ? 'Deshaciendo: ' + avance.van + ' de ' + cuantos(avance.total, 'cambio', 'cambios') : 'Cambiando: ' + avance.van + ' de ' + cuantos(avance.total, 'guion', 'guiones')}</b><div className="cu-avance"><i style={{ width: (avance.van / (avance.total || 1)) * 100 + '%' }} /></div></div>
        </div>
      )}

      {comparar && <CompararEnlaces filas={comparar.filas} inicio={comparar.inicio} referencia={(f) => f.referencia} incluida={(f) => !quitadas.has(f.claveVieja)} onIncluir={alternar} puedeCambiar={!bloqueo && !ocupado}
        onVisto={(f, r) => anotar(f, r, true)} onCambiar={(f) => setPregunta({ tipo: 'aplicar', filas: [f] })} onCerrar={() => setComparar(null)} />}
      {pregunta?.tipo === 'aplicar' && (
        <Confirmar icono={IconoAviso} tono="aviso" titulo={pregunta.filas.length === 1 ? '¿Cambiar este enlace?' : '¿Cambiar ' + pregunta.filas.length + ' enlaces?'} enfocarCancelar textoConfirmar="Sí, cambiar"
          texto={(pregunta.filas.length === 1 ? '«' + (partirReferencia(pregunta.filas[0].referencia).titulo || nombreCorto(pregunta.filas[0].nueva)) + '»\n' : '') + 'Se cambia en ' + alcanceDe(pregunta.filas) + ' de ' + deQuien + ', en Google Docs. Nada más se toca.' + (sinComparar ? '\nOjo: ' + (pregunta.filas.length === 1 ? (vistos[llave(pregunta.filas[0])]?.tono === 'mal' ? 'el enlace nuevo no abre.' : 'todavía no lo ha comparado.') : sinComparar === 1 ? 'hay 1 sin comparar.' : 'hay ' + sinComparar + ' sin comparar.') : '') + '\nSi otro curso usa el mismo guion, también verá el cambio.'}
          onConfirmar={() => aplicar(pregunta.filas)} onCancelar={() => setPregunta(null)} />
      )}
      {pregunta?.tipo === 'deshacer' && (
        <Confirmar icono={IconoAviso} tono="aviso" titulo={pregunta.las.length === 1 ? '¿Deshacer este cambio?' : '¿Deshacer estos ' + pregunta.las.length + ' cambios?'} enfocarCancelar textoConfirmar="Sí, deshacer"
          texto={pregunta.las.length === 1 ? 'El guion vuelve a tener el enlace de antes:\n' + pregunta.las[0].vieja : 'Los guiones vuelven a tener los enlaces de antes. Nada más se toca.'} onConfirmar={() => deshacer(pregunta.las, pregunta.desde)} onCancelar={() => setPregunta(null)} />
      )}
    </div>
  )
}
