/* FISCALO — Pagos a proveedores (GET /api/cuentas-pagar/pagos): lo ya pagado, filtrado por proveedor, factura y fecha.
   Salen los abonos a las cuentas por pagar, las compras de contado y los gastos; «Por pagar» es lo que todavía se debe.
   Reglas y contrato: api-gratex docs/modules/cuentas.md. */
import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Btn, Card, EmptyState, ErrorState, Icon, LoadingState, Money, PageHead, Pagination, RefreshButton, TblWrap } from '@/components/ui'
import type { ListarPagosParams, Pago } from '@/api'
import { aCentavos, esFechaReal, textoDinero } from '@/api/schemas/cobros'
import { Aviso } from '@/features/cobros/components/Aviso'
import { fechaCorta } from '@/features/cobros/format'
import '@/styles/cobros.css'
import '@/styles/cuentas.css'
import { crearCuentasKeys } from './claves'
import { AbonoModal } from './components/AbonoModal'
import { ArranqueAviso } from './components/ArranqueAviso'
import { MotivoModal } from './components/MotivoModal'
import { RegistrarPagoModal } from './components/RegistrarPagoModal'
import { filtroProveedor, puedeAnularPago, textoComoPago, valorProveedor } from './format'
import { useAnularAbono, useArranque, useListaPagos } from './hooks'

const TAMANOS = [10, 25, 50]
const BUSQUEDA_MS = 350

/** Una fecha completa y real; mientras se teclea el año, no. */
const fechaDeFiltro = (f: string): string | undefined => (esFechaReal(f) ? f : undefined)

function TablaPagos({ filas, onAnular }: { filas: Pago[]; onAnular: (p: Pago) => void }) {
  return (
    <TblWrap>
      <table className="tbl">
        {/* En una ventana angosta la fecha, la factura y la forma pasan bajo el nombre (pl-3): ver TblWrap. */}
        <thead>
          <tr>
            <th className="pl-3">Fecha</th><th>Proveedor</th><th className="pl-3">Factura</th><th className="pl-3">Cómo</th>
            <th className="num">Monto</th><th style={{ width: 90 }}></th>
          </tr>
        </thead>
        <tbody>
          {filas.map((p) => (
            <tr key={`${p.tipo}-${p.id}`} className={p.anulado ? 'pagos-anulado' : undefined} style={{ cursor: 'default' }}>
              <td className="pl-3"><span className="text-sm pagos-valor">{fechaCorta(p.fecha)}</span></td>
              <td>
                <span className="cell-main pagos-valor" title={p.proveedor.nombre}>{p.proveedor.nombre}</span>
                {p.proveedor.rnc && <div className="cell-sub mono">{p.proveedor.rnc}</div>}
                <div className="cell-sub pagos-movil mono">{p.documento}</div>
                <div className="cell-sub pagos-movil">{fechaCorta(p.fecha)} · {textoComoPago(p)}</div>
                {p.anulado && <div className="cell-sub">Anulado{p.anulado_motivo ? `: ${p.anulado_motivo}` : ''}</div>}
              </td>
              <td className="pl-3"><span className="cell-main mono pagos-valor" title={p.documento}>{p.documento}</span></td>
              <td className="pl-3">
                <span className="text-sm pagos-valor">{textoComoPago(p)}</span>
                {p.observaciones && <div className="cell-sub" title={p.observaciones}>{p.observaciones}</div>}
              </td>
              <td className="num fw6"><span className="pagos-valor"><Money value={p.monto} cur={false} /></span></td>
              <td style={{ textAlign: 'right' }}>
                {puedeAnularPago(p) && (
                  <button type="button" className="filter-chip" aria-label={`Anular el pago de ${p.documento}`} onClick={() => onAnular(p)}>Anular</button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </TblWrap>
  )
}

export function PagosView() {
  const queryClient = useQueryClient()
  const arranque = useArranque('pagar')
  const listo = arranque.data?.fecha_arranque != null

  const [proveedor, setProveedor] = useState('')
  const [texto, setTexto] = useState('')
  const [documento, setDocumento] = useState('')
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const [anular, setAnular] = useState<Pago | null>(null)
  // Registrar un pago: se elige la factura y después se abona.
  const [eligiendo, setEligiendo] = useState(false)
  const [abonoDe, setAbonoDe] = useState<number | null>(null)
  const anularAbono = useAnularAbono('pagar')

  // La búsqueda se fija al dejar de teclear, y vuelve a la primera página.
  useEffect(() => {
    const t = setTimeout(() => { setDocumento(texto.trim()); setPage(1) }, BUSQUEDA_MS)
    return () => clearTimeout(t)
  }, [texto])

  const params: ListarPagosParams = {
    page, pageSize, ...filtroProveedor(proveedor),
    documento: documento || undefined, desde: fechaDeFiltro(desde), hasta: fechaDeFiltro(hasta),
  }
  const rangoInvertido = params.desde !== undefined && params.hasta !== undefined && params.desde > params.hasta
  const lista = useListaPagos(params, listo && !rangoInvertido)
  const filas = lista.data?.filas ?? []
  const paginas = lista.data?.pagination ?? null
  const totales = lista.data?.totales
  const filtrado = proveedor !== '' || documento !== '' || desde !== '' || hasta !== ''

  const actualizar = () => queryClient.invalidateQueries({ queryKey: crearCuentasKeys('pagar').todo })
  const limpiar = () => { setProveedor(''); setTexto(''); setDocumento(''); setDesde(''); setHasta(''); setPage(1) }

  return (
    <div className="page page-wide">
      <PageHead
        title="Pagos a proveedores"
        sub="Lo que ya pagaste: abonos, compras de contado y gastos."
        actions={
          <>
            <RefreshButton onRefresh={actualizar} />
            <Btn variant="primary" icon="plus" onClick={() => setEligiendo(true)} disabled={!listo}>Registrar pago</Btn>
          </>
        }
      />

      {arranque.loading ? (
        <LoadingState rows={3} />
      ) : !arranque.data ? (
        <ErrorState title="No se pudieron cargar los pagos" onRetry={arranque.reload}>{arranque.error}</ErrorState>
      ) : (
        <>
          <ArranqueAviso tipo="pagar" arranque={arranque.data} />

          {listo && (
            <>
              {lista.data?.aviso && <Aviso tono="error">{lista.data.aviso}</Aviso>}

              <div className="toolbar">
                <select
                  className="select" style={{ width: 'auto', maxWidth: 300 }} aria-label="Proveedor" value={proveedor}
                  onChange={(e) => { setProveedor(e.target.value); setPage(1) }}
                >
                  <option value="">Todos los proveedores</option>
                  {(lista.data?.proveedores ?? []).map((p) => (
                    <option key={valorProveedor(p)} value={valorProveedor(p)}>{p.rnc ? `${p.nombre} · ${p.rnc}` : p.nombre}</option>
                  ))}
                </select>
                <div className="search-input">
                  <Icon name={lista.fetching && !lista.loading ? 'loader' : 'search'} className={lista.fetching && !lista.loading ? 'spin' : undefined} />
                  <input placeholder="Buscar por número de factura…" aria-label="Número de factura" value={texto} onChange={(e) => setTexto(e.target.value)} />
                </div>
                <label className="row gap-sm text-sm muted">
                  Desde
                  <input
                    className="input" type="date" style={{ maxWidth: 155 }} value={desde} max={hasta || undefined}
                    onChange={(e) => { setDesde(e.target.value); setPage(1) }}
                  />
                </label>
                <label className="row gap-sm text-sm muted">
                  Hasta
                  <input
                    className="input" type="date" style={{ maxWidth: 155 }} value={hasta} min={desde || undefined}
                    onChange={(e) => { setHasta(e.target.value); setPage(1) }}
                  />
                </label>
                {filtrado && <button type="button" className="filter-chip" onClick={limpiar}><Icon name="x" />Limpiar filtros</button>}
              </div>

              {rangoInvertido ? (
                <Aviso tono="error">La fecha «Desde» no puede ser posterior a «Hasta».</Aviso>
              ) : (
                <>
                  <Card noPad>
                    {lista.loading ? (
                      <LoadingState rows={6} />
                    ) : lista.error ? (
                      <ErrorState title="No se pudieron cargar los pagos" onRetry={lista.reload}>{lista.error}</ErrorState>
                    ) : filas.length === 0 ? (
                      <EmptyState
                        icon="credit-card" title={filtrado ? 'Ningún pago coincide' : 'Todavía no hay pagos'}
                        action={filtrado ? <Btn variant="secondary" icon="x" onClick={limpiar}>Limpiar filtros</Btn> : undefined}
                      >
                        {filtrado
                          ? 'Prueba con otro proveedor, factura o fecha.'
                          : 'Aquí aparecen los abonos a tus cuentas por pagar, las compras de contado y los gastos desde la fecha de arranque.'}
                      </EmptyState>
                    ) : (
                      <>
                        <TablaPagos filas={filas} onAnular={setAnular} />
                        {totales && (
                          <div className="pagos-totales">
                            <span>Pagado <b>{textoDinero(aCentavos(Number(totales.pagado)))}</b></span>
                            <span>Retenciones y notas de crédito <b>{textoDinero(aCentavos(Number(totales.no_monetario)))}</b></span>
                          </div>
                        )}
                      </>
                    )}
                  </Card>

                  {!lista.loading && !lista.error && (filas.length > 0 || page > 1) && (
                    <Pagination
                      page={page} totalPages={paginas?.totalPages ?? null} total={paginas?.total ?? null} pageSize={pageSize} count={filas.length}
                      onPage={setPage} onPageSize={(n) => { setPageSize(n); setPage(1) }} pageSizeOptions={TAMANOS}
                    />
                  )}
                </>
              )}
            </>
          )}
        </>
      )}

      <div className="cobros-capa-modal">
        {eligiendo && <RegistrarPagoModal onElegir={(id) => { setEligiendo(false); setAbonoDe(id) }} onClose={() => setEligiendo(false)} />}
        {abonoDe !== null && <AbonoModal key={abonoDe} tipo="pagar" cuentaId={abonoDe} onClose={() => setAbonoDe(null)} />}
        {anular && (
          <MotivoModal
            titulo="Anular pago" sub={`${textoDinero(aCentavos(anular.monto))} del ${fechaCorta(anular.fecha)} · ${anular.proveedor.nombre}`}
            aviso="El pago no se borra: queda a la vista, tachado, y la factura vuelve a deber ese monto."
            boton="Anular el pago"
            onConfirmar={async (motivo) => {
              const r = await anularAbono.mutateAsync({ abonoId: anular.id, motivo })
              toast.success(`Pago anulado. Saldo de ${anular.documento}: ${textoDinero(aCentavos(r.cuenta.saldo))}.`)
            }}
            onClose={() => setAnular(null)}
          />
        )}
      </div>
    </div>
  )
}
