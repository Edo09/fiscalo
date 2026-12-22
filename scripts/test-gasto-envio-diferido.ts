// Envío diferido a la DGII de un gasto o compra propio (spec api-gratex docs/specs/compras-gastos-pagina.md, entrega C):
// cuándo se ofrecen el interruptor «Emitir a la DGII» y el botón verde «Enviar a la DGII», qué dice el botón principal,
// qué cuerpo viaja al API (`emitir: false` solo si se apagó el interruptor), que el esquema no se «coma» ese campo y que
// los textos de error del API lleguen a la pantalla tal cual. Sin navegador ni servidor.
//
// Uso (Node 22.18+ quita los tipos solo, sin compilar):
//   node scripts/test-gasto-envio-diferido.ts
import { deepStrictEqual } from 'node:assert'
import { readFileSync } from 'node:fs'
import { register } from 'node:module'
import { fileURLToPath } from 'node:url'
import {
  admiteEnvioDiferido, avisoGuardadoSinEnviar, avisoSiNoQuedoSinEnviar, avisoTrasEnviar, cuerpoEmitir, envioDiferidoActivo,
  etiquetaRegistrar, puedeEnviarDesdeListado,
} from '../src/features/expenses/envioDiferido.ts'
import { clasificar, errorDeRespuesta } from '../src/api/errores.ts'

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

console.log('admiteEnvioDiferido: solo lo que emite la empresa')
for (const t of ['E41', 'E43', 'E47']) chk(`${t} admite envío diferido`, admiteEnvioDiferido(t) === true)
for (const t of ['E31', 'E33', 'E34', 'B01', '', null, undefined]) {
  chk(`${JSON.stringify(t)} no lo admite (lo emitió el proveedor, o no hay tipo)`, admiteEnvioDiferido(t) === false)
}

console.log('envioDiferidoActivo: sin la bandera del API no se ofrece nada')
chk('gastos_envio_diferido: true → activo', envioDiferidoActivo({ gastos_envio_diferido: true }) === true)
for (const b of [{}, { gastos_envio_diferido: false }, null, undefined]) {
  chk(`${JSON.stringify(b)} → inactivo`, envioDiferidoActivo(b) === false)
}
// Un API que mandara otra cosa que el booleano true no debe encender el interruptor: ofrecerlo contra un API que ignora
// `emitir: false` enviaría a la DGII lo que la persona quiso dejar sin enviar.
for (const v of ['true', 1, 'yes', {}, []]) {
  chk(`un ${JSON.stringify(v)} que no es el booleano true tampoco lo enciende`,
    envioDiferidoActivo({ gastos_envio_diferido: v } as never) === false)
}

console.log('puedeEnviarDesdeListado: solo un «Por emitir» propio, sin número ni seguimiento')
const porEmitir = { tipo_gasto: 'E41', estado_dgii: 'PENDIENTE_EMISION', ncf: null, track_id: null }
for (const t of ['E41', 'E43', 'E47']) {
  chk(`${t} «Por emitir» sin e-NCF ni track_id se puede enviar`, puedeEnviarDesdeListado({ ...porEmitir, tipo_gasto: t }) === true)
}
chk('ncf y track_id ausentes (undefined) cuentan como sin número',
  puedeEnviarDesdeListado({ tipo_gasto: 'E43', estado_dgii: 'PENDIENTE_EMISION' }) === true)
chk('un ncf vacío cuenta como sin número', puedeEnviarDesdeListado({ ...porEmitir, ncf: '' }) === true)
// ERROR es también la marca de un envío en curso o dudoso (pudo llegar a la DGII): jamás se reenvía a ciegas desde un botón.
for (const e of ['ERROR', 'ENVIADO', 'ACEPTADO', 'ACEPTADO_CONDICIONAL', 'EN_PROCESO', 'RECHAZADO', 'NO_ENCONTRADO', 'REGISTRADO']) {
  chk(`estado ${e}: no se ofrece enviar`, puedeEnviarDesdeListado({ ...porEmitir, estado_dgii: e }) === false)
}
for (const e of [null, undefined, '', 'pendiente_emision']) {
  chk(`estado ${JSON.stringify(e)}: no se ofrece enviar (solo PENDIENTE_EMISION exacto)`,
    puedeEnviarDesdeListado({ ...porEmitir, estado_dgii: e }) === false)
}
chk('con e-NCF asignado no, aunque el estado diga «Por emitir»', puedeEnviarDesdeListado({ ...porEmitir, ncf: 'E410000000001' }) === false)
chk('con track_id no, aunque el estado diga «Por emitir»', puedeEnviarDesdeListado({ ...porEmitir, track_id: 'abc-123' }) === false)
for (const t of ['E31', 'E33', 'E34', 'B01', null, undefined, '']) {
  chk(`${JSON.stringify(t)} «Por emitir» no se envía (no lo emite la empresa)`, puedeEnviarDesdeListado({ ...porEmitir, tipo_gasto: t }) === false)
}

console.log('etiquetaRegistrar: el botón principal dice lo que va a pasar')
chk('tipo recibido (no admite): «Registrar», con el interruptor como esté',
  etiquetaRegistrar({ admite: false, emitirADgii: true }) === 'Registrar'
  && etiquetaRegistrar({ admite: false, emitirADgii: false }) === 'Registrar')
chk('admite y encendido: «Registrar y enviar»', etiquetaRegistrar({ admite: true, emitirADgii: true }) === 'Registrar y enviar')
chk('admite y apagado: «Registrar sin enviar»', etiquetaRegistrar({ admite: true, emitirADgii: false }) === 'Registrar sin enviar')

console.log('cuerpoEmitir: el cuerpo solo cambia si se apagó el interruptor')
chk('admite y apagado → { emitir: false }', igual(cuerpoEmitir({ admite: true, emitirADgii: false }), { emitir: false }))
for (const o of [
  { admite: true, emitirADgii: true },
  { admite: false, emitirADgii: true },
  // El interruptor quedó apagado y después se cambió a un E31: ya no aplica y el cuerpo no lo menciona.
  { admite: false, emitirADgii: false },
]) {
  const c = cuerpoEmitir(o)
  chk(`${JSON.stringify(o)} → {} (sin la clave: cuerpo idéntico al de hoy)`, igual(c, {}) && !('emitir' in c))
}
chk('mezclado con el payload sin interruptor apagado, el JSON no lleva «emitir»',
  !JSON.stringify({ tipo_gasto: 'E43', ...cuerpoEmitir({ admite: true, emitirADgii: true }) }).includes('emitir'))

console.log('avisoGuardadoSinEnviar: es un éxito, dicho en llano')
const avisoCompra = avisoGuardadoSinEnviar(true)
const avisoGasto = avisoGuardadoSinEnviar(false)
chk('la compra dice Compra y que quedó pendiente de envío', avisoCompra.includes('Compra') && avisoCompra.includes('pendiente de envío'))
chk('el gasto dice Gasto y que quedó pendiente de envío', avisoGasto.includes('Gasto') && avisoGasto.includes('pendiente de envío'))
chk('no se confunden: la compra no dice Gasto ni el gasto dice Compra', !avisoCompra.includes('Gasto') && !avisoGasto.includes('Compra'))
chk('ninguno suena a fallo', ![avisoCompra, avisoGasto].some((t) => /no se pudo|error|fall[óo]|problema/i.test(t)))
chk('ninguno trae jerga técnica (el clasificador de errores.ts los deja pasar)', [avisoCompra, avisoGasto].every((t) => clasificar(t) === null))

// El API responde 200 también cuando la DGII contestó «rechazado» o no dio un veredicto claro (estado ERROR): el envío se
// hizo y el e-NCF está gastado. El aviso verde de «Enviado» solo es verdad en los estados que no son ni lo uno ni lo otro.
console.log('avisoTrasEnviar: el aviso sigue a lo que contestó la DGII, no a que el API respondiera 200')
for (const e of ['ACEPTADO', 'ACEPTADO_CONDICIONAL', 'EN_PROCESO', 'ENVIADO']) {
  const a = avisoTrasEnviar({ estado_dgii: e, ncf: 'E470000000012' })
  chk(`${e} con e-NCF → éxito: «Enviado a la DGII · E470000000012.»`, a.tipo === 'exito' && a.texto === 'Enviado a la DGII · E470000000012.')
}
chk('un éxito sin e-NCF no deja un « · » colgado', avisoTrasEnviar({ estado_dgii: 'ACEPTADO', ncf: null }).texto === 'Enviado a la DGII.')
const rechazado = avisoTrasEnviar({ estado_dgii: 'RECHAZADO', ncf: 'E470000000012' })
chk('RECHAZADO → error que dice que la DGII rechazó, con el número, y que no dice «Enviado»',
  rechazado.tipo === 'error' && rechazado.texto.includes('rechaz') && rechazado.texto.includes('E470000000012') && !rechazado.texto.includes('Enviado'))
chk('RECHAZADO avisa que ya no se puede enviar de nuevo', /no se puede (enviar|reenviar)/i.test(rechazado.texto))
for (const e of ['ERROR', 'NO_ENCONTRADO', 'ALGO_NUEVO', '', null, undefined]) {
  const a = avisoTrasEnviar({ estado_dgii: e as never, ncf: 'E470000000012' })
  chk(`${JSON.stringify(e)} (sin veredicto claro) → advertencia con el número, «no lo envíes de nuevo» y soporte`,
    a.tipo === 'aviso' && a.texto.includes('E470000000012') && /no lo envíes de nuevo/i.test(a.texto) && a.texto.includes('soporte'))
}
chk('sin e-NCF ningún aviso nombra «null» ni «undefined»',
  [{ estado_dgii: 'ERROR', ncf: null }, { estado_dgii: 'RECHAZADO', ncf: undefined }, { estado_dgii: 'ACEPTADO', ncf: '' }]
    .every((g) => !/null|undefined/.test(avisoTrasEnviar(g).texto)))
chk('solo los estados conformes se anuncian como enviados: ningún otro estado conocido sale en verde',
  ['RECHAZADO', 'ERROR', 'NO_ENCONTRADO', 'PENDIENTE_EMISION', 'REGISTRADO'].every((e) => avisoTrasEnviar({ estado_dgii: e, ncf: 'E470000000012' }).tipo !== 'exito'))

// Un API anterior a esta función (o subido a medias) ignora `emitir: false` y envía el comprobante de todos modos. La pantalla
// no puede decir «registrado sin enviar» de algo que ya está en la DGII y no se deshace.
console.log('avisoSiNoQuedoSinEnviar: «registrar sin enviar» no puede decir «sin enviar» si el API lo envió')
chk('quedó «Por emitir» y sin número ni seguimiento → null (todo en orden)',
  avisoSiNoQuedoSinEnviar({ estado_dgii: 'PENDIENTE_EMISION', ncf: null, track_id: null }) === null)
chk('...con ncf y track_id ausentes o vacíos también',
  avisoSiNoQuedoSinEnviar({ estado_dgii: 'PENDIENTE_EMISION' }) === null
  && avisoSiNoQuedoSinEnviar({ estado_dgii: 'PENDIENTE_EMISION', ncf: '', track_id: '' }) === null)
const sinQuerer = avisoSiNoQuedoSinEnviar({ estado_dgii: 'EN_PROCESO', ncf: 'E470000000012', track_id: 'abc-1' })
chk('un API que lo envió de todos modos → aviso con el número, «sí se envió», que no se deshace y soporte',
  sinQuerer !== null && sinQuerer.includes('E470000000012') && /sí se envió/.test(sinQuerer)
  && /no se puede deshacer/i.test(sinQuerer) && sinQuerer.includes('soporte'))
for (const e of ['ERROR', 'ENVIADO', 'ACEPTADO', 'RECHAZADO', 'REGISTRADO', '', null, undefined]) {
  const a = avisoSiNoQuedoSinEnviar({ estado_dgii: e as never, ncf: null, track_id: null })
  chk(`estado ${JSON.stringify(e)} (no «Por emitir») y sin número → aviso que manda a soporte`, a !== null && a.includes('soporte'))
}
chk('«Por emitir» pero con e-NCF (algo no cuadra) → aviso',
  avisoSiNoQuedoSinEnviar({ estado_dgii: 'PENDIENTE_EMISION', ncf: 'E470000000012', track_id: null }) !== null)
chk('«Por emitir» pero con número de seguimiento → aviso',
  avisoSiNoQuedoSinEnviar({ estado_dgii: 'PENDIENTE_EMISION', ncf: null, track_id: 'abc-1' }) !== null)
chk('sin e-NCF el aviso no nombra «null» ni «undefined»',
  !/null|undefined/.test(avisoSiNoQuedoSinEnviar({ estado_dgii: 'ERROR', ncf: null, track_id: null }) ?? ''))

// ---------------------------------------------------------------------------------------------------------------------
// El esquema de alta no puede perder `emitir`: Zod descarta en silencio las claves que no conoce, y el cuerpo que sale
// hacia el API es la salida del esquema. Sin esta clave, «Registrar sin enviar» enviaría a la DGII igualmente.
// El esquema importa `@/lib/format` (alias de Vite): se le enseña a Node a resolver `@/` con un resolver mínimo.
// ---------------------------------------------------------------------------------------------------------------------
const RESOLVER_ALIAS = `
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
let raiz = ''
export function initialize(datos) { raiz = datos.raiz }
export async function resolve(especificador, contexto, siguiente) {
  if (especificador.startsWith('@/')) {
    const base = join(raiz, especificador.slice(2))
    for (const candidato of [base + '.ts', join(base, 'index.ts')]) {
      if (existsSync(candidato)) return siguiente(pathToFileURL(candidato).href, contexto)
    }
  }
  return siguiente(especificador, contexto)
}
`
register('data:text/javascript,' + encodeURIComponent(RESOLVER_ALIAS), {
  parentURL: import.meta.url,
  data: { raiz: fileURLToPath(new URL('../src/', import.meta.url)) },
})
const { createGastoSchema } = await import('../src/api/schemas/gasto.ts')

console.log('createGastoSchema: el campo emitir llega al cuerpo')
const altaBase = {
  categoria: 'gastos_menores', tipo_gasto: 'E43', tipo_bienes_servicios: '02', rnc_proveedor: '', nombre_proveedor: 'Juan Pérez',
  items: [{ description: 'Peaje', amount: 60, quantity: 2 }],
}
const salida = (extra: Record<string, unknown>): Record<string, unknown> | null => {
  const r = createGastoSchema.safeParse({ ...altaBase, ...extra })
  return r.success ? (r.data as Record<string, unknown>) : null
}
chk('el alta de base es válida (el resto de las pruebas depende de esto)', salida({}) !== null)
chk('emitir: false sale en el cuerpo', salida({ emitir: false })?.emitir === false)
chk('emitir: true sale en el cuerpo', salida({ emitir: true })?.emitir === true)
chk('sin emitir, la salida no trae la clave (cuerpo idéntico al de hoy)', salida({}) !== null && !('emitir' in (salida({}) ?? {})))
for (const v of ['false', 'true', 0, 1, null, 'no']) {
  chk(`emitir ${JSON.stringify(v)} (no es un booleano) se rechaza en vez de colarse como «enviar»`,
    createGastoSchema.safeParse({ ...altaBase, emitir: v }).success === false)
}

// ---------------------------------------------------------------------------------------------------------------------
// Los errores de POST /api/gastos/{id}/emitir traen texto en llano del API; humanizar() solo lo reemplaza si lo juzga
// técnico. Si reemplazara el del 502 dudoso («no lo envíes de nuevo»), la pantalla invitaría a repetir un envío que
// pudo haber llegado a la DGII. Los textos son los del API (src/Utils/Gastos/GastoEnvioReglas.php y GastoEnvioDiferido.php).
// ---------------------------------------------------------------------------------------------------------------------
console.log('errores de /emitir: el texto del API llega tal cual')
const contextoEmitir = { metodo: 'POST', path: '/api/gastos/12/emitir' }
const TEXTOS_EMITIR: Array<[number, string]> = [
  [404, 'No encontramos ese comprobante.'],
  [409, 'Este comprobante lo emitió el proveedor: no se envía a la DGII.'],
  [409, 'El envío anterior de este comprobante no se pudo confirmar. No lo envíes de nuevo: avisa a soporte.'],
  [409, 'Este comprobante ya no está «Por emitir», así que no se envía otra vez.'],
  [409, 'Este comprobante ya tiene un número asignado, así que no se envía otra vez.'],
  [409, 'Este comprobante se guardó en otro ambiente de la DGII que el que está activo ahora; no se puede enviar desde aquí.'],
  [409, 'El envío de comprobantes a la DGII está apagado en este servidor. El comprobante sigue «Por emitir».'],
  [409, 'Este comprobante ya se está enviando o ya se envió. Actualiza la lista para ver cómo quedó.'],
  [422, 'No se pudo enviar el comprobante. Revisa los datos e inténtalo de nuevo.'],
  [500, 'No se pudo enviar el comprobante. Inténtalo de nuevo y, si sigue pasando, avisa a soporte.'],
  [502, 'No pudimos confirmar si la DGII recibió el comprobante. No lo envíes de nuevo: avisa a soporte.'],
  [502, 'El comprobante E410000000012 se envió a la DGII, pero no se pudo guardar en el sistema. No lo envíes de nuevo: avisa a soporte con el número E410000000012.'],
]
for (const [status, texto] of TEXTOS_EMITIR) {
  const e = errorDeRespuesta(texto, status, contextoEmitir)
  chk(`${status}: «${texto.slice(0, 52)}…» sale igual`, e.message === texto && e.status === status)
}

// ---------------------------------------------------------------------------------------------------------------------
// Lo que Node no puede ejecutar (llama a la red o necesita React): se comprueba en el texto de los archivos, para que un
// error de tecleo en una ruta o una clave no llegue a producción sin que nada lo note.
// ---------------------------------------------------------------------------------------------------------------------
console.log('cableado (texto de los archivos)')
// Un archivo que falta se lee como texto vacío: las comprobaciones de abajo dicen FALLA en vez de caerse el script.
const leer = (ruta: string): string => {
  try { return readFileSync(fileURLToPath(new URL(ruta, import.meta.url)), 'utf8').replace(/\r\n/g, '\n') } catch { return '' }
}
const gastosTs = leer('../src/api/gastos.ts')
chk('emitirGasto: POST /api/gastos/{id}/emitir con cuerpo vacío, devuelve el gasto',
  /export function emitirGasto\(id: number\): Promise<GastoRow> \{\n\s*return postJson<GastoRow>\(`\/api\/gastos\/\$\{id\}\/emitir`, \{\}\)\n\}/.test(gastosTs))
chk('api/index.ts re-exporta emitirGasto desde ./gastos', /\n\s+emitirGasto,\n[\s\S]*?\} from '\.\/gastos'/.test(leer('../src/api/index.ts')))
chk('BrandingData declara gastos_envio_diferido?: boolean',
  /export interface BrandingData \{[\s\S]*?\n\s+gastos_envio_diferido\?: boolean\n[\s\S]*?\n\}/.test(leer('../src/api/types.ts')))
const hook = leer('../src/features/expenses/useEnvioDiferido.ts')
chk('useEnvioDiferido: misma consulta [\'branding\'] que usePosActivo, sin volver a pedirla al cambiar de pestaña',
  hook.includes("useApiQuery(['branding'], getBranding") && hook.includes('staleTime: Infinity') && hook.includes('refetchOnWindowFocus: false'))
chk('useEnvioDiferido: la respuesta pasa por envioDiferidoActivo (false mientras branding no responde)',
  /return envioDiferidoActivo\(data\)/.test(hook))

// ---------------------------------------------------------------------------------------------------------------------
// GastoFormView es un componente de React: aquí no se ejecuta. Se comprueba en su texto que el interruptor está cableado a
// lo que prueban las reglas de arriba, porque cada pieza suelta falla en silencio: sin el cuerpo mezclado, «Registrar sin
// enviar» enviaría a la DGII igualmente; sin la condición, un API anterior mostraría un interruptor que no obedece.
// ---------------------------------------------------------------------------------------------------------------------
console.log('GastoFormView: el interruptor cableado (texto del archivo)')
const form = leer('../src/features/expenses/GastoFormView.tsx')
const importaDe = (nombre: string, modulo: string): boolean =>
  new RegExp(`import \\{[^}]*\\b${nombre}\\b[^}]*\\} from '${modulo.replace(/[.]/g, '\\.')}'`).test(form)
for (const n of ['admiteEnvioDiferido', 'avisoGuardadoSinEnviar', 'cuerpoEmitir', 'etiquetaRegistrar']) {
  chk(`importa ${n} de ./envioDiferido`, importaDe(n, './envioDiferido'))
}
chk('importa useEnvioDiferido y Switch', importaDe('useEnvioDiferido', './useEnvioDiferido') && importaDe('Switch', '@/components/ui'))
chk('el interruptor arranca encendido y no se recuerda de una vez a otra',
  /const \[emitirADgii, setEmitirADgii\] = useState\(true\)/.test(form) && !/localStorage|sessionStorage/.test(form))
chk('admite = el API lo ofrece (bandera) y el tipo es de los que emite la empresa',
  /const envioDiferido = useEnvioDiferido\(\)/.test(form) && /const admite = envioDiferido && admiteEnvioDiferido\(tipo\)/.test(form))
chk('sinEnviar = admite y el interruptor apagado', /const sinEnviar = admite && !emitirADgii/.test(form))
chk('el Switch solo se dibuja con admite y lleva su nombre accesible',
  /\{admite && \([\s\S]*?<Switch on=\{emitirADgii\} onChange=\{setEmitirADgii\} label="Emitir a la DGII" \/>/.test(form))
chk('el cuerpo del alta mezcla cuerpoEmitir({ admite, emitirADgii })',
  /const payload: CreateGastoInput = \{[\s\S]*?\.\.\.cuerpoEmitir\(\{ admite, emitirADgii \}\),?\s*\}/.test(form))
chk('los dos botones usan etiquetaRegistrar y ninguno conserva el texto fijo',
  (form.match(/etiquetaRegistrar\(\{ admite, emitirADgii \}\)/g) ?? []).length === 2 && !/'Guardando…' : 'Registrar'/.test(form))
chk('las dos cajas «NCF a asignar» dicen «Se asigna al enviarlo» cuando se registra sin enviar',
  (form.match(/Se asigna al enviarlo/g) ?? []).length === 2 && (form.match(/sinEnviar \? \(/g) ?? []).length >= 2)
chk('sin números autorizados: bloquea si se envía ahora y solo avisa si se registra sin enviar',
  /const sinNumeros = faltaRango != null && !sinEnviar/.test(form) && /const numerosAlEnviar = faltaRango != null && sinEnviar/.test(form))
chk('el aviso de números se muestra en los dos casos',
  /\{\(sinNumeros \?\? numerosAlEnviar\) && \(/.test(form))
chk('tras registrar sin enviar: su aviso de éxito solo si el API lo dejó «Por emitir», y no el de «no se envió»',
  /if \(sinEnviar\) \{[\s\S]*?const alerta = avisoSiNoQuedoSinEnviar\(g\)\s*if \(alerta\) \{[\s\S]*?\} else \{\s*toast\.success\(avisoGuardadoSinEnviar\(esCompra\)\)\s*\}\s*\} else \{[\s\S]*?avisoNoEnviado\(g, 'guardado'\)/.test(form))
chk('si el API no lo dejó «Por emitir»: error largo en pantalla y la bandera vuelve a leerse (invalida [\'branding\'])',
  /if \(alerta\) \{[\s\S]*?toast\.error\(alerta, \{ duration: AVISO_LARGO_MS \}\)[\s\S]*?invalidateQueries\(\{ queryKey: \['branding'\] \}\)[\s\S]*?\} else \{/.test(form))
chk('importa avisoSiNoQuedoSinEnviar y AVISO_LARGO_MS de ./envioDiferido',
  importaDe('avisoSiNoQuedoSinEnviar', './envioDiferido') && importaDe('AVISO_LARGO_MS', './envioDiferido'))
chk('la insignia de abajo ya no dice que se emite cuando se registra sin enviar',
  /sinEnviar\s*\? 'Auto-emisión · se guarda sin enviar a la DGII'/.test(form))

// ---------------------------------------------------------------------------------------------------------------------
// El botón verde «Enviar a la DGII» (EnviarGastoBtn) y su colocación. Tampoco se ejecutan aquí: se comprueba en el texto lo
// que no puede fallar en silencio. Un envío gasta un e-NCF y no se deshace, así que importan sobre todo tres cosas: que no
// salga sin la bandera ni fuera de «Por emitir», que un doble clic no envíe dos veces y que lo dudoso no se pueda reenviar.
// ---------------------------------------------------------------------------------------------------------------------
console.log('botón verde «Enviar a la DGII» (texto de los archivos)')
chk("Btn acepta variant 'success'", /variant\?: [^\n]*'success'/.test(leer('../src/components/ui/Btn.tsx')))
for (const [nombre, css] of [['styles.css', leer('../src/styles/styles.css')], ['brand.css', leer('../src/styles/brand.css')]] as const) {
  chk(`${nombre}: .btn-success con fondo verde (--success) y texto blanco`,
    /\.btn-success \{[^}]*background:[^}]*var\(--success\)[^}]*color: #fff/.test(css))
  chk(`${nombre}: en tema oscuro el texto es oscuro (blanco sobre el verde claro no se lee)`,
    /\[data-theme="dark"\] \.btn-success \{[^}]*color: (#0a1129|var\(--on-accent\))/.test(css))
}
const env = leer('../src/features/expenses/EnviarGastoBtn.tsx')
chk('EnviarGastoBtn exporta el componente', /export function EnviarGastoBtn\(/.test(env))
chk('no se dibuja sin la bandera del API ni fuera de «Por emitir»',
  /const activo = useEnvioDiferido\(\)/.test(env) && /const visible = activo && puedeEnviarDesdeListado\(gasto\)/.test(env)
  && /if \(!visible\) return null/.test(env))
chk('el clic no se cuela a la fila de la tabla (stopPropagation en el contenedor)', /onClick=\{\(e\) => e\.stopPropagation\(\)\}/.test(env))
chk('el botón es verde y dice «Enviar a la DGII»', /<Btn variant="success"[\s\S]*?>\s*Enviar a la DGII\s*<\/Btn>/.test(env))
chk('pide confirmación (Modal bloqueado mientras envía) y avisa que no se deshace',
  /<Modal[\s\S]*?bloqueado=\{enviando\}/.test(env) && env.includes('No se puede deshacer') && env.includes('e-NCF'))
// El <Btn …> que dice «Cancelar» (el más cercano hacia atrás: un `=>` dentro de un atributo no corta la búsqueda).
const btnCancelar = env.match(/<Btn\b(?:(?!<Btn\b)[\s\S])*?>\s*Cancelar\s*<\/Btn>/)?.[0] ?? ''
chk('al abrir queda enfocado «Cancelar», no el envío (un Enter perdido no gasta un e-NCF)', /\bautoFocus\b/.test(btnCancelar))
chk('el envío corre dentro de useAccionUnica y llama a emitirGasto(gasto.id)',
  /const confirmar = useAccionUnica\(async \(\) => \{[\s\S]*?await emitirGasto\(gasto\.id\)/.test(env))
chk('«Enviar» y «Cancelar» se bloquean mientras envía', (env.match(/disabled=\{enviando\}/g) ?? []).length >= 2)
chk('el aviso sigue a lo que contestó la DGII (avisoTrasEnviar): ya no da por «Enviado» un rechazo ni un error',
  /const aviso = avisoTrasEnviar\(r\)/.test(env) && !/toast\.success\(`Enviado/.test(env))
chk('éxito en verde; un rechazo como error y lo dudoso como advertencia, estos dos con el aviso largo',
  /if \(aviso\.tipo === 'exito'\) toast\.success\(aviso\.texto\)/.test(env)
  && /else if \(aviso\.tipo === 'error'\) toast\.error\(aviso\.texto, \{ duration: AVISO_LARGO_MS \}\)/.test(env)
  && /else toast\.warning\(aviso\.texto, \{ duration: AVISO_LARGO_MS \}\)/.test(env))
chk('el error del API se muestra tal cual y dura más en pantalla',
  /toast\.error\(e instanceof ApiError \? e\.message : '[^']*', \{ duration: AVISO_LARGO_MS \}\)/.test(env))
chk('importa avisoTrasEnviar y AVISO_LARGO_MS de ./envioDiferido', /import \{[^}]*\bavisoTrasEnviar\b[^}]*\bAVISO_LARGO_MS\b[^}]*\} from '\.\/envioDiferido'|import \{[^}]*\bAVISO_LARGO_MS\b[^}]*\bavisoTrasEnviar\b[^}]*\} from '\.\/envioDiferido'/.test(env))
chk('con éxito o sin él se pone al día todo lo de gastos (finally + invalidar [\'gastos\'])',
  /finally \{[\s\S]*?invalidateQueries\(\{ queryKey: \['gastos'\] \}\)/.test(env))
chk('el cuadro va fuera de la fila (portal a body) y por encima de un panel abierto (zIndex 200)',
  /createPortal\(/.test(env) && /document\.body/.test(env) && /zIndex: 200/.test(env))
chk('avisa al panel de abajo mientras confirma (onConfirmando) y devuelve el gasto enviado (onEnviado)',
  /onConfirmando\?\.\(confirmando\)/.test(env) && /onEnviado\?\.\(r\)/.test(env))

const lis = leer('../src/features/expenses/GastosListado.tsx')
chk('el listado pone el botón (pequeño) en la celda Estado, detrás del estado',
  /<EnviarGastoBtn gasto=\{g\} size="sm" \/>/.test(lis) && lis.indexOf('<EnviarGastoBtn') > lis.indexOf('gastoEstadoLabel(g.estado_dgii)'))
chk('las filas sin botón quedan con el mismo DOM de antes (el contenedor solo si se puede enviar)',
  /envioDiferido && puedeEnviarDesdeListado\(g\) \? \(/.test(lis))
chk('el listado lee la bandera una sola vez, fuera de las filas', (lis.match(/useEnvioDiferido\(\)/g) ?? []).length === 1)

const dr = leer('../src/features/expenses/GastoDetailDrawer.tsx')
chk('el detalle pone el botón en el pie, con el gasto más reciente (g)', /footer=\{[\s\S]*?<EnviarGastoBtn gasto=\{g\}[\s\S]*?\/>/.test(dr))
chk('con el cuadro de confirmación (o el de la condición) abierto, Escape no cierra el panel de abajo',
  /cerrarConEscape=\{!confirmando && !cambiando\}/.test(dr) && /onConfirmando=\{setConfirmando\}/.test(dr))
chk('tras enviar desde el detalle, el estado que muestra pasa al que devolvió el API',
  /onEnviado=\{\(r\) => setEstado\(r\.estado_dgii \?\? null\)\}/.test(dr))

const docGastos = leer('../docs/gastos-module.md')
chk('docs/gastos-module.md explica el interruptor, el botón verde, la confirmación y la bandera',
  ['Emitir a la DGII', 'Enviar a la DGII', 'gastos_envio_diferido', 'confirmación'].every((s) => docGastos.includes(s)))
chk('docs/gastos-module.md explica que el aviso sigue al estado (rechazó / sin veredicto) y la comprobación de «sin enviar»',
  ['rechazó', 'sin veredicto', 'sí se envió'].every((s) => docGastos.includes(s)))

console.log(`\n${total - fallos}/${total} OK`)
if (fallos > 0) process.exit(1)
