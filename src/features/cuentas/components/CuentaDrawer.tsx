// Una cuenta: saldo, de dónde sale el monto, sus abonos (con «Anular»; los anulados quedan tachados) y las notas de
// crédito aplicadas. Desde aquí se abona y, si es un saldo inicial sin abonos, se anula.
import { useState } from 'react'
import { toast } from 'sonner'
import { Badge, Btn, Drawer, ErrorState, LoadingState, Money } from '@/components/ui'
import type { AbonoCuenta, CuentaDetalle, TipoCuenta } from '@/api'
import { aCentavos, textoDinero } from '@/api/schemas/cobros'
import { ETIQUETA_METODO_ABONO } from '@/api/schemas/cuentas'
import { Aviso } from '@/features/cobros/components/Aviso'
import { fechaCorta } from '@/features/cobros/format'
import { hoyLocal } from '@/lib/date'
import {
  TONO_ESTADO_CUENTA, admiteAbono, puedeAnularAbono, puedeAnularSaldo, textoOrigen, textoVencimiento,
} from '../format'
import { useAnularAbono, useAnularSaldo, useDetalleCuenta } from '../hooks'
import { MotivoModal } from './MotivoModal'

function Desglose({ d, monto }: { d: CuentaDetalle['desglose']; monto: number }) {
  const restas: Array<[string, number]> = [
    ['Retención de ITBIS', d.retencion_itbis],
    ['Retención de ISR', d.retencion_isr],
    ['Pagado en el documento', d.abono_documento],
  ].filter((r): r is [string, number] => (r[1] as number) > 0)
  if (restas.length === 0) return null
  return (
    <div className="cobros-pagos mb-md">
      <table>
        <tbody>
          <tr><td>Total del documento</td><td className="num"><Money value={d.total} /></td></tr>
          {restas.map(([etiqueta, valor]) => (
            <tr key={etiqueta}><td>{etiqueta}</td><td className="num">− <Money value={valor} /></td></tr>
          ))}
          <tr><td className="fw6">Monto de la cuenta</td><td className="num fw6"><Money value={monto} /></td></tr>
        </tbody>
      </table>
    </div>
  )
}

function Abonos({ abonos, onAnular }: { abonos: AbonoCuenta[]; onAnular: (a: AbonoCuenta) => void }) {
  if (abonos.length === 0) return <p className="text-sm muted">Todavía no tiene abonos.</p>
  return (
    <div className="cobros-pagos mb-md">
      <table>
        <thead>
          <tr><th>Fecha</th><th>Cómo</th><th style={{ textAlign: 'right' }}>Monto</th><th></th></tr>
        </thead>
        <tbody>
          {abonos.map((a) => (
            <tr key={a.id} className={a.anulado ? 'anulado' : undefined}>
              <td>{fechaCorta(a.fecha)}</td>
              <td>
                {ETIQUETA_METODO_ABONO[a.metodo]}{a.automatico && a.nota_ncf ? ` ${a.nota_ncf}` : ''}
                {a.automatico && <div className="cell-sub">Aplicada sola</div>}
                {a.observaciones && <div className="cell-sub">{a.observaciones}</div>}
                {a.anulado && <div className="cell-sub">Anulado{a.motivo_anulacion ? `: ${a.motivo_anulacion}` : ''}</div>}
              </td>
              <td className="num"><Money value={a.monto} cur={false} /></td>
              <td className="sin-tachar" style={{ textAlign: 'right' }}>
                {puedeAnularAbono(a) && <button type="button" className="filter-chip" onClick={() => onAnular(a)}>Anular</button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Notas({ notas }: { notas: CuentaDetalle['notas'] }) {
  if (notas.length === 0) return null
  return (
    <>
      <h4 className="text-sm fw6">Notas de crédito</h4>
      <div className="cobros-pagos mb-md">
        <table>
          <tbody>
            {notas.map((n) => (
              <tr key={n.ncf}>
                <td>
                  <span className="mono">{n.ncf}</span>
                  <div className="cell-sub">{fechaCorta(n.fecha)} · aplicados {textoDinero(aCentavos(n.aplicado))}</div>
                  {n.excedente > 0 && <div className="cell-sub">Sobran {textoDinero(aCentavos(n.excedente))}: no quedan como saldo a favor.</div>}
                </td>
                <td className="num"><Money value={n.monto} cur={false} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

export function CuentaDrawer({ tipo, cuentaId, bloqueado, onAbonar, onTercero, onClose }: {
  tipo: TipoCuenta
  cuentaId: number
  /** Hay un modal encima: Escape no cierra el panel. */
  bloqueado: boolean
  onAbonar: (id: number) => void
  onTercero: (c: CuentaDetalle['cuenta']) => void
  onClose: () => void
}) {
  const { data, error, loading, reload } = useDetalleCuenta(tipo, cuentaId)
  const anularAbono = useAnularAbono(tipo)
  const anularSaldo = useAnularSaldo(tipo)
  const [abono, setAbono] = useState<AbonoCuenta | null>(null)
  const [saldoAnular, setSaldoAnular] = useState(false)

  if (loading) return <Drawer title="Cuenta" onClose={onClose}><LoadingState rows={4} /></Drawer>
  if (!data) {
    return <Drawer title="Cuenta" onClose={onClose}><ErrorState title="No se pudo abrir la cuenta" onRetry={reload}>{error}</ErrorState></Drawer>
  }

  const c = data.cuenta
  const vence = textoVencimiento(c, hoyLocal())

  return (
    <>
      <Drawer
        title={<button type="button" className="cuentas-tercero" title="Ver su estado de cuenta" onClick={() => onTercero(c)}>{c.tercero.nombre}</button>}
        sub={`${textoOrigen(c)} · ${c.documento}`}
        onClose={onClose}
        cerrarConEscape={!bloqueado && abono === null && !saldoAnular}
        footer={
          <>
            <Btn variant="ghost" onClick={onClose}>Cerrar</Btn>
            {puedeAnularSaldo(c) && <Btn variant="ghost" icon="ban" onClick={() => setSaldoAnular(true)}>Anular saldo inicial</Btn>}
            {admiteAbono(c) && <Btn variant="primary" icon="banknote" onClick={() => onAbonar(c.id)}>Abonar</Btn>}
          </>
        }
      >
        <div className="cobros-resumen-cobro">
          <div><div className="lbl">Monto</div><div className="val">{textoDinero(aCentavos(c.monto))}</div></div>
          <div><div className="lbl">Abonado</div><div className="val">{textoDinero(aCentavos(c.abonado))}</div></div>
          <div>
            <div className="lbl">Saldo</div>
            <div className={'val' + (c.estado === 'Anulada' ? ' cuentas-sin-efecto' : '')} style={c.estado === 'Vencida' ? { color: 'var(--danger)' } : undefined}>
              {textoDinero(aCentavos(c.saldo))}
            </div>
          </div>
        </div>
        <div className="row gap-sm text-sm muted mb-md" style={{ flexWrap: 'wrap' }}>
          <Badge tone={TONO_ESTADO_CUENTA[c.estado]} dot>{c.estado}</Badge>
          <span>Del {fechaCorta(c.fecha)} · vence el {fechaCorta(c.fecha_vencimiento)}{vence ? ` · ${vence}` : ''}</span>
        </div>
        {c.aviso && <Aviso tono={c.estado === 'Anulada' ? 'error' : 'info'}>{c.aviso}</Aviso>}
        <Desglose d={data.desglose} monto={c.monto} />
        <h4 className="text-sm fw6">Abonos</h4>
        <Abonos abonos={data.abonos} onAnular={setAbono} />
        <Notas notas={data.notas} />
      </Drawer>

      <div className="cobros-capa-modal">
        {abono && (
          <MotivoModal
            titulo="Anular abono" sub={`${textoDinero(aCentavos(abono.monto))} del ${fechaCorta(abono.fecha)}`}
            aviso="El abono no se borra: queda a la vista, tachado, y la cuenta vuelve a deber ese monto."
            boton="Anular el abono"
            onConfirmar={async (motivo) => {
              const r = await anularAbono.mutateAsync({ abonoId: abono.id, motivo })
              toast.success(`Abono anulado. Saldo: ${textoDinero(aCentavos(r.cuenta.saldo))}.`)
            }}
            onClose={() => setAbono(null)}
          />
        )}
        {saldoAnular && (
          <MotivoModal
            titulo="Anular saldo inicial" sub={`${c.tercero.nombre} · ${textoDinero(aCentavos(c.monto))}`}
            aviso="El saldo queda como anulado y deja de contar. Si fue un error de digitación, cárgalo otra vez con el monto correcto."
            boton="Anular el saldo"
            onConfirmar={async (motivo) => {
              await anularSaldo.mutateAsync({ cuentaId: c.id, motivo })
              toast.success('Saldo inicial anulado.')
            }}
            onClose={() => setSaldoAnular(false)}
          />
        )}
      </div>
    </>
  )
}
