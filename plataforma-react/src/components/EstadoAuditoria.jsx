import { cuentasDe, devueltos, porPublicar, situacion } from '../lib/estado-diseno.js'
import './estado-auditoria.css'

// Cómo va la auditoría, para quien diseña: la barra por temas (lista de cursos) y la franja de una fila (arriba del curso).
const ico = (d, t = 20) => <svg width={t} height={t} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
export const ICO_SITUACION = {
  devuelto: <><path d="M9 14L4 9l5-5" /><path d="M4 9h10a6 6 0 010 12h-3" /></>,
  revision: <><path d="M2 12s3.600-7 10-7 10 7 10 7-3.600 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>,
  diseno: <><path d="M12 20h9" /><path d="M16.500 3.500a2.100 2.100 0 013 3L7 19l-4 1 1-4z" /></>,
  aprobado: <path d="M5 12.500l4.500 4.500L19 7" />
}
const PUBLICAR = <><path d="M12 16V4M7 9l5-5 5 5" /><path d="M4 16v3a1 1 0 001 1h14a1 1 0 001-1v-3" /></>
const FLECHA = ico(<path d="M5 12h14M13 6l6 6-6 6" />, 17)
const TRAMOS = [['devueltos', 'devuelto', 'devueltos'], ['aprobados', 'aprobado', 'aprobados'], ['revision', 'en revisión', 'en revisión'], ['cambiados', 'por reenviar', 'por reenviar'], ['sin', 'sin enviar', 'sin enviar']]

export function BarraTemas({ temas, titulo = '', barra = true }) {
  if (!temas.total) return null
  const con = TRAMOS.filter(([k]) => temas[k] > 0)
  return (
    <div className="ead-temas">
      {barra && <div className="ead-barra" aria-hidden="true">{con.map(([k]) => <i key={k} className={k} style={{ flexGrow: temas[k] }} />)}</div>}
      <p>{titulo && <b>{titulo}</b>}{con.map(([k, uno, varios]) => <span key={k} className={k}>{temas[k]} {temas[k] === 1 ? uno : varios}</span>)}</p>
    </div>
  )
}

// Arriba del curso, en una sola fila: cuántos recursos le devolvieron (cuáles y por qué se ve en el editor), cuáles no puede abrir el auditor porque falta publicarlos o en qué va la auditoría. onAbrir(r) abre el primero en el editor.
export default function EstadoAuditoria({ auditoria, recursos, onAbrir }) {
  const s = situacion({ auditoria: cuentasDe(auditoria) }), { temas } = s
  if (temas.total === temas.sin) return null // no se ha enviado nada
  const cod = (r) => String(r.codigo || r.id), orden = (a, b) => (a.unidad || 0) - (b.unidad || 0) || cod(a).localeCompare(cod(b), undefined, { numeric: true })
  const lista = devueltos(recursos).sort(orden), porSubir = recursos.filter((r) => r.auditoria && porPublicar(r)).sort(orden)
  const nSubir = porSubir.length === 1 ? '1 recurso' : porSubir.length + ' recursos'
  const cuales = <>{porSubir.slice(0, 4).map((r, i) => <span className="ead-cod" key={cod(r)}>{(i ? ', ' : '') + cod(r)}</span>)}{porSubir.length > 4 && ' y ' + (porSubir.length - 4) + ' más'}</>
  const grupo = lista.length ? 'devuelto' : porSubir.length ? 'publicar' : s.grupo === 'devuelto' ? 'revision' : s.grupo
  const niveles = [...new Set(lista.map((r) => r.auditoria.nivel))]
  const primero = (lista.length ? lista : porSubir).find((r) => r.conContenido || r.estado === 'ERROR')
  const n = lista.length === 1 ? '1 recurso' : lista.length + ' recursos'
  const [titulo, texto] = grupo === 'devuelto'
    ? [(niveles.length > 1 ? 'Los auditores le devolvieron ' : niveles[0] === 2 ? 'El auditor de calidad le devolvió ' : 'El auditor pedagógico le devolvió ') + n, (lista.length === 1 ? 'Corríjalo y devuélvalo' : 'Corríjalos y devuélvalos') + ' desde el editor.' + (porSubir.length ? ' Además, falta publicar ' + nSubir + '.' : '')]
    : grupo === 'publicar' ? ['Falta publicar ' + nSubir, porSubir.length === 1 ? <>El auditor podrá revisar {cuales} cuando lo publique.</> : <>El auditor los podrá revisar cuando los publique: {cuales}.</>]
    : grupo === 'aprobado' ? [s.texto, auditoria.curso ? 'Lo aprobó el auditor de calidad el ' + new Date(auditoria.curso.aprobado_en).toLocaleDateString() + '. No tiene nada por corregir.' : 'Todos los temas pasaron las dos revisiones. Falta que el auditor de calidad apruebe el curso.']
    : grupo === 'revision' ? [s.texto, s.corregidos > 0 ? 'Ya devolvió lo que le pidieron. No tiene nada por corregir.' : 'No le han devuelto nada: no tiene nada por corregir.']
    : [s.texto, temas.cambiados > 0 ? 'Hay temas que cambiaron después de aprobados. Envíelos otra vez desde su unidad.' : 'No tiene nada por corregir. Siga con los temas que faltan por enviar.']
  return (
    <section className={'ead ' + grupo} aria-label="Estado de la auditoría del curso">
      <span className="ead-ic" aria-hidden="true">{ico(ICO_SITUACION[grupo] || PUBLICAR)}</span>
      <div className="ead-tx"><h3>{titulo}</h3><p>{texto}</p></div>
      <BarraTemas temas={temas} titulo="Temas" barra={false} />
      {primero && <button type="button" className="ead-ir" onClick={() => onAbrir(primero)}>{lista.length ? 'Corregir ahora' : 'Ir a publicar' + (porSubir.length === 1 ? 'lo' : 'los')}{FLECHA}</button>}
    </section>
  )
}
