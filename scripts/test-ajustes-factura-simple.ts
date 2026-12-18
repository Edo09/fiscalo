// «Cargos y abonos» de la factura simple (empresas con la hoja de Ferretería):
// las funciones puras de src/features/invoices/ajustesFactura.ts: leer lo que
// devuelve el API, armar el cuerpo, juzgar lo escrito y las cuentas. Las cuentas
// contra el API las prueba scripts/parity-factura-simple-ajustes.ts con el
// fixture compartido; aquí van las reglas de la pantalla que el API no tiene.
//
// Uso (Node 22.18+ quita los tipos solo, sin compilar):
//   node scripts/test-ajustes-factura-simple.ts
import {
  ajustesDeFactura, cuerpoAjustesFactura, erroresAjustesFactura, errorAbonoFactura,
  hayAjustesFactura, motivoAjustesSinConfirmar, MSG_AJUSTES_SIN_CONFIRMAR, SIN_AJUSTES_FACTURA, totalesFacturaSimple,
} from '../src/features/invoices/ajustesFactura.ts'
import type { AjustesFacturaForm } from '../src/features/invoices/ajustesFactura.ts'

let fallos = 0
let total = 0
const chk = (desc: string, ok: boolean) => {
  total++
  if (!ok) fallos++
  console.log(`  [${ok ? 'OK  ' : 'FALLA'}] ${desc}`)
}
const json = (v: unknown): string => JSON.stringify(v)
const igual = (desc: string, obtenido: unknown, esperado: unknown) => {
  const ok = json(obtenido) === json(esperado)
  chk(ok ? desc : `${desc}: dio ${json(obtenido)}, se esperaba ${json(esperado)}`, ok)
}

const COMPLETO: AjustesFacturaForm = {
  cargosBancarios: 500, manejoBancario: 250, manoObra: 12000, abono: 20000, retencion: true,
}

console.log('\n== hayAjustesFactura ==')
chk('sin ajustes: no hay', hayAjustesFactura(SIN_AJUSTES_FACTURA) === false)
chk('solo la casilla de retención: hay', hayAjustesFactura({ ...SIN_AJUSTES_FACTURA, retencion: true }) === true)
for (const campo of ['cargosBancarios', 'manejoBancario', 'manoObra', 'abono'] as const) {
  chk(`solo ${campo} > 0: hay`, hayAjustesFactura({ ...SIN_AJUSTES_FACTURA, [campo]: 0.01 }) === true)
}
chk('el caso completo: hay', hayAjustesFactura(COMPLETO) === true)
chk('SIN_AJUSTES_FACTURA son ceros y la casilla apagada',
  json(SIN_AJUSTES_FACTURA) === json({ cargosBancarios: 0, manejoBancario: 0, manoObra: 0, abono: 0, retencion: false }))
chk('SIN_AJUSTES_FACTURA no se puede cambiar por accidente', Object.isFrozen(SIN_AJUSTES_FACTURA))

console.log('\n== ajustesDeFactura: lo que devuelve el GET ==')
igual('montos en texto y la retención como monto: la casilla vuelve a estar marcada',
  ajustesDeFactura({ mano_obra: '12000.00', retencion_isr: '5900.00' }),
  { cargosBancarios: 0, manejoBancario: 0, manoObra: 12000, abono: 0, retencion: true })
igual('el objeto completo del GET', ajustesDeFactura({
  cargos_bancarios: '500.00', manejo_bancario: '250.00', mano_obra: '12000.00', abono: '20000.00', retencion_isr: '5900.00',
}), COMPLETO)
igual('undefined (una empresa sin la hoja: la llave no viene) = sin ajustes', ajustesDeFactura(undefined), SIN_AJUSTES_FACTURA)
igual('null = sin ajustes', ajustesDeFactura(null), SIN_AJUSTES_FACTURA)
igual('{} (una factura vieja de una empresa con la hoja) = sin ajustes', ajustesDeFactura({}), SIN_AJUSTES_FACTURA)
igual('[] (un arreglo vacío) = sin ajustes', ajustesDeFactura([] as unknown as Record<string, unknown>), SIN_AJUSTES_FACTURA)
chk('una retención en 0.00 no marca la casilla', ajustesDeFactura({ retencion_isr: '0.00' }).retencion === false)
chk('una retención en 0 no marca la casilla', ajustesDeFactura({ retencion_isr: 0 }).retencion === false)
igual('un monto que no es número o es negativo se lee como 0',
  ajustesDeFactura({ cargos_bancarios: 'abc', manejo_bancario: '-5', mano_obra: null, abono: undefined }),
  SIN_AJUSTES_FACTURA)
chk('devuelve un objeto nuevo (no el compartido) cuando hay valores',
  ajustesDeFactura({ abono: 1 }) !== SIN_AJUSTES_FACTURA)

console.log('\n== cuerpoAjustesFactura: lo que viaja al API ==')
igual('el caso completo: cuatro montos y la casilla como booleano', cuerpoAjustesFactura(COMPLETO), {
  cargos_bancarios: 500, manejo_bancario: 250, mano_obra: 12000, abono: 20000, retencion_isr: true,
})
igual('redondea a centavos como el API (12000.005 -> 12000.01)',
  cuerpoAjustesFactura({ ...SIN_AJUSTES_FACTURA, manoObra: 12000.005 }).mano_obra, 12000.01)
igual('sin ajustes viajan los cuatro ceros y retencion_isr en false (así un PUT los borra)',
  cuerpoAjustesFactura(SIN_AJUSTES_FACTURA),
  { cargos_bancarios: 0, manejo_bancario: 0, mano_obra: 0, abono: 0, retencion_isr: false })
chk('retencion_isr es booleano, no monto', typeof cuerpoAjustesFactura(COMPLETO).retencion_isr === 'boolean')

console.log('\n== erroresAjustesFactura ==')
// Lo que hace la pantalla con el motivo que bloquea Guardar: el primer error, con las cuentas de esos mismos ajustes.
const primerError = (a: AjustesFacturaForm, subtotal = 118000): string | null =>
  Object.values(erroresAjustesFactura(a, totalesFacturaSimple(subtotal, a)))[0] ?? null
chk('sin ajustes: ningún problema', primerError(SIN_AJUSTES_FACTURA) === null)
chk('el caso completo: ningún problema', primerError(COMPLETO) === null)
igual('un abono negativo', primerError({ ...SIN_AJUSTES_FACTURA, abono: -1 }),
  'El monto de «Abono realizado» no puede ser negativo.')
igual('mano de obra con 3 decimales', primerError({ ...SIN_AJUSTES_FACTURA, manoObra: 1.005 }),
  'El monto de «Costo mano de obra» admite hasta 2 decimales.')
igual('cargos bancarios negativos', primerError({ ...SIN_AJUSTES_FACTURA, cargosBancarios: -0.01 }),
  'El monto de «Cargos bancarios» no puede ser negativo.')
igual('manejo con 3 decimales', primerError({ ...SIN_AJUSTES_FACTURA, manejoBancario: 0.125 }),
  'El monto de «Manejos de operaciones bancarias» admite hasta 2 decimales.')
igual('un monto que no es número (NaN)', primerError({ ...SIN_AJUSTES_FACTURA, abono: Number.NaN }),
  'El monto de «Abono realizado» no es un número válido.')
igual('con varios problemas sale el primero, en el orden de la pantalla',
  primerError({ ...SIN_AJUSTES_FACTURA, abono: -1, cargosBancarios: -2 }),
  'El monto de «Cargos bancarios» no puede ser negativo.')
const tAbono = totalesFacturaSimple(16.17, { ...SIN_AJUSTES_FACTURA, abono: 15.37, retencion: true })
igual('erroresAjustesFactura pone el abono de más en el campo del abono', erroresAjustesFactura(
  { ...SIN_AJUSTES_FACTURA, abono: 15.37, retencion: true }, tAbono),
{ abono: 'El abono (RD$ 15.37) no puede ser mayor que lo adeudado (RD$ 15.36).' })
igual('erroresAjustesFactura: un problema del monto gana al del abono contra lo adeudado',
  erroresAjustesFactura({ ...SIN_AJUSTES_FACTURA, abono: -1 }, totalesFacturaSimple(100, { ...SIN_AJUSTES_FACTURA, abono: -1 })),
  { abono: 'El monto de «Abono realizado» no puede ser negativo.' })
igual('erroresAjustesFactura: varios campos a la vez, cada uno con el suyo',
  erroresAjustesFactura({ ...SIN_AJUSTES_FACTURA, manoObra: 1.005, cargosBancarios: -1 },
    totalesFacturaSimple(100, SIN_AJUSTES_FACTURA)),
  { cargosBancarios: 'El monto de «Cargos bancarios» no puede ser negativo.',
    manoObra: 'El monto de «Costo mano de obra» admite hasta 2 decimales.' })
igual('erroresAjustesFactura sin problemas: objeto vacío',
  erroresAjustesFactura(COMPLETO, totalesFacturaSimple(118000, COMPLETO)), {})

console.log('\n== cuentas de la pantalla ==')
const t = totalesFacturaSimple(118000, COMPLETO)
chk('el Total no lleva la retención ni el abono (130,750)', t.total === 130750)
chk('la retención es el 5% del Subtotal, no del Total (5,900)', t.retencion === 5900)
chk('lo adeudado es el Total menos la retención (124,850) y el restante, menos el abono (104,850)',
  t.adeudado === 124850 && t.restante === 104850)
chk('el restante se muestra con retención o abono', t.mostrarRestante === true)
chk('solo mano de obra: no se muestra el restante',
  totalesFacturaSimple(118000, { ...SIN_AJUSTES_FACTURA, manoObra: 12000 }).mostrarRestante === false)
chk('el Subtotal se redondea a centavos antes de operar (118000.004 -> 118000)',
  totalesFacturaSimple(118000.004, SIN_AJUSTES_FACTURA).subtotal === 118000)
chk('sin ajustes el Total es el Subtotal', totalesFacturaSimple(4484, SIN_AJUSTES_FACTURA).total === 4484)
chk('errorAbonoFactura: el abono en el tope se acepta', errorAbonoFactura(totalesFacturaSimple(1000, {
  ...SIN_AJUSTES_FACTURA, abono: 950, retencion: true })) === null)

console.log('\n== guardar antes de que responda la configuración de la empresa ==')
// La bandera (GET /api/branding) puede tardar o fallar; con cargos ya escritos (de un borrador o de la
// cotización que se factura) guardar entonces los dejaría fuera del cuerpo en silencio.
chk('bandera sin respuesta con cargos escritos: se bloquea guardar, con su mensaje',
  motivoAjustesSinConfirmar(null, COMPLETO) === MSG_AJUSTES_SIN_CONFIRMAR && MSG_AJUSTES_SIN_CONFIRMAR.length > 0)
chk('bandera sin respuesta y solo la casilla de retención: también se bloquea',
  motivoAjustesSinConfirmar(null, { ...SIN_AJUSTES_FACTURA, retencion: true }) === MSG_AJUSTES_SIN_CONFIRMAR)
chk('bandera sin respuesta y nada escrito: no se bloquea (una factura sin cargos no depende de ella)',
  motivoAjustesSinConfirmar(null, SIN_AJUSTES_FACTURA) === null)
chk('bandera conocida, sea cual sea: no se bloquea (si es false el aviso de la conversión ya lo dijo)',
  motivoAjustesSinConfirmar(true, COMPLETO) === null && motivoAjustesSinConfirmar(false, COMPLETO) === null)

console.log(`\n${total - fallos}/${total} OK`)
process.exit(fallos === 0 ? 0 : 1)
