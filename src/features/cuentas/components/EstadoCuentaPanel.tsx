// El estado de cuenta de un cliente o proveedor: todas sus cuentas y sus totales. Tocar una la abre.
import { Badge, Drawer, ErrorState, LoadingState, Money } from '@/components/ui'
import type { TerceroCuenta, TipoCuenta } from '@/api'
import { aCentavos, textoDinero } from '@/api/schemas/cobros'
import { fechaCorta } from '@/features/cobros/format'
import { hoyLocal } from '@/lib/date'
import { TEXTOS, TONO_ESTADO_CUENTA, textoVencimiento } from '../format'
import { useEstadoCuenta } from '../hooks'
import { AvisoDeCuenta } from './AvisoDeCuenta'

export function EstadoCuentaPanel({ tipo, tercero, bloqueado, onAbrir, onClose }: {
  tipo: TipoCuenta
  tercero: TerceroCuenta
  bloqueado: boolean
  onAbrir: (id: number) => void
  onClose: () => void
}) {
  const { data, error, loading, reload } = useEstadoCuenta(tipo, tercero)
  if (loading) return <Drawer title="Estado de cuenta" onClose={onClose}><LoadingState rows={4} /></Drawer>
  if (!data) {
    return <Drawer title="Estado de cuenta" onClose={onClose}><ErrorState title="No se pudo abrir el estado de cuenta" onRetry={reload}>{error}</ErrorState></Drawer>
  }
  const hoy = hoyLocal()

  return (
    <Drawer
      title={data.tercero.nombre}
      sub={data.tercero.rnc ? `Estado de cuenta · RNC ${data.tercero.rnc}` : 'Estado de cuenta'}
      onClose={onClose} cerrarConEscape={!bloqueado} width={640}
    >
      <div className="cobros-resumen-cobro">
        <div><div className="lbl">{TEXTOS[tipo].total}</div><div className="val">{textoDinero(aCentavos(data.resumen.total))}</div></div>
        <div>
          <div className="lbl">Vencido</div>
          <div className="val" style={data.resumen.vencido > 0 ? { color: 'var(--danger)' } : undefined}>{textoDinero(aCentavos(data.resumen.vencido))}</div>
        </div>
        <div><div className="lbl">Vigente</div><div className="val">{textoDinero(aCentavos(data.resumen.tramos.vigente))}</div></div>
      </div>
      {data.filas.length === 0 ? (
        <p className="text-sm muted">No tiene cuentas.</p>
      ) : (
        <div className="cobros-lista">
          {data.filas.map((c) => (
            <div
              key={c.id} className="cobros-lista-item" role="button" tabIndex={0} style={{ cursor: 'pointer' }}
              onClick={() => onAbrir(c.id)} onKeyDown={(e) => { if (e.key === 'Enter') onAbrir(c.id) }}
            >
              <div className="principal">
                <div className="mono">{c.documento}</div>
                <div className="cell-sub">
                  Vence {fechaCorta(c.fecha_vencimiento)}{textoVencimiento(c, hoy) ? ` · ${textoVencimiento(c, hoy)}` : ''}
                </div>
                <AvisoDeCuenta cuenta={c} />
              </div>
              <Badge tone={TONO_ESTADO_CUENTA[c.estado]} dot>{c.estado}</Badge>
              <div className="valor"><span className={c.estado === 'Anulada' ? 'cuentas-sin-efecto' : undefined}><Money value={c.saldo} cur={false} /></span><small>de <Money value={c.monto} cur={false} /></small></div>
            </div>
          ))}
        </div>
      )}
    </Drawer>
  )
}
