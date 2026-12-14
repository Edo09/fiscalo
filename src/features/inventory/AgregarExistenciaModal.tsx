import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Btn, Modal } from '@/components/ui'
import { ApiError, crearAjuste } from '@/api'
import { problemaCantidad, useUnidadesMedida } from '@/components/unidadesMedida'
import { useAccionUnica } from '@/hooks/useAccionUnica'
import { fmtCantidad } from '@/lib/format'
import { ajusteAgregar, dejaExistenciaEntera, filasAgregar, type FilaAgregar } from './agregarExistencia'
import type { FaltanteStock } from './existencia'

/* FISCALO — «Agregar existencia» desde una factura (spec 2026-12-14-facturas-solo-productos).
   Lo abre el aviso de falta de existencia (rojo, o el de la línea) de los dos formularios de
   factura. Es lo más corto posible, para que en una ferretería nadie prefiera escribir la
   línea a mano por no perder tiempo con el inventario: una fila por producto que falta, con
   «Pides X · Hay Y» y la cantidad que falta ya puesta (y enfocada: Enter confirma). Crea un
   ajuste de entrada de mercancía con el costo del producto; no pregunta motivo, nota ni costo.
   No toca la factura: al terminar, el formulario vuelve a leer la existencia y quita el aviso
   rojo, y la persona sigue donde estaba.
   Si el API rechaza el ajuste (una fracción en un producto por unidades, por ejemplo) el
   mensaje sale como aviso y el modal queda abierto: no se movió nada. */
export function AgregarExistenciaModal({ faltantes, onClose, onAgregado }: {
  faltantes: FaltanteStock[]
  onClose: () => void
  /** Ya se agregó la existencia y el catálogo se refrescó: recibe los productos que cambiaron. */
  onAgregado: (productIds: number[]) => Promise<void> | void
}) {
  const queryClient = useQueryClient()
  const unidades = useUnidadesMedida()
  // Las filas se arman al abrir; lo que cambia después es solo lo que la persona escribe.
  const [filas] = useState(() => filasAgregar(faltantes))
  // Lo que se teclea va como texto: así se puede borrar y reescribir sin que el campo salte.
  const [textos, setTextos] = useState<Record<number, string>>(
    () => Object.fromEntries(filas.map((f) => [f.productId, String(f.cantidad)])),
  )
  const [guardando, setGuardando] = useState(false)

  const cantidadDe = (f: FilaAgregar): number => Number(textos[f.productId])
  // Mismo juicio que el API: una cantidad que deja entera una existencia con fracción no se
  // juzga con la unidad (null = sin unidad que juzgar); lo demás, sí, con tope de 3 decimales.
  const problemaDe = (f: FilaAgregar): string | null => {
    const cantidad = cantidadDe(f)
    return problemaCantidad(cantidad, {
      unidadId: dejaExistenciaEntera(f.hay, cantidad) ? null : f.unidadMedida,
      catalogo: unidades,
      maxDecimales: 3,
    })
  }
  const hayProblema = filas.some((f) => problemaDe(f) !== null)

  // Acción única: un doble clic crearía dos ajustes y subiría la existencia el doble.
  const agregar = useAccionUnica(async () => {
    if (hayProblema || guardando) return
    const ajuste = ajusteAgregar(filas.map((f) => ({ productId: f.productId, cantidad: cantidadDe(f) })))
    if (ajuste === null) return
    setGuardando(true)
    try {
      await crearAjuste(ajuste)
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'No se pudo agregar la existencia.')
      setGuardando(false)
      return
    }
    // Desde aquí el ajuste ya está hecho: nada de lo que sigue debe pasar por un error de guardado.
    // El catálogo de la factura sale de estas consultas: se espera a que vuelva con la existencia
    // nueva para que, al cerrar, el aviso de la línea ya no la dé por faltante.
    void queryClient.invalidateQueries({ queryKey: ['inventario'] })
    await queryClient.invalidateQueries({ queryKey: ['products'] })
    toast.success(
      ajuste.lineas.length === 1
        ? `Se agregaron ${fmtCantidad(ajuste.lineas[0].cantidad)} de «${filas.find((f) => f.productId === ajuste.lineas[0].product_id)?.nombre ?? 'el producto'}».`
        : `Existencia agregada a ${ajuste.lineas.length} productos.`,
    )
    try {
      await onAgregado(ajuste.lineas.map((l) => l.product_id))
    } catch {
      /* La existencia ya se agregó; si la pantalla no pudo releerla, se actualiza sola al recargar el catálogo. */
    }
    onClose()
  })

  return (
    <Modal
      title="Agregar existencia"
      sub="Para poder facturar"
      icon="package"
      width={460}
      bloqueado={guardando}
      onClose={onClose}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose} disabled={guardando}>Cancelar</Btn>
          <Btn variant="primary" icon="check" onClick={() => void agregar()} disabled={hayProblema || guardando}>
            {guardando ? 'Agregando…' : 'Agregar existencia'}
          </Btn>
        </>
      }
    >
      <div className="col gap-md">
        {filas.map((f, i) => {
          const problema = problemaDe(f)
          return (
            <div key={f.productId} className="col gap-sm">
              <div className="row between gap-md" style={{ alignItems: 'center' }}>
                <div style={{ minWidth: 0 }}>
                  <div className="fw6">{f.nombre}</div>
                  <div className="text-sm muted">
                    Pides {fmtCantidad(f.pides)} · Hay {fmtCantidad(f.hay)}
                    {f.sku && <span className="cell-sub mono"> · {f.sku}</span>}
                  </div>
                </div>
                <input
                  className="input" type="number" min={0}
                  step="any" inputMode="decimal"
                  style={{ width: 110, textAlign: 'right', flexShrink: 0 }}
                  value={textos[f.productId]}
                  autoFocus={i === 0}
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => setTextos((t) => ({ ...t, [f.productId]: e.target.value }))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      void agregar()
                    }
                  }}
                  disabled={guardando}
                  aria-label={`Cantidad a agregar de ${f.nombre}`}
                  aria-invalid={problema != null || undefined}
                />
              </div>
              {problema && <div className="err-msg">{problema}</div>}
            </div>
          )
        })}
        <div className="text-sm muted">Queda registrado como una entrada de mercancía en Ajustes de inventario.</div>
      </div>
    </Modal>
  )
}
