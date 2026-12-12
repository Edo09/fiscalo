// «Solo el total» de un E31 recibido (spec api-gratex docs/specs/compras-gastos-pagina.md, entrega A): cuándo aplica, qué
// se valida del total y del ITBIS, y la única línea que viaja al API (la compra se guarda sin detalle, pero el 606 sigue
// separando servicios de bienes y declarando el ITBIS: por eso se piden el ITBIS y servicio/bien).
//
// Uso (Node 22.18+ quita los tipos solo, sin compilar):
//   node scripts/test-gasto-solo-total.ts
import { deepStrictEqual } from 'node:assert'
import {
  baseSoloTotal, lineaDeSoloTotal, modoDeMonto, validarSoloTotal,
} from '../src/features/expenses/montoTotal.ts'
import { r2 } from '../src/features/invoices/montosLinea.ts'

let fallos = 0
let total = 0
const chk = (desc: string, ok: boolean) => {
  total++
  if (!ok) fallos++
  console.log(`  [${ok ? 'OK  ' : 'FALLA'}] ${desc}`)
}
/** Igualdad estricta de objetos sin importar el orden de las claves (un `undefined` de más cuenta como diferencia). */
const igual = (a: unknown, b: unknown): boolean => {
  try { deepStrictEqual(a, b); return true } catch { return false }
}

console.log('modoDeMonto')
chk('E31 sin pedir detalle: «solo el total»', modoDeMonto('E31', false) === 'solo-total')
chk('E31 detallando: con líneas', modoDeMonto('E31', true) === 'lineas')
for (const t of ['E41', 'E43', 'E47', 'E33', 'E34']) {
  chk(`${t} siempre con líneas, pida o no el detalle`, modoDeMonto(t, false) === 'lineas' && modoDeMonto(t, true) === 'lineas')
}

console.log('validarSoloTotal: lo válido')
chk('un E31 normal (127,500.00 con 19,449.15 de ITBIS)', igual(validarSoloTotal({ total: 127500, itbis: 19449.15 }), {}))
chk('sin ITBIS (0) es válido', igual(validarSoloTotal({ total: 100, itbis: 0 }), {}))
chk('un centavo de total es válido', igual(validarSoloTotal({ total: 0.01, itbis: 0 }), {}))
chk('un ITBIS NaN cuenta como vacío (0) y es válido', igual(validarSoloTotal({ total: 100, itbis: NaN }), {}))

console.log('validarSoloTotal: el total')
for (const t of [0, -5, NaN, Infinity]) {
  chk(`total ${t}: debe ser mayor que 0`, igual(validarSoloTotal({ total: t, itbis: 0 }), { total: 'El total debe ser mayor que 0.' }))
}
chk('total con 3 decimales: se rechaza, no se redondea en silencio',
  igual(validarSoloTotal({ total: 100.005, itbis: 0 }), { total: 'El total admite hasta 2 decimales.' }))
chk('con el total vacío no se compara el ITBIS contra él (un solo mensaje)',
  igual(validarSoloTotal({ total: 0, itbis: 5 }), { total: 'El total debe ser mayor que 0.' }))

console.log('validarSoloTotal: el ITBIS')
chk('ITBIS negativo', igual(validarSoloTotal({ total: 100, itbis: -1 }), { itbis: 'El ITBIS no puede ser negativo.' }))
chk('ITBIS igual al total (la base quedaría en 0)',
  igual(validarSoloTotal({ total: 100, itbis: 100 }), { itbis: 'El ITBIS debe ser menor que el total.' }))
chk('ITBIS mayor que el total',
  igual(validarSoloTotal({ total: 100, itbis: 100.01 }), { itbis: 'El ITBIS debe ser menor que el total.' }))
chk('ITBIS con 3 decimales: se rechaza',
  igual(validarSoloTotal({ total: 100, itbis: 0.001 }), { itbis: 'El ITBIS admite hasta 2 decimales.' }))
chk('total e ITBIS malos a la vez: los dos mensajes',
  igual(validarSoloTotal({ total: -1, itbis: -2 }),
    { total: 'El total debe ser mayor que 0.', itbis: 'El ITBIS no puede ser negativo.' }))

console.log('baseSoloTotal')
chk('127,500.00 con 19,449.15 de ITBIS: base 108,050.85', baseSoloTotal({ total: 127500, itbis: 19449.15 }) === 108050.85)
chk('sin ITBIS la base es el total', baseSoloTotal({ total: 100, itbis: 0 }) === 100)

console.log('lineaDeSoloTotal')
const linea = lineaDeSoloTotal(' e310000000123 ', { total: 127500, itbis: 19449.15, bienServicio: 2 })
chk('la línea que viaja es exactamente la del spec (NCF recortado y en mayúsculas)',
  igual(linea, {
    description: 'Factura E310000000123', quantity: 1, unidad_medida: '43',
    amount: 108050.85, itbis_amount: 19449.15, indicador_bien_servicio: 2,
  }))
chk('no lleva product_id: no mueve inventario', !('product_id' in linea))
chk('sin ITBIS: el importe es el total y el ITBIS 0',
  igual(lineaDeSoloTotal('E310000000001', { total: 250, itbis: 0, bienServicio: 2 }), {
    description: 'Factura E310000000001', quantity: 1, unidad_medida: '43',
    amount: 250, itbis_amount: 0, indicador_bien_servicio: 2,
  }))
chk('Bien se respeta', lineaDeSoloTotal('E310000000001', { total: 118, itbis: 18, bienServicio: 1 }).indicador_bien_servicio === 1)
for (const [t, i] of [[100.1, 18.02], [127500, 19449.15], [0.07, 0.01], [999999.99, 152542.37]] as const) {
  const l = lineaDeSoloTotal('E310000000001', { total: t, itbis: i, bienServicio: 2 })
  chk(`cierre: ${t} con ITBIS ${i} vuelve a sumar el total (lo que recalcula el API)`,
    r2((l.quantity ?? 1) * l.amount + (l.itbis_amount ?? 0)) === t && l.amount > 0)
}

console.log(`\n${total - fallos}/${total} OK`)
if (fallos > 0) process.exit(1)
