// La excepción del aviso de UNA empresa (solo la plataforma): avisarle aunque lo general diga que no, o no avisarle aunque diga que sí, con el
// motivo (opcional). Reemplaza la excepción entera: "Quitar excepción" la borra y la empresa vuelve a lo general. Si la API rechaza el cambio (una
// empresa que es parte de un grupo y no su cabeza, por ejemplo), su texto, que dice qué hacer, se muestra aquí.
import { useState } from 'react'
import { toast } from 'sonner'
import { Btn, Modal } from '@/components/ui'
import { ApiError, type EmpresaPolitica, type ExcepcionPoliticaInput } from '@/api'
import { useAccionUnica } from '@/hooks/useAccionUnica'
import {
  EXCEPCION_VACIA, MAX_MOTIVO_EXCEPCION, OPCIONES_AVISAR, avisarDeValor, borradorDeExcepcion, estadoDeExcepcion, valorDeAvisar,
} from '../formatPolitica'
import { useGuardarExcepcionPolitica } from '../hooks'
import { Aviso } from './Aviso'

// `hoy` es la fecha de RD que mandó el servidor (no la del navegador): de ella depende si una prórroga guardada todavía vale.
export function ExcepcionPoliticaModal({ empresa, hoy, onCerrar }: { empresa: EmpresaPolitica; hoy: string; onCerrar: () => void }) {
  const guardar = useGuardarExcepcionPolitica()
  // El borrador entero, no solo lo que este formulario edita: lo demás de la excepción (bloquear, días de gracia, prórroga) viaja tal como está guardado,
  // para que guardar el aviso o el motivo no lo borre (el servidor reemplaza la excepción entera).
  const [borrador, setBorrador] = useState(() => borradorDeExcepcion(empresa.excepcion, hoy))
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const estado = estadoDeExcepcion(empresa.excepcion, borrador, hoy)

  // Guardar y quitar son la misma llamada: lo que cambia es la excepción que se manda (quitar es las cinco claves en null).
  const enviar = useAccionUnica(async (excepcion: ExcepcionPoliticaInput, exito: string) => {
    setError(null)
    setSaving(true)
    try {
      await guardar.mutateAsync({ clientId: empresa.id, excepcion })
      toast.success(exito)
      onCerrar()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudo guardar la excepción.')
    } finally {
      setSaving(false)
    }
  })

  return (
    <Modal
      title="Excepción del aviso" sub={empresa.nombre} icon="bell" onClose={onCerrar} bloqueado={saving}
      footer={
        <>
          {empresa.excepcion !== null && (
            <Btn
              variant="ghost" icon="trash-2" style={{ marginRight: 'auto' }} disabled={saving}
              onClick={() => void enviar(EXCEPCION_VACIA, `Excepción quitada: ${empresa.nombre} vuelve a lo general.`)}
            >
              Quitar excepción
            </Btn>
          )}
          <Btn variant="ghost" onClick={onCerrar} disabled={saving}>Cancelar</Btn>
          <Btn
            variant="primary" icon="save" disabled={saving || !estado.puedeGuardar}
            onClick={() => void enviar(estado.excepcion, `Excepción guardada para ${empresa.nombre}.`)}
          >
            {saving ? 'Guardando…' : 'Guardar'}
          </Btn>
        </>
      }
    >
      <Aviso>La excepción vale solo para esta empresa y reemplaza lo general en lo que cambies. Quitarla la devuelve a lo general.</Aviso>
      {error && <Aviso tono="error">{error}</Aviso>}
      <div className="field">
        <label className="label" htmlFor="exc-avisar">Avisar</label>
        <select
          id="exc-avisar" className="select" value={valorDeAvisar(borrador.avisar)}
          onChange={(e) => setBorrador({ ...borrador, avisar: avisarDeValor(e.target.value) })}
        >
          {OPCIONES_AVISAR.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}
        </select>
        <div className="hint">
          «Lo general» sigue lo que dicen los ajustes; «Sí avisar» le muestra el banner aunque esté apagado en general; «No avisar» no se lo muestra.
        </div>
      </div>
      <div className="field">
        <label className="label" htmlFor="exc-motivo">Motivo <span className="opt">(opcional)</span></label>
        <textarea
          id="exc-motivo" className="textarea" rows={3} value={borrador.motivo} maxLength={MAX_MOTIVO_EXCEPCION}
          placeholder="Por ejemplo: prefiere que le llamemos" onChange={(e) => setBorrador({ ...borrador, motivo: e.target.value })}
        />
      </div>
    </Modal>
  )
}
