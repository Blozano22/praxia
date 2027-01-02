// Generaciones de guiones en curso. La llamada a n8n la hace el SERVIDOR (un «trabajo» con identificador en la base de datos):
// sigue aunque se cierre la página o venza la sesión, no se puede lanzar dos veces para la misma unidad y, al volver, la página
// se entera sola de lo que está en curso, de lo que terminó (y lo guarda en el syllabus) y de lo que falló.
// Este módulo guarda ese estado fuera de los componentes y lo mantiene al día preguntando al servidor.
import { useSyncExternalStore } from 'react'
import { textoDelCurso } from './agrupacion.js'
import { api } from './api.js'
import { interpretarRespuestaGuiones } from './syllabus.js'

// clave (syllabus|unidad) -> { servidorId, desde (ms), error, sinBib, pendiente }.
// Con error: la generación falló y el aviso se queda hasta que se reintente o se descarte (el trabajo sigue en el servidor).
// Con «pendiente»: n8n SÍ terminó, pero no se pudo traer o guardar el resultado: el trabajo no se toca y se reintenta solo.
const trabajos = new Map()
const oyentes = new Set()
const descartados = new Set() // trabajos con error que ya se descartaron o reintentaron: no se vuelven a traer mientras se borran del servidor
const aplicando = new Set() // trabajos terminados que se están guardando en el syllabus
let version = 0
let anfitrion = { obtener: () => null, guardar: () => {} } // lo fija App: da el syllabus más reciente y lo guarda

const NO_TRAIDO = 'Los guiones ya están listos, pero no se pudieron traer. Se volverá a intentar solo: revise su conexión y no los genere de nuevo.'
const NO_GUARDADO = 'Los guiones ya están listos, pero no se han podido guardar. Se volverá a intentar solo: no los genere de nuevo.'
const EN_DISENO = 'Los guiones ya están listos, pero el curso está en diseño: se guardarán cuando vuelva a poder editarlo.'
const ESPERA_DISENO = 60000
let activo = false
let temporizador = null
let sincronizando = false

const clave = (id, unidad) => id + '|' + unidad
const avisar = () => { version++; oyentes.forEach((f) => f()) }
const suscribir = (f) => { oyentes.add(f); return () => oyentes.delete(f) }
const borrarEnServidor = (id) => { if (id) api('DELETE', '/guiones/trabajos/' + id).catch(() => { /* ya no estaba */ }) }

export const fijarAnfitrion = (a) => { anfitrion = a }

// Estado de una unidad: { generando, desde, error, sinBib, pendiente }
export function useTrabajoGuiones(id, unidad) {
  useSyncExternalStore(suscribir, () => version)
  const t = trabajos.get(clave(id, unidad))
  return { generando: !!t && !t.error, desde: t ? t.desde : 0, error: t && t.error ? t.error : null, sinBib: !!(t && t.sinBib), pendiente: !!(t && t.pendiente) }
}
// Unidades cuya generación falló (o cuyo resultado falta por guardar): { unidad: { error, sinBib, pendiente } }
export function useFallosGuiones(id) {
  useSyncExternalStore(suscribir, () => version)
  return Object.fromEntries([...trabajos.entries()].filter(([k, t]) => k.startsWith(id + '|') && t.error).map(([k, t]) => [k.split('|')[1], t]))
}
export function useUnidadesGenerando(id) {
  useSyncExternalStore(suscribir, () => version)
  return [...trabajos.entries()].filter(([k, t]) => k.startsWith(id + '|') && !t.error).map(([k]) => Number(k.split('|')[1]))
}

export function descartarError(id, unidad) {
  const k = clave(id, unidad)
  const t = trabajos.get(k)
  if (!t || !t.error || t.pendiente) return // un resultado pendiente de guardar no se descarta: se perderían los guiones
  trabajos.delete(k)
  if (t.servidorId) { descartados.add(t.servidorId); borrarEnServidor(t.servidorId) }
  avisar()
}

// Los guiones nuevos de una unidad sobre el syllabus MÁS RECIENTE. Si este trabajo ya se aplicó (el guardado se cortó y se está
// reintentando) no se toca nada: reaplicarlo borraría las aprobaciones hechas después. Un guion idéntico conserva la suya.
function ponerGuiones(s, j, nuevos) {
  const previo = (s.guionesUnidad || {})[j.unidad]
  if (previo && previo.trabajo === j.id) return { ...s }
  const igual = (a) => ((previo && previo.archivos) || []).find((b) => a.url && b.url === a.url && JSON.stringify(b.guion) === JSON.stringify(a.guion))
  const archivos = nuevos.map((a) => { const b = igual(a); return { ...a, aprobado: !!(b && b.aprobado), visto: !!(b && b.visto) } })
  return { ...s, guionesUnidad: { ...(s.guionesUnidad || {}), [j.unidad]: { fecha: Date.parse(j.creado) || 0, trabajo: j.id, archivos } } } // la fecha sale del trabajo: dos pestañas que lo recogen escriben lo mismo
}

// Un trabajo terminado: se guardan sus guiones en el syllabus (aunque la persona estuviera ausente) y se borra del servidor.
async function aplicar(j, solo) {
  if (aplicando.has(j.id)) return
  const k = clave(j.proyecto, j.unidad)
  const antes = trabajos.get(k)
  // Con el curso en diseño no se insiste en cada ciclo (puede haber otra generación que pregunte cada 4 s); el botón sí lo intenta ya.
  if (solo && antes && antes.bloqueado && antes.servidorId === j.id && Date.now() - antes.intento < ESPERA_DISENO - 1000) return
  aplicando.add(j.id)
  // Al reintentar, el aviso sigue a la vista (no vuelve a «generando» cada vez).
  if (!(antes && antes.pendiente && antes.servidorId === j.id)) trabajos.set(k, { servidorId: j.id, desde: Date.parse(j.creado) || Date.now(), error: null, sinBib: false })
  const falla = (texto, pendiente) => trabajos.set(k, { servidorId: j.id, desde: 0, error: new Error(texto), sinBib: false, pendiente })
  try {
    // El syllabus más reciente y COMPLETO (el de la lista puede venir sin guiones). Si no aparece, no hay dónde guardar: el trabajo
    // se deja en el servidor (nunca se borra un resultado sin haberlo guardado; allí caduca solo).
    const s = await (anfitrion.completo || anfitrion.obtener)(j.proyecto)
    if (!s) { trabajos.delete(k); return }
    let nuevos = null
    if (((s.guionesUnidad || {})[j.unidad] || {}).trabajo !== j.id) {
      const { respuesta } = await api('GET', '/guiones/trabajos/' + j.id + '/respuesta')
      try { nuevos = interpretarRespuestaGuiones(respuesta) } catch (e) { // n8n terminó sin guiones: este sí es un fallo de la generación
        trabajos.set(k, { servidorId: j.id, desde: 0, error: e, sinBib: false })
        return
      }
    }
    const guardado = await anfitrion.guardar((u) => ponerGuiones(u, j, nuevos), j.proyecto)
    // Solo se borra el trabajo del servidor cuando el guardado quedó confirmado: si falló (red, sesión…), la respuesta de n8n sigue
    // allí y se vuelve a intentar en el siguiente ciclo, en vez de perderse.
    if (guardado === false) {
      if (anfitrion.bloqueado && anfitrion.bloqueado(j.proyecto)) trabajos.set(k, { servidorId: j.id, desde: 0, error: new Error(EN_DISENO), sinBib: false, pendiente: true, bloqueado: true, intento: Date.now() })
      else falla(NO_GUARDADO, true)
      return
    }
    borrarEnServidor(j.id)
    trabajos.delete(k)
  } catch (e) {
    if (e && (e.estado === 401 || e.estado === 404)) { trabajos.delete(k); return } // sesión vencida (se reintenta al volver a entrar) o ya no está
    console.error('[guiones] no se pudo traer el resultado', e)
    falla(NO_TRAIDO, true)
  } finally { aplicando.delete(j.id) }
}

// Pregunta al servidor por los trabajos de esta persona y deja el estado local igual.
export async function sincronizar(solo = false) { // solo: lo pide el temporizador, no la persona
  if (sincronizando) return
  sincronizando = true
  try {
    const lista = await api('GET', '/guiones/trabajos') // del más nuevo al más viejo
    const enCurso = new Set()
    const conResultado = new Set()
    const conNuevo = new Set() // unidades de las que ya se vio un trabajo más nuevo
    for (const j of lista) {
      const k = clave(j.proyecto, j.unidad)
      const t = trabajos.get(k)
      if (j.estado === 'en_curso') {
        enCurso.add(k)
        if (!t || t.error || t.servidorId !== j.id) trabajos.set(k, { servidorId: j.id, desde: Date.parse(j.creado) || Date.now(), error: null, sinBib: false })
      } else if (t && t.error && !t.pendiente && t.servidorId === j.id) {
        // el aviso de este fallo ya está a la vista
      } else if (!descartados.has(j.id)) {
        if (j.estado === 'listo') {
          if (conResultado.has(k)) borrarEnServidor(j.id) // hay un resultado más nuevo de la misma unidad
          else { conResultado.add(k); if (!enCurso.has(k)) await aplicar(j, solo) }
        } else if (conNuevo.has(k)) borrarEnServidor(j.id) // ya se volvió a generar después de este fallo
        // Aunque la pantalla ya tuviera este mismo trabajo como «generando» (lo lanzó ella), si el servidor dice que falló se muestra el error: antes se ignoraba y el contador desaparecía sin decir nada.
        else trabajos.set(k, { servidorId: j.id, desde: 0, error: new Error(j.error || 'La generación de guiones falló.'), sinBib: false })
      }
      conNuevo.add(k)
    }
    // Lo que el servidor ya no lista como tal (terminó, se guardó o se descartó en otra pestaña) deja de mostrarse.
    const ids = new Set(lista.map((j) => j.id))
    for (const [k, t] of trabajos) {
      if (!t.servidorId || aplicando.has(t.servidorId)) continue
      if (t.error ? !ids.has(t.servidorId) : !enCurso.has(k)) trabajos.delete(k)
    }
    avisar()
  } catch { /* sin conexión o sin sesión: se vuelve a intentar en el siguiente ciclo */ } finally { sincronizando = false }
}

const programar = () => {
  clearTimeout(temporizador)
  if (!activo) return
  const hayEnCurso = [...trabajos.values()].some((t) => !t.error)
  const hayPendiente = [...trabajos.values()].some((t) => t.pendiente && !t.bloqueado)
  const hayBloqueado = [...trabajos.values()].some((t) => t.bloqueado)
  temporizador = setTimeout(async () => { await sincronizar(true); programar() }, hayEnCurso ? 4000 : hayPendiente ? 10000 : hayBloqueado ? ESPERA_DISENO : 45000)
}
const alVolver = () => { if (document.visibilityState === 'visible' && activo) sincronizar(true).then(programar) }

// Se llama al iniciar sesión (con los syllabus ya cargados) y se detiene al salir.
export function arrancarSondeo() {
  if (activo) return
  activo = true
  document.addEventListener('visibilitychange', alVolver)
  sincronizar().then(programar)
}
export function detenerSondeo() {
  activo = false
  clearTimeout(temporizador)
  document.removeEventListener('visibilitychange', alVolver)
  trabajos.clear(); descartados.clear(); aplicando.clear()
  avisar()
}

// Lanza la generación en el servidor. Devuelve false si ya había una en curso para esa unidad.
export async function iniciarGuiones({ id, unidad, params }) {
  const k = clave(id, unidad)
  const previo = trabajos.get(k)
  if (previo && (!previo.error || previo.pendiente)) return false
  if (!params.bibliografiaId) {
    const e = new Error(textoDelCurso('Este syllabus no tiene la bibliografía leída guardada. Vuelva a generar los documentos desde el paso «Syllabus» (se lee la bibliografía y luego se crean las unidades) y después cree los guiones.'))
    e.code = 'SIN_BIBLIOGRAFIA'
    trabajos.set(k, { servidorId: null, desde: 0, error: e, sinBib: true })
    avisar()
    return false
  }
  trabajos.set(k, { servidorId: null, desde: Date.now(), error: null, sinBib: false })
  const viejo = previo && previo.servidorId // el fallo que se está reintentando: se quita cuando el nuevo quede lanzado
  if (viejo) descartados.add(viejo)
  avisar()
  try {
    const r = await api('POST', '/guiones/trabajos', {
      proyecto: id, unidad: Number(params.unidad), unidadUrl: params.unidadUrl, bibliografiaId: params.bibliografiaId,
      ...(params.syllabusUrl ? { syllabusUrl: params.syllabusUrl } : {})
    })
    borrarEnServidor(viejo)
    trabajos.set(k, { servidorId: r.id, desde: Date.parse(r.creado) || Date.now(), error: null, sinBib: false })
    avisar(); programar()
    return true
  } catch (e) {
    if (e && e.estado === 409 && e.datos && e.datos.ya) { // otra pestaña o sesión ya la lanzó: se sigue esa
      borrarEnServidor(viejo)
      trabajos.set(k, { servidorId: e.datos.id, desde: Date.parse(e.datos.creado) || Date.now(), error: null, sinBib: false })
      avisar(); programar()
      return false
    }
    descartados.delete(viejo) // no se lanzó: el fallo anterior sigue valiendo
    trabajos.set(k, { servidorId: null, desde: 0, error: e, sinBib: false })
    avisar()
    return false
  }
}
