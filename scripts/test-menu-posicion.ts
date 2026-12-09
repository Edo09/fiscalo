// Dónde se coloca un menú desplegable anclado al borde izquierdo de su trigger sin salirse de la ventana
// (`Dropdown` de @/components/ui). Lo encontró la revisión final del reporte de ventas: «Más» es la sexta pestaña
// de una fila que se desplaza y, en un teléfono, queda al borde derecho.
//
// También el estilo en línea del menú (`estiloDelMenu`). Mientras no tiene posición, el menú se mide ya fijo: como
// bloque normal del body ocuparía todo el ancho de la ventana, `izquierdaDelMenu` lo creería enorme y lo pegaría al
// margen izquierdo (así salían «Más» de Ventas y el menú de la barra de Productos, a la izquierda de todo).
//
// Uso (Node 22.18+ quita los tipos solo, sin compilar):
//   node scripts/test-menu-posicion.ts
import { estiloDelMenu, izquierdaDelMenu } from '../src/lib/menuPosicion.ts'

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

console.log('\nestiloDelMenu')
igual('sin posición se mide ya fijo, arriba a la izquierda y con su ancho mínimo, y oculto',
  estiloDelMenu(null, 220), { position: 'fixed', top: 0, left: 0, minWidth: 220, visibility: 'hidden' })
igual('con posición se ve donde se colocó',
  estiloDelMenu({ position: 'fixed', minWidth: 220, top: 30, left: 100 }, 220),
  { position: 'fixed', minWidth: 220, top: 30, left: 100, visibility: 'visible' })
igual('un menú que abre hacia arriba (bottom) no recibe el top: 0 de medir, que lo estiraría',
  estiloDelMenu({ position: 'fixed', minWidth: 220, bottom: 500, left: 100 }, 220),
  { position: 'fixed', minWidth: 220, bottom: 500, left: 100, visibility: 'visible' })

console.log(`\n${total - fallos}/${total} OK`)
if (fallos > 0) process.exit(1)
