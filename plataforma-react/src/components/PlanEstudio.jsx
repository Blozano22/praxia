import { useEffect, useMemo, useState } from 'react'
import { api } from '../lib/api.js'
import Titulo from './Titulo.jsx'
import './plan-estudio.css'
import { buscarEnPlan, cifras, PAGINAS_POR_RECURSO, PLAN } from '../lib/planEstudio.js'

const num = (n) => Number(n).toLocaleString('es-CO')
// Filas por página según el alto de la ventana, para que la tabla quepa sin desplazarse hacia abajo (cabecera y paginación ocupan ~580 px; cada fila ~66 px).
const filasQueCaben = () => Math.max(3, Math.min(12, Math.floor((window.innerHeight - 580) / 66)))

// Estadísticas del plan de asignaturas completo (sin los cursos autogestionables): promedio de hojas por guion y, según las unidades (estructuras) de la asignatura, promedio de hojas por asignatura.
function estadisticas() {
  const filas = PLAN.filter((f) => f.tipo !== 'CAG').map((f) => cifras(f, PAGINAS_POR_RECURSO))
  const prom = (a) => Math.round(a.reduce((x, y) => x + y, 0) / a.length)
  const porUnidades = {}
  filas.forEach((c) => { (porUnidades[c.estructuras] = porUnidades[c.estructuras] || []).push(c.paginas) })
  return { porGuion: prom(filas.map((c) => c.paginasPorGuion)), tabla: Object.keys(porUnidades).map(Number).sort((a, b) => a - b).map((u) => [u, prom(porUnidades[u])]) }
}

// Plan de estudios global: por cada curso que hay en Praxia, cuántas estructuras (unidades),
// cuántos guiones por estructura y cuántas páginas se estima que tiene cada guion.
export default function PlanEstudio() {
  const [filas, setFilas] = useState(null)
  const [error, setError] = useState('')
  const [buscar, setBuscar] = useState('')
  const [pagina, setPagina] = useState(1)
  const [porPagina, setPorPagina] = useState(filasQueCaben)
  useEffect(() => { const f = () => setPorPagina(filasQueCaben()); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f) }, [])

  useEffect(() => {
    api('GET', '/seguimiento').then(setFilas).catch((e) => setError(e.message || 'No se pudo cargar el plan de estudios.'))
  }, [])

  const cursos = useMemo(() => (filas || []).map((f) => {
    const p = buscarEnPlan(f.curso)[0]
    return { ...f, c: p ? cifras(p, PAGINAS_POR_RECURSO) : null }
  }), [filas])
  const visibles = cursos.filter((f) => !buscar.trim() || (f.curso + ' ' + f.programa).toLowerCase().includes(buscar.trim().toLowerCase()))
  const conPlan = visibles.filter((f) => f.c)
  const paginas = Math.max(1, Math.ceil(visibles.length / porPagina))
  const actual = Math.min(pagina, paginas)
  const enPagina = visibles.slice((actual - 1) * porPagina, actual * porPagina)
  const suma = (k) => conPlan.reduce((a, f) => a + f.c[k], 0)

  // Excel sin dependencias: hoja en formato «XML Spreadsheet 2003», que Excel abre directamente.
  const descargar = () => {
    const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    const celda = (v) => typeof v === 'number' ? '<Cell><Data ss:Type="Number">' + v + '</Data></Cell>' : '<Cell><Data ss:Type="String">' + esc(v) + '</Data></Cell>'
    const fila = (a, b) => '<Row>' + a.map((v) => b ? '<Cell ss:StyleID="h"><Data ss:Type="String">' + esc(v) + '</Data></Cell>' : celda(v)).join('') + '</Row>'
    const cab = ['Curso', 'Programa', 'Estructuras', 'Guiones por estructura', 'Guiones', 'Recursos por guion', 'Páginas por guion (aprox.)', 'Páginas del curso (aprox.)']
    const datos = conPlan.map((f) => [f.curso, f.programa, f.c.estructuras, f.c.guionesPorEstructura, f.c.guiones, f.c.recursosPorGuion, f.c.paginasPorGuion, f.c.paginas])
    const total = ['Total', '', suma('estructuras'), '', suma('guiones'), '', '', suma('paginas')]
    const est = estadisticas()
    const vacia = '<Row/>'
    const bloque = vacia + fila(['Promedio de hojas por guion', est.porGuion], false) + vacia + fila(['Unidades por asignatura', 'Promedio de hojas por asignatura'], true) + est.tabla.map((t) => fila(t)).join('')
    const xml = '<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Styles><Style ss:ID="h"><Font ss:Bold="1"/></Style></Styles><Worksheet ss:Name="Plan de estudios"><Table>' +
      fila(cab, true) + datos.map((d) => fila(d)).join('') + fila(total) + bloque + '</Table></Worksheet></Workbook>'
    const url = URL.createObjectURL(new Blob([xml], { type: 'application/vnd.ms-excel' }))
    const a = Object.assign(document.createElement('a'), { href: url, download: 'plan-de-estudios.xls' })
    document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url)
  }

  return (
    <div className="wrapx fade">
      <Titulo icono="seguimiento">
        <h1>Plan de estudios</h1>
        <p className="lead">Estructuras, guiones y páginas de cada curso que hay en Praxia, según el plan de asignaturas. Las páginas son aproximadas.</p>
      </Titulo>
      {error && <div className="msg bad" role="alert">{error}</div>}
      {!filas && !error && <p className="help">Cargando…</p>}
      {filas && (
        <>
          <section className="sg2-resumen" aria-label="Totales del plan">
            <div className="sg2-total"><b>{conPlan.length}</b><span>Cursos en el plan</span></div>
            <div className="sg2-leyenda">
              <span className="sg2-f"><b>{num(suma('estructuras'))}</b><span>Estructuras</span></span>
              <span className="sg2-f"><b>{num(suma('guiones'))}</b><span>Guiones</span></span>
              <span className="sg2-f"><b>≈ {num(suma('paginas'))}</b><span>Páginas</span></span>
            </div>
          </section>
          <div className="sg2-filtros">
            <label className="pl2-busca">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></svg>
              <input aria-label="Buscar curso o programa" placeholder="Buscar curso o programa" value={buscar} onChange={(e) => { setBuscar(e.target.value); setPagina(1) }} />
            </label>
            <button className="btn sec sm" onClick={descargar} disabled={conPlan.length === 0}>Descargar Excel</button>
          </div>
          {visibles.length === 0 ? (
            <div className="drop"><p>No hay cursos para mostrar.</p></div>
          ) : (
            <div className="card sg2-caja" style={{ overflow: 'hidden' }}>
              <table className="sg-tabla sg2-tabla pe-tabla" style={{ width: '100%', tableLayout: 'fixed' }}>
                <colgroup><col style={{ width: '34%' }} /><col /><col /><col /><col /><col /><col /></colgroup>
                <thead><tr><th>Curso</th><th title="Estructuras (unidades)">Estruct.</th><th title="Guiones por estructura">Guiones / estruct.</th><th>Guiones</th><th title="Recursos por guion">Recursos / guion</th><th title="Páginas por guion (aprox.)">Págs. / guion</th><th title="Páginas del curso (aprox.)">Págs. curso</th></tr></thead>
                <tbody>
                  {enPagina.map((f) => (
                    <tr key={f.propietario_id + f.id}>
                      <td className="pe-curso"><b>{f.curso}</b><small>{f.programa}</small></td>
                      {f.c ? (
                        <>
                          <td data-l="Estructuras">{f.c.estructuras}</td>
                          <td data-l="Guiones por estructura">{f.c.guionesPorEstructura}</td>
                          <td data-l="Guiones">{f.c.guiones}</td>
                          <td data-l="Recursos por guion">{f.c.recursosPorGuion}</td>
                          <td data-l="Páginas por guion">≈ {f.c.paginasPorGuion}</td>
                          <td data-l="Páginas del curso">≈ {num(f.c.paginas)}</td>
                        </>
                      ) : <td className="pe-sin" colSpan={6}><span className="sg2-no">Este curso no aparece en el plan de asignaturas</span></td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {paginas > 1 && (
            <nav className="row" style={{ justifyContent: 'center', alignItems: 'center', marginTop: 10 }} aria-label="Paginación">
              <button className="btn sec sm" disabled={actual <= 1} onClick={() => setPagina(actual - 1)}>← Anterior</button>
              <span className="help" role="status">Página {actual} de {paginas} · {visibles.length} cursos</span>
              <button className="btn sec sm" disabled={actual >= paginas} onClick={() => setPagina(actual + 1)}>Siguiente →</button>
            </nav>
          )}
        </>
      )}
    </div>
  )
}
