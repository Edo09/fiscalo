// Contenedor de una tabla de listado (<div class="tbl-wrap">) que se ajusta al ancho que tiene.
//
// En una ventana angosta (un monitor de 1024×768, o un portátil con la escala de Windows al 125 %) las tablas partían
// el texto en varios renglones y cada fila crecía. Aquí el texto va en una línea (se corta con "…") y, si aun así la
// tabla se pasa del ancho, se pliegan columnas por prioridad: primero las marcadas pl-1, luego pl-2, pl-3 y pl-4.
// Se decide MIDIENDO si la tabla se pasa (no con anchos de ventana fijos), así que sirve con cualquier dato, letra y
// tamaño de pantalla. Las reglas de cada nivel están en responsive.css ("Tablas que se ajustan").
//
// Uso:
//   <TblWrap><table className="tbl">…</table></TblWrap>
// - Una columna que puede plegarse lleva su clase pl-N en el <th> y en TODAS sus celdas, el pie incluido (y sin
//   colSpan que la cruce: una celda por columna, o el pie deja de cuadrar al ocultarla).
// - El texto libre de una celda (descripción, correo, dirección…) va en un <span className="celda-texto" title=…>,
//   nunca en la <td> misma: así se corta con "…" en vez de partirse o ensanchar la tabla.
import { useLayoutEffect, useRef, type ReactNode } from 'react'

/** Niveles: 0 como siempre · 1 textos más cortos · 2 a 5 pliegan pl-1 a pl-4 (el 5 acorta aún más los textos). */
const NIVEL_MAX = 5

function aplicar(wrap: HTMLElement, nivel: number) {
  if (nivel === 0) delete wrap.dataset.compacto
  else wrap.dataset.compacto = nivel >= NIVEL_MAX ? '2' : '1'
  if (nivel >= 2) wrap.dataset.plegado = String(nivel - 1)
  else delete wrap.dataset.plegado
}

/** Sube de nivel hasta que la tabla cabe. Si ni con todos cabe, queda el scroll horizontal de siempre. */
function ajustar(wrap: HTMLElement) {
  if (wrap.clientWidth === 0) return // oculta (otra pestaña, un panel cerrado): no hay nada que medir
  let nivel = 0
  aplicar(wrap, 0)
  // Sin margen: con 1px de más el navegador ya muestra la barra de desplazamiento horizontal.
  while (wrap.scrollWidth > wrap.clientWidth && nivel < NIVEL_MAX) {
    nivel += 1
    aplicar(wrap, nivel)
  }
}

export function TblWrap({ children, className = '' }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const wrap = ref.current
    if (!wrap) return
    let cuadro = 0
    const pedir = () => {
      cancelAnimationFrame(cuadro)
      cuadro = requestAnimationFrame(() => ajustar(wrap))
    }
    ajustar(wrap) // antes de pintar: la tabla nunca se ve en un estado y salta a otro
    const tamano = new ResizeObserver(pedir) // cambia el ancho (la ventana, el sidebar) o el alto (otra cantidad de filas)
    tamano.observe(wrap)
    const filas = new MutationObserver(pedir) // llegan otras filas (otra página, otro filtro)
    filas.observe(wrap, { childList: true, subtree: true })
    void document.fonts?.ready.then(pedir) // la letra termina de cargar y los anchos cambian
    return () => {
      cancelAnimationFrame(cuadro)
      tamano.disconnect()
      filas.disconnect()
    }
  }, [])

  return <div ref={ref} className={('tbl-wrap tbl-ajusta ' + className).trim()}>{children}</div>
}
