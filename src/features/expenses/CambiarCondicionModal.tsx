// «Cambiar condición» de una compra ya registrada: contado o crédito con vencimiento (POST /api/gastos/{id}/condicion). Es
// lo único que se edita de una compra; dónde se ofrece lo decide puedeCambiarCondicion y la API lo vuelve a comprobar (con
// abonos en Por pagar no pasa a contado, y lo dice).
import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Btn, Icon, Modal } from '@/components/ui'
import { ApiError, cambiarCondicionGasto } from '@/api'
import type { GastoRow } from '@/api'
import { useAccionUnica } from '@/hooks/useAccionUnica'
import { METODOS_CONTADO, type MetodoContado } from '@/api/schemas/cuentas'
import { CampoMetodoPago } from './CampoMetodoPago'
import { cuerpoCondicion, vencimientoPorDefecto, type Condicion } from './condicion'

export function CambiarCondicionModal({ gasto, onClose }: { gasto: GastoRow; onClose: () => void }) {
  const queryClient = useQueryClient()
  const fecha = (gasto.fecha ?? '').slice(0, 10)
  const [condicion, setCondicion] = useState<Condicion>(Number(gasto.tipo_pago) === 2 ? 2 : 1)
  const [vence, setVence] = useState(() => gasto.fecha_limite_pago?.slice(0, 10) || vencimientoPorDefecto(fecha))
  // Parte de la forma guardada: la API guarda la que llega, y sin ella la borraría.
  const [metodo, setMetodo] = useState<MetodoContado>(() => METODOS_CONTADO.find((m) => m === gasto.metodo_pago) ?? 'efectivo')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const guardar = useAccionUnica(async () => {
    if (condicion === 2 && !vence) {
      setError('Pon la fecha de vencimiento.')
      return
    }
    setError(null)
    setGuardando(true)
    try {
      await cambiarCondicionGasto(gasto.id, cuerpoCondicion(condicion, vence, metodo))
      toast.success(condicion === 2 ? 'La compra quedó a crédito.' : 'La compra quedó a contado.')
      void queryClient.invalidateQueries({ queryKey: ['gastos'] })
      void queryClient.invalidateQueries({ queryKey: ['cuentas-pagar'] })
      onClose()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudo cambiar la condición.')
    } finally {
      setGuardando(false)
    }
  })

  // En <body> y por encima del panel de detalle (z-index 101), como el cuadro de «Enviar a la DGII».
  return createPortal(
    <div style={{ position: 'relative', zIndex: 200 }}>
      <Modal
        title="Condición de pago" sub={[gasto.ncf, gasto.nombre_proveedor].filter(Boolean).join(' · ')} width={440}
        onClose={onClose} bloqueado={guardando}
        footer={
          <>
            <Btn variant="ghost" onClick={onClose} disabled={guardando}>Cancelar</Btn>
            <Btn variant="primary" icon="check" onClick={() => void guardar()} disabled={guardando}>
              {guardando ? 'Guardando…' : 'Guardar'}
            </Btn>
          </>
        }
      >
        <div className="row gap-md mb-md" role="radiogroup" aria-label="Condición de pago">
          {([1, 2] as const).map((v) => (
            <label key={v} className="row gap-sm" style={{ cursor: 'pointer' }}>
              <input
                type="radio" name="compra-condicion" checked={condicion === v}
                onChange={() => { setCondicion(v); setError(null) }}
                style={{ margin: 0, accentColor: 'var(--accent)' }}
              />
              <span className="text-sm">{v === 1 ? 'Contado' : 'Crédito'}</span>
            </label>
          ))}
        </div>
        {condicion === 1 && <CampoMetodoPago id="compra-metodo" value={metodo} onChange={setMetodo} />}
        {condicion === 2 && (
          <div className="field">
            <label htmlFor="compra-vence">Vence <span className="req">*</span></label>
            <input
              id="compra-vence" className="input" type="date" value={vence} min={fecha || undefined}
              onChange={(e) => { setVence(e.target.value); setError(null) }}
            />
          </div>
        )}
        {error && <div className="err-msg mt-sm" role="alert"><Icon name="alert-circle" size={13} />{error}</div>}
      </Modal>
    </div>,
    document.body,
  )
}
