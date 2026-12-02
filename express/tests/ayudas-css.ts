// Ayudas de las pruebas que leen CSS: un lector de CSS (lo justo para los archivos de express/src) y consultas por selector. Salió de
// tokens.test.ts para que lo compartan las pruebas de la marca (estilo-claro.test.ts, login-marca.test.ts). Los CSS se leen desde la ubicación de este
// archivo, no desde el directorio de trabajo.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** El texto de un archivo, con su ruta desde fiscalo/ (la raíz del repositorio). */
export const leer = (ruta: string): string => readFileSync(new URL(`../../${ruta}`, import.meta.url), 'utf8')

// --- Un lector de CSS: lo justo para estos archivos -------------------------------------------------------------------------------
// Bloques `preludio { declaraciones }`, anidados (un @media con su :root dentro). Los comentarios no cuentan, y las cadenas y los
// paréntesis no se parten (un `;` dentro de un `url()` no termina la declaración).

export type Bloque = { preludio: string; declaraciones: Array<[string, string]>; hijos: Bloque[] }
export type Mapa = Record<string, string>

const compactar = (texto: string): string => texto.replace(/\s+/g, ' ').trim()

/** Los bloques de primer nivel de `css`; cada uno trae sus declaraciones (propiedad, valor) y los bloques que contiene. */
export function analizar(css: string): Bloque[] {
  const texto = css.replace(/\/\*[\s\S]*?\*\//g, ' ')
  const raiz: Bloque = { preludio: '', declaraciones: [], hijos: [] }
  const abiertos: Bloque[] = [raiz]
  let inicio = 0
  let parentesis = 0
  let comilla = ''
  const cerrarSentencia = (fin: number): void => {
    const sentencia = texto.slice(inicio, fin)
    const dosPuntos = sentencia.indexOf(':')
    if (dosPuntos > 0) abiertos[abiertos.length - 1].declaraciones.push([compactar(sentencia.slice(0, dosPuntos)), compactar(sentencia.slice(dosPuntos + 1))])
    inicio = fin + 1
  }
  for (let i = 0; i < texto.length; i++) {
    const letra = texto[i]
    if (comilla !== '') {
      if (letra === '\\') i++
      else if (letra === comilla) comilla = ''
    } else if (letra === '"' || letra === "'") {
      comilla = letra
    } else if (letra === '(') {
      parentesis++
    } else if (letra === ')') {
      parentesis--
    } else if (parentesis === 0 && letra === '{') {
      const bloque: Bloque = { preludio: compactar(texto.slice(inicio, i)), declaraciones: [], hijos: [] }
      abiertos[abiertos.length - 1].hijos.push(bloque)
      abiertos.push(bloque)
      inicio = i + 1
    } else if (parentesis === 0 && (letra === ';' || letra === '}')) {
      cerrarSentencia(i)
      if (letra === '}') {
        assert.ok(abiertos.length > 1, 'CSS con una } de mas')
        abiertos.pop()
      }
    }
  }
  assert.equal(abiertos.length, 1, 'CSS con una { sin cerrar')
  return raiz.hijos
}

/** Las declaraciones de esos bloques como un solo mapa propiedad -> valor; si una propiedad se repite gana la última, como en la cascada. */
export const mapa = (...bloques: Bloque[]): Mapa => Object.fromEntries(bloques.flatMap((bloque) => bloque.declaraciones))

/** Los bloques de este nivel cuyo selector (o @media) es exactamente `preludio`, en el orden del archivo. */
export const bloquesDe = (nivel: Bloque[], preludio: string): Bloque[] => nivel.filter((bloque) => bloque.preludio === preludio)

/** El único bloque de la lista; si falta o se repite, la prueba falla diciendo cuál. */
export function unico(bloques: Bloque[], nombre: string): Bloque {
  assert.equal(bloques.length, 1, `${nombre}: tiene que haber exactamente un bloque y hay ${bloques.length}`)
  return bloques[0]
}

// --- Consultas ---------------------------------------------------------------------------------------------------------------------

/** El CSS sin sus comentarios: para buscar texto sin que cuente lo que dice un comentario. */
export const sinComentarios = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '')

/**
 * Las declaraciones de los bloques cuyo selector (separado por comas) incluye exactamente `selector`, como un mapa propiedad -> valor (gana la última).
 * A nivel superior o, con `dentroDe`, dentro del `@media` con ese preludio. `.cabecera` no incluye `.cabecera::after` ni `.cabecera__atras`. Sin
 * ninguna regla, un mapa vacío.
 */
export function reglaDe(css: string, selector: string, dentroDe = ''): Mapa {
  const nivel = dentroDe === '' ? analizar(css) : bloquesDe(analizar(css), dentroDe).flatMap((bloque) => bloque.hijos)
  return mapa(...nivel.filter((bloque) => bloque.preludio.split(',').some((parte) => parte.trim() === selector)))
}

/** Cada declaración de `css`, recorriendo los bloques anidados (@media, @keyframes). */
export function declaraciones(css: string): Array<{ propiedad: string; valor: string }> {
  const recorrer = (bloques: Bloque[]): Array<{ propiedad: string; valor: string }> =>
    bloques.flatMap((bloque) => [...bloque.declaraciones.map(([propiedad, valor]) => ({ propiedad, valor })), ...recorrer(bloque.hijos)])
  return recorrer(analizar(css))
}

/** Cada archivo .css, .ts y .tsx de express/src, con su ruta desde fiscalo/ y su texto, en orden alfabético. */
export function fuentesDeExpress(): Array<{ ruta: string; texto: string }> {
  const carpeta = fileURLToPath(new URL('../src/', import.meta.url))
  const nombres = (readdirSync(carpeta, { recursive: true }) as string[]).filter((nombre) => /\.(css|tsx?)$/.test(nombre)).sort()
  return nombres.map((nombre) => ({ ruta: `express/src/${nombre.replace(/\\/g, '/')}`, texto: readFileSync(join(carpeta, nombre), 'utf8') }))
}

/** Cada .css de express/src, con su ruta desde fiscalo/ y su texto, en orden alfabético. */
export const cssDeExpress = (): Array<{ ruta: string; css: string }> =>
  fuentesDeExpress().filter(({ ruta }) => ruta.endsWith('.css')).map(({ ruta, texto }) => ({ ruta, css: texto }))
