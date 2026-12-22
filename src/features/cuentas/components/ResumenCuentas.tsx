// Lo que falta por cobrar o pagar: total, vencido y vigente, y lo vencido por antigüedad.
import { Card, ErrorState, KPI, LoadingState, Money } from '@/components/ui'
import type { TipoCuenta } from '@/api'
import { TEXTOS } from '../format'
import { useResumenCuentas } from '../hooks'

const TRAMOS = [
  ['d1_30', '1 a 30 días'],
  ['d31_60', '31 a 60 días'],
  ['d61_90', '61 a 90 días'],
  ['d90_mas', 'Más de 90 días'],
] as const

export function ResumenCuentas({ tipo }: { tipo: TipoCuenta }) {
  const { data, error, loading, reload } = useResumenCuentas(tipo, true)
  if (loading) return <LoadingState rows={2} />
  if (error || !data) return <ErrorState title="No se pudieron calcular los totales" onRetry={reload}>{error}</ErrorState>

  return (
    <>
      <div className="kpi-grid mb-md">
        <KPI label={TEXTOS[tipo].total} value={data.total} money icon="wallet" />
        <KPI label="Vencido" value={data.vencido} money icon="alert-circle" iconBg="var(--danger-soft)" iconColor="var(--danger)" />
        <KPI label="Vigente" value={data.tramos.vigente} money icon="clock" />
      </div>
      {data.vencido > 0 && (
        <Card title="Antigüedad de lo vencido" className="mt-md mb-md">
          <div className="cobros-tramos">
            {TRAMOS.map(([clave, etiqueta]) => (
              <div className="cobros-tramo" key={clave}>
                <span className="etiqueta">{etiqueta}</span>
                <div className="barra"><span style={{ width: `${Math.round((data.tramos[clave] / data.vencido) * 100)}%`, background: 'var(--danger)' }} /></div>
                <span className="monto"><Money value={data.tramos[clave]} cur={false} /></span>
              </div>
            ))}
          </div>
        </Card>
      )}
    </>
  )
}
