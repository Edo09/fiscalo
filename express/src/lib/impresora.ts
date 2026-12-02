// El ancho del rollo de la impresora de recibos de ESTE equipo. Cada teléfono tiene su impresora (un negocio puede tener una de 80 mm en la caja y otra de 72 en el mostrador), así que el ancho
// vive en el almacén del navegador (lib/almacen) y no en el API ni en la empresa. Son los anchos que genera el API (ReciboPos::MEDIDAS): 80, 76 y 72. El de 58 mm, el más común entre las
// impresoras Bluetooth baratas, todavía no existe. Lo guardado que no sea uno de los tres cae al 80: un formato que el API no conoce lo trata como hoja carta.
import { escribirTexto, leerTexto } from '~/lib/almacen'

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
