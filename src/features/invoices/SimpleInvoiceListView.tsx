import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  Icon, Btn, Badge, RefreshButton, Money, Card, Modal, PageHead, Pagination,
  EmptyState, LoadingState, ErrorState, TblWrap,
} from '@/components/ui'
import { ApiError, listFacturasSimples, deleteFacturaSimple, getFacturaSimplePdf } from '@/api'
import type { FacturaSimpleRow, FormatoImpresion } from '@/api'
import { CeldaFechaBorrador, CeldaNumeroBorrador, useEliminarBorrador } from '@/features/borradores/PiezasBorrador'
import { useBorradoresDe } from '@/features/borradores/useBorradores'
import { useApiQuery } from '@/hooks/useApiQuery'
import { mostrarBorradores } from '@/lib/borradores'
import { presentDocument } from '@/lib/file'
import { useAnchoTirilla } from '@/stores/impresora'
import { imprimirRecibo } from './imprimirRecibo'
import { borradorRef, type Nav } from '@/config/navigation'

const PAGE_SIZES = [10, 25, 50]
const SEARCH_DEBOUNCE_MS = 350

function fecha(v: string | number): string {
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? (typeof v === 'string' ? v : '—') : d.toLocaleDateString('es-DO')
}

function cliente(f: FacturaSimpleRow): string {
  return f.client_name || f.company_name || `Cliente #${f.client_id ?? '—'}`
}

/* FISCALO — Facturas simples: listado (GET /api/facturas-simples).
   Documentos internos, sin e-NCF ni NCF fiscal: no van a la DGII ni al 607. */
export function SimpleInvoiceListView({ nav }: { nav: Nav }) {
  const queryClient = useQueryClient()
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(PAGE_SIZES[0])
  const [input, setInput] = useState('')
  const [query, setQuery] = useState('')
  const [confirmDel, setConfirmDel] = useState<FacturaSimpleRow | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [pdfBusy, setPdfBusy] = useState<number | null>(null)
  const anchoTirilla = useAnchoTirilla()

  // Búsqueda servida por el backend: se fija al dejar de teclear y vuelve a la
  // página 1. Enter la dispara al instante.
  useEffect(() => {
    const t = setTimeout(() => {
      const q = input.trim()
      if (q !== query) { setQuery(q); setPage(1) }
    }, SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(t)
  }, [input, query])

  const { data, error, loading, fetching, reload } = useApiQuery(
    ['facturas-simples', 'list', { page, pageSize, query }],
    () => listFacturasSimples({ page, pageSize, query }),
    { keepPrevious: true },
  )

  const rows = data?.items ?? []
  const total = data?.total ?? null
  const totalPages = data?.totalPages ?? null
  const searching = fetching && !loading
  const sumaPagina = rows.reduce((c, f) => c + Number(f.total ?? 0), 0)

  // Los borradores guardados en este equipo van arriba, solo en la primera página y sin búsqueda. No son facturas: no entran
  // en el subtítulo, la paginación ni el total de la página (sumaPagina sigue sumando solo lo que trae el servidor). Esta lista
  // no tiene más filtro que la búsqueda y arranca sin ella (page 1, input y query vacíos): ningún valor inicial que descontar.
  const borradores = useBorradoresDe('factura_simple')
  const { pedirEliminar, modalEliminar } = useEliminarBorrador('factura_simple')
  const verBorradores = borradores.length > 0 && mostrarBorradores({
    pagina: page,
    hayFiltro: input.trim() !== '' || query !== '',
  })

  const changePageSize = (n: number) => { setPageSize(n); setPage(1) }

  const verPdf = async (f: FacturaSimpleRow, formato: FormatoImpresion = 'carta') => {
    setPdfBusy(f.id)
    try {
      // La tirilla va derecho a imprimir; la hoja se abre para verla.
      if (formato === 'pos') {
        if (!(await imprimirRecibo({ tipo: 'simple', id: f.id }))) toast.info('Recibo abierto: imprímelo con Ctrl+P.')
      } else {
        presentDocument(await getFacturaSimplePdf(f.id))
      }
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'No se pudo generar el PDF.')
    } finally {
      setPdfBusy(null)
    }
  }

  const borrar = async () => {
    if (!confirmDel) return
    setDeleting(true)
    try {
      await deleteFacturaSimple(confirmDel.id)
      toast.success(`Factura ${confirmDel.no_factura} eliminada.`)
      setConfirmDel(null)
      // Eliminarla devuelve la existencia: el catálogo y el inventario en caché ya no son los de antes.
      void queryClient.invalidateQueries({ queryKey: ['products'] })
      void queryClient.invalidateQueries({ queryKey: ['inventario'] })
      await queryClient.invalidateQueries({ queryKey: ['facturas-simples'] })
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'No se pudo eliminar la factura.')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="page">
      <PageHead
        title="Facturas simples"
        sub={total != null ? `${total} documentos internos` : 'Documentos internos, sin valor fiscal'}
        actions={
          <>
            <RefreshButton onRefresh={() => reload()} />
            <Btn variant="primary" icon="plus" onClick={() => nav('factura-simple-nueva')}>
              Nueva factura simple
            </Btn>
          </>
        }
      />

      <Card className="mb-md">
        <div className="row gap-sm" style={{ alignItems: 'flex-start' }}>
          <Icon name="info" size={16} style={{ color: 'var(--text-3)', marginTop: 2 }} />
          <span className="text-sm muted">
            Estas facturas no se envían a la DGII: no llevan e-NCF ni NCF fiscal y no
            entran en el reporte 607. Para un comprobante fiscal, emite una factura
            electrónica desde Facturación.
          </span>
        </div>
      </Card>

      <div className="toolbar">
        <form className="search-input" onSubmit={(e) => { e.preventDefault(); setQuery(input.trim()); setPage(1) }}>
          <Icon name={searching ? 'loader' : 'search'} className={searching ? 'spin' : undefined} />
          <input
            placeholder="Buscar por número, cliente o artículo…"
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
        </form>
        {query && (
          <button type="button" className="filter-chip" onClick={() => { setInput(''); setQuery(''); setPage(1) }}>
            <Icon name="x" />Limpiar
          </button>
        )}
      </div>

      {!loading && !error && rows.length > 0 && (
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
        {loading ? (
          <LoadingState rows={7} />
        ) : error ? (
          <ErrorState title="No se pudieron cargar las facturas simples" onRetry={reload}>{error}</ErrorState>
        ) : rows.length === 0 && !verBorradores ? (
          <EmptyState
            icon="file"
            title="No hay facturas simples"
            action={
              <Btn variant="primary" icon="plus" onClick={() => nav('factura-simple-nueva')}>
                Crear factura simple
              </Btn>
            }
          >
            {query ? `Sin resultados para "${query}".` : 'Aún no has creado ninguna.'}
          </EmptyState>
        ) : (
          <TblWrap>
            <table className="tbl">
              {/* En una ventana angosta se pliega la fecha (pl-1): ver TblWrap. */}
              <thead>
                <tr>
                  <th>Número</th><th>Cliente</th><th className="pl-1">Fecha</th>
                  <th className="num">Total</th><th style={{ width: 108 }}></th>
                </tr>
              </thead>
              <tbody>
                {/* Borradores de este equipo, primero. Mismas celdas que una fila (y las mismas clases de plegado): el clic
                    abre el borrador, y la papelera lo elimina con confirmación sin abrirlo. */}
                {verBorradores && borradores.map((b) => (
                  <tr className="bd-fila" key={'b-' + b.id} onClick={() => nav('factura-simple-nueva', borradorRef('factura_simple', b.id))}>
                    <td><CeldaNumeroBorrador /></td>
                    <td><span className={'cell-main' + (b.cliente ? '' : ' muted')} title={b.cliente ?? undefined}>{b.cliente ?? 'Sin cliente'}</span></td>
                    <td className="muted text-sm pl-1"><CeldaFechaBorrador fecha={fecha(b.guardadoEn)} guardadoEn={b.guardadoEn} /></td>
                    <td className="num fw6">{b.total != null ? <Money value={b.total} cur={false} /> : <span className="muted-3">—</span>}</td>
                    <td onClick={(e) => e.stopPropagation()}>
                      <div className="row gap-xs">
                        <Btn
                          variant="ghost" size="sm" icon="trash-2"
                          onClick={() => pedirEliminar(b)}
                          aria-label={'Eliminar borrador de ' + (b.cliente ?? 'sin cliente')}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
                {rows.map((f) => {
                  // La venta de respaldo del POS no se edita ni se elimina (el API responde 409):
                  // se puede ver e imprimir, nada más.
                  const esPos = !!f.pos_idempotency_key
                  return (
                    <tr key={f.id} onClick={esPos ? undefined : () => nav('factura-simple-editar', { kind: 'factura-simple', id: f.id })}>
                      <td>
                        <span className="mono text-sm fw6">{f.no_factura}</span>
                        {esPos && <> <Badge tone="info">Venta del POS</Badge></>}
                        {f.description && <div className="cell-desc" title={f.description}>{f.description}</div>}
                      </td>
                      <td>
                        <span className="cell-main" title={cliente(f)}>{cliente(f)}</span>
                        {f.company_name && f.client_name !== f.company_name && (
                          <div className="cell-sub" title={f.company_name}>{f.company_name}</div>
                        )}
                      </td>
                      <td className="muted text-sm pl-1">{fecha(f.date)}</td>
                      <td className="num fw6"><Money value={Number(f.total ?? 0)} cur={false} /></td>
                      <td onClick={(e) => e.stopPropagation()}>
                        <div className="row gap-xs">
                          <Btn
                            variant="ghost" size="sm" icon="download"
                            onClick={() => void verPdf(f)}
                            disabled={pdfBusy === f.id}
                            aria-label={`Ver PDF de ${f.no_factura}`}
                          />
                          <Btn
                            variant="ghost" size="sm" icon="printer"
                            onClick={() => void verPdf(f, 'pos')}
                            disabled={pdfBusy === f.id}
                            aria-label={`Imprimir recibo de ${anchoTirilla} mm de ${f.no_factura}`}
                          />
                          {!esPos && (
                            <Btn
                              variant="ghost" size="sm" icon="trash-2"
                              onClick={() => setConfirmDel(f)}
                              aria-label={`Eliminar ${f.no_factura}`}
                            />
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
              {/* Sin facturas (solo borradores) no hay total de página que mostrar. */}
              {rows.length > 0 && (
                <tfoot>
                  {/* Una celda por columna que se pliega (la etiqueta abarca Número y Cliente): ver TblWrap. */}
                  <tr style={{ background: 'var(--surface-2)' }}>
                    <td colSpan={2} className="fw6 text-sm" style={{ padding: '11px 14px' }}>
                      Total en esta página ({rows.length})
                    </td>
                    <td className="pl-1"></td>
                    <td className="num fw6" style={{ padding: '11px 14px' }}>
                      <Money value={sumaPagina} cur={false} />
                    </td>
                    <td></td>
                  </tr>
                </tfoot>
              )}
            </table>
          </TblWrap>
        )}
      </Card>

      {!loading && !error && (rows.length > 0 || page > 1) && (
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

      {confirmDel && (
        <Modal
          title="Eliminar factura simple"
          icon="trash-2"
          onClose={() => setConfirmDel(null)}
          footer={
            <>
              <Btn variant="secondary" onClick={() => setConfirmDel(null)}>Cancelar</Btn>
              <Btn variant="danger" onClick={() => void borrar()} disabled={deleting}>
                {deleting ? 'Eliminando…' : 'Eliminar'}
              </Btn>
            </>
          }
        >
          <p className="text-sm">
            Se eliminará la factura <strong>{confirmDel.no_factura}</strong> de{' '}
            {cliente(confirmDel)} y sus líneas. Esta acción no se puede deshacer.
          </p>
        </Modal>
      )}

      {/* A nivel de página, fuera de la tabla: un clic en el diálogo no debe llegar a la fila (que abre el borrador). */}
      {modalEliminar}
    </div>
  )
}
