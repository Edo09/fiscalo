// FISCALO — Listado de gastos de UNA categoría (compartido por dos vistas):
//   Gastos  -> categoria="gastos_menores"      (E43, auto-emisión)
//   Compras -> categoria="facturas_proveedores" (E41/E47 auto-emisión + E31/E33/E34 recibidos)
// GET /api/gastos?categoria=... + /api/gastos/stats (KPIs acotados a la categoría).
import { useEffect, useState } from 'react'
import { Icon, Btn, RefreshButton, Money, EstadoBadge, Card, KPI, EmptyState, LoadingState, ErrorState, PageHead, Pagination, TblWrap, type IconName } from '@/components/ui'
import { listGastos, getGastoStats } from '@/api'
import type { GastoCategoria, GastoRow, GastoTipo } from '@/api'
import { useApiQuery } from '@/hooks/useApiQuery'
import { CATEGORIA_TIPOS, gastoEstadoLabel, tipoLabel } from '@/config/gastos'
import type { Nav } from '@/config/navigation'
import { GastoDetailDrawer } from './GastoDetailDrawer'
import { EnviarGastoBtn } from './EnviarGastoBtn'
import { puedeEnviarDesdeListado } from './envioDiferido'
import { useEnvioDiferido } from './useEnvioDiferido'

const PAGE_SIZES = [10, 25, 50]
const SEARCH_DEBOUNCE_MS = 500

export interface GastosListadoProps {
  categoria: GastoCategoria
  title: string
  sub: string
  /** Etiqueta del botón de alta (ej. "Registrar gasto" / "Registrar compra"). */
  ctaLabel: string
  /** Icono del KPI principal y del estado vacío. */
  icon: IconName
  /** Para abrir la página de registro (ver GastoFormView). */
  nav: Nav
  /** La página de registro de esta categoría: «Registrar gasto» / «Registrar compra» van ahí. */
  vistaNueva: 'gasto-nuevo' | 'compra-nueva'
  /** El comprobante que acaba de guardar esa página: el listado abre su detalle al montarse. */
  creado?: GastoRow | null
}

export function GastosListado({ categoria, title, sub, ctaLabel, icon, nav, vistaNueva, creado = null }: GastosListadoProps) {
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(PAGE_SIZES[0])
  const [input, setInput] = useState('')
  const [query, setQuery] = useState('')
  // Recién registrado: se abre su detalle (el estado ante la DGII y, si no llegó, el aviso). Solo al montarse: la página de
  // registro termina aquí con un nav que reemplaza su entrada, y atrás/adelante no trae el payload (payloadAlVolver).
  const [detail, setDetail] = useState<GastoRow | null>(creado)
  // Si el API ya sabe enviar un comprobante guardado «Por emitir»: sin eso no hay botón verde en ninguna fila.
  const envioDiferido = useEnvioDiferido()

  // Búsqueda servida por el backend: al dejar de teclear (debounce) se fija la
  // consulta y se vuelve a la página 1. Enter la dispara al instante.
  useEffect(() => {
    const t = setTimeout(() => {
      const q = input.trim()
      if (q !== query) { setQuery(q); setPage(1) }
    }, SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(t)
  }, [input, query])

  const stats = useApiQuery(['gastos', 'stats'], () => getGastoStats())
  const list = useApiQuery(
    ['gastos', 'list', { page, pageSize, query, categoria }],
    () => listGastos({ page, pageSize, query, categoria }),
    { keepPrevious: true },
  )

  const rows = list.data?.items ?? []
  const total = list.data?.total ?? null
  const totalPages = list.data?.totalPages ?? null
  const totalSum = rows.reduce((a, g) => a + Number(g.total ?? 0), 0)
  const itbisSum = rows.reduce((a, g) => a + Number(g.itbis ?? 0), 0)

  // KPIs acotados a ESTA categoría (los stats globales traen por_categoria/por_tipo).
  const cat = (stats.data?.por_categoria ?? []).find((p) => p.categoria === categoria)
  const tiposCat = CATEGORIA_TIPOS[categoria]
  const tiposDistintos = (stats.data?.por_tipo ?? [])
    .filter((t) => tiposCat.includes(t.tipo_gasto as GastoTipo) && t.total > 0).length

  const submitSearch = () => { setQuery(input.trim()); setPage(1) }
  const clearSearch = () => { setInput(''); setQuery(''); setPage(1) }
  const changePageSize = (n: number) => { setPageSize(n); setPage(1) }
  const searching = list.fetching && !list.loading

  return (
    <div className="page page-wide">
      <PageHead title={title} sub={sub}
        actions={
          <>
            <RefreshButton onRefresh={() => Promise.all([list.reload(), stats.reload()])} />
            <Btn variant="primary" icon="plus" onClick={() => nav(vistaNueva)}>{ctaLabel}</Btn>
          </>
        } />

      <div className="kpi-grid" style={{ marginBottom: 16 }}>
        <KPI label="Registros" value={cat?.total ?? 0} icon={icon} iconBg="var(--warning-soft)" iconColor="var(--warning)" />
        <KPI label="Monto total" value={Number(cat?.monto_total ?? 0)} money icon="trending-down" iconBg="var(--danger-soft)" iconColor="var(--danger)" />
        <KPI label="ITBIS" value={Number(cat?.itbis_total ?? 0)} money icon="landmark" />
        <KPI label="Tipos distintos" value={tiposDistintos} icon="layers" />
      </div>

      <div className="toolbar">
        <form className="search-input" onSubmit={(e) => { e.preventDefault(); submitSearch() }}>
          <Icon name={searching ? 'loader' : 'search'} className={searching ? 'spin' : undefined} />
          <input placeholder="Buscar por NCF, RNC o proveedor…" value={input} onChange={(e) => setInput(e.target.value)} />
        </form>
        {query && <button type="button" className="filter-chip" onClick={clearSearch}><Icon name="x" />Limpiar</button>}
      </div>

      {!list.loading && !list.error && rows.length > 0 && (
        <Pagination
          compact
          page={page}
          totalPages={totalPages}
          total={total}
          pageSize={pageSize}
          count={rows.length}
          onPage={setPage}
          onPageSize={changePageSize}
          pageSizeOptions={PAGE_SIZES}
        />
      )}

      <Card noPad>
        {list.loading ? (
          <LoadingState rows={7} />
        ) : list.error ? (
          <ErrorState title="No se pudieron cargar los registros" onRetry={list.reload}>{list.error}</ErrorState>
        ) : rows.length === 0 ? (
          <EmptyState icon={icon} title="No hay registros aquí" action={<Btn variant="primary" icon="plus" onClick={() => nav(vistaNueva)}>{ctaLabel}</Btn>}>
            {query ? `Sin resultados para "${query}".` : 'Aún no se ha registrado nada en esta sección.'}
          </EmptyState>
        ) : (
          <TblWrap>
            <table className="tbl">
              {/* En una ventana angosta se pliegan primero el chevron (pl-1), luego el ITBIS (pl-2) y el NCF (pl-3): ver TblWrap. */}
              <thead>
                <tr>
                  <th>Tipo</th><th>Proveedor</th><th className="pl-3">NCF</th><th>Fecha</th>
                  <th className="num pl-2">ITBIS</th><th className="num">Total</th><th>Estado</th><th className="pl-1" style={{ width: 40 }}></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((g) => (
                  <tr key={g.id} onClick={() => setDetail(g)}>
                    <td><span className="ecf-tag">{g.tipo_gasto}</span><div className="cell-sub">{tipoLabel(g.tipo_gasto)}</div></td>
                    <td><span className="cell-main" title={g.nombre_proveedor ?? undefined}>{g.nombre_proveedor ?? '—'}</span><div className="cell-sub mono">{g.rnc_proveedor ?? '—'}</div></td>
                    <td className="mono text-xs muted pl-3">{g.ncf ?? '—'}</td>
                    <td className="muted text-sm">{g.fecha ?? '—'}</td>
                    <td className="num muted pl-2"><Money value={Number(g.itbis ?? 0)} cur={false} /></td>
                    <td className="num fw6"><Money value={Number(g.total ?? 0)} cur={false} /></td>
                    <td>
                      {envioDiferido && puedeEnviarDesdeListado(g) ? (
                        // «Por emitir»: el estado y, al lado, el botón verde (en una ventana angosta pasa abajo y no se corta).
                        <div className="row gap-sm" style={{ flexWrap: 'wrap' }}>
                          <EstadoBadge estado={gastoEstadoLabel(g.estado_dgii)} />
                          <EnviarGastoBtn gasto={g} size="sm" />
                        </div>
                      ) : g.estado_dgii ? (
                        <EstadoBadge estado={gastoEstadoLabel(g.estado_dgii)} />
                      ) : (
                        <span className="muted-3">—</span>
                      )}
                    </td>
                    <td className="pl-1"><Icon name="chevron-right" size={16} style={{ color: 'var(--text-3)' }} /></td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                {/* Una celda por columna que se pliega (la etiqueta abarca Tipo y Proveedor): ver TblWrap. */}
                <tr style={{ background: 'var(--surface-2)' }}>
                  <td colSpan={2} className="fw6 text-sm" style={{ padding: '11px 14px' }}>Total en esta página ({rows.length})</td>
                  <td className="pl-3"></td>
                  <td></td>
                  <td className="num fw6 pl-2" style={{ padding: '11px 14px' }}><Money value={itbisSum} cur={false} /></td>
                  <td className="num fw6" style={{ padding: '11px 14px' }}><Money value={totalSum} cur={false} /></td>
                  <td></td>
                  <td className="pl-1"></td>
                </tr>
              </tfoot>
            </table>
          </TblWrap>
        )}
      </Card>

      {!list.loading && !list.error && (rows.length > 0 || page > 1) && (
        <Pagination
          page={page}
          totalPages={totalPages}
          total={total}
          pageSize={pageSize}
          count={rows.length}
          onPage={setPage}
          onPageSize={changePageSize}
          pageSizeOptions={PAGE_SIZES}
        />
      )}

      {detail && <GastoDetailDrawer gasto={detail} onClose={() => setDetail(null)} />}
    </div>
  )
}
