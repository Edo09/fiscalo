// La excepción del aviso y del bloqueo de UNA empresa (solo la plataforma): avisarle aunque lo general diga que no (o no avisarle aunque diga que sí),
// bloquearle la emisión siempre o nunca, darle otros días de gracia, o una prórroga hasta una fecha; con el motivo (opcional). Reemplaza la excepción
// entera: "Quitar excepción" la borra y la empresa vuelve a lo general. Si la API rechaza el cambio (una empresa que es parte de un grupo y no su
// cabeza, por ejemplo), su texto, que dice qué hacer, se muestra aquí.
import { useState } from 'react'
import { toast } from 'sonner'
import { Btn, Modal } from '@/components/ui'
import { ApiError, type EmpresaPolitica, type ExcepcionPoliticaInput } from '@/api'
import { useAccionUnica } from '@/hooks/useAccionUnica'
import {
  EXCEPCION_VACIA, GRACIA_MAX, GRACIA_MIN, MAX_MOTIVO_EXCEPCION, OPCIONES_AVISAR, OPCIONES_BLOQUEAR, avisarDeValor, bloquearDeValor, borradorDeExcepcion,
  estadoDeExcepcion, valorDeAvisar, valorDeBloquear,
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
      title="Excepción del aviso y del bloqueo" sub={empresa.nombre} icon="bell" onClose={onCerrar} bloqueado={saving}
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
        <label className="label" htmlFor="exc-bloquear">Bloquear</label>
        <select
          id="exc-bloquear" className="select" value={valorDeBloquear(borrador.bloquear)}
          onChange={(e) => setBorrador({ ...borrador, bloquear: bloquearDeValor(e.target.value) })}
        >
          {OPCIONES_BLOQUEAR.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}
        </select>
        <div className="hint">
          «Lo general» sigue lo que dicen los ajustes; «Siempre» la bloquea si no paga aunque el bloqueo esté apagado en general; «Nunca» no la bloquea
          aunque esté encendido. Solo cuenta en producción (ecf).
        </div>
      </div>
      <div className={'field' + (estado.errorGracia ? ' field-error' : '')}>
        <label className="label" htmlFor="exc-gracia">Días de gracia propios <span className="opt">(opcional)</span></label>
        <input
          id="exc-gracia" className="input" inputMode="numeric" maxLength={2} value={borrador.gracia} placeholder="Los de lo general"
          onChange={(e) => setBorrador({ ...borrador, gracia: e.target.value })}
        />
        {estado.errorGracia
          ? <div className="err-msg">{estado.errorGracia}</div>
          : <div className="hint">De {GRACIA_MIN} a {GRACIA_MAX}. En blanco usa los días de gracia de lo general.</div>}
      </div>
      <div className={'field' + (estado.errorProrroga ? ' field-error' : '')}>
        <label className="label" htmlFor="exc-prorroga">Prórroga hasta <span className="opt">(opcional)</span></label>
        <input
          id="exc-prorroga" className="input" type="date" min={hoy} value={borrador.prorroga}
          onChange={(e) => setBorrador({ ...borrador, prorroga: e.target.value })}
        />
        {estado.errorProrroga
          ? <div className="err-msg">{estado.errorProrroga}</div>
          : <div className="hint">No se la bloquea hasta ese día, inclusive, aunque su suscripción esté vencida. En blanco: sin prórroga.</div>}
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
