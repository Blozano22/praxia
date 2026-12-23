import { useRef } from 'react'
import './asignacion-diseno.css'
import './buscar-curso.css'

const norm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
// Todas las palabras escritas, en cualquier orden y sin importar tildes ni mayúsculas, en el nombre del curso o en su programa.
export function coincideCurso(f, q) {
  const donde = norm((f.curso || f.proyecto_id || '') + ' ' + (f.programa || ''))
  return norm(q).split(/\s+/).every((p) => donde.includes(p))
}

// Buscador de cursos (Dashboard, «Cursos asignados a mí» y «Asignación a diseño»): misma caja que «Filtrar por diseñador». n: cuántos coinciden.
export default function BuscarCurso({ valor, onCambiar, n }) {
  const entrada = useRef(null)
  const hay = valor.trim() !== ''
  return (
    <div className={'asd-fdis asd-fcur' + (hay ? ' on' : '')} role="search">
      <svg className="asd-fdis-lupa" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
      <input ref={entrada} type="text" aria-label="Buscar curso por nombre" placeholder="Buscar curso por nombre" autoComplete="off" value={valor}
        onChange={(e) => onCambiar(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape' && valor) { e.preventDefault(); onCambiar('') } }} />
      <span className={hay ? 'asd-fdis-n' : 'asd-sr'} role="status">{hay && <>{n}<span className="asd-sr">{n === 1 ? ' curso encontrado' : ' cursos encontrados'}</span></>}</span>
      {valor && (
        <button type="button" className="asd-x" aria-label="Borrar la búsqueda" onClick={() => { onCambiar(''); entrada.current?.focus() }}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
      )}
    </div>
  )
}
