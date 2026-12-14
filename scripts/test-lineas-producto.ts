// Facturas solo con productos del catálogo (spec 2026-12-14-facturas-solo-productos):
// las reglas puras de src/features/inventory/lineasProducto.ts. Deciden cuándo una
// factura exige producto en cada línea y cuándo una línea escrita a mano estorba
// (la pantalla las pinta de rojo y bloquea Guardar/Emitir; el API tiene la última
// palabra con su propio 422 LINEA_SIN_PRODUCTO).
//
// Uso (Node 22.18+ quita los tipos solo, sin compilar):
//   node scripts/test-lineas-producto.ts
import {
  exigeProducto, lineaEscritaBloqueada, lineaIntacta,
  MSG_LINEA_ESCRITA, MSG_LINEA_ESCRITA_ECF, MSG_QUITA_ESCRITAS, MSG_SIN_PRODUCTOS, MSG_VACIO_PRODUCTOS,
} from '../src/features/inventory/lineasProducto.ts'

let fallos = 0
let total = 0
const chk = (desc: string, ok: boolean) => {
  total++
  if (!ok) fallos++
  console.log(`  [${ok ? 'OK  ' : 'FALLA'}] ${desc}`)
}

// --- exigeProducto: dónde vale la regla ---
chk('apagado nunca exige', !exigeProducto(false) && !exigeProducto(false, '31'))
chk('factura simple (sin tipo) exige con la regla activa', exigeProducto(true))
chk('E31, E32, E33, E44, E45 y E46 exigen', ['31', '32', '33', '44', '45', '46'].every((t) => exigeProducto(true, t)))
chk('E34 y E41 no exigen (no sacan mercancía)', !exigeProducto(true, '34') && !exigeProducto(true, '41'))

// --- lineaIntacta: una línea ya guardada que el usuario no tocó ---
const base = { descripcion: 'Tornillo', cantidad: 2, precio: 15, desc: 0 }
chk('sin línea original no es intacta', !lineaIntacta(base, undefined))
chk('igual a la original es intacta', lineaIntacta({ ...base }, base))
chk('cambiar descripción, cantidad, precio o descuento la deja de ser intacta',
  [{ descripcion: 'Tornillo 2' }, { cantidad: 3 }, { precio: 16 }, { desc: 5 }].every((c) => !lineaIntacta({ ...base, ...c }, base)))

// --- lineaEscritaBloqueada: qué línea estorba ---
const escrita = { prodId: '', enBlanco: false, intacta: false }
chk('sin producto, con contenido y tocada: bloqueada', lineaEscritaBloqueada(true, escrita))
chk('con producto no se bloquea', !lineaEscritaBloqueada(true, { ...escrita, prodId: '12' }))
chk('en blanco no se bloquea (se descarta sola)', !lineaEscritaBloqueada(true, { ...escrita, enBlanco: true }))
chk('vieja y sin tocar no se bloquea', !lineaEscritaBloqueada(true, { ...escrita, intacta: true }))
chk('sin la regla nunca se bloquea', !lineaEscritaBloqueada(false, escrita))

// Factura vieja de punta a punta: corregir otra cosa (la fecha, el pago) deja pasar
// la línea escrita que ya estaba; tocarla (aquí, el precio) la bloquea.
const sinTocar = { prodId: '', enBlanco: false, intacta: lineaIntacta({ ...base }, base) }
const tocada = { prodId: '', enBlanco: false, intacta: lineaIntacta({ ...base, precio: 16 }, base) }
chk('factura vieja: la línea escrita sin tocar pasa y al cambiarle el precio se bloquea',
  !lineaEscritaBloqueada(true, sinTocar) && lineaEscritaBloqueada(true, tocada))
// Cambiar una e-CF a nota de crédito (E34): la regla se apaga y las líneas escritas pasan.
chk('e-CF cambiada a E34: la línea escrita ya no se bloquea',
  lineaEscritaBloqueada(exigeProducto(true, '31'), escrita) && !lineaEscritaBloqueada(exigeProducto(true, '34'), escrita))

// --- Textos que ve el usuario ---
chk('los textos que mandan a agregar un producto nombran el botón «Producto»',
  [MSG_LINEA_ESCRITA, MSG_LINEA_ESCRITA_ECF, MSG_QUITA_ESCRITAS, MSG_VACIO_PRODUCTOS].every((m) => m.includes('«Producto»')))
chk('la línea escrita de la e-CF ofrece además guardarla como producto', MSG_LINEA_ESCRITA_ECF.includes('guárdala como producto'))
chk('hay un texto para cuando no queda ningún producto', MSG_SIN_PRODUCTOS.includes('producto'))

console.log(`\n${total - fallos}/${total} OK`)
if (fallos > 0) process.exit(1)
