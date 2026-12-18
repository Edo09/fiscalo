// «Cargos y abonos» de la factura simple (las empresas con la hoja de cotización
// «Ferretería»): las cuentas de la pantalla. Son las MISMAS reglas y redondeos
// que FacturaSimpleAjustes::totales (api-gratex src/Utils/FacturaSimpleAjustes.php):
// la pantalla muestra esto y el servidor recalcula lo mismo al guardar, sin mirar
// lo que mande el front. Si los dos lados no dan igual al centavo, el usuario
// guarda un TOTAL y el PDF imprime otro. Un cambio de regla va en los dos lados
// en el mismo cambio, y scripts/parity-factura-simple-ajustes.ts corre los casos
// del API (scripts/fixtures/factura_simple_ajustes.json, copia byte a byte).
//
//   Subtotal   = Σ de las líneas (cada precio ya lleva su ITBIS dentro)
//   Total      = Subtotal + cargos bancarios + manejo bancario + mano de obra
//   Retención  = casilla marcada ? 5% del Subtotal : 0
//   Adeudado   = Total − Retención
//   Restante   = Adeudado − Abono          (el abono no puede pasar de lo adeudado)
//
// La retención y el abono no cambian el Total: solo lo que queda por pagar. Como
// la cotización de Ferretería, pero SIN «Descuento» (la línea ya lleva el suyo) y
// SIN ITBIS aparte (va dentro del precio).
//
// Imports de valor SOLO por ruta relativa con .ts y '@/…' solo como `import type`:
// así `node` carga este archivo para los scripts de prueba sin compilar nada.
import type { FacturaSimpleAjustesInput } from '@/api'
import { aNumero, decimalesDe, fmt } from '../../lib/format.ts'
import { r2 } from './montosLinea.ts'

/** Lo que el formulario captura en el grupo «Cargos y abonos». */
export interface AjustesFacturaForm {
  cargosBancarios: number
  manejoBancario: number
  manoObra: number
  abono: number
  /** Casilla «Retención Renta 5%». */
  retencion: boolean
}

/** Sin cargos ni abonos: el valor de partida del formulario y lo que lee una factura sin ellos. */
export const SIN_AJUSTES_FACTURA: AjustesFacturaForm = Object.freeze({
  cargosBancarios: 0,
  manejoBancario: 0,
  manoObra: 0,
  abono: 0,
  retencion: false,
})

export interface TotalesFacturaSimple {
  /** Σ de las líneas, a centavos. */
  subtotal: number
  cargosBancarios: number
  manejoBancario: number
  manoObra: number
  /** Subtotal + cargos + manejo + mano de obra: lo que guarda el API en `total`. */
  total: number
  /** 5% del Subtotal si la casilla está marcada; 0 si no. */
  retencion: number
  /** Total − retención: lo que el abono no puede pasar. */
  adeudado: number
  abono: number
  restante: number
  /** «Restante» solo dice algo distinto del Total si hubo retención o abono. */
  mostrarRestante: boolean
}

/** Retención Renta por Tercero: 5% del Subtotal impreso. Es la de FacturaSimpleAjustes::TASA_RETENCION. */
const TASA_RETENCION = 0.05

/**
 * Las cuentas sobre el Subtotal de las líneas. Cada monto se redondea a
 * centavos ANTES de sumarlo o restarlo, igual que el API (Redondeo::r2).
 */
export function totalesFacturaSimple(subtotal: number, a: AjustesFacturaForm): TotalesFacturaSimple {
  const sub = r2(subtotal)
  const cargosBancarios = r2(a.cargosBancarios)
  const manejoBancario = r2(a.manejoBancario)
  const manoObra = r2(a.manoObra)
  const total = r2(sub + cargosBancarios + manejoBancario + manoObra)
  const retencion = a.retencion ? r2(sub * TASA_RETENCION) : 0
  const adeudado = r2(total - retencion)
  const abono = r2(a.abono)
  return {
    subtotal: sub,
    cargosBancarios,
    manejoBancario,
    manoObra,
    total,
    retencion,
    adeudado,
    abono,
    restante: r2(adeudado - abono),
    mostrarRestante: retencion > 0 || abono > 0,
  }
}

/** ¿Algún concepto trae valor? Todo en cero y sin la casilla es «sin cargos ni abonos». */
export const hayAjustesFactura = (a: AjustesFacturaForm): boolean =>
  a.cargosBancarios > 0 || a.manejoBancario > 0 || a.manoObra > 0 || a.abono > 0 || a.retencion

/** Lo que dice la pantalla mientras la bandera de la empresa no ha respondido y hay cargos escritos. */
export const MSG_AJUSTES_SIN_CONFIRMAR =
  'Estamos comprobando si tu empresa guarda cargos y abonos. Espera un momento o recarga la página.'

/**
 * Con cargos o abonos escritos (los de un borrador o los de la cotización que se factura) y la bandera de la
 * empresa todavía sin respuesta (null: GET /api/branding no ha contestado o falló), guardar los dejaría fuera
 * del cuerpo en silencio —sin bandera no se mandan— y la factura saldría sin ellos. Mientras no se sepa no se
 * guarda. Con la bandera conocida no hay nada que decir: si es false, el aviso de la conversión ya lo dijo.
 */
export const motivoAjustesSinConfirmar = (flag: boolean | null, a: AjustesFacturaForm): string | null =>
  flag === null && hayAjustesFactura(a) ? MSG_AJUSTES_SIN_CONFIRMAR : null

/**
 * El abono no puede pasar de lo adeudado (Total − retención). Se comparan los
 * montos ya redondeados de totalesFacturaSimple: 15.37 contra 16.17 − 0.81 no
 * cuadra por un centavo y un resto binario no da un error de más. Mismo texto
 * que FacturaSimpleAjustes::errorAbono (y que la cotización).
 */
export function errorAbonoFactura(t: TotalesFacturaSimple): string | null {
  if (t.abono <= t.adeudado) return null
  return `El abono (RD$ ${fmt(t.abono)}) no puede ser mayor que lo adeudado (RD$ ${fmt(t.adeudado)}).`
}

type CampoMonto = 'cargosBancarios' | 'manejoBancario' | 'manoObra' | 'abono'

/** Los cuatro montos, en el orden de la pantalla, con el nombre que ven (el de la cotización). */
const CAMPOS_MONTO: ReadonlyArray<readonly [CampoMonto, string]> = [
  ['cargosBancarios', 'Cargos bancarios'],
  ['manejoBancario', 'Manejos de operaciones bancarias'],
  ['manoObra', 'Costo mano de obra'],
  ['abono', 'Abono realizado'],
]

/**
 * El problema de cada campo, listo para pintarlo junto a él: un monto que no es
 * número, negativo o con más de 2 decimales (DECIMAL(18,2) en factura_ajustes),
 * y el abono que pasa de lo adeudado. Un problema del monto gana al del abono
 * contra lo adeudado. Sin problemas, objeto vacío. Las llaves salen en el orden de
 * la pantalla: el primer valor es el motivo que bloquea Guardar.
 */
export function erroresAjustesFactura(
  a: AjustesFacturaForm,
  t: TotalesFacturaSimple,
): Partial<Record<CampoMonto, string>> {
  const out: Partial<Record<CampoMonto, string>> = {}
  for (const [campo, nombre] of CAMPOS_MONTO) {
    const n = a[campo]
    if (!Number.isFinite(n)) out[campo] = `El monto de «${nombre}» no es un número válido.`
    else if (n < 0) out[campo] = `El monto de «${nombre}» no puede ser negativo.`
    else if (decimalesDe(n) > 2) out[campo] = `El monto de «${nombre}» admite hasta 2 decimales.`
  }
  const abono = errorAbonoFactura(t)
  if (abono !== null) out.abono ??= abono
  return out
}

const noNegativo = (v: unknown): number => Math.max(0, aNumero(v))

/**
 * Lo que devuelve el API en `ajustes` (GET de una factura simple): un objeto
 * `{ concepto: monto }` con montos en texto DECIMAL y solo los conceptos con
 * valor. `retencion_isr` es el MONTO de la retención, no la casilla: está
 * marcada si es mayor que 0 (las cuentas la vuelven a calcular del Subtotal).
 * Sin la llave (empresa sin la hoja o API anterior), `{}` o cualquier otra cosa
 * que no sea un objeto: sin ajustes.
 */
export function ajustesDeFactura(raw: Record<string, unknown> | null | undefined): AjustesFacturaForm {
  if (raw === null || raw === undefined || typeof raw !== 'object') return SIN_AJUSTES_FACTURA
  return {
    cargosBancarios: noNegativo(raw.cargos_bancarios),
    manejoBancario: noNegativo(raw.manejo_bancario),
    manoObra: noNegativo(raw.mano_obra),
    abono: noNegativo(raw.abono),
    retencion: aNumero(raw.retencion_isr) > 0,
  }
}

/**
 * `ajustes` del cuerpo de POST / PUT / vista previa. Los montos van a centavos y
 * `retencion_isr` siempre como booleano: el servidor calcula el 5%. Con todo en
 * cero se manda igual: en un PUT eso borra los cargos y abonos guardados.
 */
export function cuerpoAjustesFactura(a: AjustesFacturaForm): FacturaSimpleAjustesInput {
  return {
    cargos_bancarios: r2(a.cargosBancarios),
    manejo_bancario: r2(a.manejoBancario),
    mano_obra: r2(a.manoObra),
    abono: r2(a.abono),
    retencion_isr: a.retencion,
  }
}
