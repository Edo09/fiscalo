// Tokens de diseño de Express (express/src/styles/tokens.css). Cinco garantías: los colores, radios y sombras que Express toma de la app
// completa valen lo mismo que allá (el valor efectivo tras styles.css, bold.css y la capa de marca brand.css) en los dos temas; la paleta oscura, que
// tiene que estar dos veces (por el sistema y por el atributo), es idéntica en las dos; los tokens nuevos del móvil tienen los valores del contrato; las
// parejas de texto y fondo dan 4.5:1 en el claro y en el oscuro (también sobre el marco navy); y el anillo de foco del teclado (base.css, con --focus) da
// 3:1 sobre los fondos en los dos temas. Los CSS se leen desde la ubicación de esta prueba, no desde el directorio de trabajo.
//
// La marca vive en src/styles/brand.css de la app completa. Esa capa no está en todas las ramas, así que la tabla MARCA_* de abajo guarda sus valores
// efectivos y es la que Express tiene que igualar; cuando brand.css está en el árbol (tras unir esta rama con la de la app completa), otra prueba
// comprueba que la tabla sigue siendo la de la app. Para cambiar un color de la marca: se cambia en la app, en la tabla y en tokens.css.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'

const leer = (ruta: string): string => readFileSync(new URL(`../../${ruta}`, import.meta.url), 'utf8') // ruta desde fiscalo/

// --- Un lector de CSS: lo justo para estos archivos -------------------------------------------------------------------------------
// Bloques `preludio { declaraciones }`, anidados (un @media con su :root dentro). Los comentarios no cuentan, y las cadenas y los
// paréntesis no se parten (un `;` dentro de un `url()` no termina la declaración).

type Bloque = { preludio: string; declaraciones: Array<[string, string]>; hijos: Bloque[] }
type Mapa = Record<string, string>

const compactar = (texto: string): string => texto.replace(/\s+/g, ' ').trim()

/** Los bloques de primer nivel de `css`; cada uno trae sus declaraciones (propiedad, valor) y los bloques que contiene. */
function analizar(css: string): Bloque[] {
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
const mapa = (...bloques: Bloque[]): Mapa => Object.fromEntries(bloques.flatMap((bloque) => bloque.declaraciones))

/** Los bloques de este nivel cuyo selector (o @media) es exactamente `preludio`, en el orden del archivo. */
const bloquesDe = (nivel: Bloque[], preludio: string): Bloque[] => nivel.filter((bloque) => bloque.preludio === preludio)

/** El único bloque de la lista; si falta o se repite, la prueba falla diciendo cuál. */
function unico(bloques: Bloque[], nombre: string): Bloque {
  assert.equal(bloques.length, 1, `${nombre}: tiene que haber exactamente un bloque y hay ${bloques.length}`)
  return bloques[0]
}

// --- Contraste (WCAG 2.x) ---------------------------------------------------------------------------------------------------------

/** Luminancia relativa de un color `#rrggbb`. */
function luminancia(color: string): number {
  assert.match(String(color), /^#[0-9a-f]{6}$/i, `no es un color #rrggbb: ${color}`)
  const [rojo, verde, azul] = [1, 3, 5].map((i) => {
    const canal = parseInt(color.slice(i, i + 2), 16) / 255
    return canal <= 0.04045 ? canal / 12.92 : ((canal + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * rojo + 0.7152 * verde + 0.0722 * azul
}

/** Saturación y luminosidad HSL (de 0 a 1) de un color `#rrggbb`. */
function hsl(color: string): { saturacion: number; luminosidad: number } {
  assert.match(String(color), /^#[0-9a-f]{6}$/i, `no es un color #rrggbb: ${color}`)
  const [rojo, verde, azul] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255)
  const [mayor, menor] = [Math.max(rojo, verde, azul), Math.min(rojo, verde, azul)]
  const luminosidad = (mayor + menor) / 2
  return { saturacion: mayor === menor ? 0 : (mayor - menor) / (1 - Math.abs(2 * luminosidad - 1)), luminosidad }
}

/** Relación de contraste entre dos colores `#rrggbb`, de 1 a 21, vaya primero el que vaya. */
function ratio(a: string, b: string): number {
  const [mayor, menor] = [luminancia(a), luminancia(b)].sort((x, y) => y - x)
  return (mayor + 0.05) / (menor + 0.05)
}

/** El valor de `token` en `tema` con sus `var(--otro)` ya sustituidos, como los calcula el navegador (solo la forma simple, sin respaldo). */
function resolver(tema: Mapa, token: string, visitados: string[] = []): string {
  assert.ok(!visitados.includes(token), `referencia circular: ${[...visitados, token].join(' -> ')}`)
  assert.ok(token in tema, `${token} no esta definido`)
  return tema[token].replace(/var\((--[a-z0-9-]+)\)/g, (_, otro: string) => resolver(tema, otro, [...visitados, token]))
}

// --- Los mapas: la app completa y Express -----------------------------------------------------------------------------------------

const styles = analizar(leer('src/styles/styles.css'))
const bold = analizar(leer('src/styles/bold.css'))
const hayMarca = existsSync(new URL('../../src/styles/brand.css', import.meta.url))
const brand = hayMarca ? analizar(leer('src/styles/brand.css')) : []
const stylesClaro = bloquesDe(styles, ':root')
const stylesOscuro = bloquesDe(styles, '[data-theme="dark"]')
const boldClaro = bloquesDe(bold, ':root')
const boldOscuro = bloquesDe(bold, '[data-theme="dark"]')
const brandClaro = bloquesDe(brand, ':root')
const brandOscuro = bloquesDe(brand, '[data-theme="dark"]')

// styles.css carga antes que bold.css, y brand.css después de los dos; a igual especificidad, gana la última declaración. Con data-theme="dark" valen
// todos los bloques en el orden en que cargan: el :root de bold.css les gana a las sombras oscuras de styles.css, y por eso bold.css las repite en su propio
// [data-theme="dark"]; y el :root de brand.css (que usa var(--desk), var(--sheet)...) está antes que su [data-theme="dark"]. Lo efectivo es esto, no
// cada archivo por separado.
const appClaro = mapa(...stylesClaro, ...boldClaro, ...brandClaro)
const appOscuro = mapa(...stylesClaro, ...stylesOscuro, ...boldClaro, ...boldOscuro, ...brandClaro, ...brandOscuro)

const tokensCss = analizar(leer('express/src/styles/tokens.css'))
const bloqueMedia = unico(
  bloquesDe(tokensCss, '@media (prefers-color-scheme: dark)').flatMap((media) => bloquesDe(media.hijos, ':root:not([data-theme="light"])')),
  '@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) }',
)
const bloqueAtributo = unico(bloquesDe(tokensCss, ':root[data-theme="dark"]'), ':root[data-theme="dark"]')
// El bloque oscuro es más específico que :root y solo trae lo que cambia: lo efectivo en oscuro es el claro con el oscuro encima.
const claro = mapa(unico(bloquesDe(tokensCss, ':root'), ':root'))
const oscuro: Mapa = { ...claro, ...mapa(bloqueAtributo) }

// --- Pruebas ----------------------------------------------------------------------------------------------------------------------

// Lo que Express toma de la app completa con el mismo valor (el plan lo escribe con comodines: `--accent*`, `--r-xs..--r-full`).
const DE_LA_APP = [
  '--accent', '--accent-soft', '--accent-text', '--on-accent',
  '--bg', '--surface', '--surface-2', '--surface-hover', '--surface-active',
  '--border', '--border-strong',
  '--text', '--text-2', '--text-3',
  '--success', '--success-soft', '--warning', '--warning-soft', '--danger', '--danger-soft', '--info', '--info-soft', '--neutral-soft',
  '--r-xs', '--r-sm', '--r-md', '--r-lg', '--r-xl', '--r-full',
  // La marca (brand.css): el marco, el escritorio, las hojas, la hoja de atras, los renglones, la tecla turquesa y el punto dorado.
  '--frame', '--outline', '--desk', '--sheet', '--slate', '--rule', '--cta', '--cta-hover', '--point',
]

// El valor efectivo de DE_LA_APP en la app completa con su capa de marca (los valores que Express tiene que igualar), tal como los calcula el lector de
// arriba sobre styles.css, bold.css y brand.css. Con var(...) donde la app los escribe asi (--bg es var(--desk)).
// Lo que el oscuro de Express tiene a propósito distinto del de la app completa: un marco menos negro, el turquesa y el texto de acento más suaves y, en lugar del navy
// saturado de la app, un azul grisáceo apagado para el escritorio, las hojas, sus renglones, el texto y los fondos neutros (una app oscura normal: se pidió que no se viera
// de colores sólidos). La tabla de abajo lleva los valores de Express; la comprobación contra brand.css salta estos tokens en oscuro.
const DIFIERE_EN_OSCURO = [
  '--frame', '--slate', '--cta', '--cta-hover', '--accent-text',
  '--outline', '--desk', '--sheet', '--rule',
  '--accent-soft', '--surface-2', '--surface-hover', '--surface-active', '--border-strong',
  '--text', '--text-2', '--text-3', '--info-soft', '--neutral-soft',
]

const MARCA_CLARO: Mapa = {
    '--accent': '#09808b',
    '--accent-soft': '#e4f4f6',
    '--accent-text': '#07646d',
    '--on-accent': '#ffffff',
    '--bg': 'var(--desk)',
    '--surface': 'var(--sheet)',
    '--surface-2': '#f3f7f9',
    '--surface-hover': '#edf3f6',
    '--surface-active': '#e1ebef',
    '--border': 'var(--rule)',
    '--border-strong': '#b5c6ce',
    '--text': '#16244a',
    '--text-2': '#4b5878',
    '--text-3': '#66738f',
    '--success': '#1f8a5b',
    '--success-soft': '#e6f4ec',
    '--warning': '#c47f12',
    '--warning-soft': '#fbf1dd',
    '--danger': '#d14343',
    '--danger-soft': '#fce8e8',
    '--info': '#3a58a8',
    '--info-soft': '#e8edf8',
    '--neutral-soft': '#eef0f3',
    '--r-xs': '5px',
    '--r-sm': '6px',
    '--r-md': '8px',
    '--r-lg': '8px',
    '--r-xl': '10px',
    '--r-full': '999px',
    '--frame': '#16244a',
    '--outline': '#16244a',
    '--desk': '#e8eff2',
    '--sheet': '#ffffff',
    '--slate': '#a9c2ca',
    '--rule': '#d6e1e6',
    '--cta': '#19b3c0',
    '--cta-hover': '#35c6d1',
    '--point': '#c89b33',
  }
const MARCA_OSCURO: Mapa = {
    '--accent': '#3cc6d1',
    '--accent-soft': '#213d43',
    '--accent-text': '#7ccdd6',
    '--on-accent': '#0b1d2b',
    '--bg': 'var(--desk)',
    '--surface': 'var(--sheet)',
    '--surface-2': '#2b354c',
    '--surface-hover': '#313c56',
    '--surface-active': '#364360',
    '--border': 'var(--rule)',
    '--border-strong': '#3d4964',
    '--text': '#e8edf7',
    '--text-2': '#b3bacc',
    '--text-3': '#8e99b4',
    '--success': '#43c089',
    '--success-soft': '#26392f',
    '--warning': '#e4aa45',
    '--warning-soft': '#3c3424',
    '--danger': '#f17d7d',
    '--danger-soft': '#45292c',
    '--info': '#8aa3e6',
    '--info-soft': '#2a3863',
    '--neutral-soft': '#2e384f',
    '--r-xs': '5px',
    '--r-sm': '6px',
    '--r-md': '8px',
    '--r-lg': '8px',
    '--r-xl': '10px',
    '--r-full': '999px',
    '--frame': '#0e1838',
    '--outline': 'rgba(226, 232, 246, 0.26)',
    '--desk': '#1d2435',
    '--sheet': '#262f43',
    '--slate': '#0f131d',
    '--rule': '#2f3950',
    '--cta': '#28b3be',
    '--cta-hover': '#3fc1cb',
    '--point': '#c89b33',
  }

test('paridad con la marca de la app completa: mismo valor en el tema claro y en el oscuro', () => {
  for (const token of DE_LA_APP) {
    assert.notEqual(MARCA_CLARO[token], undefined, `${token} no esta en la tabla de la marca`)
    assert.equal(claro[token], MARCA_CLARO[token], `claro ${token}`)
    assert.equal(oscuro[token], MARCA_OSCURO[token], `oscuro ${token}`)
  }
})

test('la tabla de la marca sigue siendo la de la app completa (solo con src/styles/brand.css en el arbol)', (t) => {
  if (!hayMarca) return t.skip('esta rama no trae src/styles/brand.css: la comprobacion corre al unirla con la app completa')
  // El modo oscuro de la app existe y cambia los colores: si el lector no lo hubiera encontrado, appOscuro seria igual a appClaro y la
  // comparacion oscura de abajo no probaria nada.
  for (const token of ['--bg', '--text', '--accent', '--frame']) assert.notEqual(appOscuro[token], appClaro[token], `la app completa no cambia ${token} en oscuro`)
  for (const token of DE_LA_APP) {
    assert.notEqual(appClaro[token], undefined, `${token} ya no esta en la app completa: la lista de esta prueba quedo vieja`)
    assert.equal(MARCA_CLARO[token], appClaro[token], `la app completa cambio ${token} en claro: actualiza MARCA_CLARO y tokens.css`)
    if (!DIFIERE_EN_OSCURO.includes(token)) assert.equal(MARCA_OSCURO[token], appOscuro[token], `la app completa cambio ${token} en oscuro: actualiza MARCA_OSCURO y tokens.css`)
  }
})

test('el oscuro de Express: una app oscura normal (escritorio y hojas en un azul grisáceo, ni el navy sólido ni negro), el marco navy y su degradado de --frame-lift a --frame', () => {
  assert.equal(oscuro['--frame'], '#0e1838')
  assert.equal(oscuro['--frame-lift'], '#1a2a58')
  assert.equal(oscuro['--slate'], '#0f131d')
  // El marco sigue siendo lo más oscuro, la hoja de atrás sigue más oscura que el escritorio (si no, su sombra no se vería) y el degradado sube de verdad.
  assert.ok(luminancia(oscuro['--frame']) < luminancia(resolver(oscuro, '--desk')))
  assert.ok(luminancia(oscuro['--slate']) < luminancia(resolver(oscuro, '--desk')))
  for (const [nombre, tema] of [['claro', claro], ['oscuro', oscuro]] as const) {
    assert.ok(luminancia(tema['--frame-lift']) > luminancia(tema['--frame']), `${nombre}: --frame-lift tiene que ser más claro que --frame`)
  }
  // Sin colores sólidos ni negro: el escritorio y las hojas oscuros son poco saturados (el navy del logo, #16244a, llegaba al 53 %) y no tan oscuros como para pasar por negro, y la hoja es más clara
  // que el escritorio (la jerarquía se ve por el tono, no solo por el contorno).
  for (const token of ['--desk', '--sheet']) {
    const { saturacion, luminosidad } = hsl(oscuro[token])
    assert.ok(saturacion < 0.4, `${token} ${oscuro[token]} tiene ${Math.round(saturacion * 100)} % de saturación: es muy sólido`)
    assert.ok(luminosidad >= 0.12, `${token} ${oscuro[token]} tiene ${Math.round(luminosidad * 100)} % de luminosidad: es casi negro`)
  }
  assert.ok(luminancia(oscuro['--sheet']) > luminancia(oscuro['--desk']), 'la hoja oscura tiene que ser más clara que el escritorio')
})

test('la letra de la marca: Libre Franklin primero y la pila del sistema de respaldo; los titulos usan la misma', () => {
  assert.match(claro['--font-sans'], /^"Libre Franklin Variable", system-ui, .*, sans-serif$/)
  assert.equal(claro['--font-display'], 'var(--font-sans)')
  // Su archivo (el subconjunto latino, que cubre el español) esta en public/fonts/ y base.css lo declara; sin ese @font-face la pila caeria al sistema sin avisar.
  const archivo = 'libre-franklin-latin-wght-normal.woff2'
  assert.ok(existsSync(new URL(`../../express/public/fonts/${archivo}`, import.meta.url)), `falta express/public/fonts/${archivo}`)
  const base = leer('express/src/styles/base.css')
  assert.match(base, /@font-face\s*\{[^}]*font-family:\s*"Libre Franklin Variable"/)
  assert.ok(base.includes(`/fonts/${archivo}`), 'base.css no declara el archivo de la letra')
  assert.match(base, /font-display:\s*swap/)
})

test('no trae lo del escritorio: --sidebar-*, --navbar-h ni --density', () => {
  for (const [nombre, tema] of [['claro', claro], ['oscuro', oscuro]] as const) {
    assert.deepEqual(Object.keys(tema).filter((token) => /^--(sidebar-|navbar-h$|density$)/.test(token)), [], nombre)
  }
})

test('los dos bloques oscuros son identicos', () => {
  assert.deepEqual(mapa(bloqueMedia), mapa(bloqueAtributo))
  assert.ok(Object.keys(mapa(bloqueAtributo)).length > 0, 'el bloque oscuro no puede estar vacio')
})

test('cada token del bloque oscuro tiene su valor en el claro', () => {
  // Sin valor claro, var(--x) no valdria nada en el tema claro.
  assert.deepEqual(Object.keys(mapa(bloqueAtributo)).filter((token) => !(token in claro)), [])
})

test('tokens nuevos', () => {
  const nuevos: Array<[string, string]> = [
    ['--tap', '48px'], ['--tap-lg', '52px'], ['--bar-h', '56px'], ['--top-h', '48px'], ['--kb-inset', '0px'], ['--safe-b', 'env(safe-area-inset-bottom, 0px)'],
    ['--sp-1', '4px'], ['--sp-2', '8px'], ['--sp-3', '12px'], ['--sp-4', '16px'], ['--sp-5', '20px'], ['--sp-6', '24px'], ['--gutter', '16px'],
    ['--z-bar', '10'], ['--z-accion', '20'], ['--z-banner', '30'], ['--z-fondo', '40'], ['--z-sheet', '50'], ['--z-toast', '60'],
    ['--mov-rapido', '150ms'], ['--mov', '200ms'],
    ['--warning-text', '#8a5608'], ['--success-text', '#17694a'], ['--danger-text', '#a82a2a'],
    ['--focus', 'var(--accent)'], // sin repetirlo en los bloques oscuros: --accent ya cambia allí y --focus lo sigue
    // La marca en el móvil: el texto sobre la tecla turquesa y sobre el marco navy, y las medidas de la hoja y de la tecla.
    ['--frame-lift', '#213568'], ['--on-cta', '#16244a'], ['--on-frame', '#ffffff'], ['--on-frame-2', '#cdd6ee'], ['--on-frame-3', '#9fb0d6'],
    ['--hoja-borde', '1.5px solid var(--outline)'], ['--hoja-sombra', '3px 3px 0 var(--slate)'], ['--hoja-sombra-alta', '0 -3px 0 var(--slate)'],
    ['--tecla-filo', '0 2px 0 var(--outline)'],
    // La columna de la app en una pantalla ancha, y lo que queda a cada lado (para los elementos fijos).
    ['--app-w', '440px'], ['--lado', 'max(0px, calc((100% - var(--app-w)) / 2))'],
  ]
  for (const [token, valor] of nuevos) assert.equal(claro[token], valor, token)
})

test('contraste 4.5:1 en los dos temas', () => {
  const parejas = [
    ['--text', '--bg'], ['--text', '--surface'], ['--text-2', '--bg'], ['--text-2', '--surface'], ['--on-accent', '--accent'],
    ['--accent-text', '--accent-soft'], ['--warning-text', '--warning-soft'], ['--success-text', '--success-soft'], ['--danger-text', '--danger-soft'],
    ['--info', '--info-soft'], ['--text-2', '--neutral-soft'],
    // La marca: el texto de las teclas turquesa, y todo lo que se escribe sobre el marco navy (la cabecera y la barra de abajo).
    ['--on-cta', '--cta'], ['--on-frame', '--frame'], ['--on-frame-2', '--frame'], ['--on-frame-3', '--frame'], ['--cta', '--frame'], ['--point', '--frame'],
    // y sobre su tono más claro (el degradado va de uno a otro).
    ['--on-frame', '--frame-lift'], ['--on-frame-2', '--frame-lift'], ['--on-frame-3', '--frame-lift'], ['--cta', '--frame-lift'], ['--point', '--frame-lift'],
  ]
  for (const [texto, fondo] of parejas) {
    for (const [nombre, tema] of [['claro', claro], ['oscuro', oscuro]] as const) {
      const [color, base] = [resolver(tema, texto), resolver(tema, fondo)]
      const relacion = ratio(color, base)
      assert.ok(relacion >= 4.5, `${nombre}: ${texto} ${color} sobre ${fondo} ${base} da ${relacion.toFixed(2)}:1`)
    }
  }
})

// WCAG 1.4.11: el borde de un campo es lo que lo distingue del fondo y pide 3:1: el de Express es --text-3 (TextField.css), sobre la hoja y sobre el escritorio.
test('el borde de los campos y de los chips (--text-3) da 3:1 sobre la hoja y el escritorio en los dos temas', () => {
  for (const fondo of ['--sheet', '--desk']) {
    for (const [nombre, tema] of [['claro', claro], ['oscuro', oscuro]] as const) {
      const relacion = ratio(resolver(tema, '--text-3'), resolver(tema, fondo))
      assert.ok(relacion >= 3, `${nombre}: --text-3 sobre ${fondo} da ${relacion.toFixed(2)}:1`)
    }
  }
})

// WCAG 1.4.11 (contraste de lo que no es texto) pide 3:1 al indicador de foco. --ring, el halo translúcido de la app completa, mezclado con
// el fondo da 1.5:1 en el claro y de 2.1 a 2.2:1 en el oscuro, y la app completa nunca lo usa solo: va junto a un borde --accent (.input).
// El anillo de base.css usa --focus, el acento sólido, que es lo que la app completa pinta como foco de teclado (bold.css, .btn:focus-visible).
test('el anillo de foco: base.css usa --focus y --focus da 3:1 sobre los fondos en los dos temas', () => {
  const base = analizar(leer('express/src/styles/base.css'))
  assert.equal(mapa(unico(bloquesDe(base, ':focus'), 'base.css :focus')).outline, '3px solid var(--focus)')
  assert.equal(mapa(unico(bloquesDe(base, ':focus:not(:focus-visible)'), 'base.css :focus:not(:focus-visible)')).outline, 'none')
  // Los fondos donde puede caer un control con foco: la pantalla, las tarjetas y las franjas de estado.
  const fondos = [
    '--bg', '--surface', '--surface-2', '--surface-hover', '--surface-active', '--neutral-soft',
    '--accent-soft', '--success-soft', '--warning-soft', '--danger-soft',
  ]
  for (const [nombre, tema] of [['claro', claro], ['oscuro', oscuro]] as const) {
    // Un color sin transparencia: con rgba() `ratio` falla, porque sin conocer el fondo no hay contraste que medir.
    const anillo = resolver(tema, '--focus')
    for (const fondo of fondos) {
      const relacion = ratio(anillo, resolver(tema, fondo))
      assert.ok(relacion >= 3, `${nombre}: --focus ${anillo} sobre ${fondo} ${resolver(tema, fondo)} da ${relacion.toFixed(2)}:1`)
    }
  }
})

test('ratio da los valores conocidos de WCAG (la prueba de contraste vale lo que valga esta funcion)', () => {
  const dosDecimales = (n: number): number => Math.round(n * 100) / 100
  assert.equal(dosDecimales(ratio('#000000', '#ffffff')), 21)
  assert.equal(dosDecimales(ratio('#ffffff', '#000000')), 21) // da igual cual vaya primero
  assert.equal(dosDecimales(ratio('#336699', '#336699')), 1)
  assert.equal(dosDecimales(ratio('#767676', '#ffffff')), 4.54) // el gris mas claro que pasa AA sobre blanco
  assert.equal(dosDecimales(ratio('#777777', '#ffffff')), 4.48) // y el siguiente, que no
  assert.throws(() => ratio('rgba(0, 0, 0, 0.5)', '#ffffff'), /no es un color #rrggbb/)
})
