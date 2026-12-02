// Filtros de Productos y servicios: el botón Filtrar con su panel (un Popover; en una ventana angosta, un Drawer) y la fila
// de chips con lo que está aplicado. Los cambios del panel se arman aparte y se aplican con «Aplicar» (o Enter); cerrarlo
// sin aplicar los descarta.
import { useState, useSyncExternalStore, type ReactNode } from 'react'
import { Btn, Drawer, Icon, Popover } from '@/components/ui'
import {
  ETIQUETA_ESTADO, ETIQUETA_EXISTENCIA, ETIQUETA_FALTA, ETIQUETA_TIPO, FILTROS_INICIALES, ORDEN_ESTADOS, ORDEN_EXISTENCIA,
  ORDEN_FALTA, ORDEN_TIPOS, chipsDe, contarFiltros, esVistaInicial, type FiltrosProductos,
} from '@/lib/productosLista'

interface Opcion { id: number; nombre: string }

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

const alternar = <T,>(valores: readonly T[], v: T): T[] => (valores.includes(v) ? valores.filter((x) => x !== v) : [...valores, v])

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

interface PanelProps {
  filtros: FiltrosProductos
  categorias: Opcion[]
  almacenes: Opcion[]
  onAplicar: (f: FiltrosProductos) => void
  onCerrar: () => void
}

/** El contenido del panel: se monta al abrirlo, así que parte siempre de lo que está aplicado. */
function PanelFiltros({ filtros, categorias, almacenes, onAplicar, onCerrar }: PanelProps) {
  const [b, setB] = useState<FiltrosProductos>(filtros)
  // Cada cambio se calcula sobre lo último que hay armado, no sobre lo de este pintado: dos toques seguidos no se pisan.
  const poner = (cambio: (cur: FiltrosProductos) => Partial<FiltrosProductos>) => setB((cur) => ({ ...cur, ...cambio(cur) }))
  const aplicar = () => { onAplicar(b); onCerrar() }
  return (
    <form onSubmit={(e) => { e.preventDefault(); aplicar() }}>
      <Grupo titulo="Estado">
        <div className="pc-opciones">
          {ORDEN_ESTADOS.map((e) => <Opcion key={e} activa={b.estado === e} onClick={() => poner(() => ({ estado: e }))}>{ETIQUETA_ESTADO[e]}</Opcion>)}
        </div>
      </Grupo>
      <Grupo titulo="Tipo">
        <div className="pc-opciones">
          {ORDEN_TIPOS.map((t) => <Opcion key={t} activa={b.tipos.includes(t)} onClick={() => poner((cur) => ({ tipos: alternar(cur.tipos, t) }))}>{ETIQUETA_TIPO[t]}</Opcion>)}
        </div>
      </Grupo>
      <Grupo titulo="Existencia">
        <div className="pc-opciones">
          {ORDEN_EXISTENCIA.map((x) => <Opcion key={x} activa={b.existencia.includes(x)} onClick={() => poner((cur) => ({ existencia: alternar(cur.existencia, x) }))}>{ETIQUETA_EXISTENCIA[x]}</Opcion>)}
        </div>
      </Grupo>
      {categorias.length > 0 && (
        <Grupo titulo="Categoría">
          <select className="input" aria-label="Categoría" value={b.categoryId ?? ''} onChange={(e) => poner(() => ({ categoryId: e.target.value === '' ? null : Number(e.target.value) }))}>
            <option value="">Todas</option>
            {categorias.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
        </Grupo>
      )}
      {almacenes.length > 1 && (
        <Grupo titulo="Almacén">
          <select className="input" aria-label="Almacén" value={b.warehouseId ?? ''} onChange={(e) => poner(() => ({ warehouseId: e.target.value === '' ? null : Number(e.target.value) }))}>
            <option value="">Todos</option>
            {almacenes.map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
          </select>
        </Grupo>
      )}
      <Grupo titulo="Falta información">
        <div className="pc-opciones">
          {ORDEN_FALTA.map((x) => <Opcion key={x} activa={b.falta.includes(x)} onClick={() => poner((cur) => ({ falta: alternar(cur.falta, x) }))}>{ETIQUETA_FALTA[x]}</Opcion>)}
        </div>
      </Grupo>
      <div className="pc-panel-pie">
        <button type="button" className="pc-link" onClick={() => setB(FILTROS_INICIALES)}>Limpiar filtros</button>
        <Btn variant="primary" size="sm" type="submit">Aplicar</Btn>
      </div>
    </form>
  )
}

export interface ProductosFiltrosProps {
  /** Lo que está aplicado. */
  filtros: FiltrosProductos
  onAplicar: (f: FiltrosProductos) => void
  categorias: Opcion[]
  almacenes: Opcion[]
  /** El panel lo controla quien lo usa: así los chips también pueden abrirlo. */
  abierto: boolean
  onAbierto: (abierto: boolean) => void
}

/** El botón Filtrar (con la cuenta de lo aplicado) y su panel. */
export function ProductosFiltros({ filtros, onAplicar, categorias, almacenes, abierto, onAbierto }: ProductosFiltrosProps) {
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
          <Drawer title="Filtrar productos" width={420} onClose={() => onAbierto(false)}>
            <PanelFiltros filtros={filtros} categorias={categorias} almacenes={almacenes} onAplicar={onAplicar} onCerrar={() => onAbierto(false)} />
          </Drawer>
        )}
      </>
    )
  }
  return (
    <Popover trigger={boton} open={abierto} onOpenChange={onAbierto} width={340} label="Filtrar productos">
      {(cerrar) => <PanelFiltros filtros={filtros} categorias={categorias} almacenes={almacenes} onAplicar={onAplicar} onCerrar={cerrar} />}
    </Popover>
  )
}

export interface ChipsFiltrosProps {
  filtros: FiltrosProductos
  nombres: Parameters<typeof chipsDe>[1]
  hayBusqueda: boolean
  onCambiar: (f: FiltrosProductos) => void
  onAbrir: () => void
  onLimpiar: () => void
}

/** Un chip por filtro aplicado (el de Estado siempre está): su texto abre el panel y la × lo quita. */
export function ChipsFiltros({ filtros, nombres, hayBusqueda, onCambiar, onAbrir, onLimpiar }: ChipsFiltrosProps) {
  return (
    <div className="pc-chips">
      {chipsDe(filtros, nombres).map((c) => (
        <span key={c.clave} className="pc-chip">
          <button type="button" className="pc-chip-texto" onClick={onAbrir}>{c.etiqueta}</button>
          {c.clave !== 'estado' && (
            <button type="button" className="pc-chip-x" aria-label={`Quitar ${c.etiqueta}`} onClick={() => onCambiar(c.sin)}>
              <Icon name="x" size={12} />
            </button>
          )}
        </span>
      ))}
      <span className="toolbar-spacer" />
      {(!esVistaInicial(filtros) || hayBusqueda) && <button type="button" className="pc-link" onClick={onLimpiar}>Limpiar filtros</button>}
    </div>
  )
}
