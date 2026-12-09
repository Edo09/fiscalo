import { Badge, Money } from '@/components/ui'
import type { TotalesVentas, VentaDocumento, VentaGrupo } from '@/api'
import { cajaVisible, esFilaDeCuadre, fmtFecha, textoUnidades, type VistaVentas } from '@/lib/ventasReporte'

/* FISCALO — Reportes > Ventas: las tablas (detalle, agrupadas y por línea de venta). Lo que se decide sin
   pantalla —qué filtro aplica una fila, qué es una fila de cuadre, cómo se escriben las unidades— vive en
   `@/lib/ventasReporte`, que es lo que prueba `scripts/test-ventas-reporte.ts`. */

/**
 * El estado llega siempre desde el API, pero una fila sin él no puede tumbar la
 * pantalla entera: `estado.toUpperCase()` sobre undefined desmontaba la vista
 * completa y solo se veía el límite de error.
 */
function tonoEstado(estado: string | undefined | null): 'success' | 'danger' | 'neutral' {
  const e = (estado ?? '').toUpperCase()
  if (e.includes('ACEPTADO')) return 'success'
  if (e.startsWith('RECHAZ')) return 'danger'
  return 'neutral'
}

/** La parte como porcentaje del total ("12.3%"); una raya si el total es cero. */
function porcentajeDe(parte: number, total: number): string {
  return total !== 0 ? `${((parte / total) * 100).toFixed(1)}%` : '—'
}

/** Lo que dice el botón de una fila tocable. En Cliente, una fila sin id filtra por todos los documentos sin cliente. */
function tituloDeFila(vista: VistaVentas, fila: VentaGrupo): string {
  return vista.id === 'cliente' && fila.clave === null
    ? 'Ver los documentos sin cliente'
    : `Ver los documentos de ${fila.etiqueta}`
}

export function TablaDetalle({ filas, totales }: { filas: VentaDocumento[]; totales: TotalesVentas }) {
  return (
    <div className="tbl-wrap">
      <table className="tbl">
        <thead>
          <tr>
            <th>Fecha</th><th>Documento</th><th>Tipo</th><th>Cliente</th>
            <th>Forma de pago</th><th>Vendedor</th><th>Estado</th>
            <th className="num">Base</th><th className="num">ITBIS</th><th className="num">Total</th>
          </tr>
        </thead>
        <tbody>
          {filas.map((f) => {
            const caja = cajaVisible(f.caja)
            return (
              <tr key={f.id}>
                <td className="muted text-sm">{fmtFecha(f.fecha)}</td>
                <td className="mono text-sm">{f.documento}</td>
                <td>
                  <span className="ecf-tag">{f.tipo}</span>
                  {/* Una nota de crédito resta: sin marcarla, un total en rojo parece un error. */}
                  {f.es_devolucion && <span className="text-xs muted" style={{ marginLeft: 6 }}>resta</span>}
                </td>
                <td>
                  <span className="cell-main">{f.cliente}</span>
                  {f.cliente_rnc && <div className="cell-sub mono">{f.cliente_rnc}</div>}
                </td>
                <td className="text-sm">{f.forma_pago}</td>
                <td className="text-sm">
                  {f.vendedor}
                  {caja && <div className="cell-sub">{caja}</div>}
                </td>
                <td><Badge tone={tonoEstado(f.estado)}>{f.estado || '—'}</Badge></td>
                <td className="num text-sm"><Money value={f.base} cur={false} /></td>
                <td className="num text-sm muted"><Money value={f.itbis} cur={false} /></td>
                <td className="num fw6" style={f.es_devolucion ? { color: 'var(--danger)' } : undefined}>
                  <Money value={f.total} cur={false} />
                </td>
              </tr>
            )
          })}
        </tbody>
        <PieTotales colSpan={7} totales={totales} />
      </table>
    </div>
  )
}

/**
 * Filas agrupadas (cliente, vendedor, forma de pago, tipo, caja, usuario y los periodos). Con `onFila`, tocar la
 * fila la filtra: el botón de la etiqueta es lo que llega con el teclado y el clic en cualquier parte de la fila
 * hace lo mismo.
 */
export function TablaGrupos({
  filas, totales, vista, onFila,
}: {
  filas: VentaGrupo[]
  totales: TotalesVentas
  vista: VistaVentas
  onFila?: (fila: VentaGrupo) => void
}) {
  return (
    <div className="tbl-wrap">
      <table className="tbl">
        <thead>
          <tr>
            <th>{vista.etiqueta}</th>
            <th className="num">Documentos</th>
            <th className="num">Base</th><th className="num">ITBIS</th><th className="num">Total</th>
            <th className="num">% del total</th>
          </tr>
        </thead>
        <tbody>
          {filas.map((f, i) => (
            <tr key={`${f.clave ?? 'sn'}-${i}`} onClick={onFila ? () => onFila(f) : undefined}>
              <td>
                {onFila ? (
                  <button type="button" className="rv-fila-btn" title={tituloDeFila(vista, f)}>
                    <span className="cell-main">{f.etiqueta}</span>
                  </button>
                ) : (
                  <span className="cell-main">{f.etiqueta}</span>
                )}
                {vista.id === 'cliente' && f.cliente_rnc && <div className="cell-sub mono">{f.cliente_rnc}</div>}
              </td>
              <td className="num text-sm muted">{f.cantidad}</td>
              <td className="num text-sm"><Money value={f.base} cur={false} /></td>
              <td className="num text-sm muted"><Money value={f.itbis} cur={false} /></td>
              <td className="num fw6" style={f.total < 0 ? { color: 'var(--danger)' } : undefined}><Money value={f.total} cur={false} /></td>
              <td className="num text-sm muted">{porcentajeDe(f.total, totales.total)}</td>
            </tr>
          ))}
        </tbody>
        <PieTotales colSpan={1} totales={totales} porcentaje />
      </table>
    </div>
  )
}

/**
 * Producto y categoría: una fila por línea de venta agrupada. Trae las unidades, el código del producto y, al
 * final, las filas de cuadre que el API agrega para que todo sume el total (se leen como nota, no como producto).
 * Los documentos de la columna son los distintos que tocan esa fila: sumados pueden pasar del total.
 */
export function TablaLineas({
  filas, totales, vista,
}: {
  filas: VentaGrupo[]
  totales: TotalesVentas
  vista: VistaVentas
}) {
  return (
    <div className="tbl-wrap">
      <table className="tbl">
        <thead>
          <tr>
            <th>{vista.etiqueta}</th>
            <th className="num">Unidades</th>
            <th className="num">Documentos</th>
            <th className="num">Base</th><th className="num">ITBIS</th><th className="num">Total</th>
            <th className="num">% del total</th>
          </tr>
        </thead>
        <tbody>
          {filas.map((f, i) => (
            <tr key={`${f.clave ?? 'sn'}-${i}`}>
              <td>
                <span className={esFilaDeCuadre(vista.id, f.clave) ? 'cell-main rv-cuadre' : 'cell-main'}>{f.etiqueta}</span>
                {vista.id === 'producto' && f.sku && <div className="cell-sub mono">{f.sku}</div>}
              </td>
              <td className="num text-sm">{textoUnidades(vista.id, f)}</td>
              <td className="num text-sm muted">{f.cantidad}</td>
              <td className="num text-sm"><Money value={f.base} cur={false} /></td>
              <td className="num text-sm muted"><Money value={f.itbis} cur={false} /></td>
              <td className="num fw6" style={f.total < 0 ? { color: 'var(--danger)' } : undefined}><Money value={f.total} cur={false} /></td>
              <td className="num text-sm muted">{porcentajeDe(f.total, totales.total)}</td>
            </tr>
          ))}
        </tbody>
        <PieTotales colSpan={1} totales={totales} porcentaje columnaUnidades />
      </table>
    </div>
  )
}

function PieTotales({
  colSpan, totales, porcentaje = false, columnaUnidades = false,
}: {
  colSpan: number
  totales: TotalesVentas
  porcentaje?: boolean
  /** Deja vacía la celda de Unidades: las unidades de productos distintos no se suman. */
  columnaUnidades?: boolean
}) {
  const celda = { padding: '11px 14px' }
  return (
    <tfoot>
      <tr style={{ background: 'var(--surface-2)' }}>
        <td colSpan={colSpan} className="fw6 text-sm" style={celda}>
          Totales ({totales.cantidad} documento{totales.cantidad === 1 ? '' : 's'})
        </td>
        {columnaUnidades && <td style={celda} />}
        {porcentaje && <td className="num fw6" style={celda}>{totales.cantidad}</td>}
        <td className="num fw6" style={celda}><Money value={totales.base} cur={false} /></td>
        <td className="num fw6" style={celda}><Money value={totales.itbis} cur={false} /></td>
        <td className="num fw6" style={celda}><Money value={totales.total} cur={false} /></td>
        {porcentaje && <td className="num fw6" style={celda}>100%</td>}
      </tr>
    </tfoot>
  )
}
