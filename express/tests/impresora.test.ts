// lib/impresora.ts: el ancho del rollo de la impresora de recibos de ESTE equipo. Cada teléfono tiene la suya, así que vive en el almacén del navegador (lib/almacen) y no en el API. 80 por
// omisión; lo guardado que no sea 80, 76 o 72 (editado a mano, de otra versión, un 58 que el API no genera) cae a 80. El localStorage es el de memoria que define _loader.mjs.
import assert from 'node:assert/strict'
import test from 'node:test'
import { ApiError } from '@/api/errores'
import { ANCHO_POR_DEFECTO, ANCHOS, avisoTrasImprimir, CLAVE_ANCHO, formatoRecibo, guardarAncho, leerAncho, textoDeErrorAlImprimir } from '~/lib/impresora'

/** Lo que hay guardado como ancho: `null` es que no hay nada. */
function guardado(valor: string | null): void {
  if (valor === null) localStorage.removeItem(CLAVE_ANCHO)
  else localStorage.setItem(CLAVE_ANCHO, valor)
}

test('los anchos son los que genera el API (80, 76 y 72), 80 por omisión, y la clave es de este equipo', () => {
  assert.deepEqual([...ANCHOS], [80, 76, 72])
  assert.equal(ANCHO_POR_DEFECTO, 80)
  assert.equal(CLAVE_ANCHO, 'fx:v1:impresora:ancho')
})

test('leerAncho: sin nada guardado es 80', () => {
  guardado(null)
  assert.equal(leerAncho(), 80)
})

test('guardarAncho y leerAncho: lo guardado vuelve, y queda como texto', () => {
  for (const ancho of ANCHOS) {
    guardarAncho(ancho)
    assert.equal(leerAncho(), ancho)
  }
  assert.equal(localStorage.getItem(CLAVE_ANCHO), '72') // lo último que se guardó
})

test('leerAncho: lo que no es uno de los tres (58, decimales, ceros, espacios, texto, JSON) cae a 80', () => {
  for (const valor of ['58', '80.5', '', 'ancho', '076', ' 76', 'null', '{"a":1}', '-80', '800']) {
    guardado(valor)
    assert.equal(leerAncho(), 80, JSON.stringify(valor))
  }
})

test('formatoRecibo: 80 es pos (sin número, como parametroFormato de la app completa), 76 es pos76 y 72 es pos72', () => {
  assert.deepEqual(ANCHOS.map(formatoRecibo), ['pos', 'pos76', 'pos72'])
})

test('avisoTrasImprimir: si salió el menú de impresión no se dice nada; en otra pestaña es una información; bloqueado es un error que manda a compartir el PDF', () => {
  assert.equal(avisoTrasImprimir('dialogo'), null)
  assert.deepEqual(avisoTrasImprimir('pestana'), { tipo: 'info', texto: 'Se abrió el recibo en otra pestaña: imprímelo desde ahí.' })
  assert.deepEqual(avisoTrasImprimir('bloqueado'), { tipo: 'error', texto: 'El navegador no dejó imprimir. Usa «Compartir factura (PDF)» e imprime desde ahí.' })
})

test('textoDeErrorAlImprimir: el 422 del recibo manda a «Más → Impresora de recibos» (el del API habla de Configuración, que en Express no existe); otro error del API dice su texto; lo demás, uno genérico', () => {
  const del422 = new ApiError('No se pudo preparar el recibo. Revisa el ancho de papel en Configuración → Impresora de recibos o imprime en hoja carta.', 422)
  assert.equal(textoDeErrorAlImprimir(del422), 'No se pudo preparar el recibo. Revisa el ancho del rollo en Más → Impresora de recibos.')
  assert.equal(textoDeErrorAlImprimir(new ApiError('Sin conexión.', 0)), 'Sin conexión.')
  assert.equal(textoDeErrorAlImprimir(new ApiError('La factura no existe.', 404)), 'La factura no existe.')
  assert.equal(textoDeErrorAlImprimir(new Error('El API no mandó un recibo que se pueda imprimir.')), 'No se pudo imprimir el recibo. Inténtalo de nuevo.')
  assert.equal(textoDeErrorAlImprimir('texto'), 'No se pudo imprimir el recibo. Inténtalo de nuevo.')
})
