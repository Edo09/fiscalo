// Lista de Productos y servicios: lo puro que usa la pantalla. Primero el query string de GET /api/products
// (src/api/productosQuery.ts) y, en las tareas siguientes, el modelo de la lista (src/lib/productosLista.ts).
//
// Uso (Node 22.18+ quita los tipos solo, sin compilar):
//   node scripts/test-productos-lista.ts
import { productListQuery } from '../src/api/productosQuery.ts'

let fallos = 0
let total = 0
const igual = (desc: string, obtenido: unknown, esperado: unknown) => {
  total++
  const ok = JSON.stringify(obtenido) === JSON.stringify(esperado)
  if (!ok) fallos++
  console.log(`  [${ok ? 'OK  ' : 'FALLA'}] ${desc}${ok ? '' : ` → ${JSON.stringify(obtenido)}, se esperaba ${JSON.stringify(esperado)}`}`)
}

console.log('productListQuery')
igual('sin filtros: como antes', productListQuery({ page: 1, pageSize: 100, query: 'ab', categoryId: 5 }), '?page=1&pageSize=100&query=ab&category_id=5')
igual('solo pageSize', productListQuery({ pageSize: 100 }), '?pageSize=100')
igual('todo junto', productListQuery({ page: 2, pageSize: 25, query: 'ab', categoryId: 5, activo: 1, tipo: ['bien'], existencia: ['agotado', 'bajo'], falta: ['sku'], warehouseId: 3, sort: 'precio', dir: 'desc', lista: 2 }),
  '?page=2&pageSize=25&query=ab&category_id=5&activo=1&tipo=bien&existencia=agotado%2Cbajo&falta=sku&warehouse_id=3&sort=precio&dir=desc&lista=2')
igual('arreglos vacios no viajan', productListQuery({ tipo: [], existencia: [], falta: [] }), '')
igual('activo 0 viaja', productListQuery({ activo: 0 }), '?activo=0')
igual('dir y lista sin sort no viajan', productListQuery({ dir: 'desc', lista: 3 }), '')
igual('lista solo con sort=precio', productListQuery({ sort: 'nombre', dir: 'asc', lista: 3 }), '?sort=nombre&dir=asc')

console.log(`\n${total - fallos}/${total} OK`)
if (fallos > 0) process.exit(1)
