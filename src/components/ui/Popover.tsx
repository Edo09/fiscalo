// Panel anclado a un botón que sigue abierto mientras se trabaja dentro de él (Dropdown, en cambio, se cierra con cualquier
// clic). Se cierra al hacer clic fuera o con Escape, y el foco vuelve al botón. Al abrir, el foco entra al primer control y
// con Tab da la vuelta dentro del panel. Se pinta en un portal con posición fija para que no lo recorte un contenedor con
// overflow (p.ej. `.tbl-wrap`) y se mantiene dentro de la ventana. Con `open` es controlado (así otros controles, como los
// chips de filtros, pueden abrirlo); sin él se abre y se cierra solo con su botón.
import {
  useCallback, useEffect, useLayoutEffect, useRef, useState,
  type CSSProperties, type KeyboardEvent, type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'

const FOCALIZABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

export interface PopoverProps {
  /** El botón que lo abre: el panel se ancla a él. */
  trigger: ReactNode
  /** El contenido; recibe `cerrar` para cerrarlo (p. ej. tras aplicar). */
  children: (cerrar: () => void) => ReactNode
  open?: boolean
  onOpenChange?: (open: boolean) => void
  align?: 'left' | 'right'
  width?: number
  /** Nombre del panel para lectores de pantalla. */
  label?: string
  className?: string
}

export function Popover({ trigger, children, open, onOpenChange, align = 'left', width = 340, label, className }: PopoverProps) {
  const [interno, setInterno] = useState(false)
  const abierto = open ?? interno
  const cambiar = (v: boolean) => {
    if (open === undefined) setInterno(v)
    onOpenChange?.(v)
  }
  const ancla = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<CSSProperties | null>(null)
  const enfocarAlAbrir = useRef(false)

  const colocar = useCallback(() => {
    const trig = ancla.current
    if (!trig) return
    const r = trig.getBoundingClientRect()
    const gap = 6
    const ancho = Math.min(width, window.innerWidth - 24)
    const left = Math.max(12, Math.min(align === 'right' ? r.right - ancho : r.left, window.innerWidth - ancho - 12))
    const abajo = window.innerHeight - r.bottom - gap - 12
    const arriba = r.top - gap - 12
    const haciaArriba = abajo < 280 && arriba > abajo
    setPos({
      position: 'fixed', left, width: ancho, overflowY: 'auto', maxHeight: Math.max(160, haciaArriba ? arriba : abajo),
      ...(haciaArriba ? { bottom: window.innerHeight - r.top + gap } : { top: r.bottom + gap }),
    })
  }, [align, width])

  // Posiciona antes de pintar y re-posiciona en scroll/resize.
  useLayoutEffect(() => {
    if (!abierto) { setPos(null); return }
    enfocarAlAbrir.current = true
    colocar()
  }, [abierto, colocar])

  // El panel se pinta solo cuando ya tiene posición: con un `visibility: hidden` heredado, los controles con `transition: all`
  // (los chips de filtro) seguían ocultos —y sin poder tomar foco— justo al montarse. El foco entra una sola vez por apertura.
  useEffect(() => {
    if (!abierto || !pos || !enfocarAlAbrir.current) return
    enfocarAlAbrir.current = false
    panel.current?.querySelector<HTMLElement>(FOCALIZABLE)?.focus({ preventScroll: true })
  }, [abierto, pos])

  const devolverFoco = () => ancla.current?.querySelector<HTMLElement>('button, [tabindex]')?.focus()

  useEffect(() => {
    if (!abierto) return
    const cierraYDevuelveFoco = () => {
      if (open === undefined) setInterno(false)
      onOpenChange?.(false)
      devolverFoco()
    }
    const fuera = (e: MouseEvent) => {
      const t = e.target as Node
      if (!ancla.current?.contains(t) && !panel.current?.contains(t)) {
        if (open === undefined) setInterno(false)
        onOpenChange?.(false)
      }
    }
    const tecla = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); cierraYDevuelveFoco() } }
    const reubicar = () => colocar()
    document.addEventListener('mousedown', fuera)
    document.addEventListener('keydown', tecla)
    window.addEventListener('scroll', reubicar, true)
    window.addEventListener('resize', reubicar)
    return () => {
      document.removeEventListener('mousedown', fuera)
      document.removeEventListener('keydown', tecla)
      window.removeEventListener('scroll', reubicar, true)
      window.removeEventListener('resize', reubicar)
    }
  }, [abierto, open, onOpenChange, colocar])

  // Tab da la vuelta dentro del panel: el portal está al final del body y, sin esto, el foco se iría detrás de la página.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab') return
    const items = Array.from(panel.current?.querySelectorAll<HTMLElement>(FOCALIZABLE) ?? [])
    if (items.length === 0) { e.preventDefault(); return }
    const primero = items[0]
    const ultimo = items[items.length - 1]
    if (e.shiftKey && document.activeElement === primero) { e.preventDefault(); ultimo.focus() }
    else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primero.focus() }
  }

  // El `cerrar` que recibe el contenido (p. ej. tras Aplicar): el botón que tenía el foco desaparece con el panel, así que el foco
  // vuelve al que lo abrió, igual que con Escape. Un clic fuera, en cambio, deja el foco donde la persona lo puso.
  const cerrar = () => {
    cambiar(false)
    devolverFoco()
  }

  return (
    <div ref={ancla} className={className} style={{ position: 'relative', display: 'inline-block' }}>
      <div onClick={() => cambiar(!abierto)}>{trigger}</div>
      {abierto && pos && createPortal(
        <div
          ref={panel}
          role="dialog"
          aria-label={label}
          className="menu pc-panel"
          style={pos}
          onKeyDown={onKeyDown}
        >
          {children(cerrar)}
        </div>,
        document.body,
      )}
    </div>
  )
}
