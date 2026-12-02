// «Imprimir recibo» (spec 2026-12-02-express-imprimir): lo que en Node, sin DOM, solo se puede vigilar leyendo el texto de los archivos. Lo importante: el recibo y el diálogo de impresión
// (lib/recibo.ts y lib/imprimir.ts) se bajan al TOCAR el botón y nunca van en el arranque ni en el chunk de una pantalla, y las dos pantallas con el botón dicen lo mismo con el mismo código.
import assert from 'node:assert/strict'
import test from 'node:test'
import { fuentesDeExpress, leer } from './ayudas-css'

/** Las líneas de un archivo que importan `~/lib/imprimir` o `~/lib/recibo` (o sus rutas relativas), con lo que importan. */
const IMPORTA_EL_RECIBO = /^\s*(?:import|export)\b[^'"\n]*from\s+['"](?:~\/lib\/(?:imprimir|recibo)|\.\/(?:imprimir|recibo)|\.\.\/lib\/(?:imprimir|recibo))['"]/gm

test('el recibo y el diálogo de impresión solo se importan con import() o como tipo: ningún import estático los mete al arranque ni a una pantalla', () => {
  const ofensas: string[] = []
  for (const { ruta, texto } of fuentesDeExpress()) {
    if (ruta === 'express/src/lib/imprimir.ts' || ruta === 'express/src/lib/recibo.ts') continue // ellos mismos (imprimir.ts importa a recibo.ts: los dos van en el mismo chunk)
    for (const linea of texto.match(IMPORTA_EL_RECIBO) ?? []) {
      if (!/^\s*(?:import|export)\s+type\b/.test(linea)) ofensas.push(`${ruta}: ${linea.trim()}`)
    }
  }
  assert.deepEqual(ofensas, [])
})

test('screens/imprimir-recibo.ts baja lib/imprimir con import() al tocar, y avisa sin lanzar: el aviso y el texto del error salen de lib/impresora', () => {
  const texto = leer('express/src/screens/imprimir-recibo.ts')
  assert.match(texto, /await import\('~\/lib\/imprimir'\)/)
  assert.match(texto, /avisoTrasImprimir\(await imprimirRecibo\(facturaId\)\)/)
  assert.match(texto, /textoDeErrorAlImprimir\(e\)/)
  assert.match(texto, /export async function imprimirFactura\(facturaId: number\): Promise<void>/)
})

test('Más tiene la fila «Impresora de recibos» con el ancho del rollo a la vista, y su hoja deja elegir 80, 76 o 72, avisa que el de 58 todavía no existe y guarda al elegir', () => {
  const mas = leer('express/src/screens/Mas.tsx')
  assert.match(mas, /import \{ ImpresoraSheet \} from '\.\/ImpresoraSheet'/)
  assert.match(mas, /fila\.id === 'impresora'/)
  assert.match(mas, /<ImpresoraSheet abierto=\{impresoraAbierta\}/)
  const hoja = leer('express/src/screens/ImpresoraSheet.tsx')
  assert.match(hoja, /ANCHOS\.map\(/)
  assert.match(hoja, /guardarAncho\(/)
  assert.match(hoja, /58 mm/)
  assert.match(hoja, /RawBT/)
})

test('el detalle y el resultado de emitir imprimen con imprimirFactura, y el detalle rotula la acción «Imprimir recibo» con el icono de la impresora', () => {
  const detalle = leer('express/src/screens/detalle/acciones-detalle.ts')
  assert.match(detalle, /registrarAccionDetalle\('imprimir', \(f\) => imprimirFactura\(f\.id\)\)/)
  const acciones = leer('express/src/screens/detalle/Acciones.tsx')
  assert.match(acciones, /imprimir: 'Imprimir recibo'/)
  assert.match(acciones, /imprimir: 'printer'/)
  const resultado = leer('express/src/screens/facturar/Resultado.tsx')
  assert.match(resultado, /case 'imprimir':/)
  assert.match(resultado, /imprimirFactura\(envio\.facturaId\)/)
  assert.match(resultado, /cargando=\{\(a\.id === 'verificar' && verificando\) \|\| \(a\.id === 'imprimir' && imprimiendo\)\}/)
})
