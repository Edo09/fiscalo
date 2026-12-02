// «Imprimir recibo» desde una pantalla (el resultado de emitir y las acciones del detalle de una factura aceptada). Baja `lib/imprimir` (el recibo y el diálogo de impresión) con `import()` al tocar:
// no son del arranque ni del chunk de ninguna pantalla (tests/imprimir-botones.test.ts lo vigila). Imprime con el ancho del rollo de este equipo (Más → Impresora de recibos) y dice con un aviso lo
// que la persona tiene que saber (lib/impresora: `avisoTrasImprimir`, `textoDeErrorAlImprimir`). NUNCA lanza: lo que falle sale como aviso de error, y lo que no es del API queda también en la consola.
import { ApiError } from '@/api/errores'
import { avisoTrasImprimir, textoDeErrorAlImprimir } from '~/lib/impresora'
import { mostrarToast } from '~/ui/Toast'

export async function imprimirFactura(facturaId: number): Promise<void> {
  try {
    const { imprimirRecibo } = await import('~/lib/imprimir')
    const aviso = avisoTrasImprimir(await imprimirRecibo(facturaId))
    if (aviso !== null) mostrarToast(aviso.texto, { tipo: aviso.tipo })
  } catch (e) {
    // Solo un ApiError trae un texto para el usuario; el de un error de JavaScript no se le enseña a nadie, pero queda en la consola.
    if (!(e instanceof ApiError)) console.error('[imprimir]', e)
    mostrarToast(textoDeErrorAlImprimir(e), { tipo: 'error' })
  }
}
