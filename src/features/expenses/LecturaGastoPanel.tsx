import { useEffect, useRef, useState } from 'react'
import { Btn, Card, Icon } from '@/components/ui'
import { leerGastoFoto } from '@/api'
import type { LecturaGastoData } from '@/api'
import { TEXTO_FALLO_LECTURA_GASTO, TIPOS_FACTURA, prepararFactura } from '@/lib/fotoFactura'
import { crearLector, type EstadoLector } from './lectorDeFacturas'

/* Lectura de un ticket o recibo por foto (spec api-gratex docs/specs/lectura-factura-gastos.md, entrega B).
   La tarjeta «Leer de una foto» de Registrar gasto: la persona sube una foto o un PDF del ticket o la factura y el formulario se
   rellena (eso lo hace quien recibe `onLeida`; aquí solo se sube, se espera y se avisa si falla).

   Copia deliberada de LecturaFacturaPanel (el de las compras): su texto está fijado por pruebas y no se toca. Cambia lo que lee
   (`leerGastoFoto`, que manda el perfil «gasto»), el texto de fallo y el botón.

   Reposo → preparando la imagen → leyendo (con «Cancelar») → reposo, con la lectura o con un error. Un clic activo a la
   vez: el botón se apaga mientras haya una lectura en curso. El orden de todo eso vive en lectorDeFacturas.ts.

   Sin cámara directa: el selector del teléfono ofrece cámara o galería. El formulario sigue editable mientras se lee. */
export function LecturaGastoPanel({ onLeida }: { onLeida: (lectura: LecturaGastoData, archivo: Blob) => void }) {
  const [estado, setEstado] = useState<EstadoLector>('reposo')
  const [error, setError] = useState<string | null>(null)
  const entrada = useRef<HTMLInputElement>(null)

  // El lector se crea una sola vez y entrega la lectura al `onLeida` de hoy (igual que las refs de useHistoryNav).
  const alLeer = useRef(onLeida)
  useEffect(() => {
    alLeer.current = onLeida
  })
  const [lector] = useState(() => crearLector<LecturaGastoData>({
    preparar: (a) => prepararFactura(a),
    leer: (a, signal) => leerGastoFoto(a, { signal }),
    alCambiar: setEstado,
    alLeer: (lectura, archivo) => alLeer.current(lectura, archivo),
    alFallar: setError,
    textoFallo: TEXTO_FALLO_LECTURA_GASTO,
  }))
  // Al salir de la página se cancela la lectura en curso: no hay a quién entregarla.
  useEffect(() => () => lector.cancelar(), [lector])

  return (
    <Card title="Leer de una foto">
      <input
        ref={entrada} type="file" hidden accept={TIPOS_FACTURA.join(',')}
        onChange={(e) => {
          const archivo = e.target.files?.[0]
          // Se vacía para poder elegir el mismo archivo otra vez (una foto retomada, por ejemplo).
          e.target.value = ''
          if (archivo) void lector.leer(archivo)
        }}
      />
      <div className="row gap-sm" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
        <Btn variant="secondary" icon="upload" disabled={estado !== 'reposo'} onClick={() => entrada.current?.click()}>
          Subir foto o PDF de la factura o ticket
        </Btn>
        {estado === 'leyendo' && (
          <Btn variant="ghost" size="sm" icon="x" onClick={() => lector.cancelar()}>Cancelar</Btn>
        )}
      </div>
      <div aria-live="polite">
        {estado !== 'reposo' && (
          <div className="row gap-sm text-sm muted mt-sm" style={{ alignItems: 'center' }}>
            <Icon name="loader" size={16} className="spin" />
            <span>{estado === 'preparando' ? 'Preparando la imagen…' : 'Leyendo la factura… puede tardar hasta 30 segundos'}</span>
          </div>
        )}
      </div>
      {error && (
        <div
          className="row gap-sm mt-sm" role="alert"
          style={{ alignItems: 'flex-start', padding: '8px 12px', borderRadius: 8, background: 'var(--danger-soft)', color: 'var(--danger)' }}
        >
          <Icon name="alert-circle" size={16} style={{ flexShrink: 0, marginTop: 1 }} />
          <span className="fw6 text-sm">{error}</span>
        </div>
      )}
      <div className="text-xs muted-3 mt-sm">
        Para leerla, la imagen se envía a un servicio de inteligencia artificial de un tercero. FiscalPoint no la guarda.
      </div>
    </Card>
  )
}
