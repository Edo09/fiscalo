// El ancho del rollo de la impresora de recibos de ESTE equipo. Cada teléfono tiene su impresora (un negocio puede tener una de 80 mm en la caja y otra de 72 en el mostrador), así que el ancho
// vive en el almacén del navegador (lib/almacen) y no en el API ni en la empresa. Son los anchos que genera el API (ReciboPos::MEDIDAS): 80, 76 y 72. El de 58 mm, el más común entre las
// impresoras Bluetooth baratas, todavía no existe. Lo guardado que no sea uno de los tres cae al 80: un formato que el API no conoce lo trata como hoja carta.
import { ApiError } from '@/api/errores'
import { escribirTexto, leerTexto } from '~/lib/almacen'
import type { ResultadoImpresion } from '~/lib/imprimir' // solo el tipo: lib/imprimir (el recibo y el diálogo) se baja al tocar «Imprimir recibo» y no entra al arranque

/** Los anchos de rollo que genera el API, del más común al menos. */
export const ANCHOS = [80, 76, 72] as const
export type Ancho = (typeof ANCHOS)[number]

export const ANCHO_POR_DEFECTO: Ancho = 80

/** La clave del ancho en el almacén: de este equipo, no de un usuario ni de una empresa. */
export const CLAVE_ANCHO = 'fx:v1:impresora:ancho'

const esAncho = (n: number): n is Ancho => (ANCHOS as readonly number[]).includes(n)

/** El ancho guardado en este equipo, o 80 si no hay nada o lo que hay no es uno de los tres (`076` o `80.5` tampoco: solo se lee lo que `guardarAncho` escribe). */
export function leerAncho(): Ancho {
  const texto = leerTexto(CLAVE_ANCHO)
  if (texto === null) return ANCHO_POR_DEFECTO
  const n = Number(texto)
  return esAncho(n) && String(n) === texto ? n : ANCHO_POR_DEFECTO
}

/** Guarda el ancho del rollo de este equipo. */
export function guardarAncho(ancho: Ancho): void {
  escribirTexto(CLAVE_ANCHO, String(ancho))
}

/**
 * El valor del parámetro `formato` del recibo: `pos` a secas para 80 (como `parametroFormato` de la app completa: un API que todavía no tenga los anchos nuevos devuelve el recibo de siempre),
 * y `pos76` y `pos72` para los otros.
 */
export function formatoRecibo(ancho: Ancho): 'pos' | 'pos76' | 'pos72' {
  return ancho === 80 ? 'pos' : ancho === 76 ? 'pos76' : 'pos72'
}

/**
 * Lo que se le dice a la persona cuando «Imprimir recibo» termina: nada si salió el menú de impresión (ya lo ve), una información si el recibo se abrió en otra pestaña para imprimirlo desde ahí y un error
 * si el navegador no dejó ni eso (con el PDF compartido sí se puede imprimir: el menú de compartir de un teléfono trae la impresión).
 */
export function avisoTrasImprimir(r: ResultadoImpresion): { texto: string; tipo: 'info' | 'error' } | null {
  if (r === 'pestana') return { tipo: 'info', texto: 'Se abrió el recibo en otra pestaña: imprímelo desde ahí.' }
  if (r === 'bloqueado') return { tipo: 'error', texto: 'El navegador no dejó imprimir. Usa «Compartir factura (PDF)» e imprime desde ahí.' }
  return null
}

/**
 * El texto de un fallo al imprimir. El 422 es el del recibo sin un ancho que el API conozca, y su texto manda a «Configuración → Impresora de recibos», que en Express no existe: aquí se manda a «Más →
 * Impresora de recibos». Otro error del API dice su texto (siempre apto para la persona); cualquier otra cosa, uno genérico.
 */
export function textoDeErrorAlImprimir(e: unknown): string {
  if (e instanceof ApiError) return e.status === 422 ? 'No se pudo preparar el recibo. Revisa el ancho del rollo en Más → Impresora de recibos.' : e.message
  return 'No se pudo imprimir el recibo. Inténtalo de nuevo.'
}
