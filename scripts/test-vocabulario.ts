// Vocabulario de los cobros: lo que se LEE en pantalla dice «suscripción» y nunca «mensualidad» (el dueño, 2026-12-15: «No me gusta la palabra
// Mensualidad»; entre las opciones escogió «Tu suscripción»). Vale para lo que ve una empresa (el banner del aviso) y para lo que ve soporte
// (Cobros de tenants: la pestaña Avisos, los modales, los avisos emergentes y los textos de ayuda).
//
// Se miran los textos de verdad que dibuja cada archivo (literales de texto, plantillas y texto suelto de JSX), no los comentarios ni los nombres
// internos: un comentario o una función pueden seguir hablando de la mensualidad sin que nadie la lea en pantalla. La descripción de un cobro
// («Mensualidad», que escribe soporte en la configuración de cada empresa) es un dato y no un texto de la app: tampoco entra aquí.
// Sin navegador ni servidor.
//
//   1. EL DETECTOR: ve la palabra en un literal, una plantilla, un texto de JSX y un atributo; no la ve en un comentario ni en un nombre.
//   2. EL BARRIDO: ningún texto de src/features/cobros, src/features/avisoPago ni src/api dice «mensualidad».
//   3. LO QUE DICE AHORA: las frases de soporte que antes la nombraban, con la palabra nueva.
//
// Uso (Node 22.18+ quita los tipos solo, sin compilar):
//   node scripts/test-vocabulario.ts
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

let fallos = 0
let total = 0
const chk = (desc: string, ok: boolean, obtenido?: unknown) => {
  total++
  if (!ok) fallos++
  console.log(`  [${ok ? 'OK  ' : 'FALLA'}] ${desc}${ok || obtenido === undefined ? '' : ` → ${JSON.stringify(obtenido).slice(0, 1500)}`}`)
}

const MALA = /mensualidad/i

/** Los textos que alguien puede leer en un archivo TS/TSX: literales, plantillas (con sus partes) y el texto suelto de JSX. Sin comentarios ni nombres. */
function textosDe(archivo: string, codigo: string): string[] {
  const fuente = ts.createSourceFile(archivo, codigo, ts.ScriptTarget.Latest, false, archivo.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const textos: string[] = []
  const visitar = (nodo: ts.Node): void => {
    if (ts.isStringLiteral(nodo) || ts.isNoSubstitutionTemplateLiteral(nodo) || ts.isTemplateHead(nodo) || ts.isTemplateMiddle(nodo)
      || ts.isTemplateTail(nodo) || ts.isJsxText(nodo)) textos.push(nodo.text)
    ts.forEachChild(nodo, visitar)
  }
  visitar(fuente)
  return textos
}

// ---------------------------------------------------------------------------
console.log('1. El detector: mira lo que se lee, no los comentarios ni los nombres internos')
const dice = (codigo: string) => textosDe('x.tsx', codigo).some((t) => MALA.test(t))
chk('un literal de texto con la palabra se detecta, con o sin mayúscula inicial', dice("const a = 'La mensualidad vence'") && dice('const a = "Mensualidad"'))
chk('...también la plantilla (con partes y sin ellas), el texto suelto de JSX y un atributo',
  dice('const a = `${n} paga la mensualidad del grupo`') && dice('const a = `solo mensualidad`') && dice('const a = <p>Tu mensualidad vence</p>')
  && dice('const a = <input placeholder="Mensualidad, servicio…" />'))
chk('un comentario (de línea, de bloque, de documentación o de JSX) no cuenta',
  !dice('// la mensualidad\n/* la mensualidad */\n/** la mensualidad */\nconst a = 1\nconst b = <div>{/* la mensualidad */}</div>'))
chk('un nombre interno (variable, función, propiedad) tampoco: se puede seguir llamando mensualidad',
  !dice('const mensualidad = 1\nfunction pagaMensualidad() {}\nconst o = { mensualidad: 2 }\nconst c = <Cobro mensualidad={mensualidad} />'))
chk('y un texto sin la palabra, tampoco: «Tu suscripción vence hoy»', !dice("const a = 'Tu suscripción vence hoy.'"))

// ---------------------------------------------------------------------------
console.log('\n2. El barrido: ningún texto de los cobros, del aviso ni de los servicios dice «mensualidad»')
const raiz = fileURLToPath(new URL('..', import.meta.url))
const archivosDe = (carpeta: string): string[] =>
  readdirSync(join(raiz, carpeta)).flatMap((nombre) => {
    const ruta = `${carpeta}/${nombre}`
    if (statSync(join(raiz, ruta)).isDirectory()) return archivosDe(ruta)
    return /\.tsx?$/.test(nombre) ? [ruta] : []
  })
const archivos = ['src/features/cobros', 'src/features/avisoPago', 'src/api'].flatMap(archivosDe)
const conocidos = ['src/features/cobros/components/SinPagoModal.tsx', 'src/features/cobros/components/AvisosBloqueoTab.tsx', 'src/features/avisoPago/AvisoPagoBanner.tsx',
  'src/features/cobros/formatPolitica.ts', 'src/api/cobros.ts']
chk(`el barrido ve los archivos de los cobros, del aviso y de los servicios (${archivos.length}) y entre ellos los de soporte`,
  archivos.length > 30 && conocidos.every((a) => archivos.includes(a)), { archivos: archivos.length, faltan: conocidos.filter((a) => !archivos.includes(a)) })
const textosPorArchivo = new Map(archivos.map((a) => [a, textosDe(a, readFileSync(join(raiz, a), 'utf8'))]))
const infractores = [...textosPorArchivo].flatMap(([archivo, textos]) => textos.filter((t) => MALA.test(t)).map((t) => `${archivo}: ${t.trim().slice(0, 100)}`))
chk('ningún texto de pantalla dice «mensualidad» (banner, pestaña Avisos, modales, ayudas, avisos emergentes, textos de fábrica y rótulos de ejemplo)', infractores.length === 0, infractores)

// ---------------------------------------------------------------------------
console.log('\n3. Lo que dice ahora: las frases de soporte que antes nombraban la mensualidad')
// Los textos de un archivo que hablan de la cuota (con la palabra vieja o con la nueva): es lo único que vale la pena mostrar si una comprobación falla.
const frases = (archivo: string) => (textosPorArchivo.get(archivo) ?? []).filter((t) => /mensualidad|suscripci/i.test(t)).map((t) => t.trim())
const sinPago = frases('src/features/cobros/components/SinPagoModal.tsx')
chk('el modal de «no paga» se titula «Marcar que no paga la suscripción» y avisa que la empresa no paga la suscripción del grupo',
  sinPago.includes('Marcar que no paga la suscripción') && sinPago.some((t) => t.includes('no paga la suscripción del grupo')), sinPago)
chk('...y si falla dice «No se pudo marcar que la empresa no paga la suscripción.»', sinPago.includes('No se pudo marcar que la empresa no paga la suscripción.'), sinPago)
const directorio = frases('src/features/cobros/components/DirectorioTenants.tsx')
chk('el directorio avisa que la empresa vuelve a contar como la que paga la suscripción del grupo, y si falla, que no se pudo cambiar si paga la suscripción',
  directorio.some((t) => t.includes('vuelve a contar como la que paga la suscripción del grupo.')) && directorio.includes('No se pudo cambiar si la empresa paga la suscripción.'), directorio)
const avisos = frases('src/features/cobros/components/AvisosBloqueoTab.tsx')
chk('la pestaña Avisos habla de la suscripción por vencer o vencida, y su ayuda de los días de antelación dice que una suscripción vencida se sigue mostrando',
  avisos.some((t) => t.includes('mientras su suscripción esté por vencer o vencida')) && avisos.some((t) => t.includes('una suscripción vencida se sigue mostrando hasta que se pague')), avisos)
const excepcion = frases('src/features/cobros/components/ExcepcionPoliticaModal.tsx')
chk('el modal de la excepción dice que no se bloquea a la empresa hasta la prórroga aunque su suscripción esté vencida',
  excepcion.some((t) => t.includes('aunque su suscripción esté vencida')), excepcion)
const politica = frases('src/features/cobros/formatPolitica.ts')
chk('los textos de fábrica del aviso y del bloqueo, que la web copia del servidor, también dicen suscripción',
  politica.includes('Tu suscripción {cuando}. {bloqueo}') && politica.some((t) => t.includes('porque tu suscripción venció el {vence}')), politica)
chk('los rótulos de ejemplo de la descripción de un cobro también: «Suscripción, servicio…» y «Suscripción de soporte, plan Pro…»',
  frases('src/features/cobros/components/CobroFormModal.tsx').includes('Suscripción, servicio…')
  && frases('src/features/cobros/components/ConfigClienteForm.tsx').includes('Suscripción de soporte, plan Pro…'),
  [frases('src/features/cobros/components/CobroFormModal.tsx'), frases('src/features/cobros/components/ConfigClienteForm.tsx')])

console.log(`\n${total - fallos}/${total} OK`)
if (fallos > 0) process.exit(1)
