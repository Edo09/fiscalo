// «Registrar pago» desde Pagos: se busca una factura pendiente por proveedor o número y, al elegirla, se abre el
// formulario de abono de siempre. Salen las cuentas por pagar con saldo (también las de proveedores fuera del catálogo).
import { useEffect, useState } from 'react'
import { ErrorState, LoadingState, Modal } from '@/components/ui'
import { aCentavos, textoDinero } from '@/api/schemas/cobros'
import { fechaCorta } from '@/features/cobros/format'
import { hoyLocal } from '@/lib/date'
import { cuentasPagables, textoVencimiento } from '../format'
import { useListaCuentas } from '../hooks'

const BUSQUEDA_MS = 350

export function RegistrarPagoModal({ onElegir, onClose }: { onElegir: (cuentaId: number) => void; onClose: () => void }) {
  const [texto, setTexto] = useState('')
  const [query, setQuery] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setQuery(texto.trim()), BUSQUEDA_MS)
    return () => clearTimeout(t)
  }, [texto])

  const lista = useListaCuentas('pagar', { estado: 'abiertas', query: query || undefined, page: 1, pageSize: 100 }, true)
  const filas = lista.data?.filas ?? []
  const pagables = cuentasPagables(filas)
  const hayMas = (lista.data?.pagination.total ?? 0) > filas.length
  const hoy = hoyLocal()

  return (
    <Modal title="Registrar pago" sub="Elige la factura que vas a pagar" icon="banknote" width={560} onClose={onClose}>
      <div className="field">
        <label className="label" htmlFor="pago-buscar">Proveedor o número de factura</label>
        <input id="pago-buscar" className="input" autoFocus value={texto} onChange={(e) => setTexto(e.target.value)} />
      </div>
      {lista.loading ? (
        <LoadingState rows={3} />
      ) : !lista.data ? (
        <ErrorState title="No se pudieron cargar las facturas" onRetry={lista.reload}>{lista.error}</ErrorState>
      ) : pagables.length === 0 ? (
        <p className="text-sm muted">{query ? 'Ninguna factura pendiente coincide.' : 'No tienes facturas pendientes de pago.'}</p>
      ) : (
        <ul className="pagos-pendientes">
          {pagables.map((c) => {
            const vence = textoVencimiento(c, hoy)
            return (
              <li key={c.id}>
                <button type="button" onClick={() => onElegir(c.id)}>
                  <span className="pagos-pendiente-datos">
                    <span className="fw6">{c.tercero.nombre}</span>
                    <span className="text-xs muted">
                      <span className="mono">{c.documento}</span> · vence el {fechaCorta(c.fecha_vencimiento)}
                      {c.estado === 'Vencida' && <span style={{ color: 'var(--danger)' }}> · {vence}</span>}
                    </span>
                  </span>
                  <span className="fw6 num">{textoDinero(aCentavos(c.saldo))}</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {hayMas && <p className="text-xs muted-3">Hay más facturas pendientes: escribe el proveedor o el número para encontrarla.</p>}
    </Modal>
  )
}
