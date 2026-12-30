import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { conImagen, useCapturas } from '../lib/capturas.js'
import { enlaceHash, leerHash, ponerHash } from '../lib/hashEstado.js'
import { cuantos, paraDiseno } from '../lib/revision-visual.js'
import RevisionVisual from './RevisionVisual.jsx'

const Ico = ({ d }) => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>

// En la franja de auditoría: abre las capturas marcadas de este recurso, encima del editor o en otra pestaña («capturas=1» en la dirección).
// Cada revisión tiene las suyas, como la conversación. pagina(parte) → HTML del recurso como está ahora. partes: las que tiene; parte: la pestaña abierta.
// sinEnviar (ref): queda con una función parte → cuántas correcciones de esa parte no ha enviado el auditor, para advertirlo al aprobar.
export default function CapturasAuditoria({ ruta, clave, a, rol, recurso, partes, parte, puedeCorregir, impide, ocupado, error, pagina, enviarCorreccion, devolver, onCambio, sinEnviar }) {
  const auditor = rol === 'auditor', codigo = recurso.codigo || recurso.id
  const { capturas: todas, poner, guardar, recargar, avisar, pendiente, error: errorGuardar } = useCapturas({ ruta, clave, auditor, alCambiarOtra: onCambio })
  const [abierto, setAbierto] = useState(() => !!leerHash('capturas'))
  const [enviando, setEnviando] = useState(false)
  useEffect(() => { ponerHash({ capturas: abierto ? '1' : '' }) }, [abierto])
  useEffect(() => { if (!abierto) return; const t = document.title; document.title = 'Capturas · ' + codigo; return () => { document.title = t } }, [abierto, codigo])
  useEffect(() => { sinEnviar.current = (p) => (auditor && todas ? cuantos(todas.filter((c) => c.parte === p), 'nuevo', 'reabierto') : 0); return () => { sinEnviar.current = null } }, [todas, auditor, sinEnviar])
  const capturas = useMemo(() => conImagen(auditor ? todas || [] : paraDiseno(todas || []), ruta), [todas, auditor, clave]) // eslint-disable-line react-hooks/exhaustive-deps
  // Al cerrar se vuelve a leer el curso: la lista y la franja dicen cuántas quedaron sin enviar.
  const cerrar = () => { setAbierto(false); if (auditor && onCambio && cuantos(todas, 'nuevo', 'reabierto') !== (a.sinEnviar || 0)) guardar().then(onCambio, () => { /* el aviso de guardado ya lo dice */ }) }
  if (!todas) return null
  const enDiseno = a.estado === 'correccion' && cuantos(todas, 'pendiente', 'hecho') > 0, n = capturas.length
  if (!n && !(auditor && puedeCorregir)) return null
  const enviar = async () => {
    setEnviando(true)
    try {
      const version = await guardar()
      const ok = auditor ? await enviarCorreccion(version) : await devolver(cuantos(capturas, 'hecho') === 1 ? 'Hice la corrección marcada en la captura.' : 'Hice las correcciones marcadas en las capturas.')
      await recargar()
      if (ok) { avisar(); setAbierto(false) }
    } catch { /* no se pudo guardar: el aviso ya lo dice */ } finally { setEnviando(false) }
  }
  // Primero se guarda: la otra pestaña lee del servidor.
  const otraPestana = () => {
    const w = window.open('about:blank', '_blank')
    guardar().then(() => { if (w) { w.opener = null; w.location.replace(new URL(enlaceHash({ capturas: '1' }), location.href).href) } setAbierto(false) }, () => w && w.close())
  }
  const texto = auditor ? (n ? 'Capturas (' + n + ')' : 'Marcar en capturas') : 'Ver capturas (' + n + ')'
  return (
    <>
      <span className="capv-abrir">
        <button type="button" className="er-b er-b-s" aria-haspopup="dialog" title={auditor ? 'Dibuje y comente sobre capturas de lo que hay que cambiar' : 'Lo que marcó el auditor'} onClick={() => setAbierto(true)}><Ico d="M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6M15.5 9.5h.01" />{texto}</button>
        <button type="button" className="er-b er-b-s" title="Abrir las capturas en otra pestaña" aria-label="Abrir las capturas en otra pestaña" onClick={otraPestana}><Ico d="M14 4h6v6M20 4l-9 9M10 5H5v14h14v-5" /></button>
      </span>
      {abierto && createPortal(
        <RevisionVisual codigo={codigo} titulo={recurso.titulo} rol={auditor ? 'auditor' : 'diseno'} turno={enDiseno ? 'diseno' : 'auditor'} puede={auditor ? puedeCorregir : rol === 'disenador'} aprobado={a.estado === 'aprobado' && !a.cambio} partes={partes} parteInicial={parte}
          capturas={capturas} setCapturas={poner} pagina={pagina} impide={impide} guardando={pendiente} enviando={enviando || !!ocupado} error={errorGuardar || error} onEnviar={enviar} onAprobar={cerrar} onVolver={cerrar} onOtraPestana={otraPestana} />, document.body)}
    </>
  )
}
