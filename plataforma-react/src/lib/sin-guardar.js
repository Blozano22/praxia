// Registro de «hay algo escrito sin guardar»: App pregunta antes de cambiar de pantalla, salir o recargar.
import { useEffect, useState } from 'react'

const pendientes = new Map() // quién lo declaró -> qué se perdería

export const sinGuardar = () => [...new Set(pendientes.values())].join('\n')

export function useSinGuardar(hay, texto) {
  const [quien] = useState(() => ({}))
  useEffect(() => {
    if (!hay) return undefined
    pendientes.set(quien, texto || 'Hay cambios sin guardar.')
    return () => { pendientes.delete(quien) }
  }, [hay, texto, quien])
}
