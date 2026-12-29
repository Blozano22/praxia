import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../lib/api.js'
import { avisar, refrescar } from '../lib/notificaciones.js'
import './silenciar.css'

const clave = (f, papel) => f.propietario_id + '/' + f.proyecto_id + '/' + papel

// Cursos que la persona silenció con ese papel ('disenador' | 'pedagogico' | 'calidad'). null: no se pudo saber o falta la migración 073, y no se muestra el botón.
export function useSilencios(papel) {
  const [callados, setCallados] = useState(null)
  const [ocupado, setOcupado] = useState('')
  const enCurso = useRef(false)
  useEffect(() => {
    let vivo = true
    api('GET', '/notificaciones/silencios').then((r) => { if (vivo && r.activo) setCallados(new Set(r.lista.map((x) => clave(x, x.papel)))) }).catch(() => {})
    return () => { vivo = false }
  }, [])
  const cambiar = useCallback(async (f, silenciar) => {
    if (enCurso.current) return
    const k = clave(f, papel), curso = f.curso || f.proyecto_id
    enCurso.current = true; setOcupado(k)
    try {
      await api('PUT', '/notificaciones/silencios', { propietarioId: f.propietario_id, proyectoId: f.proyecto_id, papel, silenciar })
      setCallados((s) => { const n = new Set(s); if (silenciar) n.add(k); else n.delete(k); return n })
      avisar(silenciar ? { tono: 'azul', icono: 'silencio', titulo: 'Curso silenciado', texto: 'Ya no le llegarán notificaciones de «' + curso + '».' } : { tono: 'verde', icono: 'campana', titulo: 'Notificaciones activas', texto: 'Le volverán a llegar las de «' + curso + '».' })
      refrescar()
    } catch (e) { avisar({ tono: 'naranja', icono: 'campana', titulo: 'No se pudo cambiar', texto: e.message || 'Inténtelo de nuevo.' }) }
    enCurso.current = false; setOcupado('')
  }, [papel])
  return { papel, callados, ocupado, cambiar }
}

export default function Silenciar({ f, silencios }) {
  const { papel, callados, ocupado, cambiar } = silencios
  if (!callados) return null
  const k = clave(f, papel), callado = callados.has(k), curso = f.curso || f.proyecto_id
  return (
    <button type="button" className={'sil' + (callado ? ' callado' : '')} disabled={ocupado === k} onClick={() => cambiar(f, !callado)}
      aria-label={(callado ? 'Reactivar' : 'Silenciar') + ' las notificaciones de ' + curso} title={callado ? 'No le llegan notificaciones de este curso. Pulse para volver a recibirlas.' : 'Dejar de recibir notificaciones de este curso'}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {callado ? <><path d="M8.700 4a6 6 0 019.300 5c0 2.300.400 3.900.900 5" /><path d="M6.300 7A6 6 0 006 9c0 6-2.500 7-2.500 7H16" /><path d="M10 20a2.200 2.200 0 004 0" /><path d="M3 3l18 18" /></> : <><path d="M6 9a6 6 0 0112 0c0 6 2.500 7 2.500 7h-17S6 15 6 9z" /><path d="M10 20a2.200 2.200 0 004 0" /></>}
      </svg>
      {callado ? <span>Silenciado <u>Reactivar</u></span> : <span>Silenciar</span>}
    </button>
  )
}
