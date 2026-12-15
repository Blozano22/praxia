import { Figura, BarrasH, BarraSeg } from './graficos.jsx'
import { SERIE, SERIE_RAP, OTROS } from './paleta.js'

const ES = new Intl.NumberFormat('es-CO')
const n = (v) => ES.format(v)
const TOPE_TIPOS = 12

function Vacio({ children }) { return <p className="ma-fig-vacio">{children}</p> }

// (a) Recursos / actividades / entregables por tema: barras apiladas en un solo eje.
function PorTema({ filas }) {
  const series = [['recursos', 'Recursos'], ['actividades', 'Actividades'], ['entregables', 'Entregables']]
  const f = filas.map((t) => {
    const total = t.recursos + t.actividades + t.entregables
    const et = 'U' + t.unidad + ' · T' + t.tema + ' ' + t.nombre
    const detalle = series.map(([k, nom]) => nom + ' ' + t[k]).join(', ')
    return {
      etiqueta: et, partes: series.map(([k]) => ({ clave: k, valor: t[k] })),
      aria: et + ': ' + detalle + ' (total ' + total + ')',
      tip: { titulo: et, filas: series.map(([k, nom]) => ({ color: SERIE_RAP[k], valor: t[k], nombre: nom })) }
    }
  })
  const max = Math.max(1, ...filas.map((t) => t.recursos + t.actividades + t.entregables))
  return (
    <Figura
      titulo="Contenido por tema" sub="Recursos, actividades y entregables de cada tema"
      leyenda={series.map(([k, nom]) => ({ nombre: nom, color: SERIE_RAP[k] }))}
      tabla={{ cols: ['Tema', 'Recursos', 'Actividades', 'Entregables', 'Total'], filas: filas.map((t) => ['U' + t.unidad + ' · T' + t.tema + ' ' + t.nombre, n(t.recursos), n(t.actividades), n(t.entregables), n(t.recursos + t.actividades + t.entregables)]) }}
    >
      {(w, tip) => <BarrasH w={w} filas={f} colores={SERIE_RAP} max={max} tip={tip} aria="Barras apiladas de recursos, actividades y entregables por tema. Use «Ver como tabla» para leer los datos." />}
    </Figura>
  )
}

// (b) Recursos por tipo de recurso, ordenados.
function PorTipo({ tipos }) {
  const base = tipos.filter(([, v]) => v > 0)
  const top = base.slice(0, TOPE_TIPOS)
  const resto = base.slice(TOPE_TIPOS).reduce((a, [, v]) => a + v, 0)
  const datos = resto ? [...top, ['Otros', resto]] : top
  const total = datos.reduce((a, [, v]) => a + v, 0)
  const f = datos.map(([nom, v]) => ({
    etiqueta: nom, partes: [{ clave: 'v', valor: v }], aria: nom + ': ' + v + (v === 1 ? ' recurso' : ' recursos'),
    tip: { titulo: nom, filas: [{ color: SERIE[0], valor: v, nombre: Math.round((v / total) * 100) + ' % de los recursos' }] }
  }))
  return (
    <Figura
      titulo="Recursos por tipo de recurso" sub="De mayor a menor"
      tabla={{ cols: ['Tipo de recurso', 'Recursos'], filas: datos.map(([nom, v]) => [nom, n(v)]) }}
    >
      {(w, tip) => (datos.length
        ? <BarrasH w={w} filas={f} colores={{ v: SERIE[0] }} max={Math.max(...datos.map(([, v]) => v))} tip={tip} aria="Barras de recursos por tipo de recurso." />
        : <Vacio>Todavía no hay recursos con tipo.</Vacio>)}
    </Figura>
  )
}

// (c) Formatos: una barra 100 % (hasta 5 formatos con color propio; el resto se pliega en «Otros»).
function PorFormato({ formatos, colorDe }) {
  const base = formatos.filter(([, v]) => v > 0)
  const top = base.slice(0, SERIE.length).map(([nom, v]) => ({ nombre: nom, n: v, color: colorDe(nom) }))
  const resto = base.slice(SERIE.length).reduce((a, [, v]) => a + v, 0)
  const partes = resto ? [...top, { nombre: 'Otros', n: resto, color: OTROS }] : top
  const total = partes.reduce((a, p) => a + p.n, 0)
  return (
    <Figura
      titulo="Formatos" sub="Qué parte de la matriz va en cada formato (h5p, html…)"
      leyenda={partes.map((p) => ({ nombre: p.nombre, color: p.color, valor: n(p.n) }))}
      tabla={{ cols: ['Formato', 'Filas', 'Parte'], filas: partes.map((p) => [p.nombre, n(p.n), Math.round((p.n / (total || 1)) * 100) + ' %']) }}
    >
      {(w, tip) => (partes.length > 1
        ? <BarraSeg w={w} partes={partes} tip={tip} aria={'Barra de formatos: ' + partes.map((p) => p.nombre + ' ' + p.n).join(', ')} />
        : <Vacio>{partes.length ? 'Todo va en un solo formato: ' + partes[0].nombre + ' (' + n(partes[0].n) + ').' : 'Todavía no hay formatos definidos.'}</Vacio>)}
    </Figura>
  )
}

// (d) Completitud por unidad (un solo eje 0–100 %). El estado va con icono, no solo con color.
function PorUnidad({ unidades }) {
  const f = unidades.map((u) => {
    const pct = u.total ? Math.round((u.llenas / u.total) * 100) : 0
    const et = 'Unidad ' + u.numero + ' · ' + u.nombre
    const est = u.pend === 0 ? 'completa' : u.pend + ' por completar'
    return {
      etiqueta: et, partes: [{ clave: 'v', valor: pct }], valorTxt: pct + ' %', icono: u.pend === 0 ? 'ok' : 'aviso',
      aria: et + ': ' + pct + ' % (' + est + ')',
      tip: { titulo: et, filas: [{ color: SERIE[0], valor: pct + ' %', nombre: u.llenas + ' de ' + u.total + ' llenas' }, { valor: u.pend, nombre: 'por completar' }] }
    }
  })
  return (
    <Figura
      titulo="Completitud por unidad" sub="Porcentaje de celdas ya llenas; el icono marca las unidades completas"
      tabla={{ cols: ['Unidad', 'Llenas', 'Por completar', 'Completitud'], filas: unidades.map((u) => ['Unidad ' + u.numero + ' · ' + u.nombre, n(u.llenas), n(u.pend), (u.total ? Math.round((u.llenas / u.total) * 100) : 0) + ' %']) }}
    >
      {(w, tip) => (unidades.length
        ? <BarrasH w={w} filas={f} colores={{ v: SERIE[0] }} max={100} ticks={[0, 25, 50, 75, 100]} fmt={(v) => v + ' %'} gutter={76} tip={tip} aria="Barras de completitud por unidad." />
        : <Vacio>No hay unidades.</Vacio>)}
    </Figura>
  )
}

export default function Graficas({ stats, colorDe }) {
  return (
    <div className="ma-graficas">
      <div className="ma-g-ancha"><PorTema filas={stats.porTema} /></div>
      <PorTipo tipos={stats.porTipo} />
      <PorUnidad unidades={stats.porUnidad} />
      <div className="ma-g-ancha"><PorFormato formatos={stats.porFormato} colorDe={colorDe} /></div>
    </div>
  )
}
