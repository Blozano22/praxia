// Barra fina de progreso (0-100). Sin porcentaje se oculta a lectores de pantalla: el texto vecino ya dice «sin datos».
export default function Barra({ pct, etiqueta }) {
  const v = pct == null ? 0 : Math.max(0, Math.min(100, pct))
  return (
    <div className="ma-bar" role="progressbar" aria-label={etiqueta} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct == null ? undefined : v} aria-hidden={pct == null ? 'true' : undefined}>
      <i style={{ '--p': v / 100 }} />
    </div>
  )
}
