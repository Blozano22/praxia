import CargaRecurso from './CargaRecurso.jsx'
import { botonElegir } from '../lib/sin-plantillas.js'

const Icono = ({ tam }) => <svg width={tam} height={tam} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 9V6a2 2 0 012-2h3M15 4h3a2 2 0 012 2v3M20 15v3a2 2 0 01-2 2h-3M9 20H6a2 2 0 01-2-2v-3M12 9v6M9 12h6" /></svg>

// Franja de «Matrices y H5P» y de la página del curso en «Seguimiento», en un curso de Educación continua, cuya formación todavía no tiene plantillas (lib/sin-plantillas.js).
// Sin la excepción se la ofrece a la administración; con ella, dice cómo avanza el curso. onCambiar(activo) pregunta antes de ponerla o quitarla (cambiarExcepcion).
export default function SinPlantillas({ activo, puede, esperan, ocupado, onCambiar }) {
  return (
    <section className="mx8-aviso" role="status" aria-label="Plantillas del curso">
      <span className="mx8-ic" aria-hidden="true"><Icono tam={22} /></span>
      <div className="mx8-tx">
        <b>{activo ? 'Este curso pasa sin plantillas' : '¿Todavía no están las plantillas de Educación continua?'}</b>
        <p>{!activo
          ? 'Este curso puede pasar sin ellas: se arman las matrices y cada recurso queda con su guion, a la espera de que se le elija la suya.'
          : esperan > 0
            ? (esperan === 1 ? '1 recurso espera' : esperan + ' recursos esperan') + ' a que se le' + (esperan === 1 ? '' : 's') + ' elija la suya. Cada uno se genera al elegirla.'
            : 'Las matrices se arman sin ellas y cada recurso se genera cuando se le elige la suya.'}</p>
      </div>
      {puede && <button type="button" className={'mx8-btn' + (activo ? ' neu' : '')} disabled={ocupado} onClick={() => onCambiar(!activo)}>{activo ? 'Quitar la excepción' : 'Pasar sin plantillas'}</button>}
    </section>
  )
}

// Pone o quita la excepción de un curso. confirmar: el de useConfirmar; api: la que va con el dueño del curso; alEmpezar: se llama cuando la persona confirmó.
// Devuelve lo que hay que decirle, o '' si no siguió.
export async function cambiarExcepcion({ confirmar, api, id, activo, alEmpezar }) {
  if (!(await confirmar(activo
    ? { titulo: '¿Pasar este curso sin plantillas?', icono: <Icono tam={26} />, texto: 'Sus matrices se arman sin esperar las plantillas de Educación continua. Cada recurso queda con su guion y se genera cuando se le elija la suya.', items: ['Solo cambia este curso.', 'Puede quitar la excepción cuando estén las plantillas.'], textoConfirmar: 'Pasar sin plantillas' }
    : { titulo: '¿Quitar la excepción?', texto: 'Las plantillas vuelven a repartirse al generar cada matriz, como en los demás cursos.\nLo ya generado y las plantillas elegidas se conservan. Para que los demás recursos reciban la suya hay que volver a generar la matriz de su unidad, y eso devuelve a «Por generar» los que ya estén hechos en ella.', tono: 'aviso', textoConfirmar: 'Quitar la excepción' }))) return ''
  alEmpezar()
  await api('PUT', '/proyectos/' + encodeURIComponent(id) + '/pipeline/sin-plantillas', { activo })
  return activo ? 'Listo: este curso pasa sin plantillas. Sus matrices ya se pueden generar y a cada recurso se le elige la suya.' : 'Listo: las plantillas de este curso vuelven a repartirse al generar cada matriz.'
}

// En el editor, un recurso de un curso así que todavía no se ha generado: no hay nada que mostrar, pero su guion se ve en la misma pantalla y desde aquí se le elige la plantilla.
// onElegir llega solo si la persona puede hacerlo.
export function RecursoSinPlantilla({ r, ocupado, onElegir }) {
  const enCola = !!r.enCola || !!r.enColaRegenerar, boton = onElegir && botonElegir(r)
  return (
    <div className="er-estado">
      {enCola ? <CargaRecurso tam="grande" /> : <i className="er-estado-ic info" aria-hidden="true"><Icono tam={24} /></i>}
      <b>{enCola ? 'Este recurso está en cola' : r.sinPlantilla ? 'Este recurso todavía no tiene plantilla' : 'Este recurso todavía no se ha generado'}</b>
      <span>{enCola
        ? 'Se genera apenas termine lo que está en marcha. Después aparecerá en la lista como «Por revisar» y podrá corregir sus textos.'
        : r.sinPlantilla
          ? 'Su guion está en esta misma pantalla. ' + (boton ? 'Al elegirle una, el recurso se genera con él' : 'Cuando se le elija una, se generará con él') + ' y aparecerá en la lista como «Por revisar».'
          : 'Ya tiene elegida ' + String(r.plantillaElegida || '').toUpperCase() + ', pero no se ha generado.' + (boton ? ' Con «' + boton.texto + '» puede generarlo con esa o con otra.' : '')}</span>
      {boton && <div className="er-estado-acc"><button type="button" className="er-b pri" disabled={ocupado} onClick={onElegir}>{boton.texto}</button></div>}
    </div>
  )
}
