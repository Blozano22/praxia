import { useState } from 'react'

// Un fallo de carga no debe parecer «no hay datos»: se dice y se ofrece reintentar.
export default function ErrorCarga({ texto = 'No se pudo cargar.', onReintentar }) {
  const [ocupado, setOcupado] = useState(false)
  const reintentar = async () => {
    setOcupado(true)
    try { await onReintentar() } catch { /* el aviso sigue a la vista */ } finally { setOcupado(false) }
  }
  return (
    <div className="msg bad" role="alert">
      <span>{texto}</span>
      {onReintentar && <button type="button" className="btn sec sm" style={{ marginLeft: 10 }} onClick={reintentar} disabled={ocupado}>{ocupado ? 'Reintentando…' : 'Reintentar'}</button>}
    </div>
  )
}
