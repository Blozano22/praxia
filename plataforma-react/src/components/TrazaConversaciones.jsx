import { useMemo, useState } from 'react'
import { haceCuanto } from '../lib/trazabilidad.js'
import { Burbujas } from './Conversacion.jsx'
import { ArteVacio } from './AsignacionDiseno.jsx'
import { Ico } from './traza-comun.jsx'

// «Conversaciones»: todo lo que se escribió en el curso, de las tres partes. Solo lectura. reservadas: las del otro auditor, que quien mira no puede leer.
const FASE = { diseno: ['Docente y diseño', 'Docente y diseñador'], pedagogica: ['Pedagógica', 'Auditor pedagógico y diseñador'], calidad: ['Calidad', 'Auditor de calidad y diseñador'] }
const ESTADO = { abierta: ['correccion', 'Por corregir'], corregida: ['corregido', 'Corregido'], cerrada: ['aprobado', 'Cerrada'], correccion: ['correccion', 'Por corregir'], corregido: ['corregido', 'Corregido'], aprobado: ['aprobado', 'Aprobado'] }
const nombre = (h) => (h.tipo === 'chat' ? 'Chat de la Unidad ' + h.unidad : h.codigo)
const ultimo = (h) => h.mensajes[h.mensajes.length - 1]
const Estado = ({ h }) => (ESTADO[h.estado] ? <span className={'tz-chip ' + ESTADO[h.estado][0]}>{ESTADO[h.estado][1]}</span> : null)

export default function TrazaConversaciones({ hilos, reservadas = [], elegido, onElegir }) {
  const [fase, setFase] = useState('')
  const actual = hilos.find((h) => h.clave === elegido)
  const lista = useMemo(() => hilos.filter((h) => !fase || h.fase === fase), [hilos, fase])
  const visto = (actual && lista.includes(actual) ? actual : null) || lista[0]
  if (!hilos.length) return <div className="asd-vacio"><ArteVacio /><b>Nadie ha escrito todavía</b><span>Aquí se verán las correcciones entre docente y diseñador, y lo que {reservadas.length ? 'usted converse con el diseñador' : 'conversen los dos auditores'}.</span></div>
  return (
    <section className={'tz-caja tz-charlas' + (actual ? ' leyendo' : '')} aria-label="Conversaciones del curso">
      <div className="tz-ch-lado">
        <div className="tz-ch-filtro" role="group" aria-label="Filtrar las conversaciones">
          {[['', 'Todas'], ...Object.entries(FASE).filter(([k]) => !reservadas.includes(k)).map(([k, [t]]) => [k, t])].map(([k, t]) => { const n = k ? hilos.filter((h) => h.fase === k).length : hilos.length; return <button key={k} type="button" className={fase === k ? 'on' : ''} aria-pressed={fase === k} disabled={!n} onClick={() => setFase(k)}>{t}<span>{n}</span></button> })}
        </div>
        <ul className="tz-ch-lista">
          {lista.map((h) => {
            const m = ultimo(h)
            return (
              <li key={h.clave}><button type="button" className={h === visto ? 'on' : ''} aria-current={h === visto || undefined} onClick={() => onElegir(h.clave)}>
                <span className={'tz-ch-ico ' + h.fase}><Ico n={h.tipo === 'chat' ? 'chat' : h.fase} t={17} g={1.9} /></span>
                <span className="tz-ch-tx">
                  <span className="tz-ch-l1"><b>{nombre(h)}</b><time dateTime={m.creado_en}>{haceCuanto(m.creado_en)}</time></span>
                  <span className="tz-ch-l2">{m.autor ? m.autor.split(' ')[0] + ': ' : ''}{m.texto || 'Envió un enlace'}</span>
                  <span className="tz-ch-l3"><small>{FASE[h.fase][0]}</small><Estado h={h} /></span>
                </span>
              </button></li>
            )
          })}
        </ul>
      </div>
      <div className="tz-ch-hilo">
        <header>
          <button type="button" className="tz-ch-atras" onClick={() => onElegir('')} aria-label="Volver a las conversaciones"><Ico n="flecha" t={18} g={2.4} /></button>
          <div className="tz-dos"><b>{nombre(visto)}{visto.tipo !== 'chat' && visto.titulo ? <span> · {visto.titulo}</span> : null}</b><small>{FASE[visto.fase][1]}{visto.unidad != null && visto.tipo !== 'chat' ? ' · Unidad ' + visto.unidad : ''}</small></div>
          <Estado h={visto} />
        </header>
        <Burbujas key={visto.clave} mensajes={visto.mensajes} derecha={(m) => m.rol === 'disenador'} />
        <footer><Ico n="ojo" t={15} />Solo lectura. Lo que cada persona edite o elimine cambia también aquí.</footer>
      </div>
    </section>
  )
}
