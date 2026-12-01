// Formularios en el teléfono: lo que se puede comprobar sin navegador.
//
// El rótulo de una celda (data-label) se dibuja con ::before (factura-doc.css). Los navegadores NO pintan ::before en un
// <input>, un <select> ni un <textarea>, así que el rótulo tiene que ir en el contenedor (<div class="fx-cell" data-label="…">)
// y nunca en el propio control. Cuando iba en el control, en un teléfono la factura simple perdía "Cant.", "Precio" y "Desc.%",
// y las facturas e-CF y las cotizaciones perdían "ITBIS".
//
// Lo geométrico (menú que se sale de la pantalla, letra de 16px, blancos de toque) no se puede probar aquí: se mide en el
// navegador con scripts/responsive-sweep.
//
// Uso (Node 22.18+ quita los tipos solo, sin compilar):
//   node scripts/test-formularios-movil.ts
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

let fallos = 0
let total = 0
const chk = (desc: string, ok: boolean) => {
  total++
  if (!ok) fallos++
  console.log(`  [${ok ? 'OK  ' : 'FALLA'}] ${desc}`)
}

const RAIZ = fileURLToPath(new URL('..', import.meta.url))
const CONTROLES = new Set(['input', 'select', 'textarea'])

/** Todos los .tsx bajo una carpeta. */
function tsx(dir: string): string[] {
  const out: string[] = []
  for (const nombre of readdirSync(dir)) {
    const ruta = join(dir, nombre)
    if (statSync(ruta).isDirectory()) out.push(...tsx(ruta))
    else if (ruta.endsWith('.tsx')) out.push(ruta)
  }
  return out
}

/** Los <input>, <select> y <textarea> de un archivo que llevan data-label, como "archivo:línea <etiqueta>". */
function controlesConRotulo(codigo: string, archivo: string): string[] {
  const sf = ts.createSourceFile(archivo, codigo, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const malos: string[] = []
  const visita = (n: ts.Node): void => {
    if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
      const etiqueta = n.tagName.getText(sf)
      const lleva = n.attributes.properties.some((p) => ts.isJsxAttribute(p) && p.name.getText(sf) === 'data-label')
      if (CONTROLES.has(etiqueta) && lleva) {
        const linea = sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1
        malos.push(`${relative(RAIZ, archivo).replace(/\\/g, '/')}:${linea} <${etiqueta}>`)
      }
    }
    ts.forEachChild(n, visita)
  }
  visita(sf)
  return malos
}

console.log('El detector ve lo que dice ver (si no, el test pasaría por no encontrar nada)')
{
  chk('ve un data-label puesto en un <input>', controlesConRotulo('const a = (<input className="fx-cell" data-label="Cant." />)', 'x.tsx').length === 1)
  chk('ve un data-label puesto en un <select> con hijos', controlesConRotulo('const a = (<select data-label="ITBIS"><option /></select>)', 'x.tsx').length === 1)
  chk('ve un data-label puesto en un <textarea>', controlesConRotulo('const a = (<textarea data-label="Nota" />)', 'x.tsx').length === 1)
  chk('no se queja de un contenedor con data-label y el control dentro',
    controlesConRotulo('const a = (<div className="fx-cell" data-label="Cant."><input className="fx-field" /></div>)', 'x.tsx').length === 0)
  chk('no se queja de un componente con mayúscula (no es el elemento del navegador)',
    controlesConRotulo('const a = (<Input data-label="Cant." />)', 'x.tsx').length === 0)
}

console.log('data-label solo en contenedores, nunca en el control')
{
  const malos = tsx(join(RAIZ, 'src')).flatMap((f) => controlesConRotulo(readFileSync(f, 'utf8'), f))
  chk('ningún <input>, <select> ni <textarea> de src/ lleva data-label (su ::before no se pinta)', malos.length === 0)
  for (const m of malos) console.log(`         ${m}`)
}

console.log(`\n${total - fallos}/${total} OK`)
if (fallos > 0) process.exit(1)
