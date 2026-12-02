// Tabla de Productos y servicios: lo que se ve de cada fila, los encabezados que ordenan, las casillas de selección y las
// acciones de cada fila. No guarda el estado de la lista: ProductsView le pasa las filas, la lista de precios, el orden y la
// selección, y recibe los clics.
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Btn, Icon, Money, EstadoBadge, Switch, TblWrap } from '@/components/ui'
import { API_BASE_URL } from '@/api/config'
import { fmtCantidad } from '@/lib/format'
import { urlFoto } from '@/lib/fotoProducto'
import type { NumeroLista } from '@/lib/listasPrecio'
import {
  alternarSeleccion, estadoCasillaCabecera, llevaSello, precioDeLista, seleccionarPagina, type CampoOrden, type Orden,
} from '@/lib/productosLista'
import type { Producto } from '@/types/domain'

/** Miniatura de la lista: la foto si tiene (y carga); si no, el ícono de bien o servicio. */
function FotoMini({ p }: { p: Producto }) {
  const [rota, setRota] = useState(false)
  const src = urlFoto(API_BASE_URL, p.imagen)
  return (
    <span className="producto-mini">
      {src && !rota
        ? <img src={src} alt="" loading="lazy" onError={() => setRota(true)} />
        : <Icon name={p.tipo === 'Servicio' ? 'wrench' : 'box'} size={15} />}
    </span>
  )
}

/** La segunda línea del producto: SKU, categoría, tipo e ITBIS, solo lo que existe (así no hay columnas de guiones). */
function Detalle({ p }: { p: Producto }) {
  const resto = [p.cat && p.cat !== '—' ? p.cat : '', p.tipo, p.itbis > 0 ? `ITBIS ${p.itbis}%` : 'Exento'].filter(Boolean)
  return (
    <div className="cell-sub">
      {p.sku && <><span className="mono">{p.sku}</span>{' · '}</>}
      {resto.join(' · ')}
    </div>
  )
}

interface EncabezadoProps {
  campo: CampoOrden
  orden: Orden | null
  onOrden: (c: CampoOrden) => void
  num?: boolean
  className?: string
  children: ReactNode
}

/** Un encabezado que ordena al pulsarlo: de menor a mayor, de mayor a menor y otra vez el orden de siempre. */
function Encabezado({ campo, orden, onOrden, num, className, children }: EncabezadoProps) {
  const dir = orden?.campo === campo ? orden.dir : null
  return (
    <th className={[num ? 'num' : '', className ?? ''].filter(Boolean).join(' ') || undefined} aria-sort={dir === null ? undefined : dir === 'asc' ? 'ascending' : 'descending'}>
      <button type="button" className="pc-orden" data-dir={dir ?? undefined} onClick={() => onOrden(campo)}>
        {children}
        <Icon name={dir === null ? 'chevrons-up-down' : 'chevron-down'} />
      </button>
    </th>
  )
}

/** Casilla de selección. Es un `input` de verdad (Tab, Espacio y lectores de pantalla sin trabajo extra); `mixta` es la de "algunas". */
function Casilla({ marcada, mixta = false, label, onChange }: { marcada: boolean; mixta?: boolean; label: string; onChange: () => void }) {
  const ref = useRef<HTMLInputElement>(null)
  // `indeterminate` no es un atributo: solo se pone por la propiedad.
  useLayoutEffect(() => { if (ref.current) ref.current.indeterminate = mixta }, [mixta])
  return (
    <label className="pc-sel-area">
      <input ref={ref} type="checkbox" className="pc-casilla" checked={marcada} aria-label={label} onChange={onChange} />
    </label>
  )
}

interface FilaProps {
  p: Producto
  lista: NumeroLista
  marcada: boolean
  /** El estado Activo que se muestra: el de la fila, o el que se le está poniendo ahora mismo. */
  activo: boolean
  onMarcar: () => void
  onAbrir: (p: Producto) => void
  onActivo: (p: Producto, activo: boolean) => void
  onEliminar: (p: Producto) => Promise<void>
}

function FilaProducto({ p, lista, marcada, activo, onMarcar, onAbrir, onActivo, onEliminar }: FilaProps) {
  const [confirmando, setConfirmando] = useState(false)
  const [eliminando, setEliminando] = useState(false)
  const enCurso = useRef(false) // `disabled` se pinta después del primer clic: un segundo clic seguido pasaría
  const precio = precioDeLista(p, lista)

  const eliminar = async () => {
    if (enCurso.current) return
    enCurso.current = true
    setEliminando(true)
    try {
      await onEliminar(p)
    } finally {
      enCurso.current = false
      setEliminando(false)
      setConfirmando(false)
    }
  }

  return (
    <tr className={marcada ? 'pc-marcada' : undefined} style={{ cursor: 'pointer' }} onClick={() => onAbrir(p)}>
      <td className="pc-col-sel" onClick={(e) => e.stopPropagation()}>
        <Casilla marcada={marcada} label={`Seleccionar ${p.nombre}`} onChange={onMarcar} />
      </td>
      <td>
        <div className="row gap-sm">
          <FotoMini key={p.imagen ?? ''} p={p} />
          <div><span className="cell-main">{p.nombre}</span><Detalle p={p} /></div>
        </div>
      </td>
      <td className="num muted pl-1">{p.costo ? <Money value={p.costo} cur={false} /> : '—'}</td>
      <td className="num fw6">{precio === null ? <span className="muted-3">—</span> : <Money value={precio} cur={false} />}</td>
      <td className="num">
        <span className="pc-existencia">
          {llevaSello(p.estado) && <EstadoBadge estado={p.estado} />}
          {p.stock === null ? <span className="muted-3">N/A</span> : <span className={p.stock < 0 ? 'pc-neg' : undefined}>{fmtCantidad(p.stock)}</span>}
        </span>
      </td>
      <td className="pc-col-acc" onClick={(e) => e.stopPropagation()}>
        <span className="pc-acciones">
          {confirmando ? (
            <>
              <span className="text-sm muted">¿Eliminar?</span>
              <Btn variant="ghost" size="sm" disabled={eliminando} onClick={() => setConfirmando(false)}>No</Btn>
              <Btn variant="ghost" size="sm" style={{ color: 'var(--danger)' }} disabled={eliminando} onClick={() => void eliminar()}>
                {eliminando ? '…' : 'Sí'}
              </Btn>
            </>
          ) : (
            <>
              <Switch on={activo} label={`Activo: ${p.nombre}`} onChange={(v) => onActivo(p, v)} />
              <Btn variant="ghost" size="sm" icon="edit-3" className="pc-editar" aria-label={`Editar ${p.nombre}`} title="Editar" onClick={() => onAbrir(p)} />
              <Btn variant="ghost" size="sm" icon="trash-2" style={{ color: 'var(--danger)' }} aria-label={`Eliminar ${p.nombre}`} title="Eliminar" onClick={() => setConfirmando(true)} />
            </>
          )}
        </span>
      </td>
    </tr>
  )
}

export interface ProductosTablaProps {
  filas: Producto[]
  /** La lista de precios que muestra la columna Precio (1 a 4). */
  lista: NumeroLista
  orden: Orden | null
  onOrden: (c: CampoOrden) => void
  onAbrir: (p: Producto) => void
  /** Los ids marcados (siempre de esta página). */
  seleccion: ReadonlySet<number>
  onSeleccion: (s: Set<number>) => void
  onActivo: (p: Producto, activo: boolean) => void
  /** Elimina el producto; lo que se le dice a la persona (éxito o la negativa del servidor) lo avisa quien lo pasa. */
  onEliminar: (p: Producto) => Promise<void>
  /** Cambios de Activo en camino (id → estado que se está poniendo): el interruptor los muestra sin esperar. */
  pendientes: ReadonlyMap<number, boolean>
}

export function ProductosTabla({ filas, lista, orden, onOrden, onAbrir, seleccion, onSeleccion, onActivo, onEliminar, pendientes }: ProductosTablaProps) {
  const ids = filas.map((p) => Number(p.id))
  const cabecera = estadoCasillaCabecera(seleccion, ids)
  return (
    <TblWrap>
      <table className="tbl">
        {/* En una ventana angosta se pliega primero el costo (pl-1): ver TblWrap. */}
        <thead>
          <tr>
            <th className="pc-col-sel">
              <Casilla
                marcada={cabecera === 'todas'}
                mixta={cabecera === 'algunas'}
                label="Seleccionar todos los productos de la página"
                onChange={() => onSeleccion(seleccionarPagina(seleccion, ids, cabecera !== 'todas'))}
              />
            </th>
            <Encabezado campo="nombre" orden={orden} onOrden={onOrden}>Producto</Encabezado>
            <Encabezado campo="costo" orden={orden} onOrden={onOrden} num className="pl-1">Costo</Encabezado>
            <Encabezado campo="precio" orden={orden} onOrden={onOrden} num>{`Precio ${lista}`}</Encabezado>
            <Encabezado campo="existencia" orden={orden} onOrden={onOrden} num>Existencia</Encabezado>
            <th className="pc-col-acc" aria-label="Acciones"></th>
          </tr>
        </thead>
        <tbody>
          {filas.map((p) => {
            const id = Number(p.id)
            return (
              <FilaProducto
                key={p.id}
                p={p}
                lista={lista}
                marcada={seleccion.has(id)}
                activo={pendientes.get(id) ?? p.estado !== 'Inactivo'}
                onMarcar={() => onSeleccion(alternarSeleccion(seleccion, id))}
                onAbrir={onAbrir}
                onActivo={onActivo}
                onEliminar={onEliminar}
              />
            )
          })}
        </tbody>
      </table>
    </TblWrap>
  )
}
