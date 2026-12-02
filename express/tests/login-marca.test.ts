// La marca del Login (Login.css): la franja y el panel son el marco navy de la marca (--frame) en los dos temas, y sus textos son los --on-frame y el
// --cta de tokens.css, cuyo contraste sobre el marco vigila tokens.test.ts. Esta prueba hace lo que a aquella no le toca: que Login.css no traiga colores
// propios (si los trajera, nadie vigilaría su contraste) y que el logo que dibuja el Login exista.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const ruta = (relativa: string): string => fileURLToPath(new URL(relativa, import.meta.url))
const css = readFileSync(ruta('../src/screens/Login.css'), 'utf8')
const tsx = readFileSync(ruta('../src/screens/Login.tsx'), 'utf8')

test('la franja de marca es el marco navy: usa --frame y no tiene colores hexadecimales propios', () => {
  const franja = /\.login__marca\s*\{[^}]*\}/.exec(css)
  assert.ok(franja, 'Login.css no tiene la regla .login__marca')
  assert.match(franja[0], /background:[^;]*var\(--frame\)/)
  assert.match(franja[0], /color:\s*var\(--on-frame\)/)
  // Un color propio de la pantalla quedaría fuera de tokens.test.ts, que mide el contraste de los tokens, no el de la hoja de una pantalla.
  const sinComentarios = css.replace(/\/\*[\s\S]*?\*\//g, '')
  assert.deepEqual(sinComentarios.match(/#[0-9a-fA-F]{3,8}\b/g) ?? [], [], 'Login.css trae colores #rrggbb propios: van como tokens')
})

test('el Login dibuja el logo de icons/mark.svg, que existe y es un SVG', () => {
  assert.match(tsx, /src="\/icons\/mark\.svg"/)
  const archivo = ruta('../public/icons/mark.svg')
  assert.ok(existsSync(archivo), 'falta express/public/icons/mark.svg')
  assert.match(readFileSync(archivo, 'utf8'), /^<svg[\s>]/)
})
