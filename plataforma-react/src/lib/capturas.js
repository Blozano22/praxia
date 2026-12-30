// Guardado de las capturas marcadas (servidor/src/auditoria-capturas.js): se guardan solas mientras se trabaja y se avisan entre pestañas.
import { useCallback, useEffect, useRef, useState } from 'react'
import { api, RUTA_API } from './api.js'
import { useAlCambiarMensajes, useAlNotificar } from './notificaciones.js'
import { mezclar, todos } from './revision-visual.js'

const ESPERA = 700, REINTENTO = 8000
const PAUSA = 'No se pudo guardar lo último que hizo. Se sigue intentando: no cierre esta pestaña.'
const canal = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('praxia-capturas')

// ruta(sub) → dirección en la API; clave: distinta por curso, recurso y auditor (fija mientras viva el componente); auditor: guarda sus marcas, si no, lo que marcó y respondió diseño.
// activo: en falso no se piden (todavía no hay a quién); al encenderlo, llamar a recargar().
// alCambiarOtra: se llama cuando desde otra pestaña se envió o se devolvió.
// → { capturas (null mientras carga o si no se pueden usar), poner, guardar() → versión (falla si no se pudo), recargar(), avisar(), pendiente, error }
export function useCapturas({ ruta, clave, auditor, alCambiarOtra, activo = true }) {
  const [v, setV] = useState({ capturas: null, pendiente: false, error: '' })
  const r = useRef(null), props = useRef(null)
  props.current = { ruta, auditor, alCambiarOtra, activo }
  if (!r.current) r.current = { lista: null, base: [], version: 0, sucio: false, curso: null, reloj: 0, vivo: true }

  const pintar = useCallback((mas = {}) => { if (r.current.vivo) setV((a) => ({ ...a, capturas: r.current.lista, pendiente: r.current.sucio || !!r.current.curso, ...mas })) }, [])
  const recibir = useCallback((d) => { const x = r.current; x.base = d.capturas; x.version = d.version }, [])
  const recargar = useCallback(async () => {
    const x = r.current
    if (!props.current.activo || x.sucio || x.curso) return // lo mío primero: si otra persona cambió algo, se junta al guardar
    try {
      const d = await api('GET', props.current.ruta('capturas'))
      if (x.sucio || x.curso) return
      recibir(d); x.lista = d.capturas; pintar()
    } catch { /* sin permiso, sin la migración o sin conexión: se queda como estaba */ }
  }, [pintar, recibir])

  const guardar = useCallback(() => {
    const x = r.current
    clearTimeout(x.reloj)
    if (x.curso) return x.curso.then(() => (x.sucio ? guardar() : x.version))
    if (!x.sucio) return Promise.resolve(x.version)
    const unaVuelta = async () => {
      const { ruta, auditor } = props.current
      if (!auditor) { const l = x.lista; x.sucio = false; const d = await api('PUT', ruta('capturas'), { comentarios: todos(l).map(({ id, estado, hilo }) => ({ id, estado, hilo })) }); x.version = d.version; x.base = l; return }
      for (const c of x.lista.filter((y) => !y.img)) { const { id } = await api('POST', ruta('capturas/imagenes'), { src: c.src }); x.lista = x.lista.map((y) => (y.id === c.id ? { ...y, img: id } : y)) }
      if (x.lista.some((y) => !y.img)) return // llegó otra mientras subían
      const l = x.lista
      x.sucio = false
      try { x.version = (await api('PUT', ruta('capturas'), { version: x.version, capturas: l.map(({ src: _, ...c }) => c) })).version; x.base = l } catch (e) {
        if (!e.datos || !e.datos.capturas) throw e
        const sin = (y) => y.map(({ src: _, ...c }) => c), srcs = new Map(x.lista.map((c) => [c.id, c.src]))
        x.lista = mezclar(sin(x.base), sin(x.lista), e.datos.capturas).map((c) => (srcs.get(c.id) ? { ...c, src: srcs.get(c.id) } : c))
        recibir(e.datos); x.sucio = true
      }
    }
    x.curso = (async () => {
      try {
        for (let i = 0; x.sucio && i < 20; i++) await unaVuelta()
        x.curso = null; pintar({ error: '' }); canal && canal.postMessage({ clave })
        return x.version
      } catch (e) {
        x.curso = null
        // Ya no se puede (la tiene la otra parte, sin permiso…): se muestra lo que hay. Sin conexión o con el servidor caído, se reintenta.
        if (e.estado >= 400 && e.estado < 500 && e.estado !== 429 && e.estado !== 401) { x.sucio = false; pintar({ error: e.message }); recargar() } else { x.sucio = true; pintar({ error: PAUSA }); if (x.vivo) x.reloj = setTimeout(() => guardar().catch(() => {}), REINTENTO) }
        throw e
      }
    })()
    pintar()
    return x.curso
  }, [clave, pintar, recargar, recibir])

  const poner = useCallback((f) => {
    const x = r.current
    x.lista = typeof f === 'function' ? f(x.lista || []) : f
    x.sucio = true; pintar()
    clearTimeout(x.reloj); x.reloj = setTimeout(() => guardar().catch(() => {}), ESPERA)
  }, [guardar, pintar])
  const avisar = useCallback(() => { canal && canal.postMessage({ clave, todo: true }) }, [clave])

  useEffect(() => {
    const x = r.current
    x.vivo = true; recargar()
    const oir = (e) => { if (e.data.clave !== clave) return; recargar(); if (e.data.todo && props.current.alCambiarOtra) props.current.alCambiarOtra() }
    const salir = (e) => { if (x.sucio || x.curso) { guardar().catch(() => {}); e.preventDefault() } }
    canal && canal.addEventListener('message', oir); window.addEventListener('beforeunload', salir)
    return () => { x.vivo = false; canal && canal.removeEventListener('message', oir); window.removeEventListener('beforeunload', salir); if (x.sucio) guardar().catch(() => {}) }
  }, [clave, guardar, recargar])
  useAlNotificar(() => { recargar() })
  useAlCambiarMensajes(() => { recargar() })

  return { ...v, poner, guardar, recargar, avisar }
}
// La imagen de una captura: la recién pegada ya la trae; las guardadas se piden al servidor.
export const conImagen = (capturas, ruta) => capturas.map((c) => (c.src ? c : { ...c, src: RUTA_API + ruta('capturas/imagenes/' + c.img) }))
