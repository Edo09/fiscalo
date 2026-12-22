// Abonar a una cuenta (todo o una parte). El monto no puede pasar del saldo ni la fecha ser de mañana. Cada apertura
// genera UNA clave de idempotencia: si la respuesta se pierde y se repite, el servidor devuelve el mismo abono.
import { useState } from 'react'
import { toast } from 'sonner'
import { Btn, ErrorState, Icon, LoadingState, Modal, type IconName } from '@/components/ui'
import { ApiError, type CuentaDetalle, type MetodoAbono, type TipoCuenta } from '@/api'
import { aCentavos, centavosDeTexto, deCentavos, erroresPorCampo, textoDinero, textoMontoCampo } from '@/api/schemas/cobros'
import { ETIQUETA_METODO_ABONO, METODOS_ABONO, abonoFormSchema } from '@/api/schemas/cuentas'
import { nuevaClave } from '@/features/cobros/clave'
import { Aviso } from '@/features/cobros/components/Aviso'
import { fechaCorta } from '@/features/cobros/format'
import { useAccionUnica } from '@/hooks/useAccionUnica'
import { hoyLocal } from '@/lib/date'
import { admiteAbono } from '../format'
import { useDetalleParaAbono, useRegistrarAbono } from '../hooks'

/** Los 409 que dicen "esa clave ya es de otra operación": el siguiente intento tiene que ser una operación NUEVA. */
const CODIGOS_CLAVE_USADA = ['CLAVE_CON_OTROS_DATOS', 'ABONO_ANULADO']

const ICONO_METODO: Record<MetodoAbono, IconName> = {
  efectivo: 'banknote', transferencia: 'landmark', cheque: 'file-text', tarjeta: 'credit-card', retencion: 'percent', nota_credito: 'file-minus',
}

export function AbonoModal({ tipo, cuentaId, onClose }: { tipo: TipoCuenta; cuentaId: number; onClose: () => void }) {
  const { data, error, loading, reload } = useDetalleParaAbono(tipo, cuentaId)
  if (loading) return <Modal title="Registrar abono" icon="banknote" onClose={onClose}><LoadingState rows={3} /></Modal>
  // Solo un error SIN dato impide abrirlo: con dato (un refetch fallido) el formulario sigue y no pierde lo escrito.
  if (!data) {
    return (
      <Modal title="Registrar abono" icon="banknote" onClose={onClose}>
        <ErrorState title="No se pudo abrir la cuenta" onRetry={reload}>{error}</ErrorState>
      </Modal>
    )
  }
  return <FormAbono tipo={tipo} detalle={data} errorActualizar={error} onClose={onClose} />
}

function FormAbono({ tipo, detalle, errorActualizar, onClose }: {
  tipo: TipoCuenta; detalle: CuentaDetalle; errorActualizar: string | null; onClose: () => void
}) {
  const cuenta = detalle.cuenta
  const registrar = useRegistrarAbono(tipo)
  const [clave, setClave] = useState(nuevaClave)
  const hoy = hoyLocal()
  const saldoCentavos = aCentavos(cuenta.saldo)
  const [monto, setMonto] = useState(textoMontoCampo(saldoCentavos))
  const [fecha, setFecha] = useState(hoy)
  const [metodo, setMetodo] = useState<MetodoAbono | ''>('efectivo')
  const [observaciones, setObservaciones] = useState('')
  const [errores, setErrores] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const admite = admiteAbono(cuenta)
  const completa = centavosDeTexto(monto) === saldoCentavos
  const nota = metodo === 'nota_credito'

  const guardar = useAccionUnica(async () => {
    setError(null)
    const parsed = abonoFormSchema(saldoCentavos, hoyLocal()).safeParse({ monto, fecha, metodo, observaciones })
    if (!parsed.success) { setErrores(erroresPorCampo(parsed.error)); return }
    setErrores({})
    const d = parsed.data
    setSaving(true)
    try {
      const r = await registrar.mutateAsync({
        cuentaId: cuenta.id,
        abono: {
          monto: deCentavos(centavosDeTexto(d.monto) as number), fecha: d.fecha, metodo: d.metodo,
          observaciones: d.observaciones || undefined, idempotency_key: clave,
        },
      })
      if (r.repetido) {
        toast.info(`Este abono ya estaba registrado (${textoDinero(aCentavos(r.abono.monto))} del ${fechaCorta(r.abono.fecha)}): no se duplicó.`)
      } else if (r.cuenta.estado === 'Saldada') {
        toast.success(`${r.cuenta.documento} quedó saldada.`)
      } else {
        toast.success(`Abono registrado. Saldo: ${textoDinero(aCentavos(r.cuenta.saldo))}.`)
      }
      onClose()
    } catch (e) {
      // La clave ya es de otra operación: lo que se mande ahora es un abono distinto y lleva clave propia.
      if (e instanceof ApiError && e.codigo && CODIGOS_CLAVE_USADA.includes(e.codigo)) setClave(nuevaClave())
      setError(e instanceof ApiError ? e.message : 'No se pudo registrar el abono.')
    } finally {
      setSaving(false)
    }
  })

  const campo = (k: string, extra = '') => 'field' + extra + (errores[k] ? ' field-error' : '')
  const limpiar = (k: string) => setErrores((x) => ({ ...x, [k]: '' }))

  return (
    <Modal
      title="Registrar abono" sub={`${cuenta.tercero.nombre} · ${cuenta.documento}`} icon="banknote" width={540}
      onClose={onClose} bloqueado={saving}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose} disabled={saving}>Cancelar</Btn>
          <Btn variant="primary" icon="check" onClick={() => void guardar()} disabled={saving || !admite}>
            {saving ? 'Registrando…' : completa ? 'Registrar y saldar' : 'Registrar abono'}
          </Btn>
        </>
      }
    >
      <div className="cobros-resumen-cobro">
        <div><div className="lbl">Monto</div><div className="val">{textoDinero(aCentavos(cuenta.monto))}</div></div>
        <div><div className="lbl">Abonado</div><div className="val">{textoDinero(aCentavos(cuenta.abonado))}</div></div>
        <div>
          <div className="lbl">Saldo</div>
          <div className="val" style={cuenta.estado === 'Vencida' ? { color: 'var(--danger)' } : undefined}>{textoDinero(saldoCentavos)}</div>
        </div>
      </div>

      {!admite && <Aviso tono="error">Esta cuenta está {cuenta.estado === 'Anulada' ? 'anulada' : 'saldada'}: ya no admite abonos.</Aviso>}
      {errorActualizar && <Aviso tono="error">No se pudo actualizar la cuenta ({errorActualizar}). Se muestran los últimos datos que llegaron.</Aviso>}
      {error && <Aviso tono="error">{error}</Aviso>}

      <div className="form-grid">
        <div className={campo('monto')}>
          <label className="label" htmlFor="abono-monto">Monto del abono <span className="req">*</span></label>
          <div className="input-group">
            <span className="input-prefix">RD$</span>
            <input
              id="abono-monto" className="input" inputMode="decimal" value={monto} autoFocus disabled={!admite}
              onChange={(e) => { setMonto(e.target.value); limpiar('monto') }}
            />
          </div>
          {errores.monto && <div className="err-msg">{errores.monto}</div>}
          {admite && !completa && (
            <button
              type="button" className="filter-chip" style={{ marginTop: 6, whiteSpace: 'nowrap' }}
              onClick={() => { setMonto(textoMontoCampo(saldoCentavos)); limpiar('monto') }}
            >
              <Icon name="check" />Saldar: {textoDinero(saldoCentavos)}
            </button>
          )}
        </div>
        <div className={campo('fecha')}>
          <label className="label" htmlFor="abono-fecha">Fecha <span className="req">*</span></label>
          <input
            id="abono-fecha" className="input" type="date" value={fecha} max={hoy} disabled={!admite}
            onChange={(e) => { setFecha(e.target.value); limpiar('fecha') }}
          />
          {errores.fecha && <div className="err-msg">{errores.fecha}</div>}
        </div>

        <div className={campo('metodo', ' full')}>
          <label className="label">Cómo se pagó <span className="req">*</span></label>
          <div className="cobros-metodos" role="radiogroup" aria-label="Cómo se pagó">
            {METODOS_ABONO.map((m) => (
              <button
                key={m} type="button" role="radio" aria-checked={metodo === m} disabled={!admite}
                className={'cobros-metodo' + (metodo === m ? ' on' : '')} onClick={() => { setMetodo(m); limpiar('metodo'); limpiar('observaciones') }}
              >
                <Icon name={ICONO_METODO[m]} size={16} />{ETIQUETA_METODO_ABONO[m]}
              </button>
            ))}
          </div>
          {errores.metodo && <div className="err-msg">{errores.metodo}</div>}
          {metodo === 'retencion' && <div className="text-xs muted-3" style={{ marginTop: 6 }}>Salda sin que entre ni salga dinero: escribe el monto retenido.</div>}
        </div>

        <div className={campo('observaciones', ' full')}>
          <label className="label" htmlFor="abono-obs">
            {nota ? <>NCF de la nota de crédito <span className="req">*</span></> : <>Observaciones <span className="opt">(opcional)</span></>}
          </label>
          <input
            id="abono-obs" className="input" value={observaciones} maxLength={255} disabled={!admite}
            placeholder={nota ? 'E340000000123' : 'Número de transferencia o cheque, quién pagó…'}
            onChange={(e) => { setObservaciones(e.target.value); limpiar('observaciones') }}
          />
          {errores.observaciones && <div className="err-msg">{errores.observaciones}</div>}
        </div>
      </div>
    </Modal>
  )
}
