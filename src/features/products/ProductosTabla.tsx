// Tabla de Productos y servicios: lo que se ve de cada fila y los encabezados que ordenan. No guarda estado de la lista:
// ProductsView le pasa las filas, la lista de precios y el orden, y recibe los clics.
import { useState, type ReactNode } from 'react'
import { Icon, Money, EstadoBadge, TblWrap } from '@/components/ui'
import { API_BASE_URL } from '@/api/config'
import { fmtCantidad } from '@/lib/format'
import { urlFoto } from '@/lib/fotoProducto'
import type { NumeroLista } from '@/lib/listasPrecio'
import { llevaSello, precioDeLista, type CampoOrden, type Orden } from '@/lib/productosLista'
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

export interface ProductosTablaProps {
  filas: Producto[]
  /** La lista de precios que muestra la columna Precio (1 a 4). */
  lista: NumeroLista
  orden: Orden | null
  onOrden: (c: CampoOrden) => void
  onAbrir: (p: Producto) => void
}

export function ProductosTabla({ filas, lista, orden, onOrden, onAbrir }: ProductosTablaProps) {
  return (
    <TblWrap>
      <table className="tbl">
        {/* En una ventana angosta se pliega primero el costo (pl-1): ver TblWrap. */}
        <thead>
          <tr>
            <Encabezado campo="nombre" orden={orden} onOrden={onOrden}>Producto</Encabezado>
            <Encabezado campo="costo" orden={orden} onOrden={onOrden} num className="pl-1">Costo</Encabezado>
            <Encabezado campo="precio" orden={orden} onOrden={onOrden} num>{`Precio ${lista}`}</Encabezado>
            <Encabezado campo="existencia" orden={orden} onOrden={onOrden} num>Existencia</Encabezado>
          </tr>
        </thead>
        <tbody>
          {filas.map((p) => {
            const precio = precioDeLista(p, lista)
            return (
              <tr key={p.id} style={{ cursor: 'pointer' }} onClick={() => onAbrir(p)}>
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
              </tr>
            )
          })}
        </tbody>
      </table>
    </TblWrap>
  )
}
