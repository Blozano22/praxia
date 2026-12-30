import { useEffect, useState } from 'react'
import { api } from '../lib/api.js'
import { leerHash, ponerHash } from '../lib/hashEstado.js'
import { useAlNotificar } from '../lib/notificaciones.js'
import MisCursosDiseno from './MisCursosDiseno.jsx'
import AuditoriaUnidades from './AuditoriaUnidades.jsx'
import './asignacion-diseno.css'
import './auditoria-unidades.css'

const PESTANAS = [['disenar', 'Para diseñar', '/diseno/mios'], ['auditar', 'Auditoría pedagógica', '/auditoria-unidades/mias'], ['general', 'Auditoría de calidad', '/auditoria-unidades/general/mias']]

// «Cursos asignados»: lo que la coordinación le asignó a la persona y, para el auditor de calidad, los cursos que ya pasaron la primera revisión.
// Hay una pestaña por papel; quien hace una sola cosa ve directo su lista.
export default function CursosAsignados({ disena, audita, general }) {
  const suyas = PESTANAS.filter(([k]) => ({ disenar: disena, auditar: audita, general })[k])
  const varias = suyas.length > 1
  const [elegida, setElegida] = useState(() => leerHash('v') || 'disenar')
  const [cuantos, setCuantos] = useState({})
  const [vuelta, setVuelta] = useState(0) // llegó algo (un curso, los primeros temas…): las cuentas se vuelven a pedir
  useAlNotificar(() => setVuelta((n) => n + 1))
  const vista = (suyas.find(([k]) => k === elegida) || suyas[0])[0]
  useEffect(() => { if (location.hash.startsWith('#/mis-cursos-diseno')) ponerHash({ v: varias && vista !== 'disenar' ? vista : '' }) }, [varias, vista])
  const claves = suyas.map(([k]) => k).join()
  useEffect(() => {
    if (!varias) return
    for (const [k, , ruta] of PESTANAS.filter(([x]) => claves.split(',').includes(x))) api('GET', ruta).then((l) => setCuantos((c) => ({ ...c, [k]: l.length }))).catch(() => { /* la lista de abajo muestra el error */ })
  }, [varias, vista, claves, vuelta])
  const pestanas = varias && (
    <div className="asd-tabs aud-vistas" role="group" aria-label="Cursos asignados">
      {suyas.map(([k, t]) => <button key={k} type="button" className={vista === k ? 'on' : ''} aria-pressed={vista === k} onClick={() => setElegida(k)}>{t}{cuantos[k] != null && <> <span>{cuantos[k]}</span></>}</button>)}
    </div>
  )
  return vista === 'disenar' ? <MisCursosDiseno pestanas={pestanas} /> : <AuditoriaUnidades key={vista} nivel={vista === 'general' ? 2 : 1} pestanas={pestanas} />
}
