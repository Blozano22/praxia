import { createContext, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { enlaceHash, leerHash, ponerHash } from '../lib/hashEstado.js'
import { cuantos, devolver as marcarEnviadas, paraDiseno, resumenPorParte } from '../lib/revision-visual.js'
import RevisionVisual from './RevisionVisual.jsx'

// Dónde se guardan las capturas: un hook (clave, alCambiarEnOtraPestana) → [capturas, setCapturas], con capturas = null mientras carga.
// Sin proveedor (Praxia hoy) el botón no aparece: falta el guardado en el servidor.
export const Capturas = createContext(null)

const Ico = ({ d }) => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>

// En la franja de auditoría: abre las capturas marcadas de este recurso, encima del editor o en otra pestaña («capturas=1» en la dirección).
// Cada revisión tiene las suyas (como la conversación): la clave lleva el nivel. pagina(parte) → HTML del recurso como está ahora.
export default function CapturasAuditoria({ usar, clave, a, rol, recurso, puedeCorregir, impide, ocupado, error, pagina, enviarCorreccion, devolver, onCambio }) {
  const [todas, setTodas] = usar(clave, onCambio)
  const [abierto, setAbierto] = useState(() => !!leerHash('capturas'))
  const [enviando, setEnviando] = useState(false)
  const auditor = rol === 'auditor', codigo = recurso.codigo || recurso.id
  useEffect(() => { ponerHash({ capturas: abierto ? '1' : '' }) }, [abierto])
  useEffect(() => { if (!abierto) return; const t = document.title; document.title = 'Capturas · ' + codigo; return () => { document.title = t } }, [abierto, codigo])
  if (!todas) return null
  const enDiseno = a.estado === 'correccion' && cuantos(todas, 'pendiente', 'hecho') > 0
  const capturas = auditor ? todas : paraDiseno(todas), n = capturas.length
  if (!n && !(auditor && puedeCorregir)) return null
  const enviar = async () => {
    setEnviando(true)
    let ok = true
    if (auditor) {
      for (const { parte, mensaje } of resumenPorParte(todas)) {
        ok = await enviarCorreccion(parte, mensaje)
        if (!ok) break
        setTodas((l) => l.map((c) => (c.parte === parte ? marcarEnviadas([c])[0] : c)))
      }
    } else ok = await devolver(cuantos(capturas, 'hecho') === 1 ? 'Hice la corrección marcada en la captura.' : 'Hice las correcciones marcadas en las capturas.')
    setEnviando(false)
    if (ok) setAbierto(false)
  }
  const otraPestana = () => { window.open(enlaceHash({ capturas: '1' }), '_blank', 'noopener'); setAbierto(false) }
  const texto = auditor ? (n ? 'Capturas (' + n + ')' : 'Marcar en capturas') : 'Ver capturas (' + n + ')'
  return (
    <>
      <span className="capv-abrir">
        <button type="button" className="er-b er-b-s" aria-haspopup="dialog" title={auditor ? 'Dibuje y comente sobre capturas de lo que hay que cambiar' : 'Lo que marcó el auditor'} onClick={() => setAbierto(true)}><Ico d="M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6M15.5 9.5h.01" />{texto}</button>
        <button type="button" className="er-b er-b-s" title="Abrir las capturas en otra pestaña" aria-label="Abrir las capturas en otra pestaña" onClick={otraPestana}><Ico d="M14 4h6v6M20 4l-9 9M10 5H5v14h14v-5" /></button>
      </span>
      {abierto && createPortal(
        <RevisionVisual key={clave} codigo={codigo} titulo={recurso.titulo} rol={auditor ? 'auditor' : 'diseno'} turno={enDiseno ? 'diseno' : 'auditor'} puede={auditor ? puedeCorregir : rol === 'disenador'} aprobado={a.estado === 'aprobado' && !a.cambio}
          capturas={capturas} setCapturas={setTodas} pagina={pagina} impide={impide} enviando={enviando || !!ocupado} error={error} onEnviar={enviar} onAprobar={() => setAbierto(false)} onVolver={() => setAbierto(false)} onOtraPestana={otraPestana} />, document.body)}
    </>
  )
}
