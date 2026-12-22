// Anular un abono o un saldo inicial: piden un motivo (opcional) y no borran nada.
import { useState } from 'react'
import { Btn, Modal } from '@/components/ui'
import { ApiError } from '@/api'
import { motivoFormSchema } from '@/api/schemas/cobros'
import { Aviso } from '@/features/cobros/components/Aviso'
import { useAccionUnica } from '@/hooks/useAccionUnica'

export function MotivoModal({ titulo, sub, aviso, boton, onConfirmar, onClose }: {
  titulo: string
  sub: string
  aviso: string
  boton: string
  /** Hace la anulación; si falla, lanza y el texto sale aquí. */
  onConfirmar: (motivo: string | undefined) => Promise<unknown>
  onClose: () => void
}) {
  const [motivo, setMotivo] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const confirmar = useAccionUnica(async () => {
    setError(null)
    const p = motivoFormSchema.safeParse({ motivo })
    if (!p.success) { setError(p.error.issues[0].message); return }
    setSaving(true)
    try {
      await onConfirmar(p.data.motivo || undefined)
      onClose()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudo anular.')
    } finally {
      setSaving(false)
    }
  })

  return (
    <Modal
      title={titulo} sub={sub} icon="ban" onClose={onClose} bloqueado={saving}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose} disabled={saving}>No anular</Btn>
          <Btn variant="danger" icon="ban" onClick={() => void confirmar()} disabled={saving}>{saving ? 'Anulando…' : boton}</Btn>
        </>
      }
    >
      <Aviso>{aviso}</Aviso>
      {error && <Aviso tono="error">{error}</Aviso>}
      <div className="field">
        <label className="label" htmlFor="motivo-cuenta">Motivo <span className="opt">(opcional)</span></label>
        <textarea
          id="motivo-cuenta" className="textarea" rows={3} value={motivo} maxLength={255} autoFocus
          onChange={(e) => setMotivo(e.target.value)}
        />
      </div>
    </Modal>
  )
}
