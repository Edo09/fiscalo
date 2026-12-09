// Filtros del reporte de ventas: el botón Filtrar con su panel (un Popover; en una ventana angosta, un Drawer) y la
// fila de chips con lo que está aplicado. Es el mismo patrón que el de Productos y servicios: los cambios del panel
// se arman aparte y se aplican con «Aplicar» (o Enter); cerrarlo sin aplicar los descarta.
import { useState, useSyncExternalStore, type ReactNode } from 'react'
import { Btn, Drawer, Icon, Popover } from '@/components/ui'
import { getReporteVentas } from '@/api'
import type { FiltroVentasValor, FiltrosVentas, NombreFiltroVentas, VentaGrupo } from '@/api'
import { useApiQuery } from '@/hooks/useApiQuery'
import {
  FORMAS_PAGO, SIN_FILTROS, TIPOS_COMPROBANTE, chipsDe, conFiltro, contarFiltros, opcionesDeFilas, parametrosDeVentas,
} from '@/lib/ventasReporte'

/** ¿Cumple la consulta de medios? (se sigue al cambiar el tamaño de la ventana) */
function useMediaQuery(consulta: string): boolean {
  return useSyncExternalStore(
    (aviso) => {
      const m = window.matchMedia(consulta)
      m.addEventListener('change', aviso)
      return () => m.removeEventListener('change', aviso)
    },
    () => window.matchMedia(consulta).matches,
    () => false,
  )
}

function Grupo({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div className="pc-grupo">
      <span className="pc-grupo-titulo">{titulo}</span>
      {children}
    </div>
  )
}

function Opcion({ activa, onClick, children }: { activa: boolean; onClick: () => void; children: ReactNode }) {
  return <button type="button" className={'filter-chip' + (activa ? ' active' : '')} aria-pressed={activa} onClick={onClick}>{children}</button>
}

/**
 * Un `<select>` del panel (cliente, vendedor o caja). Sus opciones salen de la vista agrupada del mismo rango sin
 * filtros —la misma consulta que esa pestaña, así comparten caché— y no de otro módulo: no hace falta ningún permiso
 * más que el del propio reporte y los vendedores ya vienen con su nombre. Mientras la lista no llega (o si falla) el
 * `<select>` queda apagado, con lo que ya estaba elegido a la vista.
 */
function SelectDeLista({
  nombre, titulo, desde, hasta, valor, onElegir,
}: {
  nombre: 'cliente' | 'vendedor' | 'caja'
  titulo: string
  desde: string
  hasta: string
  valor: FiltroVentasValor | undefined
  onElegir: (v: FiltroVentasValor | null) => void
}) {
  const params = parametrosDeVentas(desde, hasta, nombre, SIN_FILTROS)
  const q = useApiQuery(['reportes', 'ventas', params], () => getReporteVentas(params))
  const opciones = opcionesDeFilas(q.data ? (q.data.filas as VentaGrupo[]) : [], nombre, valor)
  return (
    <select
      className="input"
      aria-label={titulo}
      value={valor?.valor ?? ''}
      disabled={!q.data}
      onChange={(e) => onElegir(opciones.find((o) => o.valor === e.target.value) ?? null)}
    >
      <option value="">{q.data ? 'Todos' : q.error ? 'No se pudo cargar la lista' : 'Cargando…'}</option>
      {opciones.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}
    </select>
  )
}

interface PanelProps {
  desde: string
  hasta: string
  filtros: FiltrosVentas
  onAplicar: (f: FiltrosVentas) => void
  onCerrar: () => void
}

/** El contenido del panel: se monta al abrirlo, así que parte siempre de lo que está aplicado. */
function PanelFiltros({ desde, hasta, filtros, onAplicar, onCerrar }: PanelProps) {
  const [b, setB] = useState<FiltrosVentas>(filtros)
  // Cada cambio se calcula sobre lo último que hay armado, no sobre lo de este pintado: dos toques seguidos no se pisan.
  const poner = (nombre: NombreFiltroVentas, v: FiltroVentasValor | null) => setB((cur) => conFiltro(cur, nombre, v))
  // Una forma de pago o un tipo a la vez: tocar la que está elegida la quita.
  const alternar = (nombre: NombreFiltroVentas, o: FiltroVentasValor) =>
    setB((cur) => conFiltro(cur, nombre, cur[nombre]?.valor === o.valor ? null : o))
  const aplicar = () => { onAplicar(b); onCerrar() }
  return (
    <form onSubmit={(e) => { e.preventDefault(); aplicar() }}>
      <Grupo titulo="Cliente">
        <SelectDeLista nombre="cliente" titulo="Cliente" desde={desde} hasta={hasta} valor={b.cliente} onElegir={(v) => poner('cliente', v)} />
      </Grupo>
      <Grupo titulo="Vendedor">
        <SelectDeLista nombre="vendedor" titulo="Vendedor" desde={desde} hasta={hasta} valor={b.vendedor} onElegir={(v) => poner('vendedor', v)} />
      </Grupo>
      <Grupo titulo="Caja">
        <SelectDeLista nombre="caja" titulo="Caja" desde={desde} hasta={hasta} valor={b.caja} onElegir={(v) => poner('caja', v)} />
      </Grupo>
      <Grupo titulo="Forma de pago">
        <div className="pc-opciones">
          {FORMAS_PAGO.map((o) => (
            <Opcion key={o.valor} activa={b.forma_pago?.valor === o.valor} onClick={() => alternar('forma_pago', o)}>{o.etiqueta}</Opcion>
          ))}
        </div>
      </Grupo>
      <Grupo titulo="Tipo de comprobante">
        <div className="pc-opciones">
          {TIPOS_COMPROBANTE.map((o) => (
            <Opcion key={o.valor} activa={b.tipo?.valor === o.valor} onClick={() => alternar('tipo', o)}>{o.etiqueta}</Opcion>
          ))}
        </div>
      </Grupo>
      <div className="pc-panel-pie">
        <button type="button" className="pc-link" onClick={() => setB(SIN_FILTROS)}>Limpiar filtros</button>
        <Btn variant="primary" size="sm" type="submit">Aplicar</Btn>
      </div>
    </form>
  )
}

export interface VentasFiltrosProps {
  /** El rango del reporte: de él salen las listas de cliente, vendedor y caja. */
  desde: string
  hasta: string
  /** Lo que está aplicado. */
  filtros: FiltrosVentas
  onAplicar: (f: FiltrosVentas) => void
  /** El panel lo controla quien lo usa: así los chips también pueden abrirlo. */
  abierto: boolean
  onAbierto: (abierto: boolean) => void
}

/** El botón Filtrar (con la cuenta de lo aplicado) y su panel. */
export function VentasFiltros({ desde, hasta, filtros, onAplicar, abierto, onAbierto }: VentasFiltrosProps) {
  const angosto = useMediaQuery('(max-width: 560px)')
  const n = contarFiltros(filtros)
  const boton = (
    <Btn variant="secondary" icon="sliders-horizontal" aria-haspopup="dialog" aria-expanded={abierto} onClick={angosto ? () => onAbierto(true) : undefined}>
      Filtrar{n > 0 && <span className="pc-contador">{n}</span>}
    </Btn>
  )
  if (angosto) {
    return (
      <>
        {boton}
        {abierto && (
          <Drawer title="Filtrar ventas" width={420} onClose={() => onAbierto(false)}>
            <PanelFiltros desde={desde} hasta={hasta} filtros={filtros} onAplicar={onAplicar} onCerrar={() => onAbierto(false)} />
          </Drawer>
        )}
      </>
    )
  }
  return (
    <Popover trigger={boton} open={abierto} onOpenChange={onAbierto} width={340} label="Filtrar ventas">
      {(cerrar) => <PanelFiltros desde={desde} hasta={hasta} filtros={filtros} onAplicar={onAplicar} onCerrar={cerrar} />}
    </Popover>
  )
}

export interface ChipsVentasProps {
  filtros: FiltrosVentas
  onCambiar: (f: FiltrosVentas) => void
  onAbrir: () => void
  onLimpiar: () => void
}

/** Un chip por filtro aplicado: su texto abre el panel y la × lo quita. Sin filtros no pinta nada. */
export function ChipsVentas({ filtros, onCambiar, onAbrir, onLimpiar }: ChipsVentasProps) {
  const chips = chipsDe(filtros)
  if (chips.length === 0) return null
  return (
    <div className="pc-chips">
      {chips.map((c) => (
        <span key={c.nombre} className="pc-chip">
          <button type="button" className="pc-chip-texto" onClick={onAbrir}>{c.texto}</button>
          <button type="button" className="pc-chip-x" aria-label={`Quitar ${c.texto}`} onClick={() => onCambiar(c.sin)}>
            <Icon name="x" size={12} />
          </button>
        </span>
      ))}
      <span className="toolbar-spacer" />
      <button type="button" className="pc-link" onClick={onLimpiar}>Limpiar filtros</button>
    </div>
  )
}
