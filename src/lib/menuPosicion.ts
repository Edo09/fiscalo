// Dónde se coloca un menú desplegable fijo anclado al borde izquierdo de su trigger (`Dropdown` de @/components/ui).
// Es un módulo puro y lo prueba `node scripts/test-menu-posicion.ts`.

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
