// Cargar un saldo inicial: lo que ya se debía antes de la fecha de arranque (o cualquier deuda sin documento en el sistema).
import { useState } from 'react'
import { toast } from 'sonner'
import { Btn, Modal } from '@/components/ui'
import { ApiError, type TipoCuenta } from '@/api'
import { aCentavos, centavosDeTexto, deCentavos, erroresPorCampo, textoDinero } from '@/api/schemas/cobros'
import { MAX_DOCUMENTO, saldoFormSchema } from '@/api/schemas/cuentas'
import { ClientCombobox } from '@/features/clients/ClientCombobox'
import { nuevaClave } from '@/features/cobros/clave'
import { Aviso } from '@/features/cobros/components/Aviso'
import { ProveedorCombobox } from '@/features/suppliers/ProveedorCombobox'
import { useAccionUnica } from '@/hooks/useAccionUnica'
import { hoyLocal } from '@/lib/date'
import type { Cliente, Proveedor } from '@/types/domain'
import { TEXTOS, sumarDias } from '../format'
import { useCrearSaldo } from '../hooks'

export function SaldoInicialModal({ tipo, onClose }: { tipo: TipoCuenta; onClose: () => void }) {
  const crear = useCrearSaldo(tipo)
  const [clave, setClave] = useState(nuevaClave)
  const hoy = hoyLocal()
  const [cliente, setCliente] = useState<Cliente | null>(null)
  const [proveedor, setProveedor] = useState<Proveedor | null>(null)
  const [monto, setMonto] = useState('')
  const [fecha, setFecha] = useState(hoy)
  // El vencimiento sigue a la fecha (30 días) hasta que la persona lo cambie.
  const [vence, setVence] = useState<string | null>(null)
  const [documento, setDocumento] = useState('')
  const [errores, setErrores] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const vencimiento = vence ?? (/^\d{4}-\d{2}-\d{2}$/.test(fecha) ? sumarDias(fecha, 30) : '')
  const elegido = tipo === 'cobrar' ? cliente : proveedor
  const limpiar = (k: string) => setErrores((x) => ({ ...x, [k]: '' }))

  const guardar = useAccionUnica(async () => {
    setError(null)
    const p = saldoFormSchema(tipo, hoyLocal()).safeParse({
      terceroId: elegido ? Number(elegido.id) : null, monto, fecha, fechaVencimiento: vencimiento, documento,
    })
    if (!p.success) { setErrores(erroresPorCampo(p.error)); return }
    setErrores({})
    const d = p.data
    setSaving(true)
    try {
      const r = await crear.mutateAsync({
        ...(tipo === 'cobrar' ? { client_id: d.terceroId } : { proveedor_id: d.terceroId }),
        monto: deCentavos(centavosDeTexto(d.monto) as number),
        fecha: d.fecha, fecha_vencimiento: d.fechaVencimiento, documento: d.documento || undefined, idempotency_key: clave,
      })
      if (r.repetido) toast.info('Este saldo ya estaba cargado: no se duplicó.')
      else toast.success(`Saldo inicial de ${textoDinero(aCentavos(r.cuenta.monto))} cargado a ${r.cuenta.tercero.nombre}.`)
      onClose()
    } catch (e) {
      if (e instanceof ApiError && e.codigo === 'CLAVE_CON_OTROS_DATOS') setClave(nuevaClave())
      setError(e instanceof ApiError ? e.message : 'No se pudo cargar el saldo.')
    } finally {
      setSaving(false)
    }
  })

  const campo = (k: string, extra = '') => 'field' + extra + (errores[k] ? ' field-error' : '')

  return (
    <Modal
      title="Saldo inicial" sub={tipo === 'cobrar' ? 'Lo que un cliente ya te debía' : 'Lo que ya le debías a un proveedor'}
      icon="wallet" width={560} onClose={onClose} bloqueado={saving}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose} disabled={saving}>Cancelar</Btn>
          <Btn variant="primary" icon="check" onClick={() => void guardar()} disabled={saving}>{saving ? 'Guardando…' : 'Cargar saldo'}</Btn>
        </>
      }
    >
      {error && <Aviso tono="error">{error}</Aviso>}
      <div className="form-grid">
        <div className={campo('terceroId', ' full')}>
          <label className="label">{TEXTOS[tipo].tercero} <span className="req">*</span></label>
          {tipo === 'cobrar'
            ? <ClientCombobox value={cliente} onChange={(c) => { setCliente(c); limpiar('terceroId') }} invalido={!!errores.terceroId} />
            : <ProveedorCombobox value={proveedor} onChange={(pr) => { setProveedor(pr); limpiar('terceroId') }} />}
          {errores.terceroId && <div className="err-msg">{errores.terceroId}</div>}
        </div>
        <div className={campo('monto')}>
          <label className="label" htmlFor="saldo-monto">Monto que se debe <span className="req">*</span></label>
          <div className="input-group">
            <span className="input-prefix">RD$</span>
            <input id="saldo-monto" className="input" inputMode="decimal" value={monto} onChange={(e) => { setMonto(e.target.value); limpiar('monto') }} />
          </div>
          {errores.monto && <div className="err-msg">{errores.monto}</div>}
        </div>
        <div className={campo('documento')}>
          <label className="label" htmlFor="saldo-doc">Documento <span className="opt">(opcional)</span></label>
          <input
            id="saldo-doc" className="input" value={documento} maxLength={MAX_DOCUMENTO} placeholder="NCF o número de la factura"
            onChange={(e) => { setDocumento(e.target.value); limpiar('documento') }}
          />
          {errores.documento && <div className="err-msg">{errores.documento}</div>}
        </div>
        <div className={campo('fecha')}>
          <label className="label" htmlFor="saldo-fecha">Fecha del documento <span className="req">*</span></label>
          <input
            id="saldo-fecha" className="input" type="date" value={fecha} max={hoy}
            onChange={(e) => { setFecha(e.target.value); limpiar('fecha') }}
          />
          {errores.fecha && <div className="err-msg">{errores.fecha}</div>}
        </div>
        <div className={campo('fechaVencimiento')}>
          <label className="label" htmlFor="saldo-vence">Vence <span className="req">*</span></label>
          <input
            id="saldo-vence" className="input" type="date" value={vencimiento}
            onChange={(e) => { setVence(e.target.value); limpiar('fechaVencimiento') }}
          />
          {errores.fechaVencimiento && <div className="err-msg">{errores.fechaVencimiento}</div>}
        </div>
      </div>
    </Modal>
  )
}
