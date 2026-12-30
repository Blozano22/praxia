import { FORMACIONES } from '../lib/formaciones.js'
import './formacion-curso.css'

// La formación del curso con su color. corta: solo el nombre (en las listas); sin ella lleva delante «Formación».
export default function FormacionCurso({ formacion, corta }) {
  const f = FORMACIONES.find((x) => x.id === formacion)
  return (
    <span className={'fmc' + (corta ? ' corta' : '') + (f ? '' : ' sin')} title={f ? 'Formación del curso: ' + f.nombre : 'El curso no tiene marcada su formación'}>
      <i style={f && { background: f.base }} aria-hidden="true" />
      {(!corta || !f) && <span>Formación</span>}
      <b>{f ? f.nombre : 'sin definir'}</b>
    </span>
  )
}
