// «Agregar existencia» desde una factura (spec 2026-12-14-facturas-solo-productos):
// lo puro de src/features/inventory/agregarExistencia.ts. Del faltante que devolvió
// el API arma las filas del modal (una por producto, con la cantidad ya puesta) y,
// con lo que el usuario confirma, el ajuste de inventario que se manda: una entrada
// de mercancía, sin costo (el API usa el del producto).
//
// Uso (Node 22.18+ quita los tipos solo, sin compilar):
//   node scripts/test-agregar-existencia.ts
import { ajusteAgregar, dejaExistenciaEntera, filasAgregar, NOTA_AGREGAR } from '../src/features/inventory/agregarExistencia.ts'
import { existenciaTrasRechazo, faltantesLocalesEcf } from '../src/features/inventory/existencia.ts'
import type { FaltanteStock } from '../src/features/inventory/existencia.ts'

let fallos = 0
let total = 0
const chk = (desc: string, ok: boolean) => {
  total++
  if (!ok) fallos++
  console.log(`  [${ok ? 'OK  ' : 'FALLA'}] ${desc}`)
}

// Igualdad profunda sin mirar el orden de las claves.
const ordenar = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(ordenar)
    : v !== null && typeof v === 'object'
      ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, ordenar((v as Record<string, unknown>)[k])]))
      : v
const json = (v: unknown): string => JSON.stringify(ordenar(v))
const igual = (desc: string, obtenido: unknown, esperado: unknown) => {
  const ok = json(obtenido) === json(esperado)
  chk(ok ? desc : `${desc}: dio ${json(obtenido)}, se esperaba ${json(esperado)}`, ok)
}

const F: FaltanteStock = {
  productId: 12, nombre: 'Cemento gris', sku: 'CEM-01', unidadMedida: '43', solicitado: 5, disponible: 2, faltante: 3,
}

// --- filasAgregar: lo que muestra el modal ---
igual('una fila por producto con lo que falta como cantidad', filasAgregar([F]),
  [{ productId: 12, nombre: 'Cemento gris', sku: 'CEM-01', unidadMedida: '43', pides: 5, hay: 2, cantidad: 3 }])
igual('existencia negativa: propone lo que falta de verdad, no pides − hay',
  filasAgregar([{ ...F, solicitado: 3, disponible: 0, faltante: 11 }]).map((f) => f.cantidad), [11])
igual('un faltante que no suma nada no genera fila (0, negativo, NaN, infinito o menos de una milésima)',
  filasAgregar([
    { ...F, faltante: 0 }, { ...F, faltante: -2 }, { ...F, faltante: Number.NaN },
    { ...F, faltante: Number.POSITIVE_INFINITY }, { ...F, faltante: 0.0004 },
  ]), [])
igual('la cantidad va a 3 decimales', filasAgregar([{ ...F, faltante: 0.1 + 0.2 }])[0].cantidad, 0.3)
igual('sin sku ni unidad pasan tal cual', filasAgregar([{ ...F, sku: null, unidadMedida: null }]).map((f) => [f.sku, f.unidadMedida]), [[null, null]])
igual('varios productos: una fila por cada uno y en el mismo orden',
  filasAgregar([F, { ...F, productId: 30, nombre: 'Varilla', solicitado: 1, disponible: 0, faltante: 1 }]).map((f) => [f.productId, f.pides, f.hay, f.cantidad]),
  [[12, 5, 2, 3], [30, 1, 0, 1]])
igual('sin faltantes no hay filas', filasAgregar([]), [])

// --- ajusteAgregar: lo que se manda al confirmar ---
igual('el ajuste es una entrada de mercancía por incremento y sin costo (el API usa el del producto)',
  ajusteAgregar([{ productId: 12, cantidad: 3 }]),
  { motivo: 'ENTRADA', nota: NOTA_AGREGAR, lineas: [{ product_id: 12, tipo: 'INCREMENTO', cantidad: 3 }] })
igual('filas en 0, negativas, NaN o que redondean a 0 no van, y sin filas no hay ajuste',
  ajusteAgregar([
    { productId: 1, cantidad: 0 }, { productId: 2, cantidad: -1 }, { productId: 3, cantidad: Number.NaN },
    { productId: 4, cantidad: 0.0004 },
  ]), null)
igual('sin filas no hay ajuste', ajusteAgregar([]), null)
igual('la cantidad del ajuste va a 3 decimales', ajusteAgregar([{ productId: 12, cantidad: 2.0004 }])?.lineas[0].cantidad, 2)
igual('lo válido va aunque otra fila no sirva',
  ajusteAgregar([{ productId: 1, cantidad: 0 }, { productId: 2, cantidad: 4 }])?.lineas, [{ product_id: 2, tipo: 'INCREMENTO', cantidad: 4 }])
chk('el ajuste nunca lleva costo_unitario', JSON.stringify(ajusteAgregar([{ productId: 12, cantidad: 3 }])).includes('costo') === false)
chk('la nota dice de dónde salió la existencia', NOTA_AGREGAR === 'Existencia agregada desde una factura')

// --- dejaExistenciaEntera: la excepción de las fracciones, igual que el API y el formulario de Ajuste ---
// Un producto por «Unidad» puede tener 8,5 (una línea vendida en metros movió 1,5): agregarle 1,5 es la
// corrección, no una fracción nueva, y no se juzga con la unidad.
chk('8,5 + 1,5 deja la existencia entera: es la corrección', dejaExistenciaEntera(8.5, 1.5))
chk('8,5 + 1 sigue con fracción: no es la excepción', !dejaExistenciaEntera(8.5, 1))
chk('con la existencia entera no hay fracción que corregir', !dejaExistenciaEntera(8, 1.5) && !dejaExistenciaEntera(0, 2))
chk('el ruido binario no engaña: 0,1 + 0,9 y 10,1 + 0,9 quedan enteros', dejaExistenciaEntera(0.1, 0.9) && dejaExistenciaEntera(10.1, 0.9))

// --- La cadena de la e-CF tras un rechazo, con existencia negativa ----------------------------
// El enlace «Agregar existencia» de una línea no usa el faltante del API sino el que la pantalla recalcula con
// lo que anotó del rechazo. Con hay −8 y venta de 3 (el API manda disponible 0, faltante 11) tiene que seguir
// proponiendo 11, no 3: con 3 el cajero agrega, emite y lo rechazan otra vez.
{
  const rechazo: FaltanteStock = { productId: 12, nombre: 'Cemento gris', sku: 'CEM-01', unidadMedida: 'Unidad', solicitado: 3, disponible: 0, faltante: 11 }
  const vistas = new Map([[12, existenciaTrasRechazo(rechazo)]])
  const delAviso = faltantesLocalesEcf('31', [{ productId: 12, cantidad: 3 }], vistas)
  igual('tras el rechazo (hay −8, pide 3) el enlace de la línea abre el modal con 11, no 3', filasAgregar(delAviso).map((f) => f.cantidad), [11])
  igual('y la tarjeta roja, que usa el faltante del API, propone lo mismo', filasAgregar([rechazo]).map((f) => f.cantidad), [11])
}

console.log(`\n${total - fallos}/${total} OK`)
if (fallos > 0) process.exit(1)
