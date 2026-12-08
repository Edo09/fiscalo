// Las piezas que comparten los listados y la franja de un borrador guardado en este equipo: la etiqueta, las celdas del
// número y de la fecha, el diálogo de "Eliminar borrador" y el hook que lo maneja para las filas de una lista.
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Badge, Btn, Modal } from '@/components/ui'
import { claveSesion, eliminarBorrador, horaGuardado, type BorradorKind } from '@/lib/borradores'
import { useSession } from '@/stores/auth'
import '@/styles/borradores.css'
import { almacenLocal, notificar } from './useBorradores'

/** La pastilla neutra "Borrador" de una fila de borrador (donde el listado tiene columna de estado) y de la franja. */
export function EtiquetaBorrador() {
  return <Badge>Borrador</Badge>
}

/** Lo que va en la celda del número o código de una fila de borrador: "(Borrador)" y, debajo, dónde está guardado. */
export function CeldaNumeroBorrador() {
  return (
    <>
      <span className="mono text-sm fw6 muted">(Borrador)</span>
      <div className="cell-desc">Guardado en este equipo</div>
    </>
  )
}

/**
 * Lo que va en la celda de la fecha de una fila de borrador: el día (`fecha`, ya con el formato de las filas reales de esa
 * lista) y, debajo, tenue, la hora en que se guardó. En dos líneas, como la celda del número: el día con la hora al lado
 * era más ancho que la fecha de cualquier fila real, y con un borrador en la lista la tabla plegaba columnas antes de tiempo.
 */
export function CeldaFechaBorrador({ fecha, guardadoEn }: { fecha: string; guardadoEn: number }) {
  return (
    <>
      {fecha}
      <div className="cell-desc">{horaGuardado(guardadoEn)}</div>
    </>
  )
}

/**
 * El diálogo de confirmación de eliminar un borrador, el mismo en la franja y en las filas. `cliente` (si se sabe) dice
 * cuál es entre varios. Los botones son `type="button"`: este diálogo puede quedar dentro de un `<form>` y no debe enviarlo.
 */
export function ConfirmarEliminarBorrador({ cliente = null, onConfirmar, onCancelar }: {
  cliente?: string | null
  onConfirmar: () => void
  onCancelar: () => void
}) {
  return (
    <Modal
      title="Eliminar borrador"
      icon="trash-2"
      width={440}
      onClose={onCancelar}
      footer={(
        <>
          <Btn type="button" variant="secondary" onClick={onCancelar}>Cancelar</Btn>
          <Btn type="button" variant="danger" onClick={onConfirmar}>Eliminar</Btn>
        </>
      )}
    >
      <p className="text-sm">Se eliminará este borrador. Esta acción no se puede deshacer.</p>
      {cliente && <p className="text-sm bd-nota">Cliente: {cliente}</p>}
    </Modal>
  )
}

/**
 * Eliminar borradores desde las filas de una lista: `pedirEliminar(fila)` abre la confirmación y, al aceptar, se elimina,
 * se avisa a las listas (`notificar`) y sale el toast; si no se pudo, el mismo error que `borr.eliminar`.
 *
 * La lista pinta `modalEliminar` a nivel de página, FUERA de la tabla: el diálogo no es un portal, y un clic dentro de él
 * llegaría a la fila (que abre el borrador) si estuviera dentro de ella.
 */
// eslint-disable-next-line react-refresh/only-export-components -- el archivo exporta el hook junto a los componentes que sirve; solo cuesta el Fast Refresh de este módulo
export function useEliminarBorrador(kind: BorradorKind): {
  pedirEliminar: (b: { id: string; cliente: string | null }) => void
  modalEliminar: ReactNode
} {
  const sesion = claveSesion(useSession().user)
  const [pendiente, setPendiente] = useState<{ id: string; cliente: string | null } | null>(null)

  const confirmar = () => {
    if (pendiente === null) return
    setPendiente(null)
    if (eliminarBorrador(almacenLocal(), sesion, kind, pendiente.id)) {
      notificar()
      toast.success('Borrador eliminado.')
    } else {
      toast.error('No se pudo eliminar el borrador.')
    }
  }

  return {
    // Solo se guarda lo que el diálogo necesita: quien llama puede pasar el borrador entero, con todo su contenido.
    pedirEliminar: (b) => setPendiente({ id: b.id, cliente: b.cliente }),
    modalEliminar: pendiente === null
      ? null
      : <ConfirmarEliminarBorrador cliente={pendiente.cliente} onConfirmar={confirmar} onCancelar={() => setPendiente(null)} />,
  }
}
