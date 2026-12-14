// La excepción del aviso de UNA empresa (solo la plataforma): avisarle aunque lo general diga que no, o no avisarle aunque diga que sí, con el
// motivo (opcional). Reemplaza la excepción entera: "Quitar excepción" la borra y la empresa vuelve a lo general. Si la API rechaza el cambio (una
// empresa que es parte de un grupo y no su cabeza, por ejemplo), su texto, que dice qué hacer, se muestra aquí.
import { useState } from 'react'
import { toast } from 'sonner'
import { Btn, Modal } from '@/components/ui'
import { ApiError, type EmpresaPolitica, type ExcepcionPoliticaInput } from '@/api'
import { useAccionUnica } from '@/hooks/useAccionUnica'
import {
  EXCEPCION_VACIA, MAX_MOTIVO_EXCEPCION, OPCIONES_AVISAR, avisarDeValor, excepcionDeBorrador, sinCambiosExcepcion, valorDeAvisar,
} from '../formatPolitica'
import { useGuardarExcepcionPolitica } from '../hooks'
import { Aviso } from './Aviso'

export function ExcepcionPoliticaModal({ empresa, onCerrar }: { empresa: EmpresaPolitica; onCerrar: () => void }) {
  const guardar = useGuardarExcepcionPolitica()
  const [avisar, setAvisar] = useState<boolean | null>(empresa.excepcion?.avisar ?? null)
  const [motivo, setMotivo] = useState(empresa.excepcion?.motivo ?? '')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const sinCambios = sinCambiosExcepcion(empresa.excepcion, avisar, motivo)

  // Guardar y quitar son la misma llamada: lo que cambia es la excepción que se manda (quitar es todo en null).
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
            variant="primary" icon="save" disabled={saving || sinCambios}
            onClick={() => void enviar(excepcionDeBorrador(avisar, motivo), `Excepción guardada para ${empresa.nombre}.`)}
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
        <select id="exc-avisar" className="select" value={valorDeAvisar(avisar)} onChange={(e) => setAvisar(avisarDeValor(e.target.value))}>
          {OPCIONES_AVISAR.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}
        </select>
        <div className="hint">
          «Lo general» sigue lo que dicen los ajustes; «Sí avisar» le muestra el banner aunque esté apagado en general; «No avisar» no se lo muestra.
        </div>
      </div>
      <div className="field">
        <label className="label" htmlFor="exc-motivo">Motivo <span className="opt">(opcional)</span></label>
        <textarea
          id="exc-motivo" className="textarea" rows={3} value={motivo} maxLength={MAX_MOTIVO_EXCEPCION}
          placeholder="Por ejemplo: prefiere que le llamemos" onChange={(e) => setMotivo(e.target.value)}
        />
      </div>
    </Modal>
  )
}
