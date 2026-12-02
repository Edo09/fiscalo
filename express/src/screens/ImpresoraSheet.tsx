// La hoja «Impresora de recibos» de Más: el ancho del rollo de la impresora de ESTE teléfono (lib/impresora), que usa «Imprimir recibo» al armar el recibo. Se guarda al elegir. Dice cómo llegar a una impresora
// Bluetooth (una página web no la alcanza sola: en Android hace falta una aplicación de impresión como RawBT, que aparece en el menú de impresión) y que el rollo de 58 mm todavía no existe: el API genera recibos
// de 80, 76 y 72 mm. Es del arranque, como Más: chica y sin nada perezoso.
import { ANCHOS, guardarAncho } from '~/lib/impresora'
import type { Ancho } from '~/lib/impresora'
import { BottomSheet } from '~/ui/BottomSheet'
import { Button } from '~/ui/Button'
import { SegmentedControl } from '~/ui/SegmentedControl'

export function ImpresoraSheet(p: { abierto: boolean; ancho: Ancho; onCambio(ancho: Ancho): void; onCerrar(): void }): JSX.Element {
  const { abierto, ancho, onCambio, onCerrar } = p
  const elegir = (valor: string): void => {
    const elegido = ANCHOS.find((a) => String(a) === valor)
    if (elegido === undefined) return
    guardarAncho(elegido)
    onCambio(elegido)
  }
  return (
    <BottomSheet
      abierto={abierto}
      onCerrar={onCerrar}
      titulo="Impresora de recibos"
      cerrarConFondo
      pie={
        <Button variante="primario" bloque onClick={onCerrar}>
          Listo
        </Button>
      }
    >
      <div className="impresora">
        <p className="mas__consecuencia">Elige el ancho del rollo de la impresora de este teléfono. «Imprimir recibo» lo usa al armar el recibo.</p>
        <SegmentedControl<string> etiquetaGrupo="Ancho del rollo" opciones={ANCHOS.map((a) => ({ valor: String(a), etiqueta: `${a} mm` }))} valor={String(ancho)} onCambio={elegir} />
        <p className="mas__consecuencia">
          Para imprimir en una impresora Bluetooth desde Android, instala una aplicación de impresión como RawBT y elígela en el menú que sale al imprimir. En un iPhone, imprime desde «Compartir factura (PDF)».
        </p>
        <p className="mas__consecuencia">Los rollos de 58 mm todavía no están disponibles.</p>
      </div>
    </BottomSheet>
  )
}
