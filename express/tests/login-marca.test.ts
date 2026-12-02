// La marca del Login (Login.css): el logo, el nombre y el sello «Express» van sobre el escritorio (sin franja de color, degradado ni dibujo de fondo) y el formulario es una hoja
// blanca con contorno. Esta prueba fija eso y que Login.css no traiga colores propios (si los trajera, nadie vigilaría su contraste: tokens.test.ts mide los tokens, no la hoja de una
// pantalla), y que el logo que dibuja el Login exista.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { reglaDe, sinComentarios } from './ayudas-css'

const ruta = (relativa: string): string => fileURLToPath(new URL(relativa, import.meta.url))
const css = readFileSync(ruta('../src/screens/Login.css'), 'utf8')
const tsx = readFileSync(ruta('../src/screens/Login.tsx'), 'utf8')
const ANCHO = '@media (min-width: 900px)'

test('la marca del login va sobre el escritorio: sin franja de color, degradado, dibujo de fondo ni colores propios', () => {
  assert.equal(reglaDe(css, '.login').background, 'var(--bg)')
  const marca = reglaDe(css, '.login__marca')
  assert.equal(marca.background, undefined, '.login__marca ya no es una franja de color')
  assert.equal(marca.color, 'var(--text)')
  const sinComentario = sinComentarios(css)
  assert.doesNotMatch(sinComentario, /gradient|marca-fondo|--frame|--on-frame|--pliegue|--tras-la-hoja/)
  // Un color propio de la pantalla quedaría fuera de tokens.test.ts, que mide el contraste de los tokens, no el de la hoja de una pantalla.
  assert.deepEqual(sinComentario.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g) ?? [], [], 'Login.css trae colores propios: van como tokens')
})

test('la hoja del formulario es una hoja blanca con contorno y sin esquina doblada; el sello Express lleva un solo color', () => {
  const hoja = reglaDe(css, '.login__hoja')
  assert.equal(hoja.background, 'var(--sheet)')
  assert.equal(hoja.border, 'var(--hoja-borde)')
  assert.equal(hoja['box-shadow'], 'var(--hoja-sombra-alta)')
  assert.deepEqual(reglaDe(css, '.login__hoja::after'), {}, 'la esquina doblada ya no existe')
  const sello = reglaDe(css, '.login__edicion')
  assert.equal(sello.border, '1.5px solid var(--text)')
  assert.equal(sello.color, 'var(--text)')
  assert.equal(reglaDe(css, '.login__punto').color, 'var(--accent)')
})

test('desde 900px el panel de marca y la tarjeta siguen sobre el escritorio', () => {
  assert.equal(reglaDe(css, '.login__titular', ANCHO).color, 'var(--text)')
  assert.equal(reglaDe(css, '.login__texto', ANCHO).color, 'var(--text-2)')
  assert.equal(reglaDe(css, '.login__ventajas li', ANCHO).color, 'var(--text-2)')
  assert.equal(reglaDe(css, '.login__ventajas .icono', ANCHO).color, 'var(--accent)')
  const tarjeta = reglaDe(css, '.login__hoja', ANCHO)
  assert.equal(tarjeta['box-shadow'], '6px 6px 0 var(--slate)')
  assert.equal(tarjeta['border-radius'], 'var(--r-xl)')
})

test('el Login dibuja el logo de icons/mark.svg, que existe y es un SVG', () => {
  assert.match(tsx, /src="\/icons\/mark\.svg"/)
  const archivo = ruta('../public/icons/mark.svg')
  assert.ok(existsSync(archivo), 'falta express/public/icons/mark.svg')
  assert.match(readFileSync(archivo, 'utf8'), /^<svg[\s>]/)
})
