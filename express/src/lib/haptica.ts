// La respuesta táctil de Express: una vibración corta en los momentos que importan (una factura emitida, un error, un «listo»). Solo donde existe `navigator.vibrate` (Chrome en
// Android; Safari en iPhone no la tiene) y nunca con movimiento reducido: quien lo pide no quiere que el teléfono se mueva por su cuenta. Es un detalle y no una vía de información:
// nada depende de que vibre, y cualquier fallo se traga (en algunos WebView `vibrate` lanza, y devuelve false mientras la página no haya recibido un toque).

export type Patron = 'toque' | 'ok' | 'error'

/** Los pulsos de cada patrón en milisegundos: uno solo es una vibración; varios, vibra, para, vibra... (el primero y los de lugar impar vibran). */
export const PATRONES: Readonly<Record<Patron, number | number[]>> = {
  toque: 10, // un tic: un «listo» o un botón que hizo algo
  ok: [14, 40, 14], // dos tics juntos: la factura quedó aceptada
  error: [40, 50, 40], // dos pulsos largos: algo salió mal y hay que mirarlo
}

/** Lo que `vibrar` mira del navegador. Separado para probarlo en Node, que no tiene `navigator.vibrate`; en la app es `globalThis`. */
export interface EntornoHaptico {
  navigator?: { vibrate?(patron: number | number[]): boolean }
  matchMedia?(consulta: string): { matches: boolean }
}

/** Vibra con `patron`. Devuelve si el teléfono aceptó la vibración: false sin soporte, con movimiento reducido o si el navegador la rechaza. Nunca lanza. */
export function vibrar(patron: Patron, entorno: EntornoHaptico = globalThis as unknown as EntornoHaptico): boolean {
  try {
    const navegador = entorno.navigator
    if (navegador?.vibrate === undefined) return false
    if (entorno.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true) return false
    // Como método de `navigator`, no suelto: un `vibrate` desprendido lanza «Illegal invocation».
    return navegador.vibrate(PATRONES[patron]) === true
  } catch {
    return false
  }
}

/** El patrón del resultado de una emisión según su tono (`vistaDeEnvio`, lib/envio): la aceptada vibra `ok`, lo rechazado o sin confirmar avisa con `error` y lo demás (en proceso, sin dato) no vibra. */
export function patronDeTono(tono: string): Patron | null {
  if (tono === 'ok') return 'ok'
  if (tono === 'danger' || tono === 'warning') return 'error'
  return null
}
