import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Icon, Btn, RefreshButton, Card, Modal, PageHead, Pagination, LoadingState, ErrorState, EmptyState } from '@/components/ui'
import { listCategories, listProductsCatalogo, listWarehouses, mapProductRowConRegla } from '@/api'
import type { Nav } from '@/config/navigation'
import { useInventarioEstricto } from '@/features/inventory/useInventarioEstricto'
import { useApiQuery } from '@/hooks/useApiQuery'
import type { NumeroLista } from '@/lib/listasPrecio'
import {
  FILTROS_INICIALES, PAGE_SIZES, conFiltros, conLista, esVistaInicial, esVistaPorReabastecer, ordenSiguiente, paginaTrasCambio,
  parametrosDeLista, respuestaContradice, respuestaVigente, vistaPorReabastecer,
  type CampoOrden, type FiltrosProductos, type VistaProductos,
} from '@/lib/productosLista'
import { ProductFormModal } from './ProductFormModal'
import { ProductosBarra } from './ProductosBarra'
import { ChipsFiltros, ProductosFiltros } from './ProductosFiltros'
import { ProductosTabla } from './ProductosTabla'
import { useAccionesProductos } from './useAccionesProductos'
import type { Producto } from '@/types/domain'

const VISTA_INICIAL: VistaProductos = { filtros: FILTROS_INICIALES, busqueda: '', orden: null, lista: 1, page: 1, pageSize: 25 }
/** Los filtros del enlace "N por reabastecer", para vigilar también su respuesta. */
const FILTROS_POR_REABASTECER = vistaPorReabastecer(VISTA_INICIAL).filtros
const BUSQUEDA_MS = 300

/* FISCALO — Productos y servicios (GET /api/products) */
export function ProductsView({ nav }: { nav: Nav }) {
  const queryClient = useQueryClient()
  const [vista, setVista] = useState<VistaProductos>(VISTA_INICIAL)
  const [escrito, setEscrito] = useState('')
  const [panelAbierto, setPanelAbierto] = useState(false)
  const [modal, setModal] = useState<{ product: Producto | null } | null>(null)
  const [seleccionIds, setSeleccionIds] = useState<ReadonlySet<number>>(new Set())
  const [porEliminar, setPorEliminar] = useState<number[] | null>(null)

  // La selección vale solo para la vista donde se marcó: cualquier cambio de búsqueda, filtros, orden, lista, tamaño de página
  // o página la suelta. Se ajusta al pintar (no en un efecto) para que no haya un cuadro con la barra de la vista anterior.
  const claveVista = JSON.stringify(vista)
  const [claveSeleccion, setClaveSeleccion] = useState(claveVista)
  if (claveSeleccion !== claveVista) {
    setClaveSeleccion(claveVista)
    setSeleccionIds(new Set())
  }
  const limpiarSeleccion = () => setSeleccionIds(new Set())

  // Lo que cambia QUÉ se lista o EN QUÉ ORDEN (el orden y el tamaño de página; la búsqueda lo hace aparte, abajo) vuelve a la página 1:
  // la que se estaba mirando ya no dice nada. Los filtros (también al quitar un chip) y la lista de precios (si no se ordena por precio)
  // dejan la página donde está: quien está en la 2 y filtra no pierde su lugar, y si con los filtros nuevos esa página ya no existe,
  // más abajo se pasa a la última. Solo el paginador cambia la página sin más.
  const cambiar = (c: Partial<VistaProductos>) => setVista((v) => ({ ...v, ...c, page: 1 }))
  const irAPagina = (page: number) => setVista((v) => ({ ...v, page }))
  const aplicarFiltros = (f: FiltrosProductos) => setVista((v) => conFiltros(v, f))
  const limpiar = () => {
    setEscrito('')
    cambiar({ filtros: FILTROS_INICIALES, busqueda: '' })
  }

  // La búsqueda va al servidor (el catálogo tiene cientos de artículos): se espera a que se deje de teclear.
  useEffect(() => {
    const t = setTimeout(() => {
      const b = escrito.trim()
      setVista((v) => (v.busqueda === b ? v : { ...v, busqueda: b, page: 1 }))
    }, BUSQUEDA_MS)
    return () => clearTimeout(t)
  }, [escrito])

  // Clave propia: no es la compartida con los selectores de producto de facturas y cotizaciones (['products', 'list']),
  // que piden otra cosa. Las dos cuelgan de ['products'], así que guardar un producto refresca ambas.
  const params = parametrosDeLista(vista)
  const claveConsulta = JSON.stringify(params)
  // La respuesta lleva la clave de la consulta que la pidió: con keepPrevious, mientras llega la nueva queda a la vista la de antes
  // (la tabla no parpadea), y esa no debe juzgarse con los filtros de ahora (la alarma del servidor viejo) ni pintarse como el
  // vacío de esta vista.
  const { data: respuesta, error, loading, fetching, reload } = useApiQuery(
    ['products', 'catalogo', params],
    async () => ({ clave: claveConsulta, respuesta: await listProductsCatalogo(params) }),
    { keepPrevious: true },
  )
  const data = respuesta?.respuesta
  const vigente = respuestaVigente(respuesta, claveConsulta)

  // Categorías y almacenes para el panel y los nombres de los chips (misma clave que el formulario de producto: caché compartida).
  const categorias = useApiQuery(['categories', 'list'], () => listCategories({ pageSize: 100 }))
  const almacenes = useApiQuery(['warehouses', 'list'], () => listWarehouses({ pageSize: 100 }))
  const opcionesCat = (categorias.data?.items ?? []).map((c) => ({ id: c.id, nombre: c.nombre || '—' }))
  const opcionesAlm = (almacenes.data?.items ?? []).map((w) => ({ id: w.id, nombre: w.nombre || '—' }))
  const nombres = {
    categorias: new Map(opcionesCat.map((c) => [c.id, c.nombre] as const)),
    almacenes: new Map(opcionesAlm.map((a) => [a.id, a.nombre] as const)),
  }

  // El enlace "N por reabastecer": los activos agotados o bajos de TODO el catálogo (no cambia con la búsqueda ni los filtros).
  const porReabastecer = useApiQuery(['products', 'por-reabastecer'], () => listProductsCatalogo({ pageSize: 1, activo: 1, existencia: ['agotado', 'bajo'] }))
  const nReabastecer = porReabastecer.data?.total ?? 0

  // Con "Bloquear ventas sin existencia" activo, un Bien con la existencia en blanco se ve como 0 y Agotado: es lo que
  // hace el bloqueo, y la lista tiene que decir lo mismo que el API.
  const estricto = useInventarioEstricto() === true
  const rows = (data?.items ?? []).map((r) => mapProductRowConRegla(r, estricto))
  // Las acciones tocan solo lo que de verdad cambia: necesitan saber qué productos están activos ahora (los de esta página).
  const estados = new Map(rows.map((r) => [Number(r.id), r.estado !== 'Inactivo'] as const))
  const acciones = useAccionesProductos({ alEscribir: limpiarSeleccion, estaActivo: (id) => estados.get(id) })
  // Solo cuentan las marcadas que se ven: lo que dice la barra ("3 seleccionados") es justo a lo que va a afectar una acción.
  const idsVisibles = new Set(rows.map((r) => Number(r.id)))
  const seleccion = new Set([...seleccionIds].filter((id) => idsVisibles.has(id)))
  const total = data?.total ?? rows.length
  const totalPages = data?.totalPages ?? null
  const inicial = esVistaInicial(vista.filtros) && vista.busqueda === ''
  // Un servidor anterior a los filtros los ignora: la pantalla no debe aparentar que está filtrada. Solo se juzga la respuesta de
  // esta consulta (no la de antes, que queda a la vista mientras llega); la del enlace de por reabastecer, que es una sola fila, igual.
  const contradice = vigente ? respuestaContradice(vista.filtros, vigente.items) : false
  const contradiceReabastecer = porReabastecer.data ? respuestaContradice(FILTROS_POR_REABASTECER, porReabastecer.data.items) : false
  const verReabastecer = nReabastecer > 0 && !esVistaPorReabastecer(vista.filtros, vista.busqueda) && !contradice && !contradiceReabastecer
  // Esperando la respuesta de esta consulta con la de antes vacía: ni el vacío de antes ni el "Sin resultados" de ahora son ciertos.
  const esperando = vigente === undefined && !error

  // Los ids de la ventana se eliminaron o no: de cualquier forma la ventana se cierra (el aviso lo da el toast).
  // Si otra acción de la barra seguía en curso (`false`), la ventana se queda.
  const confirmarEliminar = async (ids: number[]) => {
    if (await acciones.eliminarLote(ids)) setPorEliminar(null)
  }

  // Si la página que se pide ya no existe (con los filtros nuevos quedan menos resultados, o se eliminó lo último de la última página),
  // se pasa a la última. Se ajusta al pintar y no en un efecto: así la tabla vacía de una página que no existe, un "Sin resultados"
  // de un instante, no llega a pintarse. Solo se juzga la respuesta de esta consulta (`vigente`), no la de antes que `keepPrevious`
  // deja a la vista mientras llega la nueva.
  const paginaVigente = vigente ? paginaTrasCambio(vista.page, vigente.total ?? 0, vista.pageSize) : vista.page
  if (paginaVigente !== vista.page) setVista((v) => ({ ...v, page: paginaVigente }))

  return (
    <div className="page">
      <PageHead title="Productos y servicios"
        sub={(
          <>
            {inicial
              ? `${total} ${total === 1 ? 'artículo' : 'artículos'} en el catálogo`
              : `${total} ${total === 1 ? 'resultado' : 'resultados'}`}
            {verReabastecer && (
              <>
                {' · '}
                <button type="button" className="pc-link" onClick={() => { setEscrito(''); setVista(vistaPorReabastecer(vista)) }}>
                  {`${nReabastecer} por reabastecer`}
                </button>
              </>
            )}
          </>
        )}
        actions={<><RefreshButton onRefresh={reload} /><Btn variant="primary" icon="plus" onClick={() => setModal({ product: null })}>Nuevo producto</Btn></>} />

      {contradice && (
        <div className="card card-pad row gap-sm mb-md pc-aviso" role="alert">
          <Icon name="alert-triangle" size={16} />
          <span className="fw6 text-sm">El servidor todavía no tiene los filtros nuevos: las filas que ves no están filtradas. Avisa a soporte.</span>
        </div>
      )}

      <Card noPad>
        <div className="toolbar pc-barra">
          <div className="search-input">
            <Icon name="search" />
            <input placeholder="Buscar por nombre, SKU o categoría…" value={escrito} onChange={(e) => setEscrito(e.target.value)} />
            {fetching && !loading && <Icon name="loader" className="spin" />}
          </div>
          <ProductosFiltros
            filtros={vista.filtros}
            onAplicar={aplicarFiltros}
            categorias={opcionesCat}
            almacenes={opcionesAlm}
            abierto={panelAbierto}
            onAbierto={setPanelAbierto}
          />
          <span className="toolbar-spacer" />
          <label className="pc-lista">
            Lista de precios
            <select className="input" value={vista.lista} onChange={(e) => setVista((v) => conLista(v, Number(e.target.value) as NumeroLista))}>
              {([1, 2, 3, 4] as const).map((n) => <option key={n} value={n}>{`Precio ${n}`}</option>)}
            </select>
          </label>
        </div>
        {seleccion.size > 0 ? (
          <ProductosBarra
            cantidad={seleccion.size}
            categorias={opcionesCat}
            ocupado={acciones.ocupado}
            onActivar={() => void acciones.activarLote([...seleccion])}
            onDesactivar={() => void acciones.desactivarLote([...seleccion])}
            onCategoria={(id) => void acciones.categoriaLote([...seleccion], id)}
            onEliminar={() => setPorEliminar([...seleccion])}
            onQuitar={limpiarSeleccion}
          />
        ) : (
          <ChipsFiltros
            filtros={vista.filtros}
            nombres={nombres}
            hayBusqueda={vista.busqueda !== ''}
            onCambiar={aplicarFiltros}
            onAbrir={() => setPanelAbierto(true)}
            onLimpiar={limpiar}
          />
        )}

        {loading || (esperando && rows.length === 0) ? (
          <LoadingState rows={8} />
        ) : error ? (
          <ErrorState title="No se pudieron cargar los productos" onRetry={reload}>{error}</ErrorState>
        ) : rows.length === 0 ? (
          <EmptyState
            icon="package"
            title={inicial ? 'No hay productos' : 'Sin resultados'}
            action={inicial ? undefined : <Btn variant="secondary" onClick={limpiar}>Limpiar filtros</Btn>}
          >
            {vista.busqueda
              ? `Ningún producto coincide con «${vista.busqueda}».`
              : inicial
                ? 'Aún no hay productos activos en el catálogo.'
                : 'Ningún producto cumple lo que pediste.'}
          </EmptyState>
        ) : (
          <ProductosTabla
            filas={rows}
            lista={vista.lista}
            orden={vista.orden}
            onOrden={(campo: CampoOrden) => cambiar({ orden: ordenSiguiente(vista.orden, campo) })}
            onAbrir={(p) => setModal({ product: p })}
            seleccion={seleccion}
            onSeleccion={setSeleccionIds}
            onActivo={(p, activo) => void acciones.cambiarActivo(Number(p.id), activo)}
            onEliminar={(p) => acciones.eliminarUno(Number(p.id))}
            pendientes={acciones.pendientes}
          />
        )}
      </Card>

      {!loading && !error && (rows.length > 0 || vista.page > 1) && (
        <Pagination
          page={vista.page}
          totalPages={totalPages}
          total={total}
          pageSize={vista.pageSize}
          count={rows.length}
          onPage={irAPagina}
          onPageSize={(n) => cambiar({ pageSize: n })}
          pageSizeOptions={[...PAGE_SIZES]}
          className="mt-lg"
        />
      )}

      {modal && (
        <ProductFormModal
          product={modal.product}
          nav={nav}
          onClose={() => setModal(null)}
          onSaved={() => { limpiarSeleccion(); void queryClient.invalidateQueries({ queryKey: ['products'] }) }}
        />
      )}

      {porEliminar && (
        <Modal
          title={`¿Eliminar ${porEliminar.length} ${porEliminar.length === 1 ? 'producto' : 'productos'}?`}
          icon="trash-2"
          width={440}
          bloqueado={acciones.ocupado}
          onClose={() => setPorEliminar(null)}
          footer={(
            <>
              <Btn variant="ghost" disabled={acciones.ocupado} onClick={() => setPorEliminar(null)}>Cancelar</Btn>
              <Btn variant="danger" icon="trash-2" disabled={acciones.ocupado} onClick={() => void confirmarEliminar(porEliminar)}>
                {acciones.ocupado ? 'Eliminando…' : 'Eliminar'}
              </Btn>
            </>
          )}
        >
          <p className="text-sm">Esto no se puede deshacer. Si alguno no se puede eliminar, te lo diremos y podrás desactivarlo.</p>
        </Modal>
      )}
    </div>
  )
}
