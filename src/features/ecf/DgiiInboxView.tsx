import { useState } from 'react'
import { Icon, Btn, Money, EstadoBadge, Card, Tabs, EmptyState, LoadingState, ErrorState, PageHead, TblWrap } from '@/components/ui'
import { listFacturas, mapFacturaRow } from '@/api'
import { useApiQuery } from '@/hooks/useApiQuery'
import type { Nav } from '@/config/navigation'

const PAGE_SIZE = 25

/* FISCALO — Bandeja DGII (facturas filtradas por estado DGII) */
export function DgiiInboxView({ nav }: { nav: Nav }) {
  const [tab, setTab] = useState('todos')
  const { data, error, loading, reload } = useApiQuery(['facturas', 'list', { page: 1, pageSize: PAGE_SIZE }], () => listFacturas({ page: 1, pageSize: PAGE_SIZE }))

  const rows = (data?.items ?? []).map(mapFacturaRow)
  const estados = ['Aceptado', 'En proceso', 'Rechazado', 'Pendiente']
  const tabs = [
    { id: 'todos', label: 'Todos', count: rows.length },
    ...estados
      .map((e) => ({ id: e, label: e, count: rows.filter((f) => f.dgii === e).length }))
      .filter((t) => t.count > 0),
  ]
  const filtered = tab === 'todos' ? rows : rows.filter((f) => f.dgii === tab)

  return (
    <div className="page page-wide">
      <PageHead
        crumbs={[{ label: 'e-CF (DGII)', onClick: () => nav('ecf') }, { label: 'Bandeja DGII' }]}
        title="Bandeja DGII"
        sub="Estado de los comprobantes enviados a la Dirección General de Impuestos Internos."
        actions={<Btn variant="secondary" icon="refresh-cw" onClick={reload}>Sincronizar</Btn>}
      />

      <Tabs tabs={tabs} active={tab} onChange={setTab} />

      <Card noPad>
        {loading ? (
          <LoadingState rows={8} />
        ) : error ? (
          <ErrorState title="No se pudo cargar la bandeja" onRetry={reload}>{error}</ErrorState>
        ) : filtered.length === 0 ? (
          <EmptyState icon="inbox" title="Bandeja vacía">No hay comprobantes en este estado.</EmptyState>
        ) : (
          <TblWrap>
            <table className="tbl">
              {/* En una ventana angosta se pliegan primero el chevron (pl-1), el Track ID (pl-2) y el tipo (pl-3): ver TblWrap. */}
              <thead><tr><th>e-CF</th><th className="pl-3">Tipo</th><th>Cliente</th><th className="num">Monto</th><th className="pl-2">Track ID</th><th>Estado</th><th className="pl-1" style={{ width: 40 }}></th></tr></thead>
              <tbody>
                {filtered.map((f) => (
                  <tr key={f.id} onClick={() => nav('factura-ver', f)}>
                    <td className="mono text-sm fw6">{f.ncf}</td>
                    <td className="pl-3"><span className="ecf-tag">{f.tipo}</span></td>
                    <td className="text-sm"><span className="celda-texto" title={f.cliente}>{f.cliente}</span></td>
                    <td className="num fw6"><Money value={f.total} cur={false} /></td>
                    <td className="mono text-xs muted pl-2">{f.trackId ?? '—'}</td>
                    <td>{f.dgii !== '—' ? <EstadoBadge estado={f.dgii} /> : <span className="muted-3">—</span>}</td>
                    <td className="pl-1"><Icon name="chevron-right" size={16} style={{ color: 'var(--text-3)' }} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TblWrap>
        )}
      </Card>
    </div>
  )
}
