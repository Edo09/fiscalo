// La franja delgada sobre un formulario atado a un borrador guardado en este equipo: dice que lo es y cuándo se guardó, deja
// eliminarlo (con confirmación) y puede llevar líneas informativas del propio formulario.
import { useState } from 'react'
import { Btn, Icon } from '@/components/ui'
import { etiquetaGuardado } from '@/lib/borradores'
import '@/styles/borradores.css'
import { ConfirmarEliminarBorrador, EtiquetaBorrador } from './PiezasBorrador'
import type { BorradorControl } from './useBorradores'

/**
 * No pinta nada si el formulario no está atado a un borrador y no hay avisos. `onEliminado` corre solo cuando el borrador
 * se eliminó de verdad (`borr.eliminar()` dio true): al formulario ya no le queda un borrador al que volver.
 */
export function BorradorBanner({ borr, avisos = [], onEliminado }: {
  borr: BorradorControl
  /** Líneas informativas extra: un icono y el texto. */
  avisos?: string[]
  onEliminado: () => void
}) {
  const [confirmando, setConfirmando] = useState(false)
  const { guardado } = borr
  if (guardado === null && avisos.length === 0) return null

  const cuando = guardado === null ? '' : etiquetaGuardado(guardado.guardadoEn)

  const confirmar = () => {
    setConfirmando(false)
    if (borr.eliminar()) onEliminado()
  }

  return (
    <>
      <div className="bd-banner">
        {guardado !== null && (
          <div className="bd-linea">
            <EtiquetaBorrador />
            <span className="bd-texto">{cuando === '' ? 'Guardado en este equipo' : `Guardado ${cuando} en este equipo`}</span>
            <Btn type="button" variant="ghost" size="sm" icon="trash-2" onClick={() => setConfirmando(true)}>Eliminar borrador</Btn>
          </div>
        )}
        {avisos.map((aviso, i) => (
          <div key={i} className="bd-aviso">
            <Icon name="info" size={14} />
            <span>{aviso}</span>
          </div>
        ))}
      </div>
      {confirmando && <ConfirmarEliminarBorrador onConfirmar={confirmar} onCancelar={() => setConfirmando(false)} />}
    </>
  )
}
