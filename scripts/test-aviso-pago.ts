// El banner de la mensualidad (src/features/avisoPago y GET /api/aviso-pago de api-gratex), sin navegador ni servidor:
//   1. SIN BOTÓN DE CERRAR: el aviso se queda hasta que la empresa pague (pedido del dueño, 2026-12-15): ningún nivel se cierra y no queda
//      nada que recuerde lo cerrado.
//   2. CONTRATO: las respuestas REALES del API (scripts/fixtures/cobros-tenants/aviso-pago-*.json, volcadas por
//      `php tools/test_cobros_politica.php --fixtures=<carpeta>` en api-gratex) pasan por el esquema de la web.
//   3. TEXTO, NUNCA HTML (RF4): el mensaje del servidor se pinta como texto de un nodo de React, sin HTML.
//   4. CABLEADO: lo que Node no carga (el hook, el componente, App.tsx y la hoja de estilos) se lee como texto. Y que lo que cambia el aviso
//      (un pago, un cobro, los ajustes y las excepciones de Cobros de tenants) lo vuelve a pedir: el banner se quita sin recargar la página.
//   5. LEGIBILIDAD: el banner va siempre en rojo (pedido del dueño, 2026-12-15): el texto sobre su fondo llega a 4.5:1 (AA) y el icono
//      rojo a 3:1 (WCAG 1.4.11: no es texto), en el tema claro y en el oscuro.
//
// Uso (Node 22.18+ quita los tipos solo, sin compilar):
//   node scripts/test-aviso-pago.ts
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { avisoPagoSchema } from '../src/api/schemas/cobros.ts'
import { CLAVE_AVISO_PAGO } from '../src/features/avisoPago/clave.ts'
import { cobrosKeys, cobrosTenantsKeys } from '../src/features/cobros/claves.ts'
import { invalidarTrasAccion } from '../src/features/cobros/invalidar.ts'

let fallos = 0
let total = 0
const chk = (desc: string, ok: boolean, obtenido?: unknown) => {
  total++
  if (!ok) fallos++
  console.log(`  [${ok ? 'OK  ' : 'FALLA'}] ${desc}${ok || obtenido === undefined ? '' : ` → ${JSON.stringify(obtenido).slice(0, 400)}`}`)
}

const fixture = (nombre: string): { data: unknown } =>
  JSON.parse(readFileSync(new URL(`./fixtures/cobros-tenants/${nombre}.json`, import.meta.url), 'utf8'))
/** Un archivo del proyecto como texto, con saltos de línea \n (en Windows el árbol de trabajo puede traer \r\n). */
const fuente = (ruta: string) => readFileSync(new URL(`../${ruta}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
/** Sin los comentarios (de TS, de CSS): lo que se prueba es el código, no lo que el comentario cuenta que no hace. */
const sinComentarios = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')

// ---------------------------------------------------------------------------
console.log('1. Sin botón de cerrar: el aviso se queda hasta que la empresa pague (pedido del dueño, 2026-12-15)')
const carpetaAviso = new URL('../src/features/avisoPago/', import.meta.url)
const bannerSinCerrar = sinComentarios(fuente('src/features/avisoPago/AvisoPagoBanner.tsx'))
chk('el banner no tiene ningún control: ni <Btn ni <button ni onClick, y nada que diga «Cerrar» (ningún nivel se puede quitar)',
  !/\bBtn\b|<button|onClick|Cerrar/i.test(bannerSinCerrar), bannerSinCerrar.match(/\bBtn\b|<button|onClick|Cerrar/i))
chk('...ni estado ni almacén: sin useState, sessionStorage ni localStorage, así que nada recuerda lo cerrado y el aviso sale aunque este navegador ya hubiera cerrado uno',
  !/useState|sessionStorage|localStorage/.test(bannerSinCerrar), bannerSinCerrar.match(/useState|sessionStorage|localStorage/))
chk('...lo único que lo esconde es que el servidor no mande aviso (al día, cargando o sin acceso): un solo return null',
  (bannerSinCerrar.match(/return null/g) ?? []).length === 1 && /if \(aviso === null\) return null/.test(bannerSinCerrar), bannerSinCerrar.match(/return null/g))
chk('no queda reglas.ts, que solo servía para cerrar el aviso (qué nivel se cerraba, la clave de lo cerrado y su almacén)', !existsSync(new URL('reglas.ts', carpetaAviso)))
const archivosAviso = readdirSync(carpetaAviso).filter((f) => /\.tsx?$/.test(f))
chk('...y nada de la carpeta del banner lee ni guarda lo cerrado: ni la clave fiscalo.avisoPago.cerrado ni sessionStorage ni localStorage',
  archivosAviso.every((f) => !/avisoPago\.cerrado|sessionStorage|localStorage/.test(sinComentarios(fuente('src/features/avisoPago/' + f)))), archivosAviso)

// ---------------------------------------------------------------------------
console.log('\n2. Contrato: los avisos reales del servidor pasan por el esquema')
for (const [archivo, nivel, mostrar] of [['aviso-pago-por-vencer', 'por_vencer', true], ['aviso-pago-vencido', 'vencido', true], ['aviso-pago-nada', 'al_dia', false]] as const) {
  const r = avisoPagoSchema.safeParse(fixture(archivo).data)
  chk(`${archivo} pasa por avisoPagoSchema: nivel ${nivel}, ${mostrar ? 'se muestra, con su mensaje' : 'no se muestra'}`,
    r.success && r.data.nivel === nivel && r.data.mostrar === mostrar && (r.data.mensaje !== undefined) === mostrar, !r.success && r.error.issues[0])
}
const hostil = avisoPagoSchema.safeParse({ ...(fixture('aviso-pago-por-vencer').data as object), mensaje: '<img src=x onerror=alert(1)> {inventado} "comillas"' })
chk('un mensaje con HTML o marcadores raros es solo un texto más para el esquema: llega tal cual, sin tocar, y es el banner quien lo pinta como texto',
  hostil.success && hostil.data.mensaje === '<img src=x onerror=alert(1)> {inventado} "comillas"', !hostil.success && hostil.error.issues[0])

// ---------------------------------------------------------------------------
console.log('\n3. Texto, nunca HTML (RF4): el mensaje se pinta como texto de un nodo de React')
const banner = sinComentarios(fuente('src/features/avisoPago/AvisoPagoBanner.tsx'))
chk('el componente no pinta HTML: ni dangerouslySetInnerHTML, ni innerHTML, ni insertAdjacentHTML, ni document.write',
  !/dangerouslySetInnerHTML|innerHTML|insertAdjacentHTML|document\.write/.test(banner))
chk('...el mensaje va como hijo de un <span> ({aviso.mensaje}): React lo escapa', /<span className="avp-texto">\{aviso\.mensaje\}<\/span>/.test(banner))
chk('...el icono es info (por vencer) o alert-triangle (el resto), de los que ya existen en el Icon', /'info'/.test(banner) && /'alert-triangle'/.test(banner))
chk('...y mide 20 px (un poco más que los 16 de antes: pedido del dueño, 2026-12-15)',
  /<Icon name=\{aviso\.nivel === 'por_vencer' \? 'info' : 'alert-triangle'\} size=\{20\} \/>/.test(banner))
chk('...avisa a quien lee la pantalla: role="status" para el aviso y el vencido, y "alert" solo para el bloqueo', /role=\{aviso\.nivel === 'bloqueada' \? 'alert' : 'status'\}/.test(banner))
chk('...y va siempre en rojo: una sola clase (avp), sin un tono según el nivel (ni tonoDe ni avp-${tono})', /className="avp"/.test(banner) && !/tonoDe|avp-\$\{/.test(banner))

// ---------------------------------------------------------------------------
console.log('\n4. Cableado: el hook, App.tsx y la hoja de estilos, leídos como texto (Node no los carga)')
const hook = sinComentarios(fuente('src/features/avisoPago/useAvisoPago.ts'))
chk('useAvisoPago: useQuery de TanStack directo, con la clave aviso-pago y getAvisoPago',
  /import \{ useQuery \} from '@tanstack\/react-query'/.test(hook) && /queryKey: CLAVE_AVISO_PAGO/.test(hook) && /import \{ CLAVE_AVISO_PAGO \} from '\.\/clave'/.test(hook) && /queryFn: getAvisoPago/.test(hook))
chk('...fresco 60 s, se repite cada 5 min y al volver a la ventana, y sin reintentos (un error no insiste)',
  /staleTime: 60_000/.test(hook) && /refetchInterval: 300_000/.test(hook) && /refetchOnWindowFocus: true/.test(hook) && /retry: false/.test(hook))
chk('...devuelve null mientras carga y con mostrar:false (y sin dato por un error); si no, el aviso',
  /data === undefined \|\| !data\.mostrar/.test(hook) && /return null/.test(hook) && /return data/.test(hook))
const app = fuente('src/App.tsx')
const iNavbar = app.indexOf('<Navbar'), iBanner = app.indexOf('<AvisoPagoBanner />'), iContenido = app.indexOf('className="content"')
chk('App.tsx monta <AvisoPagoBanner /> después de <Navbar y antes del contenido', iNavbar >= 0 && iBanner > iNavbar && iContenido > iBanner, [iNavbar, iBanner, iContenido])
chk('...y lo importa de @/features/avisoPago/AvisoPagoBanner', /import \{ AvisoPagoBanner \} from '@\/features\/avisoPago\/AvisoPagoBanner'/.test(app))
chk('el componente importa su hoja de estilos', /import '@\/styles\/aviso-pago\.css'/.test(banner))
const css = sinComentarios(fuente('src/styles/aviso-pago.css'))
chk('la hoja ya no tiene la regla del botón de cerrar (.avp .btn): el banner no lleva botones', !/\.avp\s+\.btn/.test(css), css.match(/[^\n{]*\.avp\s+\.btn[^\n{]*/))
chk('la hoja define .avp (la franja, en rojo) y .avp > .lucide (el icono), y ya no hay un tono por nivel (.avp-info, .avp-warning, .avp-danger)',
  /\.avp\s*\{/.test(css) && /\.avp\s*>\s*\.lucide\s*\{/.test(css) && !/\.avp-(info|warning|danger)\b/.test(css))
chk('...y usa solo las variables del tema: ningún color escrito a mano (#abc, rgb(), hsl())', !/#[0-9a-fA-F]{3,8}\b|\b(rgba?|hsla?)\(/.test(css), css.match(/#[0-9a-fA-F]{3,8}\b|\b(rgba?|hsla?)\(/g))
chk('...y solo hay dos colores de texto o de trazo: el del texto (.avp, --text) y el del icono (.avp > .lucide, --danger); la legibilidad de la sección 5 mide los dos',
  (css.match(/(?:^|[;{\s])color\s*:/g) ?? []).length === 2 && /\.avp\s*\{[^}]*\bcolor:\s*var\(--text\)/.test(css) && /\.avp\s*>\s*\.lucide\s*\{[^}]*\bcolor:\s*var\(--danger\)/.test(css),
  css.match(/[^\n{]*\{[^}]*(?:^|[;{\s])color\s*:[^}]*\}/g))

// Lo que cambia el aviso de una empresa lo vuelve a pedir: soporte que marca el pago estando dentro de esa empresa veía el banner hasta
// recargar (el aviso solo se pide cada 5 minutos). La API no guarda nada en caché (Cache-Control: no-store): lo que llega es lo de ahora.
const pedidosTrasAccion = (ambito: Parameters<typeof invalidarTrasAccion>[1]) => {
  const pedidos: (readonly unknown[])[] = []
  invalidarTrasAccion({ invalidateQueries: (f) => { pedidos.push(f.queryKey) } }, ambito)
  return pedidos
}
chk('CLAVE_AVISO_PAGO es la clave del aviso de la sesión: [aviso-pago]', JSON.stringify(CLAVE_AVISO_PAGO) === '["aviso-pago"]', CLAVE_AVISO_PAGO)
const trasAccionTenants = pedidosTrasAccion({ keys: cobrosTenantsKeys, cambiaElAvisoDePago: true })
chk('al terminar una acción de Cobros de tenants (un pago, un cobro, los ajustes, una excepción) se vuelve a pedir todo el ámbito Y el aviso de la sesión: el banner de la empresa en la que está soporte se quita sin recargar',
  JSON.stringify(trasAccionTenants) === JSON.stringify([['cobros-tenants'], ['aviso-pago']]), trasAccionTenants)
const trasAccionEmpresa = pedidosTrasAccion({ keys: cobrosKeys, cambiaElAvisoDePago: false })
chk('...y en los Cobros de una empresa (lo que ella le cobra a SUS clientes) solo el ámbito: eso no cambia su propio banner, y no se pide de más',
  JSON.stringify(trasAccionEmpresa) === JSON.stringify([['cobros']]), trasAccionEmpresa)
const ambitosCobros = sinComentarios(fuente('src/features/cobros/ambitos.ts'))
const ambitoTenants = /export const AMBITO_TENANTS[\s\S]*?\n\}/.exec(ambitosCobros)?.[0] ?? ''
const ambitoEmpresa = /export const AMBITO_EMPRESA[\s\S]*?\n\}/.exec(ambitosCobros)?.[0] ?? ''
chk('...el ámbito de la plataforma lo declara (cambiaElAvisoDePago: true) y el de la empresa no (false)',
  /\bcambiaElAvisoDePago: true,/.test(ambitoTenants) && /\bcambiaElAvisoDePago: false,/.test(ambitoEmpresa), [ambitoTenants.length, ambitoEmpresa.length])
const hooksCobros = sinComentarios(fuente('src/features/cobros/hooks.ts'))
chk('...y toda acción de Cobros (useMutacion) lo hace al terminar, salga bien o mal (onSettled), con el ámbito de la pantalla',
  /function useMutacion[\s\S]*?const ambito = useAmbitoCobros\(\)[\s\S]*?onSettled: \(\) => \{ invalidarTrasAccion\(qc, ambito\) \}/.test(hooksCobros))

// ---------------------------------------------------------------------------
console.log('\n5. Legibilidad: el texto y el icono del banner sobre su fondo rojo, en los dos temas')
/** Las variables de tema de cada modo, con la cascada de main.tsx: `:root` (los dos modos) y `[data-theme="dark"]` (solo el oscuro), de cada hoja y en su orden; gana el último. */
const variablesDeTema = (modo: 'claro' | 'oscuro') => {
  const v = new Map<string, string>()
  for (const hoja of ['styles.css', 'bold.css', 'brand.css', 'responsive.css']) {
    for (const bloque of sinComentarios(fuente(`src/styles/${hoja}`)).matchAll(/(?:^|\n)(:root|\[data-theme="dark"\])\s*\{([^}]*)\}/g)) {
      if (bloque[1] !== ':root' && modo === 'claro') continue
      for (const d of bloque[2].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) v.set(d[1], d[2].trim())
    }
  }
  return v
}
const luminancia = (hex: string) => {
  const h = hex.length === 4 ? `#${[1, 2, 3].map((i) => hex[i] + hex[i]).join('')}` : hex
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contraste = (a: string, b: string) => {
  const [x, y] = [luminancia(a), luminancia(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}
const esHex = (s: string | undefined): s is string => s !== undefined && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(s)
chk('la hoja pinta el texto con --text, el fondo con --danger-soft y el borde con --danger (el rojo del tema)',
  /\.avp\s*\{[^}]*\bcolor:\s*var\(--text\)/.test(css) && /\.avp\s*\{[^}]*\bbackground:\s*var\(--danger-soft\)/.test(css) && /\.avp\s*\{[^}]*\bborder:\s*1px solid var\(--danger\)/.test(css))
for (const modo of ['claro', 'oscuro'] as const) {
  const v = variablesDeTema(modo)
  const [texto, fondo, rojo] = [v.get('--text'), v.get('--danger-soft'), v.get('--danger')]
  chk(`tema ${modo}: --text, --danger-soft y --danger son colores hexadecimales que se pueden medir`, esHex(texto) && esHex(fondo) && esHex(rojo), [texto, fondo, rojo])
  if (!esHex(texto) || !esHex(fondo) || !esHex(rojo)) continue
  const cTexto = contraste(texto, fondo)
  chk(`tema ${modo}: el texto (${texto}) sobre el fondo rojo suave (${fondo}) llega a 4.5:1 (AA)`, cTexto >= 4.5, Math.round(cTexto * 100) / 100)
  const cIcono = contraste(rojo, fondo)
  chk(`tema ${modo}: el icono rojo (${rojo}) sobre el fondo rojo suave (${fondo}) llega a 3:1 (no es texto: WCAG 1.4.11)`, cIcono >= 3, Math.round(cIcono * 100) / 100)
}

console.log(`\n${total - fallos}/${total} OK`)
if (fallos > 0) process.exit(1)
