// Botón verde «Enviar a la DGII» de un gasto o compra propio (E41/E43/E47) guardado «Por emitir» (spec api-gratex
// docs/specs/compras-gastos-pagina.md, entrega C). Un envío gasta un e-NCF y no se deshace: pide confirmación, no puede
// dispararse dos veces y solo aparece donde el API deja enviar (ver puedeEnviarDesdeListado). La defensa de fondo es del API:
// reclama el comprobante antes de enviarlo, y un segundo envío del mismo recibe 409.
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Btn, Modal, Money } from '@/components/ui'
import { ApiError, emitirGasto } from '@/api'
import type { GastoRow } from '@/api'
import { useAccionUnica } from '@/hooks/useAccionUnica'
import { tipoLabel } from '@/config/gastos'
import { aNumero } from '@/lib/format'
import { AVISO_LARGO_MS, avisoTrasEnviar, puedeEnviarDesdeListado } from './envioDiferido'
import { useEnvioDiferido } from './useEnvioDiferido'

export interface EnviarGastoBtnProps {
  gasto: GastoRow
  size?: 'sm' | ''
  /** Con el envío hecho: el gasto que devolvió el API, para quien guarda su propia copia del estado (el panel de detalle). */
  onEnviado?: (gasto: GastoRow) => void
  /** true mientras el cuadro de confirmación está abierto: un panel debajo no debe cerrarse con el mismo Escape. */
  onConfirmando?: (abierto: boolean) => void
}

export function EnviarGastoBtn({ gasto, size = '', onEnviado, onConfirmando }: EnviarGastoBtnProps) {
  const queryClient = useQueryClient()
  const activo = useEnvioDiferido()
  const [abierto, setAbierto] = useState(false)
  const [enviando, setEnviando] = useState(false)
  // Sin la bandera del API, o fuera de «Por emitir» (también si el estado cambió mientras el cuadro estaba abierto): nada.
  const visible = activo && puedeEnviarDesdeListado(gasto)
  const confirmando = visible && abierto
  useEffect(() => { onConfirmando?.(confirmando) }, [confirmando, onConfirmando])

  // Acción única: un doble clic en «Enviar» gastaría dos e-NCF. El `disabled` llega tarde (tras el siguiente render); la ref
  // de useAccionUnica cierra en el acto.
  const confirmar = useAccionUnica(async () => {
    setEnviando(true)
    try {
      const r = await emitirGasto(gasto.id)
      // El API responde 200 también si la DGII rechazó el comprobante o no dio un veredicto: el aviso sigue a lo que dijo ella.
      const aviso = avisoTrasEnviar(r)
      if (aviso.tipo === 'exito') toast.success(aviso.texto)
      else if (aviso.tipo === 'error') toast.error(aviso.texto, { duration: AVISO_LARGO_MS })
      else toast.warning(aviso.texto, { duration: AVISO_LARGO_MS })
      onEnviado?.(r)
    } catch (e) {
      // El texto del API ya viene en llano (409 ya enviado o en curso, 422 sin números, 502 «no lo envíes de nuevo»).
      toast.error(e instanceof ApiError ? e.message : 'No se pudo enviar el comprobante a la DGII.', { duration: AVISO_LARGO_MS })
    } finally {
      setEnviando(false)
      setAbierto(false)
      // El estado pudo cambiar con éxito o sin él (otro envío lo tomó, la DGII lo recibió y falló el cierre): se pone al día
      // todo lo de gastos (lista, estadísticas y detalle).
      void queryClient.invalidateQueries({ queryKey: ['gastos'] })
      // Pagos tacha lo que la DGII no aceptó.
      void queryClient.invalidateQueries({ queryKey: ['cuentas-pagar'] })
    }
  })

  if (!visible) return null

  const proveedor = gasto.nombre_proveedor?.trim()
  return (
    // El clic no debe llegar a la fila de la tabla (abriría el detalle). Ni el del botón ni los del cuadro: en React también
    // suben por aquí aunque el cuadro esté montado en <body>.
    <span style={{ display: 'inline-flex' }} onClick={(e) => e.stopPropagation()}>
      <Btn variant="success" size={size} icon="send" onClick={() => setAbierto(true)}>
        Enviar a la DGII
      </Btn>
      {abierto && createPortal(
        // Fuera de la tabla (una fila hereda el cursor de mano y el resalte) y por encima de un panel abierto (z-index 101).
        <div style={{ position: 'relative', zIndex: 200 }}>
          <Modal
            title="Enviar a la DGII" icon="send" width={460} onClose={() => setAbierto(false)} bloqueado={enviando}
            footer={
              <>
                <Btn variant="ghost" onClick={() => setAbierto(false)} disabled={enviando} autoFocus>Cancelar</Btn>
                <Btn variant="success" icon="send" onClick={() => void confirmar()} disabled={enviando}>
                  {enviando ? 'Enviando…' : 'Enviar'}
                </Btn>
              </>
            }
          >
            <p className="text-sm" style={{ margin: 0 }}>
              Se asignará un e-NCF y se enviará {tipoLabel(gasto.tipo_gasto)} ({gasto.tipo_gasto})
              {proveedor ? ` de ${proveedor}` : ''} por <Money value={aNumero(gasto.total)} />. No se puede deshacer.
            </p>
          </Modal>
        </div>,
        document.body,
      )}
    </span>
  )
}
