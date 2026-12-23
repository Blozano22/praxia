// Consulta repetida: la siguiente se programa al terminar la anterior (no se acumulan), no corre con la pestaña oculta
// y un corte de red no la detiene.
import { useEffect, useRef } from 'react'

// Sin red, servidor caído, demasiadas peticiones o sesión vencida (al volver a entrar sigue): se vuelve a intentar solo.
const pasajero = (e) => !e || !e.estado || e.estado >= 500 || [401, 408, 429].includes(e.estado)

export function useSondeo(pedir, { activo, cada = 5000, alFallar } = {}) {
  const ultimo = useRef({})
  ultimo.current = { pedir, cada, alFallar }

  useEffect(() => {
    if (!activo) return undefined
    let vivo = true
    let ocupado = false
    let reloj = null
    const ciclo = async () => {
      clearTimeout(reloj)
      if (!vivo || ocupado || document.visibilityState === 'hidden') return // al volver a la pestaña se retoma
      ocupado = true
      let sigue = true
      try { sigue = (await ultimo.current.pedir()) !== false } catch (e) {
        sigue = pasajero(e)
        if (vivo && ultimo.current.alFallar) ultimo.current.alFallar(e, sigue)
      }
      ocupado = false
      if (!sigue) vivo = false
      else if (vivo) reloj = setTimeout(ciclo, ultimo.current.cada)
    }
    document.addEventListener('visibilitychange', ciclo)
    ciclo()
    return () => { vivo = false; clearTimeout(reloj); document.removeEventListener('visibilitychange', ciclo) }
  }, [activo])
}
