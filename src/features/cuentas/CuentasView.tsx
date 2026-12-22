/* FISCALO — Cuentas por cobrar y por pagar, documento por documento: /api/cuentas-cobrar y /api/cuentas-pagar.
   Las cuentas salen solas de las facturas a crédito, las compras a crédito y los e-CF recibidos desde la fecha de arranque;
   lo anterior entra como saldo inicial. Reglas y contrato: api-gratex docs/modules/cuentas.md. Las dos pantallas tienen
   el mismo cuerpo con distinto `tipo`. */
import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Btn, Card, EmptyState, ErrorState, Icon, LoadingState, PageHead, Pagination, RefreshButton } from '@/components/ui'
import type { Cuenta, ListarCuentasParams, TerceroCuenta, TipoCuenta } from '@/api'
import { Aviso } from '@/features/cobros/components/Aviso'
import { hoyLocal } from '@/lib/date'
import '@/styles/cobros.css'
import '@/styles/cuentas.css'
import { crearCuentasKeys } from './claves'
import { AbonoModal } from './components/AbonoModal'
import { ArranqueAviso } from './components/ArranqueAviso'
import { CuentaDrawer } from './components/CuentaDrawer'
import { EstadoCuentaPanel } from './components/EstadoCuentaPanel'
import { ResumenCuentas } from './components/ResumenCuentas'
import { SaldoInicialModal } from './components/SaldoInicialModal'
import { TablaCuentas } from './components/TablaCuentas'
import { ESTADOS_FILTRO, TEXTOS, terceroDe } from './format'
import { useArranque, useListaCuentas } from './hooks'

const TAMANOS = [10, 25, 50]
const BUSQUEDA_MS = 350

/** Lo que se le debe a la empresa (/api/cuentas-cobrar). */
export function CuentasCobrarView() {
  return <PantallaCuentas tipo="cobrar" />
}

/** Lo que la empresa debe (/api/cuentas-pagar). */
export function CuentasPagarView() {
  return <PantallaCuentas tipo="pagar" />
}

type Panel = { ver: 'cuenta'; id: number } | { ver: 'tercero'; tercero: TerceroCuenta } | null

function PantallaCuentas({ tipo }: { tipo: TipoCuenta }) {
  const textos = TEXTOS[tipo]
  const queryClient = useQueryClient()
  const arranque = useArranque(tipo)
  const listo = arranque.data?.fecha_arranque != null

  const [texto, setTexto] = useState('')
  const [query, setQuery] = useState('')
  const [estado, setEstado] = useState<NonNullable<ListarCuentasParams['estado']>>('abiertas')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const [panel, setPanel] = useState<Panel>(null)
  const [abonoDe, setAbonoDe] = useState<number | null>(null)
  const [saldoNuevo, setSaldoNuevo] = useState(false)

  // La búsqueda se fija al dejar de teclear, y vuelve a la primera página.
  useEffect(() => {
    const t = setTimeout(() => { setQuery(texto.trim()); setPage(1) }, BUSQUEDA_MS)
    return () => clearTimeout(t)
  }, [texto])

  const lista = useListaCuentas(tipo, { page, pageSize, query: query || undefined, estado }, listo)
  const filas = lista.data?.filas ?? []
  const paginas = lista.data?.pagination ?? null
  const filtrado = query !== '' || estado !== 'abiertas'
  const hoy = hoyLocal()
  const modalAbierto = abonoDe !== null || saldoNuevo

  const actualizar = () => queryClient.invalidateQueries({ queryKey: crearCuentasKeys(tipo).todo })
  const verTercero = (c: Pick<Cuenta, 'tercero'>) => setPanel({ ver: 'tercero', tercero: terceroDe(c) })
  const limpiar = () => { setTexto(''); setQuery(''); setEstado('abiertas'); setPage(1) }

  return (
    <div className="page page-wide">
      <PageHead
        title={textos.titulo}
        sub={textos.subtitulo}
        actions={
          <>
            <RefreshButton onRefresh={actualizar} />
            <Btn variant="primary" icon="plus" onClick={() => setSaldoNuevo(true)} disabled={!listo}>Saldo inicial</Btn>
          </>
        }
      />

      {arranque.loading ? (
        <LoadingState rows={3} />
      ) : !arranque.data ? (
        <ErrorState title="No se pudieron cargar las cuentas" onRetry={arranque.reload}>{arranque.error}</ErrorState>
      ) : (
        <>
          <ArranqueAviso tipo={tipo} arranque={arranque.data} />

          {listo && (
            <>
              {lista.data?.aviso && <Aviso tono="error">{lista.data.aviso}</Aviso>}
              <ResumenCuentas tipo={tipo} />

              <div className="toolbar">
                <div className="search-input">
                  <Icon name={lista.fetching && !lista.loading ? 'loader' : 'search'} className={lista.fetching && !lista.loading ? 'spin' : undefined} />
                  <input placeholder={textos.buscar} aria-label={textos.buscar} value={texto} onChange={(e) => setTexto(e.target.value)} />
                </div>
                {ESTADOS_FILTRO.map((e) => (
                  <button
                    key={e.id} type="button" className={'filter-chip' + (estado === e.id ? ' active' : '')}
                    onClick={() => { setEstado(e.id); setPage(1) }}
                  >
                    {e.label}
                  </button>
                ))}
              </div>

              <Card noPad>
                {lista.loading ? (
                  <LoadingState rows={6} />
                ) : lista.error ? (
                  <ErrorState title="No se pudieron cargar las cuentas" onRetry={lista.reload}>{lista.error}</ErrorState>
                ) : filas.length === 0 ? (
                  <EmptyState
                    icon="wallet" title={filtrado ? 'Ninguna cuenta coincide' : 'No hay cuentas abiertas'}
                    action={filtrado ? <Btn variant="secondary" icon="x" onClick={limpiar}>Limpiar filtros</Btn> : undefined}
                  >
                    {filtrado ? 'Prueba con otro nombre, documento o estado.' : textos.vacio}
                  </EmptyState>
                ) : (
                  <TablaCuentas
                    tipo={tipo} filas={filas} hoy={hoy}
                    onAbrir={(c) => setPanel({ ver: 'cuenta', id: c.id })}
                    onAbonar={(c) => setAbonoDe(c.id)}
                    onTercero={verTercero}
                  />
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

      {panel?.ver === 'cuenta' && (
        <CuentaDrawer
          tipo={tipo} cuentaId={panel.id} bloqueado={modalAbierto}
          onAbonar={setAbonoDe} onTercero={verTercero} onClose={() => setPanel(null)}
        />
      )}
      {panel?.ver === 'tercero' && (
        <EstadoCuentaPanel
          tipo={tipo} tercero={panel.tercero} bloqueado={modalAbierto}
          onAbrir={(id) => setPanel({ ver: 'cuenta', id })} onClose={() => setPanel(null)}
        />
      )}
      <div className="cobros-capa-modal">
        {abonoDe !== null && <AbonoModal key={abonoDe} tipo={tipo} cuentaId={abonoDe} onClose={() => setAbonoDe(null)} />}
        {saldoNuevo && <SaldoInicialModal tipo={tipo} onClose={() => setSaldoNuevo(false)} />}
      </div>
    </div>
  )
}
