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

// Va en la fila del curso: le abre espacio a la pestaña y, si está silenciado, la deja siempre a la vista.
export const claseSilencio = ({ papel, callados }, f) => (callados ? ' con-sil' + (callados.has(clave(f, papel)) ? ' callado' : '') : '')

// Pestaña en el borde izquierdo de la fila (que es position:relative). Con el cursor sobre la fila asoma solo la campana; sobre la campana se abre y dice qué hace. Sin alterar el alto de la fila.
// En pantallas táctiles la campana está siempre a la vista: el primer toque la abre y el segundo confirma.
export default function Silenciar({ f, silencios }) {
  const { papel, callados, ocupado, cambiar } = silencios
  const [abierto, setAbierto] = useState(false)
  if (!callados) return null
  const k = clave(f, papel), callado = callados.has(k), curso = f.curso || f.proyecto_id
  const pulsar = (e) => {
    if (e.detail > 1) return // el segundo clic de un doble clic lo desharía
    if (!abierto && window.matchMedia('(hover:none)').matches) { setAbierto(true); return }
    setAbierto(false); cambiar(f, !callado)
  }
  return (
    <div className="sil-zona">
      <button type="button" className={'sil' + (abierto ? ' abierto' : '')} disabled={ocupado === k} onClick={pulsar} onBlur={() => setAbierto(false)}
        aria-label={(callado ? 'Reactivar' : 'Silenciar') + ' las notificaciones de ' + curso}>
        <span className="sil-tx"><b>{callado ? 'Reactivar curso' : 'Silenciar curso'}</b><small>{callado ? 'Volverá a recibir sus notificaciones' : 'No recibirá sus notificaciones'}</small></span>
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 9a6 6 0 0112 0c0 6 2.500 7 2.500 7h-17S6 15 6 9z" /><path d="M10 20a2.200 2.200 0 004 0" /><path className="sil-raya" pathLength="1" d="M3.500 3.500l17 17" />
        </svg>
      </button>
    </div>
  )
}
