// El diálogo "¿Salir sin guardar?" del shell. Con dos opciones, como siempre; si el formulario en pantalla sabe guardarse como
// borrador local (hooks/useAvisoSalida), una tercera: "Dejar como borrador".
import { Btn, Modal } from '@/components/ui'
import type { SalidaPendiente } from '@/hooks/useHistoryNav'
import '@/styles/borradores.css'

export function SalidaSinGuardarModal({ salida }: { salida: SalidaPendiente }) {
  const { guardarBorrador } = salida
  return (
    <Modal
      title="¿Salir sin guardar?"
      icon="alert-triangle"
      onClose={salida.quedarse}
      footer={
        <>
          <Btn variant="danger" onClick={salida.salir}>Salir sin guardar</Btn>
          {guardarBorrador && <Btn variant="secondary" icon="save" onClick={guardarBorrador}>Dejar como borrador</Btn>}
          <Btn variant="primary" onClick={salida.quedarse} autoFocus>Seguir editando</Btn>
        </>
      }
    >
      <p className="text-sm">{salida.mensaje}</p>
      {guardarBorrador && <p className="text-sm bd-nota">Puedes dejarlo como borrador para seguir después.</p>}
    </Modal>
  )
}
