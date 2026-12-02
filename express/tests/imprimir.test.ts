// lib/imprimir.ts: imprimir el recibo de tirilla de una factura por el menú de impresión del equipo. Lo que se prueba aquí es lo que no necesita un navegador: la regla @page, la dirección
// que pide el recibo con el ancho del rollo, lo que se acepta como recibo, el aparato que no se puede dejar imprimir desde un iframe (iPhone, donde imprime la página de atrás) y el orden
// de `imprimirRecibo` con sus dependencias de mentira. El iframe de verdad se comprueba en el navegador (README del plan).
import assert from 'node:assert/strict'
import test from 'node:test'
import type { ReciboDatos } from '@/api/types'
import { esIos, esRecibo, imprimirRecibo, reglaPagina, urlRecibo } from '~/lib/imprimir'
import type { DepsImprimir, ResultadoImpresion } from '~/lib/imprimir'

/** Un recibo mínimo pero entero: lo que `esRecibo` pide y `reciboHtml` lee. */
function recibo(ancho = 80): ReciboDatos {
  return {
    nombre: `Factura_E320000000018_POS${ancho}`,
    papel: { opcion: ancho as 80, ancho_mm: ancho, margen_mm: 3 },
    fuente: 'Arial',
    logo: null,
    emisor: { razon_social: 'Empresa de Prueba SRL', rnc: '131000002', direccion: 'Calle 1', contacto: 'Tel. 809-555-0100' },
    titulo: 'FACTURA DE CONSUMO ELECTRÓNICA',
    identificacion: [['e-NCF', 'E320000000018']],
    receptor: null,
    lineas: [{ descripcion: 'Servicio de prueba', cantidad_precio: '1 x 500.00', itbis: '90.00', valor: '500.00' }],
    motivo: '',
    totales: [{ etiqueta: 'Total RD$', valor: '590.00', total: true }],
    timbre: null,
    leyenda_qr: '',
    gracias: 'Gracias por su preferencia',
  }
}

/** Las dependencias de mentira: anotan lo que se les pide y contestan lo que se les diga. */
function deps(opciones: { ancho?: 80 | 76 | 72; datos?: unknown; falla?: Error; resultado?: ResultadoImpresion } = {}): {
  d: DepsImprimir
  pedidos: string[]
  impresos: Array<{ html: string; anchoMm: number; selector: string }>
} {
  const pedidos: string[] = []
  const impresos: Array<{ html: string; anchoMm: number; selector: string }> = []
  const d: DepsImprimir = {
    ancho: () => opciones.ancho ?? 80,
    traer: (url) => {
      pedidos.push(url)
      // `'datos' in opciones` y no `??`: un `null` pasado a propósito (el API contestó nada) tiene que llegar tal cual.
      return opciones.falla !== undefined ? Promise.reject(opciones.falla) : Promise.resolve('datos' in opciones ? opciones.datos : recibo(opciones.ancho ?? 80))
    },
    imprimir: (html, o) => {
      impresos.push({ html, ...o })
      return Promise.resolve(opciones.resultado ?? 'dialogo')
    },
  }
  return { d, pedidos, impresos }
}

test('reglaPagina: el alto sube al milímetro entero con 1 mm de holgura (para que no salga una segunda hoja casi vacía) y nunca baja del ancho (una hoja más ancha que alta sale apaisada)', () => {
  assert.equal(reglaPagina(80, 148.2), '@page { size: 80mm 150mm; margin: 0; }')
  assert.equal(reglaPagina(80, 149), '@page { size: 80mm 150mm; margin: 0; }')
  assert.equal(reglaPagina(72, 200.01), '@page { size: 72mm 202mm; margin: 0; }')
  assert.equal(reglaPagina(80, 10), '@page { size: 80mm 80mm; margin: 0; }')
})

test('urlRecibo: pide los datos del recibo con el formato del ancho (pos, pos76, pos72)', () => {
  assert.equal(urlRecibo(42, 80), '/api/facturas/42/pdf?format=datos&formato=pos')
  assert.equal(urlRecibo(42, 76), '/api/facturas/42/pdf?format=datos&formato=pos76')
  assert.equal(urlRecibo(7, 72), '/api/facturas/7/pdf?format=datos&formato=pos72')
})

test('esRecibo: acepta lo que arma el API y rechaza lo que no es un recibo (para no romperse a media impresión)', () => {
  assert.equal(esRecibo(recibo()), true)
  assert.equal(esRecibo({ ...recibo(), receptor: { pares: [['Razón social', 'X']], contacto: '' }, pago: null, logo: 'data:image/png;base64,AAAA' }), true)
  const malos: unknown[] = [
    null,
    undefined,
    'recibo',
    [],
    {},
    { ...recibo(), papel: null },
    { ...recibo(), papel: { opcion: 80, ancho_mm: '80', margen_mm: 3 } },
    { ...recibo(), papel: { opcion: 80, ancho_mm: 0, margen_mm: 3 } },
    { ...recibo(), papel: { opcion: 80, ancho_mm: Number.NaN, margen_mm: 3 } },
    { ...recibo(), papel: { opcion: 80, ancho_mm: 80, margen_mm: -1 } },
    { ...recibo(), emisor: null },
    { ...recibo(), lineas: 'x' },
    { ...recibo(), totales: null },
    { ...recibo(), identificacion: {} },
    { ...recibo(), titulo: 5 },
  ]
  for (const malo of malos) assert.equal(esRecibo(malo), false, JSON.stringify(malo))
})

test('esIos: el iPhone, el iPad (también el que se presenta como un Mac con pantalla táctil) y el iPod sí; Android y las computadoras no', () => {
  const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
  const IPAD_VIEJO = 'Mozilla/5.0 (iPad; CPU OS 12_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/12.1.2 Mobile/15E148 Safari/604.1'
  const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15'
  const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36'
  const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
  assert.equal(esIos({ userAgent: IPHONE }), true)
  assert.equal(esIos({ userAgent: IPAD_VIEJO }), true)
  assert.equal(esIos({ userAgent: 'Mozilla/5.0 (iPod touch; CPU iPhone OS 15_0 like Mac OS X)' }), true)
  assert.equal(esIos({ userAgent: MAC, platform: 'MacIntel', maxTouchPoints: 5 }), true) // iPadOS 13 o más
  assert.equal(esIos({ userAgent: MAC, platform: 'MacIntel', maxTouchPoints: 0 }), false) // un Mac de verdad
  assert.equal(esIos({ userAgent: MAC }), false)
  assert.equal(esIos({ userAgent: ANDROID, platform: 'Linux armv81', maxTouchPoints: 5 }), false)
  assert.equal(esIos({ userAgent: WINDOWS, platform: 'Win32', maxTouchPoints: 0 }), false)
})

test('imprimirRecibo: pide los datos con el ancho guardado, arma el recibo con ellos y lo manda al diálogo con el ancho del papel que dijo el API', async () => {
  for (const [ancho, formato] of [[80, 'pos'], [76, 'pos76'], [72, 'pos72']] as const) {
    const { d, pedidos, impresos } = deps({ ancho })
    const resultado = await imprimirRecibo(42, d)
    assert.equal(resultado, 'dialogo')
    assert.deepEqual(pedidos, [`/api/facturas/42/pdf?format=datos&formato=${formato}`])
    assert.equal(impresos.length, 1)
    assert.equal(impresos[0].anchoMm, ancho)
    assert.equal(impresos[0].selector, '.recibo')
    assert.match(impresos[0].html, new RegExp(`<title>Factura_E320000000018_POS${ancho}</title>`))
    assert.match(impresos[0].html, /Servicio de prueba/)
  }
})

test('imprimirRecibo: el ancho del papel sale de lo que contesta el API, no del que se pidió (el API puede redondear a otro)', async () => {
  const { d, impresos } = deps({ ancho: 80, datos: recibo(76) })
  await imprimirRecibo(1, d)
  assert.equal(impresos[0].anchoMm, 76)
})

test('imprimirRecibo: dice lo que pasó con el diálogo (salió, se abrió en otra pestaña o el navegador no dejó)', async () => {
  for (const resultado of ['dialogo', 'pestana', 'bloqueado'] as const) assert.equal(await imprimirRecibo(1, deps({ resultado }).d), resultado)
})

test('imprimirRecibo: un fallo al traer los datos sube tal cual y no se imprime nada', async () => {
  const error = new Error('Sin conexión')
  const { d, impresos } = deps({ falla: error })
  await assert.rejects(() => imprimirRecibo(1, d), error)
  assert.equal(impresos.length, 0)
})

test('imprimirRecibo: lo que contesta el API y no es un recibo se rechaza con un error claro, sin imprimir', async () => {
  for (const datos of [null, {}, 'oops', { papel: { ancho_mm: 80, margen_mm: 3 } }]) {
    const { d, impresos } = deps({ datos })
    await assert.rejects(() => imprimirRecibo(1, d), /recibo/i)
    assert.equal(impresos.length, 0)
  }
})
