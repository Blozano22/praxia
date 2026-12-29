// Las fotos que la persona está añadiendo al banco: las que aún salen de su computador y las que ya están en Praxia (analizando, por revisar, repetidas o con error).
// Vive en la pantalla «Galería» completa: cambiar de pestaña no corta la subida, y lo ya subido sigue ahí al volver otro día.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, apiSubir } from './api.js'
import { MAX_TANDA, revisarArchivos } from './fotosSubir.js'

const A_LA_VEZ = 3
const pausa = (ms) => new Promise((r) => setTimeout(r, ms))
const SIN_NADA = []

export function useSubidaFotos(puede) {
  const [servidor, setServidor] = useState(null)
  const [locales, setLocales] = useState(SIN_NADA) // { id, nombre, estado: 'espera' | 'subiendo' | 'error', error }
  const [fallo, setFallo] = useState('')
  const vivo = useRef(true)
  const cola = useRef([])
  const activos = useRef(0)
  const archivos = useRef(new Map()) // id → { archivo, previa }: para mostrar la foto mientras se analiza y para reintentar
  const canceladas = useRef(new Set())
  const ediciones = useRef(new Set()) // correcciones que aún viajan: «Guardar» las espera
  const orden = useRef(0) // si dos lecturas se cruzan, manda la última que se pidió

  const cargar = useCallback(async () => {
    if (!puede) return
    const n = ++orden.current
    try {
      const r = await api('GET', '/banco-fotos/subidas')
      if (vivo.current && n === orden.current && !ediciones.current.size) { setServidor(r.items); setFallo('') }
    } catch (e) { if (vivo.current && n === orden.current) setFallo(e.message) }
  }, [puede])
  useEffect(() => { cargar() }, [cargar])
  useEffect(() => {
    vivo.current = true
    const guardados = archivos.current
    return () => { vivo.current = false; cola.current = []; guardados.forEach((x) => x.previa && URL.revokeObjectURL(x.previa)) }
  }, [])

  const items = useMemo(() => {
    const ya = new Set((servidor || []).map((x) => x.id))
    return [...(servidor || []), ...locales.filter((x) => !ya.has(x.id))]
  }, [servidor, locales])
  const subiendo = locales.filter((x) => x.estado !== 'error').length
  const analizando = items.filter((x) => x.estado === 'analizando').length
  useEffect(() => {
    if (!subiendo && !analizando) return undefined
    const id = setInterval(cargar, 1800)
    return () => clearInterval(id)
  }, [subiendo, analizando, cargar])

  const marcar = (id, d) => { if (vivo.current) setLocales((l) => l.map((x) => (x.id === id ? { ...x, ...d } : x))) }
  const sacar = (ids) => { const s = new Set(ids); if (vivo.current) setLocales((l) => l.filter((x) => !s.has(x.id))) }
  const olvidar = (ids) => ids.forEach((id) => { const x = archivos.current.get(id); if (x && x.previa) URL.revokeObjectURL(x.previa); archivos.current.delete(id) })

  const enviar = async (id) => {
    marcar(id, { estado: 'subiendo', error: '' })
    for (;;) {
      const f = archivos.current.get(id)
      if (!f || canceladas.current.has(id) || !vivo.current) return
      try {
        await apiSubir('/banco-fotos/subidas/' + id + '/archivo', f.archivo, f.archivo.name)
        if (canceladas.current.has(id)) { await api('POST', '/banco-fotos/subidas/descartar', { ids: [id] }).catch(() => {}); return }
        await cargar(); sacar([id]); return
      } catch (e) {
        if (e.estado === 429) { await pausa(e.datos && e.datos.espere ? 1500 : 8000); continue } // el servidor pide esperar turno
        marcar(id, { estado: 'error', error: e.message }); return
      }
    }
  }
  const bombear = () => {
    while (vivo.current && activos.current < A_LA_VEZ && cola.current.length) {
      const id = cola.current.shift()
      activos.current++
      enviar(id).finally(() => { activos.current--; bombear() })
    }
  }
  const encolar = (lista) => {
    const nuevas = lista.map((archivo) => {
      const id = crypto.randomUUID()
      archivos.current.set(id, { archivo, previa: /hei[cf]$/i.test(archivo.name) ? '' : URL.createObjectURL(archivo) }) // el navegador no sabe mostrar HEIC
      return { id, nombre: archivo.name, estado: 'espera', error: '' }
    })
    setLocales((l) => [...l, ...nuevas])
    cola.current.push(...nuevas.map((x) => x.id)); bombear()
  }

  const hueco = Math.max(0, MAX_TANDA - items.length)
  const agregar = (lista) => { const r = revisarArchivos(lista, hueco); if (r.aceptadas.length) encolar(r.aceptadas); return r }
  const traerDrive = async (fotos) => { await api('POST', '/banco-fotos/drive/subir', { fotos }); await cargar() }

  const quitar = async (ids) => {
    const enServidor = ids.filter((id) => (servidor || []).some((x) => x.id === id))
    ids.forEach((id) => canceladas.current.add(id))
    cola.current = cola.current.filter((id) => !ids.includes(id))
    if (enServidor.length) await api('POST', '/banco-fotos/subidas/descartar', { ids: enServidor })
    const s = new Set(ids)
    orden.current++ // una lectura en camino traería otra vez las quitadas
    setServidor((l) => (l || []).filter((x) => !s.has(x.id))); sacar(ids); olvidar(ids)
  }
  const puedeReintentar = (x) => x.origen === 'drive' || archivos.current.has(x.id)
  const reintentar = async (x) => {
    if (x.origen === 'drive') { await api('POST', '/banco-fotos/subidas/' + x.id + '/reintentar'); await cargar(); return }
    const f = archivos.current.get(x.id)
    if (!f) return
    await quitar([x.id]); encolar([f.archivo])
  }

  // Corrección de una foto por revisar: se ve al instante y se guarda sola.
  const editar = (id, cambios) => {
    setServidor((l) => (l || []).map((x) => (x.id === id ? { ...x, ...cambios } : x)))
    const p = api('POST', '/banco-fotos/subidas/' + id + '/editar', cambios).finally(() => ediciones.current.delete(p))
    ediciones.current.add(p)
    return p
  }
  const guardar = async (ids) => {
    await Promise.all([...ediciones.current]) // si una corrección no se pudo guardar, el error sale aquí y no se guarda la foto con el texto viejo
    const r = await api('POST', '/banco-fotos/subidas/guardar', { ids })
    await cargar(); olvidar(ids)
    return r
  }
  const previa = (x) => x.url || (archivos.current.get(x.id) || {}).previa || ''
  return { items, cargado: servidor !== null, fallo, hueco, subiendo, analizando, agregar, traerDrive, quitar, puedeReintentar, reintentar, editar, guardar, previa, cargar }
}
