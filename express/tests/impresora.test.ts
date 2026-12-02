// lib/impresora.ts: el ancho del rollo de la impresora de recibos de ESTE equipo. Cada teléfono tiene la suya, así que vive en el almacén del navegador (lib/almacen) y no en el API. 80 por
// omisión; lo guardado que no sea 80, 76 o 72 (editado a mano, de otra versión, un 58 que el API no genera) cae a 80. El localStorage es el de memoria que define _loader.mjs.
import assert from 'node:assert/strict'
import test from 'node:test'
import { ANCHO_POR_DEFECTO, ANCHOS, CLAVE_ANCHO, formatoRecibo, guardarAncho, leerAncho } from '~/lib/impresora'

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
