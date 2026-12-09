// Dónde se coloca un menú desplegable fijo anclado al borde izquierdo de su trigger (`Dropdown` de @/components/ui) y el
// estilo con el que se pinta. Es un módulo puro (solo importa tipos) y lo prueba `node scripts/test-menu-posicion.ts`.
import type { CSSProperties } from 'react'

/**
 * El borde izquierdo del menú: donde empieza el trigger, salvo que así se saldría por la derecha de la ventana. Entonces
 * se corre a la izquierda lo justo para caber, y nunca más acá de `margen`. Sin esto, un trigger al borde derecho (la
 * sexta pestaña de una fila que se desplaza, en un teléfono) dejaba el menú casi entero fuera de la pantalla.
 */
export function izquierdaDelMenu(
  izquierdaDelTrigger: number,
  anchoDelMenu: number,
  anchoDeLaVentana: number,
  margen = 8,
): number {
  const tope = anchoDeLaVentana - anchoDelMenu - margen
  return izquierdaDelTrigger > tope ? Math.max(margen, tope) : izquierdaDelTrigger
}

/**
 * El estilo en línea del menú. Ya colocado, es el que se calculó. Mientras no tiene posición está oculto pero ya fijo,
 * arriba a la izquierda: así se mide con el ancho que va a tener. Como bloque normal del body ocuparía todo el ancho de
 * la ventana, `izquierdaDelMenu` lo creería enorme y lo pegaría al margen izquierdo, lejos de su trigger.
 */
export function estiloDelMenu(pos: CSSProperties | null, anchoMinimo: number): CSSProperties {
  return pos
    ? { ...pos, visibility: 'visible' }
    : { position: 'fixed', top: 0, left: 0, minWidth: anchoMinimo, visibility: 'hidden' }
}
