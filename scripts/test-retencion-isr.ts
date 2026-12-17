// Retención de ISR por línea del E31 en la pantalla de factura: el monto que se muestra es el
// que firma el API (EcfItemMapper: base sin ITBIS y neta de descuento × % a 2 decimales), y lo
// (El contrato del payload, facturaItemSchema, importa '@/lib' y Node no lo carga: lo cubre el typecheck.)
//
// Uso (Node 22.18+ quita los tipos solo, sin compilar):
//   node scripts/test-retencion-isr.ts
import { montosLinea, redondear, retencionIsr } from '../src/features/invoices/montosLinea.ts'

let fallos = 0
let total = 0
const chk = (desc: string, ok: boolean) => {
  total++
  if (!ok) fallos++
  console.log(`  [${ok ? 'OK  ' : 'FALLA'}] ${desc}`)
}

console.log('\nretencionIsr: base × porcentaje, a 2 decimales (lo que dice docs/api/facturas.md del API)')
chk('10 000.00 al 10 % retiene 1 000.00 (el ejemplo del API)', retencionIsr(10000, 10) === 1000)
chk('18 000.00 al 10 % retiene 1 800.00 (el ejemplo de la DGII)', retencionIsr(18000, 10) === 1800)
chk('2 000.00 al 2 % retiene 40.00', retencionIsr(2000, 2) === 40)
chk('al 10.5 % de 1 000.00 retiene 105.00', retencionIsr(1000, 10.5) === 105)
chk('la mitad hacia arriba sobre el valor decimal: 0.05 al 10 % = 0.01 (0.005 → 0.01)', retencionIsr(0.05, 10) === 0.01)
chk('84.75 al 10 % = 8.48 (8.475 → 8.48, no 8.47 por el binario)', retencionIsr(84.75, 10) === 8.48)
chk('sin porcentaje (0), negativo, NaN o Infinity: sin retención', [0, -5, NaN, Infinity].every((p) => retencionIsr(1000, p) === 0))
chk('el 100 % retiene toda la base', retencionIsr(1234.56, 100) === 1234.56)

console.log('\nLa base es la de la línea: sin ITBIS y neta de descuento (también con precios que incluyen ITBIS)')
{
  // 1 × 10 000.00, descuento 10 %: base 9 000.00; al 10 % retiene 900.00 (no 1 000.00 ni sobre el ITBIS).
  const m = montosLinea({ cant: 1, precio: 10000, desc: 10, indFact: 1 }, false)
  chk('con descuento: base 9 000.00 → retiene 900.00', m.base === 9000 && retencionIsr(m.base, 10) === 900)
  // Precio 11 800.00 con ITBIS incluido (18 %): la base es 10 000.00.
  const c = montosLinea({ cant: 1, precio: 11800, desc: 0, indFact: 1 }, true)
  chk('precio con ITBIS incluido: base 10 000.00 → retiene 1 000.00', c.base === 10000 && retencionIsr(c.base, 10) === 1000)
  // Exento (indicador 4): la base es el monto de la línea.
  const e = montosLinea({ cant: 2, precio: 500, desc: 0, indFact: 4 }, false)
  chk('línea exenta de ITBIS: base 1 000.00 → retiene 100.00 al 10 %', e.base === 1000 && retencionIsr(e.base, 10) === 100)
  chk('la retención no cambia el importe de la línea', montosLinea({ cant: 1, precio: 10000, desc: 0, indFact: 1 }, false).importe === 10000)
}

console.log('\nredondear a 2 decimales (el clamp del campo de pantalla)')
chk('10.555 → 10.56 y 99.999 → 100', redondear(10.555, 2) === 10.56 && redondear(99.999, 2) === 100)

console.log(`\n${total - fallos}/${total} OK`)
process.exit(fallos ? 1 : 0)
