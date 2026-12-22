// El aviso de una cuenta (la DGII no aceptó la compra, se anuló con abonos, el e-CF recibido dice otra cosa…) donde se ve sin
// abrirla: en la lista y en el estado de cuenta. El texto completo queda en el título.
import { Icon } from '@/components/ui'
import type { Cuenta } from '@/api'

export function AvisoDeCuenta({ cuenta }: { cuenta: Cuenta }) {
  if (!cuenta.aviso) return null
  return (
    <div className={'cuentas-aviso' + (cuenta.estado === 'Anulada' ? ' anulada' : '')} title={cuenta.aviso}>
      <Icon name="alert-triangle" size={13} />
      <span>{cuenta.aviso}</span>
    </div>
  )
}
