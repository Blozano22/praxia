import { useEffect, useState } from 'react'
import { api } from '../lib/api.js'
import { leerHash, ponerHash } from '../lib/hashEstado.js'
import MisCursosDiseno from './MisCursosDiseno.jsx'
import AuditoriaUnidades from './AuditoriaUnidades.jsx'
import './asignacion-diseno.css'
import './auditoria-unidades.css'

const PESTANAS = [['disenar', 'Para diseñar', '/diseno/mios'], ['auditar', 'Para auditar', '/auditoria-unidades/mias']]

// «Cursos asignados»: lo que la coordinación le asignó a la persona. Quien diseña y además audita tiene una pestaña por papel; quien hace una sola cosa ve directo su lista.
export default function CursosAsignados({ disena, audita }) {
  const ambas = disena && audita
  const [elegida, setElegida] = useState(() => (leerHash('v') === 'auditar' ? 'auditar' : 'disenar'))
  const [cuantos, setCuantos] = useState({})
  const vista = ambas ? elegida : audita ? 'auditar' : 'disenar'
  useEffect(() => { if (location.hash.startsWith('#/mis-cursos-diseno')) ponerHash({ v: ambas && vista === 'auditar' ? 'auditar' : '' }) }, [ambas, vista])
  useEffect(() => {
    if (!ambas) return
    for (const [k, , ruta] of PESTANAS) api('GET', ruta).then((l) => setCuantos((c) => ({ ...c, [k]: l.length }))).catch(() => { /* la lista de abajo muestra el error */ })
  }, [ambas, vista])
  const pestanas = ambas && (
    <div className="asd-tabs aud-vistas" role="group" aria-label="Cursos asignados">
      {PESTANAS.map(([k, t]) => <button key={k} type="button" className={vista === k ? 'on' : ''} aria-pressed={vista === k} onClick={() => setElegida(k)}>{t}{cuantos[k] != null && <> <span>{cuantos[k]}</span></>}</button>)}
    </div>
  )
  return vista === 'auditar' ? <AuditoriaUnidades pestanas={pestanas} /> : <MisCursosDiseno pestanas={pestanas} />
}
