// El tema de Express. Claro por omisión: la app no sigue al tema del sistema salvo que se elija «Auto». Oscuro y Auto son elecciones guardadas bajo `express.theme`, como `dark` y
// `auto`. Esa clave la lee también public/theme-init.js, un script clásico que corre antes del primer pintado y pone el atributo `data-theme` de la raíz (lo que lee tokens.css):
// `light` y `dark` lo ponen, y `auto` lo deja sin atributo, que es cuando manda el tema del sistema (el @media de tokens.css). Sin valor, con el storage bloqueado o con cualquier otro
// valor, es Claro.
//
// Aquí vive lo que hace la app: leer el tema guardado (Más lo muestra), aplicar y guardar el que se elige, y poner la barra del navegador (la etiqueta `theme-color`) al color de la
// hoja del tema que se ve. index.html trae una sola etiqueta, la clara: la barra del navegador no sigue a `data-theme`, y con dos etiquetas por `media` seguiría al sistema y no a este tema.
import { escribirTexto, leerTexto } from './almacen'

/** Lo que se puede elegir: Claro (por omisión), Oscuro o Auto, que sigue al tema del sistema. */
export type Tema = 'claro' | 'oscuro' | 'auto'

/** La clave de localStorage del tema: la que lee `public/theme-init.js` (`light`, `dark` o `auto`; sin valor, o con otro, es Claro). */
export const CLAVE_TEMA = 'express.theme'

/** El color de la barra del navegador en cada tema: el --sheet de tokens.css (tests/estilo-claro.test.ts vigila que sigan iguales). */
export const COLOR_DE_BARRA = { claro: '#ffffff', oscuro: '#262f43' } as const

/** Lo que `aplicarTema` e `iniciarTema` tocan de la página: el atributo de la raíz y la etiqueta theme-color. Es `document` en el navegador y un doble en las pruebas. */
export type Pagina = {
  documentElement: { setAttribute(nombre: string, valor: string): void; removeAttribute(nombre: string): void }
  querySelector(selector: string): { setAttribute(nombre: string, valor: string): void } | null
}

/** El tema guardado: `dark` es Oscuro y `auto` es Auto; sin valor, o con cualquier otro, es Claro (lo mismo que hace public/theme-init.js antes del primer pintado). */
export function leerTema(): Tema {
  const guardado = leerTexto(CLAVE_TEMA)
  if (guardado === 'dark') return 'oscuro'
  return guardado === 'auto' ? 'auto' : 'claro'
}

/** ¿El sistema está en oscuro? Sin `matchMedia` (una prueba, un navegador viejo), no. */
function sistemaEnOscuro(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches
}

/** Pone la barra del navegador al color del tema que se ve: el elegido y, con Auto, el del sistema. */
function pintarBarra(tema: Tema, pagina: Pagina, sistemaOscuro: boolean): void {
  const oscuro = tema === 'oscuro' || (tema === 'auto' && sistemaOscuro)
  pagina.querySelector('meta[name="theme-color"]')?.setAttribute('content', COLOR_DE_BARRA[oscuro ? 'oscuro' : 'claro'])
}

/**
 * Aplica el tema en el acto y lo guarda: el atributo `data-theme` de la raíz (Auto lo quita, y manda el sistema), `express.theme` y la barra del navegador. `pagina` y `sistemaOscuro` son
 * `document` y el tema del sistema; solo cambian en las pruebas.
 */
export function aplicarTema(tema: Tema, pagina: Pagina = document, sistemaOscuro: boolean = sistemaEnOscuro()): void {
  escribirTexto(CLAVE_TEMA, tema === 'claro' ? 'light' : tema === 'oscuro' ? 'dark' : 'auto')
  if (tema === 'auto') pagina.documentElement.removeAttribute('data-theme')
  else pagina.documentElement.setAttribute('data-theme', tema === 'claro' ? 'light' : 'dark')
  pintarBarra(tema, pagina, sistemaOscuro)
}

/** Al arrancar: theme-init.js ya puso el atributo antes del primer pintado; aquí solo se pone la barra del navegador al color del tema guardado. */
export function iniciarTema(pagina: Pagina = document, sistemaOscuro: boolean = sistemaEnOscuro()): void {
  pintarBarra(leerTema(), pagina, sistemaOscuro)
}
