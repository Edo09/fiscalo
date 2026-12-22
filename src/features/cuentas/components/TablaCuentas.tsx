// La lista de cuentas, de la que vence antes a la que vence después. Tocar la fila abre sus abonos; tocar el nombre, el
// estado de cuenta de ese cliente o proveedor.
import { Badge, Btn, Money, TblWrap } from '@/components/ui'
import type { Cuenta, TipoCuenta } from '@/api'
import { fechaCorta } from '@/features/cobros/format'
import { TEXTOS, TONO_ESTADO_CUENTA, admiteAbono, saldoPendiente, textoOrigen, textoVencimiento } from '../format'
import { AvisoDeCuenta } from './AvisoDeCuenta'

export function TablaCuentas({ tipo, filas, hoy, onAbrir, onAbonar, onTercero }: {
  tipo: TipoCuenta
  filas: Cuenta[]
  hoy: string
  onAbrir: (c: Cuenta) => void
  onAbonar: (c: Cuenta) => void
  onTercero: (c: Cuenta) => void
}) {
  const textos = TEXTOS[tipo]

  return (
    <TblWrap>
      <table className="tbl">
        {/* En una ventana angosta se pliegan primero lo abonado (pl-1), el monto (pl-2), el documento (pl-3) y, en un teléfono,
            el vencimiento y el estado (pl-4), que pasan a un renglón bajo el nombre: ver TblWrap. */}
        <thead>
          <tr>
            <th>{textos.tercero}</th><th className="pl-3">Documento</th><th className="pl-4">Vence</th><th className="num pl-2">{textos.monto}</th>
            <th className="num pl-1">Abonado</th><th className="num">Saldo</th><th className="pl-4">Estado</th><th style={{ width: 110 }}></th>
          </tr>
        </thead>
        <tbody>
          {filas.map((c) => {
            const vence = textoVencimiento(c, hoy)
            const vencida = c.estado === 'Vencida'
            return (
              <tr key={c.id} onClick={() => onAbrir(c)}>
                <td>
                  <button
                    type="button" className="cuentas-tercero celda-texto" title={`${c.tercero.nombre} — ver su estado de cuenta`}
                    onClick={(e) => { e.stopPropagation(); onTercero(c) }}
                  >
                    {c.tercero.nombre}
                  </button>
                  {c.tercero.rnc && <div className="cell-sub mono">{c.tercero.rnc}</div>}
                  <div className="cell-sub cuentas-movil" style={vencida ? { color: 'var(--danger)' } : undefined}>
                    {vence || `${c.estado} · ${fechaCorta(c.fecha_vencimiento)}`}
                  </div>
                  <AvisoDeCuenta cuenta={c} />
                </td>
                <td className="pl-3">
                  <span className="cell-main mono" title={c.documento}>{c.documento}</span>
                  <div className="cell-sub">{textoOrigen(c)} · {fechaCorta(c.fecha)}</div>
                </td>
                <td className="pl-4">
                  <span className="text-sm">{fechaCorta(c.fecha_vencimiento)}</span>
                  {vence && <div className="cell-sub" style={vencida ? { color: 'var(--danger)' } : undefined}>{vence}</div>}
                </td>
                <td className="num muted pl-2"><Money value={c.monto} cur={false} /></td>
                <td className="num muted pl-1"><Money value={c.abonado} cur={false} /></td>
                <td className={'num fw6' + (c.estado === 'Anulada' ? ' cuentas-sin-efecto' : '')} style={vencida ? { color: 'var(--danger)' } : undefined}>
                  <Money value={c.saldo} cur={false} />
                </td>
                <td className="pl-4"><Badge tone={TONO_ESTADO_CUENTA[c.estado]} dot>{c.estado}</Badge></td>
                <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                  {admiteAbono(c) && (
                    <Btn variant="secondary" size="sm" icon="banknote" aria-label={`Abonar a ${c.documento}`} title="Abonar" onClick={() => onAbonar(c)}>
                      <span className="cuentas-accion-texto">Abonar</span>
                    </Btn>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
        <tfoot>
          {/* Una celda por columna que se pliega: ver TblWrap. */}
          <tr style={{ background: 'var(--surface-2)' }}>
            <td className="fw6 text-sm" style={{ padding: '11px 14px' }}>Saldo de esta página ({filas.length})</td>
            <td className="pl-3"></td>
            <td className="pl-4"></td>
            <td className="pl-2"></td>
            <td className="pl-1"></td>
            <td className="num fw6" style={{ padding: '11px 14px' }}><Money value={saldoPendiente(filas)} cur={false} /></td>
            <td className="pl-4"></td>
            <td></td>
          </tr>
        </tfoot>
      </table>
    </TblWrap>
  )
}
