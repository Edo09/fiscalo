import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Icon, Btn, RefreshButton, Card, PageHead, Pagination, LoadingState, ErrorState, EmptyState } from '@/components/ui'
import { listProducts, mapProductRowConRegla } from '@/api'
import type { Nav } from '@/config/navigation'
import { useInventarioEstricto } from '@/features/inventory/useInventarioEstricto'
import { useApiQuery } from '@/hooks/useApiQuery'
import type { NumeroLista } from '@/lib/listasPrecio'
import {
  FILTROS_INICIALES, PAGE_SIZES, esVistaInicial, ordenSiguiente, paginaTrasCambio, parametrosDeLista,
  type CampoOrden, type VistaProductos,
} from '@/lib/productosLista'
import { ProductFormModal } from './ProductFormModal'
import { ProductosTabla } from './ProductosTabla'
import type { Producto } from '@/types/domain'

const VISTA_INICIAL: VistaProductos = { filtros: FILTROS_INICIALES, busqueda: '', orden: null, lista: 1, page: 1, pageSize: 25 }
const BUSQUEDA_MS = 300

/* FISCALO — Productos y servicios (GET /api/products) */
export function ProductsView({ nav }: { nav: Nav }) {
  const queryClient = useQueryClient()
  const [vista, setVista] = useState<VistaProductos>(VISTA_INICIAL)
  const [escrito, setEscrito] = useState('')
  const [modal, setModal] = useState<{ product: Producto | null } | null>(null)

  // Cualquier cambio de lo que se ve (búsqueda, filtros, orden, lista, tamaño de página) vuelve a la página 1:
  // la que se estaba mirando puede ya no existir. Solo el paginador cambia la página sin más.
  const cambiar = (c: Partial<VistaProductos>) => setVista((v) => ({ ...v, ...c, page: 1 }))
  const irAPagina = (page: number) => setVista((v) => ({ ...v, page }))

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
  const { data, error, loading, fetching, reload } = useApiQuery(
    ['products', 'catalogo', params],
    () => listProducts(params),
    { keepPrevious: true },
  )

  // Con "Bloquear ventas sin existencia" activo, un Bien con la existencia en blanco se ve como 0 y Agotado: es lo que
  // hace el bloqueo, y la lista tiene que decir lo mismo que el API.
  const estricto = useInventarioEstricto() === true
  const rows = (data?.items ?? []).map((r) => mapProductRowConRegla(r, estricto))
  const total = data?.total ?? rows.length
  const totalPages = data?.totalPages ?? null
  const inicial = esVistaInicial(vista.filtros) && vista.busqueda === ''

  // Si el total baja (se eliminó lo último de la última página) y la página ya no existe, se vuelve a la última.
  useEffect(() => {
    if (!data) return
    const hasta = paginaTrasCambio(vista.page, data.total ?? 0, vista.pageSize)
    if (hasta !== vista.page) setVista((v) => ({ ...v, page: hasta }))
  }, [data, vista.page, vista.pageSize])

  return (
    <div className="page">
      <PageHead title="Productos y servicios"
        sub={inicial
          ? `${total} ${total === 1 ? 'artículo' : 'artículos'} en el catálogo`
          : `${total} ${total === 1 ? 'resultado' : 'resultados'}`}
        actions={<><RefreshButton onRefresh={reload} /><Btn variant="primary" icon="plus" onClick={() => setModal({ product: null })}>Nuevo producto</Btn></>} />

      <Card noPad>
        <div className="toolbar pc-barra">
          <div className="search-input">
            <Icon name="search" />
            <input placeholder="Buscar por nombre, SKU o categoría…" value={escrito} onChange={(e) => setEscrito(e.target.value)} />
            {fetching && !loading && <Icon name="loader" className="spin" />}
          </div>
          <span className="toolbar-spacer" />
          <label className="pc-lista">
            Lista de precios
            <select className="input" value={vista.lista} onChange={(e) => cambiar({ lista: Number(e.target.value) as NumeroLista })}>
              {([1, 2, 3, 4] as const).map((n) => <option key={n} value={n}>{`Precio ${n}`}</option>)}
            </select>
          </label>
        </div>

        {loading ? (
          <LoadingState rows={8} />
        ) : error ? (
          <ErrorState title="No se pudieron cargar los productos" onRetry={reload}>{error}</ErrorState>
        ) : rows.length === 0 ? (
          <EmptyState icon="package" title={inicial ? 'No hay productos' : 'Sin resultados'}>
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
          onSaved={() => { void queryClient.invalidateQueries({ queryKey: ['products'] }) }}
        />
      )}
    </div>
  )
}
