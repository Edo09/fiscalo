import { Icon, Btn } from '@/components/ui'
import { fmtCantidad } from '@/lib/format'
import type { FaltanteStock } from './existencia'
import { usePuedeAgregarExistencia } from './useAgregarExistencia'

/* FISCALO — Aviso de "no hay existencia suficiente" (spec control de existencias, 4.6).
   Lo muestran los dos formularios de factura (e-CF y simple) cuando el API rechaza
   la venta con STOCK_INSUFICIENTE: una fila por producto con lo que pide la venta y
   lo que hay, y la salida, que es «Agregar existencia»: el botón abre el modal corto
   (AgregarExistenciaModal) sin salir de la factura. Reemplaza al viaje a Ajuste de
   inventario de C9/C16 (spec 2026-12-14-facturas-solo-productos).
   Quien no puede ajustar inventario (sin el módulo de productos) no ve el botón: ve la
   frase que le dice a quién pedírselo (C11).
   Solo muestra lo que el API mandó: nunca bloquea nada por sí mismo. */
export function AvisoExistencia({ faltantes, onAgregar }: { faltantes: FaltanteStock[]; onAgregar: () => void }) {
  const puedeAgregar = usePuedeAgregarExistencia()
  if (faltantes.length === 0) return null

  return (
    <div role="alert" className="card card-pad col gap-sm" style={{ background: 'var(--danger-soft)', borderColor: 'transparent' }}>
      <div className="row gap-sm" style={{ alignItems: 'flex-start' }}>
        <Icon name="alert-triangle" size={16} style={{ color: 'var(--danger)', flexShrink: 0, marginTop: 2 }} />
        <div>
          <div className="fw6 text-sm">
            {faltantes.length === 1 ? 'No hay existencia suficiente de este producto' : 'No hay existencia suficiente de estos productos'}
          </div>
          <div className="text-sm mt-sm">
            {puedeAgregar
              ? 'Baja la cantidad o agrega la existencia que falta.'
              : 'Pide a un administrador que agregue existencia en Ajuste de inventario.'}
          </div>
        </div>
      </div>

      <ul className="col gap-sm" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {faltantes.map((f) => (
          <li key={f.productId} className="row between gap-md text-sm" style={{ alignItems: 'baseline', flexWrap: 'wrap' }}>
            <span>
              <span className="fw6">{f.nombre}</span>
              {f.sku && <span className="cell-sub mono"> {f.sku}</span>}
            </span>
            <span style={{ whiteSpace: 'nowrap' }}>
              Pides {fmtCantidad(f.solicitado)} · Hay {fmtCantidad(Math.max(0, f.disponible))}
            </span>
          </li>
        ))}
      </ul>

      {puedeAgregar && (
        <div>
          <Btn variant="secondary" size="sm" icon="plus" onClick={onAgregar}>
            Agregar existencia
          </Btn>
        </div>
      )}
    </div>
  )
}
