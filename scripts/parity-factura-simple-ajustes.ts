// Paridad de las cuentas de «Cargos y abonos» de la factura simple: el front
// (totalesFacturaSimple y errorAbonoFactura) contra los casos que prueba el API
// en api-gratex tools/test_factura_simple_ajustes.php.
//
// scripts/fixtures/factura_simple_ajustes.json es copia BYTE A BYTE de
// api-gratex tools/fixtures/factura_simple_ajustes.json (el caso completo, el
// abono en el tope y un centavo arriba, y la retención en medio centavo). Si
// una regla cambia de un lado y no del otro, este script o el del API deja de
// cuadrar. Al cambiar el fixture se cambia allá y se vuelve a copiar.
//
// Uso (Node 22.18+ quita los tipos solo, sin compilar):
//   node scripts/parity-factura-simple-ajustes.ts
import { readFileSync } from 'node:fs'
import { errorAbonoFactura, totalesFacturaSimple } from '../src/features/invoices/ajustesFactura.ts'
import type { TotalesFacturaSimple } from '../src/features/invoices/ajustesFactura.ts'

interface AjustesFixture {
  cargos_bancarios: number; manejo_bancario: number; mano_obra: number; abono: number; retencion_isr: boolean
}
interface CasoFixture {
  id: string
  subtotal: number
  ajustes: AjustesFixture
  esperado: Record<string, number | boolean>
  /** El texto exacto de FacturaSimpleAjustes::errorAbono, o null si el abono no pasa de lo adeudado. */
  error_abono: string | null
}

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/factura_simple_ajustes.json', import.meta.url), 'utf8'),
) as { casos: CasoFixture[] }

// Clave de `esperado` (snake_case, la de FacturaSimpleAjustes::totales) → campo de TotalesFacturaSimple.
const CAMPOS = new Map<string, keyof TotalesFacturaSimple>([
  ['subtotal', 'subtotal'],
  ['cargos_bancarios', 'cargosBancarios'],
  ['manejo_bancario', 'manejoBancario'],
  ['mano_obra', 'manoObra'],
  ['total', 'total'],
  ['retencion_isr', 'retencion'],
  ['adeudado', 'adeudado'],
  ['abono', 'abono'],
  ['restante', 'restante'],
  ['mostrar_restante', 'mostrarRestante'],
])

let fallos = 0
let total = 0
const chk = (desc: string, ok: boolean) => {
  total++
  if (!ok) fallos++
  console.log(`  [${ok ? 'OK  ' : 'FALLA'}] ${desc}`)
}

// Los mismos 6 casos que el API: un fixture vacío o a medias no pasa en silencio.
const ids = fixture.casos.map((c) => c.id).join(',')
chk(`el fixture trae los 6 casos (${ids})`, ids === [
  'sin_ajustes', 'solo_mano_de_obra', 'completo', 'abono_igual_a_adeudado',
  'abono_un_centavo_arriba', 'retencion_medio_centavo',
].join(','))

for (const caso of fixture.casos) {
  const a = caso.ajustes
  const t = totalesFacturaSimple(caso.subtotal, {
    cargosBancarios: a.cargos_bancarios,
    manejoBancario: a.manejo_bancario,
    manoObra: a.mano_obra,
    abono: a.abono,
    retencion: a.retencion_isr,
  })
  const claves = Object.keys(caso.esperado)
  chk(`${caso.id}: el fixture trae las ${CAMPOS.size} cuentas`,
    claves.length === CAMPOS.size && claves.every((k) => CAMPOS.has(k)))
  for (const [clave, esperado] of Object.entries(caso.esperado)) {
    const campo = CAMPOS.get(clave)
    if (campo === undefined) {
      chk(`${caso.id}: clave desconocida en esperado: ${clave}`, false)
      continue
    }
    const obtenido = t[campo]
    // Números a 1e-9 (como el API); el booleano, exacto. Un centavo de diferencia falla.
    const ok = typeof esperado === 'boolean'
      ? obtenido === esperado
      : typeof obtenido === 'number' && Math.abs(obtenido - esperado) < 1e-9
    chk(`${caso.id}: ${clave} = ${JSON.stringify(esperado)} (dio ${JSON.stringify(obtenido)})`, ok)
  }
  // Mismo texto que FacturaSimpleAjustes::errorAbono, o null.
  const error = errorAbonoFactura(t)
  chk(`${caso.id}: error del abono ${JSON.stringify(caso.error_abono)} (dio ${JSON.stringify(error)})`,
    error === caso.error_abono)
}

console.log(`\n${total - fallos}/${total} OK`)
process.exit(fallos === 0 ? 0 : 1)
