// La barra de acciones en lote de Productos y servicios: ocupa el lugar de la fila de chips mientras hay filas marcadas.
// Solo dice cuántas hay y ofrece las acciones; lo que hacen (y sus avisos) lo resuelve quien la usa.
import { Btn, Dropdown, MenuItem } from '@/components/ui'

export interface ProductosBarraProps {
  cantidad: number
  categorias: { id: number; nombre: string }[]
  /** Hay una acción en curso: los botones se apagan hasta que termine. */
  ocupado: boolean
  onActivar: () => void
  onDesactivar: () => void
  onCategoria: (id: number | null) => void
  onEliminar: () => void
  onQuitar: () => void
}

export function ProductosBarra({ cantidad, categorias, ocupado, onActivar, onDesactivar, onCategoria, onEliminar, onQuitar }: ProductosBarraProps) {
  return (
    <div className="pc-lote" role="toolbar" aria-label="Acciones sobre los productos marcados">
      <span className="pc-lote-n" role="status">{`${cantidad} ${cantidad === 1 ? 'seleccionado' : 'seleccionados'}`}</span>
      <Btn size="sm" icon="check" disabled={ocupado} onClick={onActivar}>Activar</Btn>
      <Btn size="sm" icon="ban" disabled={ocupado} onClick={onDesactivar}>Desactivar</Btn>
      <Dropdown
        align="left"
        width={220}
        trigger={<Btn size="sm" icon="tag" iconRight="chevron-down" disabled={ocupado} aria-haspopup="menu">Categoría</Btn>}
      >
        {/* Con muchas categorías el menú se desplaza solo: la lista no empuja "Sin categoría" fuera de la pantalla. */}
        <div className="pc-menu-cats">
          {categorias.map((c) => <MenuItem key={c.id} onClick={() => onCategoria(c.id)}>{c.nombre}</MenuItem>)}
        </div>
        <MenuItem onClick={() => onCategoria(null)}>Sin categoría</MenuItem>
      </Dropdown>
      <Btn size="sm" variant="danger" icon="trash-2" disabled={ocupado} onClick={onEliminar}>Eliminar</Btn>
      <span className="toolbar-spacer" />
      <button type="button" className="pc-link" onClick={onQuitar}>Quitar selección</button>
    </div>
  )
}
