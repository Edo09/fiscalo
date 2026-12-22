// «¿Cómo se pagó?» de una compra de contado o un gasto menor (pantalla Pagos): en el formulario y en «Cambiar condición».
import { ETIQUETA_METODO_ABONO, METODOS_CONTADO, type MetodoContado } from '@/api/schemas/cuentas'

export function CampoMetodoPago({ id, value, onChange }: { id: string; value: MetodoContado; onChange: (m: MetodoContado) => void }) {
  return (
    <div className="field">
      <label htmlFor={id}>¿Cómo se pagó?</label>
      <select id={id} className="select" value={value} onChange={(e) => onChange(e.target.value as MetodoContado)}>
        {METODOS_CONTADO.map((m) => <option key={m} value={m}>{ETIQUETA_METODO_ABONO[m]}</option>)}
      </select>
    </div>
  )
}
