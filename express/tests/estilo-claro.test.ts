// La marca clara de Express (docs/superpowers/specs/2026-12-02-express-barras-claras-design.md): la landing de FiscalPoint es "hojas sobre un escritorio" sin
// campos de color sólido, y Express toma lo mismo. La cabecera, la barra inferior, la cabecera del selector y el aviso emergente son barras u hojas blancas con
// una raya fina; no hay degradados que se vean, sombras con desenfoque ni dibujos de fondo. Estas pruebas leen el CSS tal como está escrito (con el lector de
// ayudas-css.ts) y fijan cada pieza; las guardas del final (sin degradados, sin sombras suaves, sin marco navy) impiden que vuelvan.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import test from 'node:test'
import { COLOR_DE_BARRA } from '~/lib/tema'
import { analizar, bloquesDe, cssDeExpress, declaraciones, fuentesDeExpress, leer, mapa, reglaDe, sinComentarios } from './ayudas-css'

const cabecera = leer('express/src/ui/Cabecera.css')
const barra = leer('express/src/shell/BarraInferior.css')
const selector = leer('express/src/ui/FullScreenPicker.css')
const facturas = leer('express/src/screens/Facturas.css')
const base = leer('express/src/styles/base.css')
const toast = leer('express/src/ui/Toast.css')
const esqueleto = leer('express/src/ui/Skeleton.css')

const HOVER = '@media (hover: hover) and (pointer: fine)'
// Lo que era del marco navy y ya no va en una barra blanca: degradados, los tokens del marco, el blanco fijo y los velos blancos sobre el navy.
const DEL_MARCO_NAVY = /gradient|--frame|--on-frame|#fff|rgba\(255/i

// --- Barras ------------------------------------------------------------------------------------------------------------------------

test('la cabecera es una barra blanca con una raya fina, sin degradado ni esquinas navy', () => {
  const regla = reglaDe(cabecera, '.cabecera')
  assert.equal(regla.background, 'var(--sheet)')
  assert.equal(regla.color, 'var(--text)')
  assert.equal(regla['box-shadow'], '0 1px 0 var(--rule)') // la raya es una sombra sin desenfoque: no suma alto
  // La muesca de un teléfono sigue contando en su alto y en su relleno.
  assert.match(regla.padding, /env\(safe-area-inset-top, 0px\)/)
  assert.match(regla['min-height'], /env\(safe-area-inset-top, 0px\)/)
  assert.deepEqual(reglaDe(cabecera, '.cabecera::after'), {}, 'el cuarto de círculo navy que redondeaba el escritorio ya no existe')
  assert.equal(reglaDe(cabecera, '.cabecera__titulo').color, 'var(--text)')
  assert.equal(reglaDe(cabecera, '.cabecera__atras').color, 'var(--text)')
  assert.equal(reglaDe(cabecera, '.cabecera__atras:active').background, 'var(--surface-active)')
  assert.equal(reglaDe(cabecera, '.cabecera__atras:hover', HOVER).background, 'var(--surface-hover)')
  assert.deepEqual(reglaDe(cabecera, '.cabecera :focus'), {}, 'el anillo de foco blanco era para el navy')
  assert.doesNotMatch(sinComentarios(cabecera), DEL_MARCO_NAVY)
})

test('la barra inferior es blanca con una raya fina y la pestaña activa se distingue sin el color solo', () => {
  const regla = reglaDe(barra, '.barra')
  assert.equal(regla.background, 'var(--sheet)')
  assert.equal(regla['box-shadow'], '0 -1px 0 var(--rule)')
  assert.equal(regla.height, 'calc(var(--bar-h) + var(--safe-b))', 'el alto de la barra no cambia')
  assert.equal(reglaDe(barra, '.barra__tab').color, 'var(--text-2)')
  assert.equal(reglaDe(barra, '.barra__tab--activa').color, 'var(--text)')
  assert.equal(reglaDe(barra, '.barra__tab--activa')['font-weight'], '700')
  // El turquesa pleno no se lee como icono sobre blanco (2.4:1): el icono activo va en --accent y la raya de abajo sí es la turquesa. La raya existe en todas las pestañas (para que
  // crezca al activarse) y solo la activa la muestra: `scaleX(1)`; las demás, `scaleX(0)` (tests/movimiento.test.ts).
  assert.equal(reglaDe(barra, '.barra__tab--activa .barra__icono').color, 'var(--accent)')
  assert.equal(reglaDe(barra, '.barra__tab::after').background, 'var(--cta)')
  assert.equal(reglaDe(barra, '.barra__tab--activa::after').transform, 'scaleX(1)')
  // El borde que separa la insignia y el punto del icono es del color de la barra.
  assert.equal(reglaDe(barra, '.barra__insignia').border, '2px solid var(--sheet)')
  assert.equal(reglaDe(barra, '.barra__punto').border, '2px solid var(--sheet)')
  assert.equal(reglaDe(barra, '.barra__tab:focus')['outline-color'], undefined, 'el anillo de foco blanco era para el navy')
  assert.equal(reglaDe(barra, '.barra__tab:focus')['outline-offset'], '-3px')
  assert.equal(reglaDe(barra, '.barra__tab:active').background, 'var(--surface-active)')
  assert.equal(reglaDe(barra, '.barra__tab:hover', HOVER).background, 'var(--surface-hover)')
  assert.doesNotMatch(sinComentarios(barra), DEL_MARCO_NAVY)
})

test('la cabecera del selector a pantalla completa es blanca', () => {
  const regla = reglaDe(selector, '.selector__cabecera')
  assert.equal(regla.background, 'var(--sheet)')
  assert.equal(regla['box-shadow'], '0 1px 0 var(--rule)')
})

test('lo que se escribe en la cabecera se lee sobre blanco: «Verificar», el sello de ambiente y el «1 / 3»', () => {
  assert.equal(reglaDe(facturas, '.facturas__verificar.boton').color, 'var(--accent-text)')
  const ambiente = reglaDe(facturas, '.facturas__ambiente--warn')
  assert.deepEqual([ambiente['border-color'], ambiente.color], ['var(--warning-text)', 'var(--warning-text)'])
  assert.equal(reglaDe(base, '.paso__numero').color, 'var(--text-2)')
})

// --- Aviso emergente y esqueletos -------------------------------------------------------------------------------------------------

test('el aviso emergente es una hoja blanca, no un campo navy; sus iconos y «Deshacer» usan colores de estado del tema', () => {
  const regla = reglaDe(toast, '.toast')
  assert.equal(regla.background, 'var(--sheet)')
  assert.equal(regla.color, 'var(--text)')
  assert.equal(regla['box-shadow'], 'var(--hoja-sombra)')
  assert.equal(reglaDe(toast, '.toast--info .icono').color, 'var(--accent)')
  assert.equal(reglaDe(toast, '.toast--ok .icono').color, 'var(--success)')
  assert.equal(reglaDe(toast, '.toast--error .icono').color, 'var(--danger)')
  assert.equal(reglaDe(toast, '.toast .boton--texto').color, 'var(--accent-text)')
  // Un color propio quedaría fuera de tokens.test.ts, que mide el contraste de los tokens sobre la hoja.
  assert.doesNotMatch(sinComentarios(toast), /#[0-9a-f]{3,8}\b|--frame|--on-frame/i)
})

test('el esqueleto de carga pulsa en opacidad, sin degradado ni capa de brillo', () => {
  assert.doesNotMatch(sinComentarios(esqueleto), /gradient|::after/)
  assert.match(reglaDe(esqueleto, '.esqueleto__fila').animation, /^esqueleto-pulso /)
  const pulso = bloquesDe(analizar(esqueleto), '@keyframes esqueleto-pulso')
  assert.equal(pulso.length, 1, 'falta @keyframes esqueleto-pulso')
  // Con movimiento reducido, base.css deja una sola vuelta: tiene que terminar a opacidad plena.
  assert.deepEqual(pulso[0].hijos.map((paso) => [paso.preludio, mapa(paso).opacity]), [['from', '0.5'], ['to', '1']])
})

// --- La página y la pantalla ancha ------------------------------------------------------------------------------------------------

test('la página es el escritorio liso y, en pantalla ancha, la columna es una hoja con contorno y hoja de atrás', () => {
  assert.equal(reglaDe(base, 'body').background, 'var(--desk)')
  const ancha = '@media (min-width: 600px)'
  assert.equal(reglaDe(base, '.app', ancha)['box-shadow'], '0 0 0 1.5px var(--outline), 6px 6px 0 1.5px var(--slate)')
  assert.deepEqual(reglaDe(base, 'body', ancha), {}, 'el fondo de pantalla ancha con degradado y logo ya no existe')
  assert.doesNotMatch(sinComentarios(base), /gradient|marca-fondo/)
})

// --- La app instalada ---------------------------------------------------------------------------------------------------------------

test('el color de la barra del navegador es el de la hoja: index.html y el manifiesto traen el claro y lib/tema.ts, los dos', () => {
  const tokens = leer('express/src/styles/tokens.css')
  const claro = reglaDe(tokens, ':root')['--sheet']
  const oscuro = reglaDe(tokens, ':root[data-theme="dark"]')['--sheet']
  // Un solo theme-color y sin `media`: el claro, que es el tema por omisión. El oscuro lo pone la app al arrancar y al cambiar de tema.
  const etiquetas = leer('express/index.html').match(/<meta name="theme-color"[^>]*>/g) ?? []
  assert.equal(etiquetas.length, 1)
  assert.match(etiquetas[0], new RegExp(`content="${claro}"`))
  assert.doesNotMatch(etiquetas[0], /media=/)
  assert.deepEqual(COLOR_DE_BARRA, { claro, oscuro })
  assert.equal(JSON.parse(leer('express/public/manifest.webmanifest')).theme_color, claro)
})

// --- Guardas: lo que no puede volver ------------------------------------------------------------------------------------------------

/** Parte `texto` en las comas que no están dentro de un paréntesis. */
function partirEnComas(texto: string): string[] {
  const partes: string[] = []
  let profundidad = 0
  let inicio = 0
  for (let i = 0; i < texto.length; i++) {
    if (texto[i] === '(') profundidad++
    else if (texto[i] === ')') profundidad--
    else if (texto[i] === ',' && profundidad === 0) {
      partes.push(texto.slice(inicio, i).trim())
      inicio = i + 1
    }
  }
  return [...partes, texto.slice(inicio).trim()]
}

/** El desenfoque de una sombra `x y [desenfoque [extensión]] color`: el tercer largo, y 0 si no lo trae. `inset`, los colores y los `var()` no son largos. */
function desenfoque(sombra: string): number {
  const fichas = sombra.match(/(?:[^\s(]|\([^)]*\))+/g) ?? []
  const largos = fichas.filter((ficha) => /^-?(\d+\.?\d*|\.\d+)(px|rem|em)?$/.test(ficha))
  return largos.length >= 3 ? Math.abs(parseFloat(largos[2])) : 0
}

/** Lo que una declaración tiene de sombra o filtro con desenfoque: las sombras con desenfoque de `box-shadow`, `text-shadow`, `drop-shadow()` y los tokens de sombra, y todo `blur()` y `backdrop-filter`. */
function desenfoques(propiedad: string, valor: string): string[] {
  const nombre = propiedad.replace(/^-webkit-/, '')
  if (nombre === 'backdrop-filter' || /blur\(/.test(valor)) return [`${propiedad}: ${valor}`]
  let sombras: string[] = []
  if (nombre === 'box-shadow' || nombre === 'text-shadow' || /^--(hoja-sombra|tecla)/.test(nombre)) sombras = partirEnComas(valor)
  else if (nombre === 'filter') sombras = [...valor.matchAll(/drop-shadow\(((?:[^()]|\([^()]*\))*)\)/g)].map((m) => m[1])
  return sombras.filter((sombra) => desenfoque(sombra) > 0).map((sombra) => `${propiedad}: ${sombra}`)
}

test('el detector de sombras suaves ve el desenfoque y deja pasar las sombras duras', () => {
  assert.deepEqual(desenfoques('box-shadow', '0 0 0 1px var(--rule), 0 0 48px #0004'), ['box-shadow: 0 0 48px #0004'])
  assert.deepEqual(desenfoques('filter', 'drop-shadow(3px 3px 4px var(--slate))'), ['filter: 3px 3px 4px var(--slate)'])
  assert.deepEqual(desenfoques('filter', 'blur(4px)'), ['filter: blur(4px)'])
  assert.equal(desenfoques('backdrop-filter', 'blur(8px)').length, 1)
  assert.deepEqual(desenfoques('--hoja-sombra', '3px 3px 6px var(--slate)'), ['--hoja-sombra: 3px 3px 6px var(--slate)'])
  assert.deepEqual(desenfoques('box-shadow', '0 0 0 1.5px var(--outline), 6px 6px 0 1.5px var(--slate)'), [])
  assert.deepEqual(desenfoques('box-shadow', 'inset 0 -1.5px 0 var(--info)'), [])
  assert.deepEqual(desenfoques('-webkit-box-shadow', '0 0 0 1000px var(--sheet) inset'), [])
  assert.deepEqual(desenfoques('filter', 'drop-shadow(3px 3px 0 var(--slate))'), [])
  assert.deepEqual(desenfoques('filter', 'brightness(0.95)'), [])
})

test('ningún .css de Express trae degradados visibles: solo desvanecidos de máscara', () => {
  const ofensas = cssDeExpress().flatMap(({ ruta, css }) =>
    declaraciones(css)
      .filter(({ propiedad, valor }) => /gradient\(/.test(valor) && !/^(-webkit-)?mask(-image)?$/.test(propiedad))
      .map(({ propiedad, valor }) => `${ruta}: ${propiedad}: ${valor}`),
  )
  assert.deepEqual(ofensas, [])
})

test('ninguna sombra de Express se desenfoca (box-shadow, text-shadow, drop-shadow, blur, backdrop-filter)', () => {
  const ofensas = cssDeExpress().flatMap(({ ruta, css }) => declaraciones(css).flatMap(({ propiedad, valor }) => desenfoques(propiedad, valor).map((ofensa) => `${ruta}: ${ofensa}`)))
  assert.deepEqual(ofensas, [])
})

test('el marco navy ya no existe: ni los tokens --frame y --on-frame ni marca-fondo.svg', () => {
  const ofensas = fuentesDeExpress().filter(({ texto }) => /--(frame|on-frame)|marca-fondo/.test(sinComentarios(texto))).map(({ ruta }) => ruta)
  assert.deepEqual(ofensas, [])
  assert.equal(existsSync(new URL('../public/icons/marca-fondo.svg', import.meta.url)), false, 'marca-fondo.svg sobra: nada lo usa')
})
