// La respuesta táctil (lib/haptica.ts): una vibración corta en los momentos que importan. En Node no hay `navigator.vibrate` ni DOM, así que la función recibe el «entorno» y estas
// pruebas le pasan uno de mentira; lo que importa es lo que NO debe pasar: vibrar donde no hay soporte, con movimiento reducido, o romper a quien la llama.
import assert from 'node:assert/strict'
import test from 'node:test'
import { PATRONES, patronDeTono, vibrar } from '~/lib/haptica'
import type { EntornoHaptico } from '~/lib/haptica'

/** Un entorno cuyo `vibrate` anota lo que se le pide, con o sin movimiento reducido. */
function entornoCon(opciones: { movimientoReducido?: boolean; vibrate?: (patron: number | number[]) => boolean } = {}): { entorno: EntornoHaptico; llamadas: Array<number | number[]> } {
  const llamadas: Array<number | number[]> = []
  const entorno: EntornoHaptico = {
    navigator: {
      vibrate:
        opciones.vibrate ??
        ((patron) => {
          llamadas.push(patron)
          return true
        }),
    },
    matchMedia: (consulta) => ({ matches: opciones.movimientoReducido === true && consulta === '(prefers-reduced-motion: reduce)' }),
  }
  return { entorno, llamadas }
}

test('vibrar: pide el patrón a navigator.vibrate y dice que lo hizo', () => {
  const { entorno, llamadas } = entornoCon()
  assert.equal(vibrar('ok', entorno), true)
  assert.deepEqual(llamadas, [PATRONES.ok])
  assert.equal(vibrar('toque', entorno), true)
  assert.deepEqual(llamadas, [PATRONES.ok, PATRONES.toque])
})

test('vibrar: sin navigator o sin vibrate (un iPhone, Node) devuelve false y no lanza', () => {
  assert.equal(vibrar('toque', {}), false)
  assert.equal(vibrar('toque', { navigator: {} }), false)
})

test('vibrar: con movimiento reducido no vibra', () => {
  const { entorno, llamadas } = entornoCon({ movimientoReducido: true })
  assert.equal(vibrar('error', entorno), false)
  assert.deepEqual(llamadas, [])
})

test('vibrar: sin matchMedia no puede saber si hay movimiento reducido y vibra', () => {
  const llamadas: Array<number | number[]> = []
  const entorno: EntornoHaptico = {
    navigator: {
      vibrate: (patron) => {
        llamadas.push(patron)
        return true
      },
    },
  }
  assert.equal(vibrar('toque', entorno), true)
  assert.deepEqual(llamadas, [PATRONES.toque])
})

test('vibrar: si vibrate lanza (algunos WebView) devuelve false y no rompe a quien llama', () => {
  const { entorno } = entornoCon({
    vibrate: () => {
      throw new Error('bloqueado')
    },
  })
  assert.equal(vibrar('toque', entorno), false)
})

test('vibrar: si vibrate dice que no (la página aún no recibió un toque) devuelve false', () => {
  const { entorno } = entornoCon({ vibrate: () => false })
  assert.equal(vibrar('error', entorno), false)
})

test('vibrar: llama a vibrate como método de navigator, no suelto (suelto lanza «Illegal invocation» en un navegador de verdad)', () => {
  const navegador = {
    estado: 'listo',
    vibrate(this: { estado?: string }): boolean {
      return this.estado === 'listo'
    },
  }
  assert.equal(vibrar('toque', { navigator: navegador }), true)
})

test('patronDeTono: aceptada vibra ok; rechazada y sin confirmar, error; en proceso y lo demás, nada', () => {
  assert.equal(patronDeTono('ok'), 'ok')
  assert.equal(patronDeTono('danger'), 'error')
  assert.equal(patronDeTono('warning'), 'error')
  assert.equal(patronDeTono('info'), null)
  assert.equal(patronDeTono('neutral'), null)
  assert.equal(patronDeTono('lo que sea'), null)
})

test('PATRONES: los tres existen y sus pulsos son positivos y cortos (a más de 100 ms ya es un zumbido, no un toque)', () => {
  assert.deepEqual(Object.keys(PATRONES).sort(), ['error', 'ok', 'toque'])
  for (const patron of Object.values(PATRONES)) {
    const pulsos = Array.isArray(patron) ? patron : [patron]
    assert.ok(pulsos.length > 0 && pulsos.every((ms) => ms > 0 && ms <= 100), JSON.stringify(patron))
  }
})
