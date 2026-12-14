// La confirmación de encender el bloqueo de la emisión (o de acortar sus días de gracia), solo para la plataforma: dice a QUIÉN dejaría sin poder emitir
// ahora mismo con esos números. Los nombres salen de la simulación del servidor (GET politica?bloqueo_activo=1&dias_gracia=N), que no guarda nada; el
// PUT solo se hace desde aquí, al confirmar. El texto se pinta como texto: los nombres de las empresas los escriben los clientes.
import { Btn, Modal } from '@/components/ui'
import { textoConfirmarBloqueo } from '../formatPolitica'

export function ConfirmarBloqueoModal({ nombres, guardando, onConfirmar, onCerrar }: { nombres: string[]; guardando: boolean; onConfirmar: () => void; onCerrar: () => void }) {
  return (
    <Modal
      title="Confirmar el bloqueo de la emisión" icon="alert-triangle" width={480} onClose={onCerrar} bloqueado={guardando}
      footer={
        <>
          <Btn variant="ghost" onClick={onCerrar} disabled={guardando}>Cancelar</Btn>
          <Btn variant={nombres.length > 0 ? 'danger' : 'primary'} icon="check" onClick={onConfirmar} disabled={guardando}>
            {guardando ? 'Guardando…' : 'Confirmar'}
          </Btn>
        </>
      }
    >
      <p style={{ margin: 0 }}>{textoConfirmarBloqueo(nombres)}</p>
    </Modal>
  )
}
