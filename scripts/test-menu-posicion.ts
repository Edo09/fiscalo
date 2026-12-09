// Dónde se coloca un menú desplegable anclado al borde izquierdo de su trigger sin salirse de la ventana
// (`Dropdown` de @/components/ui). Lo encontró la revisión final del reporte de ventas: «Más» es la sexta pestaña
// de una fila que se desplaza y, en un teléfono, queda al borde derecho.
//
// Uso (Node 22.18+ quita los tipos solo, sin compilar):
//   node scripts/test-menu-posicion.ts
import { izquierdaDelMenu } from '../src/lib/menuPosicion.ts'

let fallos = 0
let total = 0
const igual = (desc: string, obtenido: unknown, esperado: unknown) => {
  total++
  const ok = JSON.stringify(obtenido) === JSON.stringify(esperado)
  if (!ok) fallos++
  console.log(`  [${ok ? 'OK  ' : 'FALLA'}] ${desc}${ok ? '' : ` → ${JSON.stringify(obtenido)}, se esperaba ${JSON.stringify(esperado)}`}`)
}

console.log('izquierdaDelMenu')
igual('cabe: empieza donde empieza el trigger', izquierdaDelMenu(100, 220, 375), 100)
igual('en un teléfono con «Más» al borde derecho, el menú se corre a la izquierda lo justo para caber',
  izquierdaDelMenu(284, 220, 375), 147)
igual('justo en el límite no se mueve', izquierdaDelMenu(147, 220, 375), 147)
igual('un píxel más allá sí', izquierdaDelMenu(148, 220, 375), 147)
igual('un trigger que ya empieza fuera de la ventana: el menú queda adentro', izquierdaDelMenu(430, 220, 375), 147)
igual('con la ventana más angosta que el menú, pegado al margen izquierdo', izquierdaDelMenu(50, 400, 375), 8)
igual('un trigger pegado al borde izquierdo no se mueve si el menú cabe (como hasta ahora)', izquierdaDelMenu(3, 220, 375), 3)
igual('el margen se puede cambiar', izquierdaDelMenu(284, 220, 375, 16), 139)

console.log(`\n${total - fallos}/${total} OK`)
if (fallos > 0) process.exit(1)
