// La fecha de arranque: desde cuándo se llevan las cuentas. La primera vez se pregunta antes que nada; después se puede
// corregir solo un administrador y mientras no haya abonos ni saldos iniciales (lo dice `editable`).
import { useState } from 'react'
import { toast } from 'sonner'
import { Btn, Card, Icon } from '@/components/ui'
import { ApiError, type Arranque, type TipoCuenta } from '@/api'
import { erroresPorCampo } from '@/api/schemas/cobros'
import { arranqueFormSchema } from '@/api/schemas/cuentas'
import { Aviso } from '@/features/cobros/components/Aviso'
import { fechaCorta } from '@/features/cobros/format'
import { useAccionUnica } from '@/hooks/useAccionUnica'
import { hoyLocal } from '@/lib/date'
import { useGuardarArranque } from '../hooks'

function FormArranque({ tipo, inicial, boton, alGuardar, alCancelar }: {
  tipo: TipoCuenta; inicial: string; boton: string; alGuardar?: () => void; alCancelar?: () => void
}) {
  const guardar = useGuardarArranque(tipo)
  const [fecha, setFecha] = useState(inicial)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const hoy = hoyLocal()

  const confirmar = useAccionUnica(async () => {
    setError(null)
    const p = arranqueFormSchema(hoyLocal()).safeParse({ fechaArranque: fecha })
    if (!p.success) { setError(erroresPorCampo(p.error).fechaArranque ?? 'La fecha no es válida.'); return }
    setSaving(true)
    try {
      await guardar.mutateAsync(p.data.fechaArranque)
      toast.success(`Las cuentas se llevan desde el ${fechaCorta(p.data.fechaArranque)}.`)
      alGuardar?.()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudo guardar la fecha.')
    } finally {
      setSaving(false)
    }
  })

  return (
    <>
      {error && <Aviso tono="error">{error}</Aviso>}
      <div className="row gap-sm" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
        <input
          className="input" type="date" value={fecha} max={hoy} style={{ width: 170 }} aria-label="Fecha de arranque"
          onChange={(e) => { setFecha(e.target.value); setError(null) }}
        />
        <Btn variant="primary" icon="check" onClick={() => void confirmar()} disabled={saving}>{saving ? 'Guardando…' : boton}</Btn>
        {alCancelar && <Btn variant="ghost" onClick={alCancelar} disabled={saving}>Cancelar</Btn>}
      </div>
    </>
  )
}

export function ArranqueAviso({ tipo, arranque }: { tipo: TipoCuenta; arranque: Arranque }) {
  const [cambiando, setCambiando] = useState(false)

  if (arranque.fecha_arranque === null) {
    return (
      <Card title="¿Desde qué fecha quieres llevar las cuentas?">
        <p className="text-sm muted" style={{ marginTop: 0 }}>
          Desde esa fecha, cada factura a crédito y cada compra a crédito aparece sola. Lo que ya se debía antes entra como
          saldo inicial. La fecha vale para por cobrar y para por pagar.
        </p>
        <FormArranque tipo={tipo} inicial={hoyLocal()} boton="Empezar" />
      </Card>
    )
  }

  if (cambiando) {
    return (
      <Card title="Cambiar la fecha de arranque">
        <p className="text-sm muted" style={{ marginTop: 0 }}>
          Las cuentas que vienen de documentos se vuelven a armar desde la nueva fecha. Solo se puede mientras no haya
          abonos ni saldos iniciales.
        </p>
        <FormArranque
          tipo={tipo} inicial={arranque.fecha_arranque} boton="Guardar fecha"
          alGuardar={() => setCambiando(false)} alCancelar={() => setCambiando(false)}
        />
      </Card>
    )
  }

  return (
    <div className="row gap-sm text-sm muted mb-md">
      <Icon name="calendar" size={14} />
      <span>Se llevan desde el {fechaCorta(arranque.fecha_arranque)}.</span>
      {arranque.editable && (
        <button type="button" className="filter-chip" onClick={() => setCambiando(true)}>Cambiar fecha</button>
      )}
    </div>
  )
}
