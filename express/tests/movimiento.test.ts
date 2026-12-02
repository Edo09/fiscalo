// El movimiento de Express (spec 2026-12-02-express-movimiento): lo que vigilan estas pruebas es la regla, no cada animación. Solo `transform` y `opacity` (el trazo de la
// marca de «aceptada» también mueve `stroke-dashoffset`), de 150 a 200 ms (hasta 320 ms en el resultado de emitir), nunca con `forwards` ni `both` (un último cuadro que se queda
// fija el `transform` y le gana al de `:active`), y con movimiento reducido ni duración ni retraso (con `backwards` un retraso dejaría el contenido invisible). Son pruebas de texto
// sobre los CSS de express/src: en Node no hay DOM ni animaciones que correr.
import assert from 'node:assert/strict'
import test from 'node:test'
import { analizar, bloquesDe, cssDeExpress, declaraciones, leer, mapa, reglaDe } from './ayudas-css'
import type { Bloque } from './ayudas-css'

const BASE = leer('express/src/styles/base.css')
const TOKENS = reglaDe(leer('express/src/styles/tokens.css'), ':root')

/** El tope de lo que dura una animación que termina: el sello del resultado de emitir. */
const TOPE_MS = 320

// --- Lectura de CSS ----------------------------------------------------------------------------------------------------------------

/** Parte `valor` en `separador` (una coma o un espacio) sin entrar en los paréntesis: `cubic-bezier(.2, .9, .3, 1.2)` es una sola pieza. */
function partir(valor: string, separador: ',' | ' '): string[] {
  const partes: string[] = []
  let nivel = 0
  let actual = ''
  for (const letra of valor) {
    if (letra === '(') nivel++
    else if (letra === ')') nivel--
    if (nivel === 0 && letra === separador) {
      if (actual.trim() !== '') partes.push(actual.trim())
      actual = ''
    } else actual += letra
  }
  if (actual.trim() !== '') partes.push(actual.trim())
  return partes
}

/** Un tiempo en milisegundos (`150ms`, `.2s`, `var(--mov)`), o null si la pieza no es un tiempo. */
function enMs(pieza: string): number | null {
  const sinVariables = pieza.replace(/var\((--[\w-]+)\)/g, (_, nombre: string) => TOKENS[nombre] ?? '')
  const tiempo = /^(-?\d*\.?\d+)(ms|s)$/.exec(sinVariables.trim())
  if (tiempo === null) return null
  return tiempo[2] === 's' ? parseFloat(tiempo[1]) * 1000 : parseFloat(tiempo[1])
}

/** Cada `@keyframes` de un CSS, con las propiedades que anima. */
function keyframesDe(css: string): Array<{ nombre: string; propiedades: string[] }> {
  const salida: Array<{ nombre: string; propiedades: string[] }> = []
  const recorrer = (bloques: Bloque[]): void => {
    for (const bloque of bloques) {
      const nombre = /^@keyframes\s+([\w-]+)$/.exec(bloque.preludio)
      if (nombre === null) recorrer(bloque.hijos)
      else salida.push({ nombre: nombre[1], propiedades: [...new Set(bloque.hijos.flatMap((cuadro) => cuadro.declaraciones.map(([propiedad]) => propiedad)))] })
    }
  }
  recorrer(analizar(css))
  return salida
}

/** Cada animación (una por coma de un `animation`) de todos los CSS, con el archivo y el texto de la pieza. */
function animaciones(): Array<{ ruta: string; pieza: string }> {
  return cssDeExpress().flatMap(({ ruta, css }) =>
    declaraciones(css)
      .filter((d) => d.propiedad === 'animation')
      .flatMap((d) => partir(d.valor, ',').map((pieza) => ({ ruta, pieza }))),
  )
}

// --- La regla ---------------------------------------------------------------------------------------------------------------------

test('movimiento: cada @keyframes anima solo transform y opacity (el trazo, además, stroke-dashoffset)', () => {
  const ofensas: string[] = []
  for (const { ruta, css } of cssDeExpress()) {
    for (const { nombre, propiedades } of keyframesDe(css)) {
      const permitidas = nombre === 'trazo' ? ['transform', 'opacity', 'stroke-dashoffset'] : ['transform', 'opacity']
      const demas = propiedades.filter((propiedad) => !permitidas.includes(propiedad))
      if (demas.length > 0) ofensas.push(`${ruta}: @keyframes ${nombre} anima ${demas.join(', ')}`)
    }
  }
  assert.deepEqual(ofensas, [])
})

test('movimiento: cada @keyframes se define una sola vez', () => {
  const nombres = cssDeExpress().flatMap(({ css }) => keyframesDe(css).map(({ nombre }) => nombre))
  assert.deepEqual(nombres.filter((nombre, i) => nombres.indexOf(nombre) !== i), [])
})

test('movimiento: las transiciones solo mueven transform, opacity y box-shadow', () => {
  const ofensas: string[] = []
  for (const { ruta, css } of cssDeExpress()) {
    for (const d of declaraciones(css).filter((d) => d.propiedad === 'transition')) {
      for (const pieza of partir(d.valor, ',')) {
        const propiedad = partir(pieza, ' ')[0]
        if (!['transform', 'opacity', 'box-shadow', 'none'].includes(propiedad)) ofensas.push(`${ruta}: transition ${pieza}`)
      }
    }
  }
  assert.deepEqual(ofensas, [])
})

test('movimiento: ninguna animación se queda con el último cuadro (ni both ni forwards)', () => {
  const ofensas: string[] = []
  for (const { ruta, pieza } of animaciones()) if (partir(pieza, ' ').some((palabra) => palabra === 'forwards' || palabra === 'both')) ofensas.push(`${ruta}: animation ${pieza}`)
  for (const { ruta, css } of cssDeExpress()) {
    for (const d of declaraciones(css).filter((d) => d.propiedad === 'animation-fill-mode')) {
      if (/\b(forwards|both)\b/.test(d.valor)) ofensas.push(`${ruta}: animation-fill-mode ${d.valor}`)
    }
  }
  assert.deepEqual(ofensas, [])
})

test('movimiento: ninguna animación que termina dura más de 320 ms (las infinitas, que son aros y latidos, no cuentan)', () => {
  const ofensas: string[] = []
  for (const { ruta, pieza } of animaciones()) {
    const palabras = partir(pieza, ' ')
    if (palabras.includes('infinite')) continue
    const duracion = palabras.map(enMs).find((ms) => ms !== null)
    if (duracion === undefined || duracion === null) ofensas.push(`${ruta}: animation ${pieza} no dice cuánto dura`)
    else if (duracion > TOPE_MS) ofensas.push(`${ruta}: animation ${pieza} dura ${duracion} ms`)
  }
  assert.deepEqual(ofensas, [])
})

test('movimiento: con movimiento reducido no hay ni duración ni retraso (un retraso con backwards dejaría el contenido invisible)', () => {
  const reducido = reglaDe(BASE, '*', '@media (prefers-reduced-motion: reduce)')
  for (const propiedad of ['animation-duration', 'transition-duration']) assert.match(reducido[propiedad] ?? '', /^0\.01ms !important$/, propiedad)
  for (const propiedad of ['animation-delay', 'transition-delay']) assert.match(reducido[propiedad] ?? '', /^0(ms|s)? !important$/, propiedad)
  assert.match(reducido['animation-iteration-count'] ?? '', /^1 !important$/)
})

test('movimiento: base.css trae las piezas comunes (aparece, entra, pop, sello, sacudida y trazo)', () => {
  const definidas = keyframesDe(BASE).map(({ nombre }) => nombre)
  for (const nombre of ['aparece', 'entra', 'pop', 'sello', 'sacudida', 'trazo']) assert.ok(definidas.includes(nombre), `falta @keyframes ${nombre} en base.css`)
})

// --- Pantallas, pasos y listas ---------------------------------------------------------------------------------------------------

test('movimiento: una pantalla nueva aparece con un fundido, y el fundido es solo opacity (un transform en .pantalla volvería su contenedor a la acción anclada, que es fija)', () => {
  assert.equal(reglaDe(BASE, '.pantalla').animation, 'aparece var(--mov) ease-out backwards')
  assert.equal(reglaDe(BASE, '.pantalla').transform, undefined)
  assert.deepEqual(keyframesDe(BASE).find(({ nombre }) => nombre === 'aparece')?.propiedades, ['opacity'])
})

test('movimiento: el cuerpo de un paso del asistente sube con entra', () => {
  assert.equal(reglaDe(BASE, '.paso__cuerpo').animation, 'entra var(--mov) ease-out backwards')
})

test('movimiento: las primeras cinco filas de cada lista entran una tras otra, con 30 ms de diferencia', () => {
  const filas = ':is(.tarjetas, .clientes__lista, .productos__lista, .pp-fichas, .pp-lineas) > li'
  const declarar = (selector: string) => mapa(...bloquesDe(analizar(BASE), selector))
  assert.equal(declarar(`${filas}:nth-child(-n + 5)`).animation, 'entra var(--mov-rapido) ease-out backwards')
  for (const [n, retraso] of [[2, '30ms'], [3, '60ms'], [4, '90ms'], [5, '120ms']] as const) assert.equal(declarar(`${filas}:nth-child(${n})`)['animation-delay'], retraso, `fila ${n}`)
})

// --- La barra de pestañas ---------------------------------------------------------------------------------------------------------

test('movimiento: la raya de la pestaña activa crece desde el centro y su icono da un saltito', () => {
  const barra = leer('express/src/shell/BarraInferior.css')
  const raya = reglaDe(barra, '.barra__tab::after')
  assert.equal(raya.transform, 'scaleX(0)')
  assert.equal(raya.transition, 'transform var(--mov-rapido) ease-out')
  assert.equal(reglaDe(barra, '.barra__tab--activa::after').transform, 'scaleX(1)')
  assert.equal(reglaDe(barra, '.barra__tab--activa .barra__icono').animation, 'pop var(--mov) ease-out')
})

// --- El resultado de una emisión ---------------------------------------------------------------------------------------------------

const RESULTADO_CSS = leer('express/src/screens/facturar/Resultado.css')
const RESULTADO_TSX = leer('express/src/screens/facturar/Resultado.tsx')

test('movimiento: el recuadro del resultado se estampa, y el de un rechazo o una duda se sacude después', () => {
  const sello = reglaDe(RESULTADO_CSS, '.rs__icono').animation ?? ''
  assert.match(sello, /^sello 320ms cubic-bezier\([^)]*\) backwards$/)
  for (const tono of ['danger', 'warning']) {
    const [estampa, sacude] = partir(reglaDe(RESULTADO_CSS, `.rs__icono--${tono}`).animation ?? '', ',')
    assert.match(estampa ?? '', /^sello 320ms cubic-bezier\([^)]*\) backwards$/, tono)
    // La sacudida empieza cuando termina el sello (320 ms de retraso) y no lleva `backwards`: con él tomaría su primer cuadro durante la espera y le ganaría al `transform` del sello.
    assert.equal(sacude, 'sacudida 300ms ease-in-out 320ms', tono)
  }
})

test('movimiento: la palomita de aceptada se dibuja después del sello y el círculo no se mueve', () => {
  const palomita = reglaDe(RESULTADO_CSS, '.rs__icono--ok path')
  assert.equal(palomita['--largo'], '9')
  assert.equal(palomita['stroke-dasharray'], '9')
  assert.equal(palomita.animation, 'trazo 280ms ease-out 200ms backwards')
  assert.deepEqual(reglaDe(RESULTADO_CSS, '.rs__icono--ok circle'), {})
})

test('movimiento: el texto del resultado llega después del sello y las acciones al final', () => {
  for (const selector of ['.rs__titulo', '.rs__dato', '.rs__linea', '.rs__motivos']) assert.equal(reglaDe(RESULTADO_CSS, selector).animation, 'entra var(--mov) ease-out 140ms backwards', selector)
  assert.equal(reglaDe(RESULTADO_CSS, '.rs__acciones').animation, 'entra var(--mov) ease-out 220ms backwards')
})

test('Resultado.tsx: el recuadro y el título se remontan con cada estado (así el sello y la entrada se repiten) y se vibra cuando el resultado cambia en esa pantalla', () => {
  assert.match(RESULTADO_TSX, /<div key=\{enviando \? 'espera' : vista\.tono\} className=/)
  assert.match(RESULTADO_TSX, /<h1 key=\{vista\.titulo\} className="rs__titulo">/)
  assert.match(RESULTADO_TSX, /import \{ patronDeTono, vibrar \} from '~\/lib\/haptica'/)
  assert.match(RESULTADO_TSX, /vibrar\(patron\)/)
})

// --- El aviso ------------------------------------------------------------------------------------------------------------------------

const TOAST_CSS = leer('express/src/ui/Toast.css')
const TOAST_TSX = leer('express/src/ui/Toast.tsx')

test('movimiento: el aviso que se va queda invisible por su propia regla (sin parpadeo antes de desmontarse) y no se puede tocar', () => {
  const sale = reglaDe(TOAST_CSS, '.toast--saliendo')
  assert.equal(sale.opacity, '0')
  assert.equal(sale['pointer-events'], 'none')
  assert.equal(sale.animation, 'toast-sale var(--mov-rapido) ease-in backwards')
  assert.ok(keyframesDe(TOAST_CSS).some(({ nombre }) => nombre === 'toast-sale'))
})

test('Toast.tsx: se dibuja con conSalida, el aviso que se va lleva aria-hidden, cada aviso nuevo se remonta y mostrarToast vibra', () => {
  assert.match(TOAST_TSX, /conSalida\(aviso, ultimo\)/)
  assert.match(TOAST_TSX, /aria-hidden=\{saliendo \|\| undefined\}/)
  assert.match(TOAST_TSX, /<Aviso key=\{item\.id\} item=\{item\} saliendo=\{saliendo\} \/>/)
  assert.match(TOAST_TSX, /vibrar\('error'\)/)
  assert.match(TOAST_TSX, /vibrar\('toque'\)/)
})

// --- Totales, líneas y errores -------------------------------------------------------------------------------------------------------

test('movimiento: el total del asistente y el contador de una ficha dan un saltito cada vez que cambian', () => {
  const css = leer('express/src/screens/facturar/PasoProductos.css')
  assert.equal(reglaDe(css, '.pp-total__monto').animation, 'pop var(--mov) ease-out')
  assert.equal(reglaDe(css, '.pp-ficha__cant').animation, 'pop var(--mov) ease-out')
  // La llave es lo que repite la animación: el elemento se remonta cuando cambia su valor.
  const tsx = leer('express/src/screens/facturar/PasoProductos.tsx')
  assert.match(tsx, /<span key=\{totales\.total\} className="pp-total__monto">/)
  assert.match(tsx, /<span key=\{cant\} className="pp-ficha__cant">/)
})

test('movimiento: un banner y el mensaje de error de un campo aparecen con entra, y el banner de error del login se sacude', () => {
  assert.equal(reglaDe(leer('express/src/ui/Banner.css'), '.banner').animation, 'entra var(--mov-rapido) ease-out backwards')
  assert.equal(reglaDe(leer('express/src/ui/TextField.css'), '.campo__mensaje--error').animation, 'entra var(--mov-rapido) ease-out backwards')
  assert.equal(reglaDe(leer('express/src/screens/Login.css'), '.login__formulario .banner--danger').animation, 'sacudida 300ms ease-in-out')
})
