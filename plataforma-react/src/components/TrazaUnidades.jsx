import { useMemo, useState } from 'react'
import { estadoAuditoria, estadoDocumento, estadoGuion, estadoRecurso, estadoRecursos, estadoRevision, estadoVideo, fechaCorta, fechaLarga } from '../lib/trazabilidad.js'
import { ArteVacio } from './AsignacionDiseno.jsx'
import { Ico, Punto } from './traza-comun.jsx'

// «Quién hizo qué»: por unidad, cada tema con su guion, sus recursos y las dos auditorías. Al abrir un tema se ve recurso por recurso, con quién generó cada uno, también los videos.
const corto = (n, cuantas = 2) => String(n || '').trim().split(/\s+/).slice(0, cuantas).join(' ')

// nota: lo que falta para seguir; va en lugar de la persona y la fecha.
const Celda = ({ rotulo, estado, texto, por, en, verbo = '', nota, sinFecha }) => (
  <span className="tz-celda" title={[verbo + (por || ''), en ? fechaLarga(en) : ''].filter(Boolean).join(' · ') || undefined}>
    <span className="tz-rot">{rotulo}</span>
    <Punto estado={estado} />
    <span className="tz-dos"><b className={'tz-t-' + estado}>{texto}</b>{nota ? <small>{nota}</small> : por || en ? <small className="tz-firma">{por && <span>{verbo}{corto(por, verbo ? 1 : 2)}</span>}{en && <span>{fechaCorta(en)}</span>}</small> : sinFecha && <small>Sin fecha registrada</small>}</span>
  </span>
)
const celdaRevision = (rotulo, r, siguiente) => {
  const { completo, ...e } = estadoAuditoria(r)
  return <Celda rotulo={rotulo} {...e} por={r.por} en={r.en} verbo={r.estado !== 'aprobado' && r.por ? 'Envió ' : ''} nota={completo ? siguiente : ''} />
}

const Genero = ({ x }) => (x && x.por ? <small className="tz-rec-gen" title={x.en ? fechaLarga(x.en) : undefined}>Generó <b>{x.por}</b>{x.en && ' · ' + fechaCorta(x.en)}</small> : null)
// El video va en su propio renglón. No pasa por los auditores: ellos revisan su actividad, que va aparte.
function Video({ r }) {
  const v = r.video, quien = v.eliminado || v.aprobado
  return (
    <li className="tz-rec">
      <span className="tz-rec-nom"><b><Ico n="video" t={15} />{r.codigo}</b><small>{r.titulo || 'Sin título'}</small><Genero x={v} /></span>
      <Celda rotulo="Video" {...estadoVideo(v)} por={quien && quien.por} en={quien ? quien.en : v.listo_en} verbo={quien ? (v.eliminado ? 'Eliminó ' : 'Aprobó ') : ''} />
      <span className="tz-rec-nota">No pasa por auditoría</span>
    </li>
  )
}
function Recurso({ r, hilos, onHilo }) {
  const rev = (rotulo, x) => <Celda rotulo={rotulo} {...estadoRevision(x)} por={x && x.por} en={x && x.en} />
  const suyos = hilos.filter((h) => h.codigo === r.codigo)
  return (
    <li className="tz-rec">
      <span className="tz-rec-nom"><b>{r.codigo}</b><small>{r.actividad ? 'Actividad del video' : r.titulo || 'Sin título'}</small><Genero x={r.generado} />
        {suyos.length > 0 && <button type="button" className="tz-rec-chat" onClick={() => onHilo(suyos[0].clave)}><Ico n="chat" t={14} />{suyos.reduce((n, h) => n + h.mensajes.length, 0)}<span className="asd-sr"> mensajes sobre {r.codigo}: ver la conversación</span></button>}
      </span>
      <Celda rotulo="Recurso" {...estadoRecurso(r)} por={r.por} en={r.en} sinFecha={r.aprobado} />
      {rev('Pedagógica', r.pedagogica)}
      {rev('Calidad', r.calidad)}
    </li>
  )
}

function Tema({ u, t, hilos, onHilo }) {
  const [abierto, setAbierto] = useState(false)
  const rec = t.recursos
  return (
    <div className={'tz-tema' + (abierto ? ' abierto' : '')}>
      <button type="button" className="tz-tema-fila" aria-expanded={abierto} disabled={!t.lista.length} onClick={() => setAbierto(!abierto)}>
        <span className="tz-tema-nom"><b>Tema {t.tema}</b><small>{t.nombre || 'Sin nombre'}{t.presentacion && ' · con la presentación'}{t.videos && <span className="tz-tema-vid"><Ico n="video" t={14} />{t.videos.listos} de {t.videos.total} {t.videos.total === 1 ? 'video listo' : 'videos listos'}</span>}</small></span>
        <Celda rotulo="Guion" {...estadoGuion(t.guion)} por={t.guion.por} en={t.guion.en || t.guion.generado_en} sinFecha={t.guion.estado === 'aprobado'} />
        <Celda rotulo="Recursos" {...estadoRecursos(rec)} por={rec.por} en={rec.en} />
        {celdaRevision('Pedagógica', t.pedagogica, 'Falta enviarlo a calidad')}
        {celdaRevision('Calidad', t.calidad, 'Falta aprobar la unidad')}
        <span className="tz-tema-flecha" aria-hidden="true">{t.lista.length > 0 && <Ico n="abajo" t={17} g={2.3} />}</span>
      </button>
      {abierto && <ul className="tz-recs" aria-label={'Recursos del Tema ' + t.tema + ' de la Unidad ' + u}>{t.lista.flatMap((r) => [r.video && <Video key={r.id + '-v'} r={r} />, (!r.video || r.actividad) && <Recurso key={r.id} r={r} hilos={hilos} onHilo={onHilo} />])}</ul>}
    </div>
  )
}

export default function TrazaUnidades({ d, onHilo }) {
  const hilos = useMemo(() => d.conversaciones.filter((h) => h.codigo), [d])
  if (!d.unidades.length) return <div className="asd-vacio"><ArteVacio /><b>Todavía no hay unidades</b><span>Aquí se verá quién generó y quién aprobó cada unidad, guion, recurso y video.</span></div>
  return (
    <div className="tz-unidades">
      {d.unidades.map((u) => (
        <section key={u.unidad} className="tz-caja tz-unidad" aria-label={'Unidad ' + u.unidad}>
          <header>
            <span className="tz-u-num" aria-hidden="true">{u.unidad}</span>
            <div className="tz-dos"><h3>{u.nombre || 'Unidad ' + u.unidad}</h3>
              <small>{estadoDocumento(u.documento).texto}{u.documento.estado === 'aprobado' && (u.documento.en ? ' por ' + (u.documento.por || 'el docente') + ' · ' + fechaCorta(u.documento.en) : ' · sin fecha registrada')}</small></div>
            {u.aprobada && <span className="tz-chip aprobado"><Ico n="calidad" t={14} />Unidad aprobada</span>}
          </header>
          {u.temas.length === 0 ? <p className="tz-sin-temas">Todavía no tiene guiones ni recursos.</p> : (
            <>
              <div className="tz-tema-cab" aria-hidden="true"><span>Tema</span><span>Guion</span><span>Recursos</span><span>Pedagógica</span><span>Calidad</span><span /></div>
              {u.temas.map((t) => <Tema key={t.tema} u={u.unidad} t={t} hilos={hilos} onHilo={onHilo} />)}
            </>
          )}
        </section>
      ))}
    </div>
  )
}
