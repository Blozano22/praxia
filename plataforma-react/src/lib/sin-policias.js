// Las imágenes con IA no llevan policías (decisión DIEPO, 28-12-2026: los detalles del uniforme no salen fieles). El servicio de plantillas los cambia por civiles;
// aquí se avisa a quien escribe la descripción. «Sin policías» no cuenta como pedirlos.
const POLICIAL = 'polic[ií]as?|policial(?:es)?|police|uniformad[oa]s?|patrullas?|patruller[oa]s?|patrullajes?|agentes?\\s+de\\s+(?:polic[ií]a|tr[aá]nsito|la\\s+ley)'
const NEGADO = new RegExp('(?<!\\p{L})(?:sin|ni|no\\s+(?:debe\\s+haber|incluir|mostrar|poner))\\s+(?:(?:ning[uú]n|ninguna|la|los|las)\\s+)?(?:' + POLICIAL + ')(?:\\s*(?:,|y|ni|o)\\s*(?:' + POLICIAL + '))*(?!\\p{L})', 'giu')
const PIDE = new RegExp('(?<!\\p{L})(?:' + POLICIAL + ')(?!\\p{L})', 'iu')
export const pidePolicias = (texto) => PIDE.test(String(texto || '').replace(NEGADO, ' '))
export const AVISO_POLICIAS = 'No se generan imágenes con policías. Quite de la descripción lo que los menciona, o use «Elegir del banco», que tiene fotos reales.'
