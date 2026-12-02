// lib/recibo.ts: el HTML del recibo de tirilla de Express. Es una COPIA de src/features/invoices/reciboHtml.ts (sin su modo vista previa): las reglas de aislamiento de Express
// (dev/graph-rules.mjs) prohíben importar ese archivo, y agregar la ruta es decisión del dueño. Para que las dos no se separen sin que nadie se entere, esta prueba arma el mismo
// recibo con las dos y exige el mismo HTML; si la app completa cambia el suyo, esta prueba falla y dice que hay que llevar el cambio a lib/recibo.ts. Los tests no van al bundle:
// importar aquí el de la app completa no rompe el aislamiento.
import assert from 'node:assert/strict'
import test from 'node:test'
import type { ReciboDatos } from '@/api/types'
import { reciboHtml as reciboHtmlDeLaApp } from '@/features/invoices/reciboHtml'
import { reciboHtml, SELECTOR_RECIBO } from '~/lib/recibo'

/** Un PNG de 1x1: lo único que importa es que sea un data URI de imagen embebida. */
const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

/** Un recibo completo (logo, receptor, motivo, pago y timbre) del ancho dado; `cambios` pisa lo que se quiera. */
function datos(ancho: 80 | 76 | 72, cambios: Partial<ReciboDatos> = {}): ReciboDatos {
  return {
    nombre: `Factura_E320000000018_POS${ancho}`,
    papel: { opcion: ancho, ancho_mm: ancho, margen_mm: 3 },
    fuente: 'Arial',
    logo: PIXEL,
    emisor: { razon_social: 'Empresa de Prueba SRL', rnc: '131000002', direccion: 'Calle 1, Santiago', contacto: 'Tel. 809-555-0100' },
    titulo: 'FACTURA DE CONSUMO ELECTRÓNICA',
    identificacion: [['e-NCF', 'E320000000018'], ['Fecha de emisión', '02-12-2026'], ['Condición de pago', 'Contado']],
    receptor: { pares: [['Razón social', 'Consumidor final'], ['RNC', '101010101']], contacto: '809-555-0101' },
    lineas: [
      { descripcion: 'Servicio de prueba', cantidad_precio: '2 x 500.00', itbis: '180.00', valor: '1,000.00' },
      { descripcion: 'Producto con una descripción larga que se parte en varios renglones\nsegunda línea', cantidad_precio: '1 x 250.00', itbis: '', valor: '250.00' },
    ],
    motivo: 'Modifica E310000000011',
    totales: [
      { etiqueta: 'Subtotal', valor: '1,250.00', total: false },
      { etiqueta: 'ITBIS', valor: '180.00', total: false },
      { etiqueta: 'Total RD$', valor: '1,430.00', total: true },
    ],
    pago: [{ etiqueta: 'Efectivo', valor: '1,500.00' }, { etiqueta: 'Devuelta', valor: '70.00' }],
    timbre: { qr: PIXEL, aviso_preview: 'Documento de prueba', codigo_seguridad: 'ABC123', fecha_firma: '02-12-2026 10:00:00' },
    leyenda_qr: 'Escanee el código para verificar este comprobante en la DGII',
    gracias: 'Gracias por su preferencia',
    ...cambios,
  }
}

/** El HTML sin los espacios entre etiquetas: lo que cuenta es el contenido y el estilo, no la sangría. */
const normal = (html: string): string => html.replace(/\s+/g, ' ').trim()

test('el selector que se mide para fijar el alto de la hoja es el de la app completa', () => {
  assert.equal(SELECTOR_RECIBO, '.recibo')
  assert.match(reciboHtml(datos(80)), /<main class="recibo">/)
})

test('lib/recibo.ts da el mismo HTML que reciboHtml de la app completa (si esta falla, lleva el cambio de la app a lib/recibo.ts)', () => {
  const casos: Array<[string, ReciboDatos]> = [
    ['80 completo', datos(80)],
    ['76 completo', datos(76)],
    ['72 completo', datos(72)],
    ['sin logo, receptor, timbre ni pago, con otra letra', datos(80, { logo: null, receptor: null, timbre: null, pago: null, motivo: '', fuente: 'Courier' })],
    ['con la letra Times y un pago vacío', datos(76, { fuente: 'Times', pago: [] })],
    ['un timbre sin aviso ni leyenda', datos(72, { timbre: { qr: null, aviso_preview: '', codigo_seguridad: 'Z9', fecha_firma: 'ayer' }, leyenda_qr: '' })],
  ]
  for (const [nombre, d] of casos) assert.equal(normal(reciboHtml(d)), normal(reciboHtmlDeLaApp(d)), nombre)
})

test('el papel y el margen del API fijan el ancho del recibo', () => {
  const html = reciboHtml(datos(76))
  assert.match(html, /body \{\s*width: 76mm;/)
  assert.match(html, /\.recibo \{ width: 76mm; padding: 3mm;/)
})

test('escapa lo que viene del API: un nombre con etiquetas, comillas y & no se vuelve HTML', () => {
  const html = reciboHtml(datos(80, { emisor: { razon_social: '<script>alert(1)</script> & "Cía" \'x\'', rnc: '1', direccion: '', contacto: '' }, titulo: '<b>FACTURA</b>' }))
  assert.doesNotMatch(html, /<script>/)
  assert.doesNotMatch(html, /<b>FACTURA<\/b>/)
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt; &amp; &quot;Cía&quot; &#39;x&#39;/)
  assert.match(html, /&lt;b&gt;FACTURA&lt;\/b&gt;/)
})

test('solo acepta imágenes embebidas png o jpeg: un logo o un QR con URL, con svg o con algo más no sale', () => {
  for (const malo of ['https://ejemplo.com/logo.png', 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=', 'javascript:alert(1)', 'data:image/png;base64,AAAA" onerror="alert(1)', '']) {
    const html = reciboHtml(datos(80, { logo: malo, timbre: { qr: malo, aviso_preview: '', codigo_seguridad: 'A', fecha_firma: 'x' } }))
    assert.doesNotMatch(html, /<img /, JSON.stringify(malo))
  }
  const bueno = reciboHtml(datos(80))
  assert.equal(bueno.match(/<img /g)?.length, 2) // el logo y el QR
})

test('sin receptor ni timbre no quedan sus rótulos ni un hueco de datos', () => {
  const html = reciboHtml(datos(80, { receptor: null, timbre: null, pago: null }))
  assert.doesNotMatch(html, /Código de Seguridad/)
  assert.doesNotMatch(html, /Fecha de Firma/)
  assert.doesNotMatch(html, /Consumidor final/)
  assert.match(html, /Gracias por su preferencia/)
})
