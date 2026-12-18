import { Icon } from '@/components/ui'

/* FISCALO — Un monto del grupo «Cargos y abonos» del panel de totales: la etiqueta a la izquierda y
   el campo donde va la cifra, con su error debajo. Lo usan la cotización de Ferretería y la factura
   simple (features/invoices), para que los dos paneles se vean y se comporten igual. Los estilos
   (.fx-ajuste-monto, .fx-ajuste-err, .fx-mod) están en styles/factura-doc.css. */
export function CampoAjuste({
  id, label, value, error, cambiado, onValue,
}: {
  id: string
  label: string
  value: number
  error?: string
  /** Difiere de lo guardado: se marca como los demás campos tocados. */
  cambiado?: boolean
  onValue: (v: number) => void
}) {
  return (
    <>
      <div className="fx-total-linea">
        <label htmlFor={id}>{label}</label>
        <input
          id={id}
          className={'fx-field fx-num fx-ajuste-monto' + (cambiado ? ' fx-mod' : '') + (error ? ' fx-field--err' : '')}
          type="number" min={0} step="0.01" inputMode="decimal"
          value={value}
          onChange={(e) => onValue(+e.target.value || 0)}
          aria-invalid={error ? true : undefined}
        />
      </div>
      {error && <span className="fx-err fx-ajuste-err"><Icon name="alert-circle" size={12} />{error}</span>}
    </>
  )
}
