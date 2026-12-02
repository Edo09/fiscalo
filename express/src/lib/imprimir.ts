// Imprimir el recibo de tirilla de una factura aceptada por el menú de impresión del equipo. «Más → Impresora de recibos» fija el ancho del rollo de este teléfono (lib/impresora). Este módulo se baja
// con `import()` al tocar «Imprimir recibo»: ni el recibo ni el diálogo son del arranque.
//
// Pide los datos del recibo al API (`GET /api/facturas/{id}/pdf?format=datos&formato=pos|pos76|pos72`, los mismos que usa la app completa), arma la página con lib/recibo y la manda a un iframe fuera de la
// vista con la hoja del largo exacto del recibo (`@page`): sin papel en blanco al final ni un recibo largo cortado. A qué impresora llega lo decide el equipo: una computadora con la impresora instalada,
// AirPrint en un iPad o, en Android, un servicio de impresión (una impresora Bluetooth sale en ese menú si hay uno instalado, como RawBT).
//
// El diálogo es una COPIA de src/lib/printHtml.ts (prohibido en Express, dev/graph-rules.mjs) con tres cambios: dice qué pasó en vez de un booleano; en un iPhone o iPad, donde imprimir un iframe imprime
// la página de atrás, abre el recibo en otra pestaña y no lo intenta; y lo que contesta el API se comprueba antes de armar nada.
import { getJson } from '@/api/http'
import type { ReciboDatos } from '@/api/types'
import { formatoRecibo, leerAncho } from '~/lib/impresora'
import type { Ancho } from '~/lib/impresora'
import { reciboHtml, SELECTOR_RECIBO } from '~/lib/recibo'

/** px CSS a mm (96 px por pulgada, 25,4 mm por pulgada). */
const PX_A_MM = 25.4 / 96

/**
 * La regla `@page` de una hoja del tamaño del contenido. El alto sube al milímetro entero y lleva 1 mm de holgura: si el contenido midiera una fracción más que la hoja, el navegador abriría una segunda
 * hoja casi vacía. Nunca menos que el ancho: una hoja más ancha que alta se toma como apaisada.
 */
export function reglaPagina(anchoMm: number, altoContenidoMm: number): string {
  const alto = Math.max(Math.ceil(altoContenidoMm) + 1, Math.ceil(anchoMm))
  return `@page { size: ${anchoMm}mm ${alto}mm; margin: 0; }`
}

/** La dirección de los datos del recibo de la factura `id` para un rollo de `ancho`: `pos` a secas para 80, `pos76` y `pos72` para los otros (lib/impresora). */
export function urlRecibo(id: number, ancho: Ancho): string {
  return `/api/facturas/${id}/pdf?format=datos&formato=${formatoRecibo(ancho)}`
}

const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const esMedida = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/**
 * ¿Es esto un recibo que `reciboHtml` pueda armar? El API lo arma, pero un cuerpo que no lo es (otra versión del API, un proxy) no debe romper el armado a media impresión: se pide el papel (un ancho
 * y un margen que sean números), el emisor, las listas que se recorren y los textos sin los que la hoja sale vacía.
 */
export function esRecibo(v: unknown): v is ReciboDatos {
  if (!esObjeto(v) || !esObjeto(v.papel) || !esObjeto(v.emisor)) return false
  const { ancho_mm: ancho, margen_mm: margen } = v.papel
  return (
    esMedida(ancho) &&
    ancho > 0 &&
    esMedida(margen) &&
    margen >= 0 &&
    Array.isArray(v.identificacion) &&
    Array.isArray(v.lineas) &&
    Array.isArray(v.totales) &&
    typeof v.titulo === 'string' &&
    typeof v.nombre === 'string' &&
    typeof v.gracias === 'string'
  )
}

/**
 * ¿Es un iPhone, un iPod o un iPad? En ellos `contentWindow.print()` de un iframe imprime la página de atrás (la pantalla de Express, no el recibo), así que no se intenta. Un iPad con iPadOS 13 o más se
 * presenta como un Mac: lo delata la pantalla táctil.
 */
export function esIos(n: { userAgent: string; platform?: string; maxTouchPoints?: number }): boolean {
  if (/iPhone|iPad|iPod/.test(n.userAgent)) return true
  return /Macintosh|MacIntel/.test(`${n.userAgent} ${n.platform ?? ''}`) && (n.maxTouchPoints ?? 0) > 1
}

/** Qué pasó con el diálogo: `dialogo` salió el menú de impresión; `pestana` se abrió el recibo en otra pestaña para imprimirlo desde ahí; `bloqueado` el navegador no dejó ni eso. */
export type ResultadoImpresion = 'dialogo' | 'pestana' | 'bloqueado'

/** Espera a que las imágenes (el logo y el QR) estén decodificadas: cambian el alto. */
async function esperarImagenes(doc: Document): Promise<void> {
  await Promise.all(Array.from(doc.images).map((img) => (img.complete && img.naturalWidth > 0 ? Promise.resolve() : img.decode().catch(() => undefined))))
  // Las letras son del sistema, pero si alguna tarda en cargar, medir antes daría otro alto.
  await doc.fonts?.ready
}

/** El alto en mm del elemento `selector` ya dibujado. El iframe tiene que tener el ancho del papel para que los saltos de línea sean los mismos que en la hoja. */
async function medirAltoMm(doc: Document, selector: string): Promise<number> {
  await esperarImagenes(doc)
  const el = doc.querySelector(selector)
  const alto = el ? el.getBoundingClientRect().height : doc.documentElement.scrollHeight
  return alto * PX_A_MM
}

/**
 * Manda `html` al menú de impresión en una hoja de `anchoMm` de ancho y el alto de su elemento `selector`. El iframe va fuera de la vista y se retira un minuto después: quitarlo con el diálogo abierto cancela
 * la impresión. Si el iframe no carga en 8 segundos, o el navegador no deja imprimirlo, o es un iPhone o iPad, el recibo se abre en otra pestaña (con la regla `@page` ya puesta, si se llegó a medir).
 */
export function imprimirHtml(html: string, opciones: { anchoMm: number; selector: string }): Promise<ResultadoImpresion> {
  return new Promise((resolve) => {
    let resuelto = false
    let urlPestana: string | null = null
    let iframe: HTMLIFrameElement | null = null
    const limpiar = (): void => {
      window.setTimeout(() => {
        iframe?.remove()
        if (urlPestana !== null) URL.revokeObjectURL(urlPestana)
      }, 60_000)
    }
    const abrirEnPestana = (htmlFinal: string): void => {
      if (resuelto) return
      resuelto = true
      urlPestana = URL.createObjectURL(new Blob([htmlFinal], { type: 'text/html' }))
      // Sin `noopener`: con él `window.open` siempre devuelve null y no se sabría si el navegador la bloqueó. La página es nuestra y su contenido va escapado.
      const ventana = window.open(urlPestana, '_blank')
      if (ventana !== null) ventana.opener = null
      limpiar()
      resolve(ventana === null ? 'bloqueado' : 'pestana')
    }

    if (esIos(navigator)) {
      abrirEnPestana(html)
      return
    }

    const marco = document.createElement('iframe')
    iframe = marco
    marco.setAttribute('aria-hidden', 'true')
    // Con el ancho real del papel (los saltos de línea dependen de él) y fuera de la vista. Sin display:none: un iframe sin caja no se dibuja y no se puede medir.
    Object.assign(marco.style, { position: 'fixed', left: '-10000px', top: '0', width: `${opciones.anchoMm}mm`, height: '100px', border: '0', opacity: '0' } satisfies Partial<CSSStyleDeclaration>)

    marco.onload = async () => {
      if (resuelto) return
      const ventana = marco.contentWindow
      const doc = marco.contentDocument
      // El `load` del about:blank inicial llega antes que el del srcdoc.
      if (!ventana || !doc || ventana.location.href !== 'about:srcdoc') return
      let htmlFinal = html
      try {
        const altoMm = await medirAltoMm(doc, opciones.selector)
        const estilo = doc.createElement('style')
        estilo.textContent = reglaPagina(opciones.anchoMm, altoMm)
        doc.head.appendChild(estilo)
        htmlFinal = '<!doctype html>' + doc.documentElement.outerHTML
        if (resuelto) return
        ventana.focus()
        ventana.print()
        resuelto = true
        limpiar()
        resolve('dialogo')
      } catch {
        abrirEnPestana(htmlFinal)
      }
    }
    // Si el iframe nunca carga, no dejar la promesa (ni el botón) colgados.
    window.setTimeout(() => abrirEnPestana(html), 8000)

    marco.srcdoc = html
    document.body.appendChild(marco)
  })
}

/** Lo que necesita `imprimirRecibo`: el ancho del rollo, cómo pedir los datos y cómo mandar la página al diálogo. Separado para probarlo en Node, que no tiene iframes. */
export interface DepsImprimir {
  ancho(): Ancho
  traer(url: string): Promise<unknown>
  imprimir(html: string, opciones: { anchoMm: number; selector: string }): Promise<ResultadoImpresion>
}

const DEPS_POR_OMISION: DepsImprimir = {
  ancho: leerAncho,
  traer: (url) => getJson<unknown>(url),
  imprimir: imprimirHtml,
}

/**
 * Imprime el recibo de la factura `id` con el ancho del rollo de este equipo. Un fallo al pedir los datos (el API dice su texto) sube tal cual; lo que contesta el API y no es un recibo lanza un error y no
 * imprime nada. El ancho de la hoja es el que dice el API en `papel.ancho_mm`: es el que sirvió, no el que se pidió.
 */
export async function imprimirRecibo(id: number, deps: DepsImprimir = DEPS_POR_OMISION): Promise<ResultadoImpresion> {
  const datos = await deps.traer(urlRecibo(id, deps.ancho()))
  if (!esRecibo(datos)) throw new Error('El API no mandó un recibo que se pueda imprimir.')
  return deps.imprimir(reciboHtml(datos), { anchoMm: datos.papel.ancho_mm, selector: SELECTOR_RECIBO })
}
