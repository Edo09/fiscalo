// Esquemas Zod de Cobros (api-gratex docs/modules/cobros.md): la forma de las respuestas de
// /api/cobros y las reglas de los formularios. Los tipos se INFIEREN de aquí (fuente única).
//
// Todo lo que no es de React vive en este archivo y se prueba sin navegador
// (scripts/test-cobros.ts): el dinero se maneja en CENTAVOS enteros —nunca float— y las
// reglas de cada formulario espejan las del servidor, para decirle al usuario lo que está mal
// antes de enviar (el servidor valida igual y manda).
import { z } from 'zod'

// ---------------------------------------------------------------------------
// Vocabulario
// ---------------------------------------------------------------------------

/** Estados de un cobro. Se DERIVAN en el servidor (saldo, vencimiento y hoy): no se guardan. */
export const ESTADOS_COBRO = ['Pendiente', 'Parcial', 'Vencido', 'Pagado', 'Cancelado'] as const
export type EstadoCobro = (typeof ESTADOS_COBRO)[number]

/** Medios de pago del módulo. */
export const METODOS_PAGO = ['efectivo', 'transferencia'] as const
export type MetodoPago = (typeof METODOS_PAGO)[number]
export const ETIQUETA_METODO: Record<MetodoPago, string> = { efectivo: 'Efectivo', transferencia: 'Transferencia' }

/** Cómo se hizo un recordatorio. Es solo un registro: la app no envía nada. */
export const CANALES_RECORDATORIO = ['llamada', 'mensaje', 'correo', 'visita', 'otro'] as const
export type CanalRecordatorio = (typeof CANALES_RECORDATORIO)[number]
export const ETIQUETA_CANAL: Record<CanalRecordatorio, string> = {
  llamada: 'Llamada', mensaje: 'Mensaje', correo: 'Correo', visita: 'Visita', otro: 'Otro',
}

/** Por qué el pago (o el cambio) que completó un cobro generó, o no, el del mes siguiente. */
export const MOTIVOS_SIGUIENTE = ['generado', 'sin_config', 'inactivo', 'ya_existia', 'monto_excedido'] as const
export type MotivoSiguiente = (typeof MOTIVOS_SIGUIENTE)[number]

/**
 * En qué punto de su pago está una empresa. Se DERIVA en el servidor del cobro abierto más antiguo de su unidad (no se guarda);
 * `bloqueada` solo llega con el bloqueo de emisión encendido.
 */
export const NIVELES_PAGO = ['al_dia', 'por_vencer', 'vencido', 'bloqueada'] as const
export type NivelPago = (typeof NIVELES_PAGO)[number]

/** Lo que cabe en DECIMAL(12,2): 9,999,999,999.99 en centavos. */
export const MAX_CENTAVOS = 999_999_999_999
export const MAX_DESCRIPCION = 150
export const MAX_TEXTO = 255

// ---------------------------------------------------------------------------
// Respuestas de la API
// ---------------------------------------------------------------------------

export const clienteCobroSchema = z.object({
  id: z.number(),
  nombre: z.string(),
  contacto: z.string(),
  empresa: z.string(),
  rnc: z.string(),
  email: z.string(),
  telefono: z.string(),
})
export type ClienteCobro = z.infer<typeof clienteCobroSchema>

export const pagoCobroSchema = z.object({
  id: z.number(),
  cobro_id: z.number(),
  monto: z.number(),
  fecha_pago: z.string(),
  metodo: z.enum(METODOS_PAGO),
  observaciones: z.string().nullable(),
  anulado: z.boolean(),
  anulado_at: z.string().nullable(),
  motivo_anulacion: z.string().nullable(),
  created_at: z.string(),
})
export type PagoCobro = z.infer<typeof pagoCobroSchema>

export const recordatorioCobroSchema = z.object({
  id: z.number(),
  cobro_id: z.number(),
  periodo: z.string(),
  fecha_hora: z.string(),
  canal: z.string(),
  nota: z.string().nullable(),
  usuario: z.string().nullable(),
  created_at: z.string(),
})
export type RecordatorioCobro = z.infer<typeof recordatorioCobroSchema>

/** Un cobro tal como lo lista la API, con su estado ya derivado. */
export const cobroSchema = z.object({
  id: z.number(),
  client_id: z.number(),
  cliente: clienteCobroSchema,
  /** Mes del cobro, AAAA-MM. */
  periodo: z.string(),
  descripcion: z.string().nullable(),
  monto: z.number(),
  monto_pagado: z.number(),
  /** Lo que falta por cobrar (0 si está pagado o cancelado). */
  saldo: z.number(),
  fecha_vencimiento: z.string(),
  estado: z.enum(ESTADOS_COBRO),
  /** Días de atraso: solo en un cobro Vencido (0 en los demás). */
  dias_atraso: z.number(),
  /** Días que faltan para vencer: en uno abierto que aún no vence (0 = vence hoy). */
  dias_para_vencer: z.number().nullable(),
  /** Tiene pagos vigentes (un Vencido con abonos sigue Vencido). */
  con_abonos: z.boolean(),
  cancelado_at: z.string().nullable(),
  motivo_cancelacion: z.string().nullable(),
  generado_de_cobro_id: z.number().nullable(),
  ultimo_pago: z.string().nullable(),
  ultimo_recordatorio: z.string().nullable(),
  recordatorios: z.number(),
  created_at: z.string(),
  updated_at: z.string().nullable(),
})
export type Cobro = z.infer<typeof cobroSchema>

export const cobroConPagosSchema = cobroSchema.extend({ pagos: z.array(pagoCobroSchema) })
export type CobroConPagos = z.infer<typeof cobroConPagosSchema>

/** Un cobro con todo su historial (GET /api/cobros/{id}). */
export const cobroDetalleSchema = cobroConPagosSchema.extend({
  recordatorios_lista: z.array(recordatorioCobroSchema),
  /** Cobros que se generaron al quedar pagado este. */
  genero: z.array(z.object({ id: z.number(), periodo: z.string() })),
})
export type CobroDetalle = z.infer<typeof cobroDetalleSchema>

export const configCobroSchema = z.object({
  client_id: z.number(),
  monto_mensual: z.number(),
  dia_vencimiento: z.number(),
  descripcion: z.string().nullable(),
  activo: z.boolean(),
  updated_at: z.string().nullable(),
})
export type ConfigCobro = z.infer<typeof configCobroSchema>

/**
 * Un grupo de empresas de un mismo cliente (tenants.grupo_id): se cobra UNA vez, en su cabeza; sus hermanas viajan aquí. No todas las
 * empresas del grupo pagan la mensualidad (algunas solo certificaron): cada una dice `paga`, y la fila del directorio se nombra por
 * la que paga (la cabeza, si paga; si no, la de menor id), mientras el cobro sigue en la cabeza.
 */
export const grupoTenantSchema = z.object({
  /** La empresa que cobra por el grupo: la fila del directorio que trae este grupo (el cobro vive en su id). */
  cabeza_id: z.number(),
  /** El nombre y el RNC propios de la cabeza (el de la fila es el de la empresa que se muestra, que puede ser otra). */
  cabeza_nombre: z.string(),
  cabeza_rnc: z.string(),
  /** La cabeza paga la mensualidad (false = solo certificó). */
  cabeza_paga: z.boolean(),
  cabeza_motivo_sin_pago: z.string().nullable(),
  /** Las demás empresas del grupo, por id (vacío en un grupo de una sola empresa). */
  miembros: z.array(z.object({
    id: z.number(),
    nombre: z.string(),
    rnc: z.string(),
    tipo: z.string(),
    ambiente: z.string(),
    /** Paga la mensualidad (false = solo certificó). */
    paga: z.boolean(),
    motivo_sin_pago: z.string().nullable(),
  })),
})
export type GrupoTenant = z.infer<typeof grupoTenantSchema>

/**
 * Una UNIDAD de cobro del DIRECTORIO de la plataforma (GET /api/cobros-tenants/clientes): un tenant, o un grupo de empresas
 * (la fila es la de su cabeza). Lo de un cliente (el nombre del tenant hace de nombre, contacto y empresa; el correo es el de su
 * primer admin), qué es, su cobro mensual y lo que debe. Lo usan el buscador de los formularios y la pestaña Clientes de Cobros de tenants.
 */
export const tenantBuscadoSchema = clienteCobroSchema.extend({
  /** 'app' (con base propia) o 'integracion' (sin ella). */
  tipo: z.string(),
  /** Ambiente DGII: ecf (producción), certecf (certificación), testecf. */
  ambiente: z.string(),
  activo: z.boolean(),
  /** Ya tiene su cobro mensual configurado (resume `config`). */
  con_config: z.boolean(),
  /** Su cobro mensual; null si no tiene. */
  config: configCobroSchema.nullable(),
  /** La plataforma la marcó como "no es un cliente" (es de prueba, es interna): solo la marca; ver `facturable` para saber si se cobra. */
  excluido: z.boolean(),
  /** Por qué no es un cliente (solo si está excluida). */
  motivo_exclusion: z.string().nullable(),
  /** Se le cobra: no sale de la lista a menos que se pida (`?excluidos=1`) si es false. */
  facturable: z.boolean(),
  /** Por qué no se cobra: la marca "no es un cliente" (`excluido`) o que solo certificó (`solo_certificacion`); null si se cobra. */
  motivo_oculto: z.enum(['excluido', 'solo_certificacion']).nullable(),
  /** El grupo al que pertenece (esta fila es su cabeza); null si no tiene. */
  grupo: grupoTenantSchema.nullable(),
  /**
   * Cuántas empresas de la unidad pagan la mensualidad (1 si es una sola): el monto mensual es POR EMPRESA que paga, así que el total
   * de la unidad es `config.monto_mensual` por este número.
   */
  empresas_que_pagan: z.number(),
  /** Todo lo abierto que debe (un cobro pagado o cancelado no suma). */
  saldo_pendiente: z.number(),
  /** Lo que ya pasó su vencimiento. */
  saldo_vencido: z.number(),
  cobros_abiertos: z.number(),
  cobros_vencidos: z.number(),
  /** Días de atraso del cobro vencido más viejo (0 si nada está vencido). */
  dias_atraso: z.number(),
  /** El primer vencimiento que aún no pasó (hoy cuenta como "aún no"); null si no hay. */
  proximo_vencimiento: z.string().nullable(),
})
export type TenantBuscado = z.infer<typeof tenantBuscadoSchema>
export const tenantsBuscadosSchema = z.array(tenantBuscadoSchema)

/** Lo que responde PUT /api/cobros-tenants/clientes/{id}/excluido: marcar a un tenant como "no es un cliente", o devolverlo. */
export const exclusionResultadoSchema = z.object({
  client_id: z.number(),
  excluido: z.boolean(),
  motivo: z.string().nullable(),
  /** Ya estaba así: no se cambió nada. */
  repetido: z.boolean(),
  /** Lo que había antes (para la bitácora). */
  anterior: z.object({ excluido: z.boolean(), motivo: z.string().nullable() }),
})
export type ExclusionResultado = z.infer<typeof exclusionResultadoSchema>

/** Lo que responde PUT /api/cobros-tenants/clientes/{id}/paga: marcar que una empresa de un grupo paga la mensualidad, o que no. */
export const pagaResultadoSchema = z.object({
  client_id: z.number(),
  paga: z.boolean(),
  motivo: z.string().nullable(),
  /** Ya estaba así: no se cambió nada. */
  repetido: z.boolean(),
  /** Lo que había antes (para la bitácora). */
  anterior: z.object({ paga: z.boolean(), motivo: z.string().nullable() }),
})
export type PagaResultado = z.infer<typeof pagaResultadoSchema>

/**
 * La excepción de una empresa a lo general: `avisar` y `bloquear` en null son lo general; `dias_gracia` en null usa los de lo general; `prorroga_hasta` es el
 * último día (inclusive) en que no se la bloquea; `motivo` es solo una nota para soporte. Trae SIEMPRE las cinco claves (la API las exige todas al guardar).
 */
export const excepcionPoliticaSchema = z.object({
  avisar: z.boolean().nullable(),
  bloquear: z.boolean().nullable(),
  dias_gracia: z.number().nullable(),
  prorroga_hasta: z.string().nullable(),
  motivo: z.string().nullable(),
})
export type ExcepcionPolitica = z.infer<typeof excepcionPoliticaSchema>

/** Lo general del aviso de vencimiento y del bloqueo de la emisión (GET y PUT /api/cobros-tenants/politica). */
export const politicaGeneralSchema = z.object({
  aviso_activo: z.boolean(),
  /** Cuántos días antes del vencimiento empieza a salir el banner (1 a 30). */
  aviso_dias_antes: z.number(),
  /** El texto propio del banner; null es el que trae el sistema. */
  aviso_texto: z.string().nullable(),
  /** El texto que se usa de verdad (el propio o el del sistema), con sus marcadores ({cuando}, {vence}…) todavía sin sustituir. */
  texto_aviso_efectivo: z.string(),
  /** ¿Se bloquea la emisión de las empresas que no pagan? Sale apagado. */
  bloqueo_activo: z.boolean(),
  /** Días de gracia después del vencimiento (0 a 60): el bloqueo empieza el día siguiente al último. */
  bloqueo_dias_gracia: z.number(),
  /** El texto propio del bloqueo; null es el que trae el sistema. */
  bloqueo_texto: z.string().nullable(),
  /** El texto del bloqueo que se usa de verdad, con sus marcadores todavía sin sustituir. */
  texto_bloqueo_efectivo: z.string(),
})
export type PoliticaGeneral = z.infer<typeof politicaGeneralSchema>

/** Una empresa en la pestaña Avisos y bloqueo: su estado de pago de HOY, lo que se le aplica y su excepción, si la tiene. */
export const empresaPoliticaSchema = z.object({
  id: z.number(),
  nombre: z.string(),
  /** El de la empresa, normalizado como lo hace la emisión: 'ecf', 'testecf' o 'certecf'. */
  ambiente: z.string(),
  activo: z.boolean(),
  /** El vencimiento del cobro abierto más antiguo de su unidad; null si no tiene. */
  vence: z.string().nullable(),
  nivel: z.enum(NIVELES_PAGO),
  /** Días que faltan (0 es que vence hoy); null si no hay un vencimiento por venir. */
  dias_para_vencer: z.number().nullable(),
  /** Días de atraso (0 si no está vencido). */
  dias_atraso: z.number(),
  /** El primer día sin emisión SI el bloqueo estuviera encendido (vencimiento + gracia + 1, o el día después de la prórroga); null sin cobro abierto. Sale también en pruebas. */
  bloquearia_desde: z.string().nullable(),
  /** Desde cuándo está bloqueada de verdad: solo con el bloqueo habilitado para ella y en producción (ecf); null si no. */
  bloqueo_desde: z.string().nullable(),
  /** ¿Hoy no puede emitir comprobantes nuevos? */
  bloqueada: z.boolean(),
  /** Lo que se le aplica: lo general con su excepción encima. */
  efectivo: z.object({
    aplica_aviso: z.boolean(),
    dias_antes: z.number(),
    bloquea: z.boolean(),
    gracia: z.number(),
    prorroga_hasta: z.string().nullable(),
  }),
  excepcion: excepcionPoliticaSchema.nullable(),
})
export type EmpresaPolitica = z.infer<typeof empresaPoliticaSchema>

/** GET /api/cobros-tenants/politica: lo general y el estado de cada empresa (solo cuentas de soporte). */
export const politicaCobrosSchema = z.object({
  /** La fecha de RD del servidor, AAAA-MM-DD. */
  hoy: z.string(),
  general: politicaGeneralSchema,
  empresas: z.array(empresaPoliticaSchema),
})
export type PoliticaCobros = z.infer<typeof politicaCobrosSchema>

/** PUT /api/cobros-tenants/clientes/{id}/politica: la excepción que quedó (null si se quitó). */
export const excepcionResultadoSchema = z.object({
  client_id: z.number(),
  excepcion: excepcionPoliticaSchema.nullable(),
})
export type ExcepcionResultado = z.infer<typeof excepcionResultadoSchema>

/**
 * GET /api/aviso-pago: lo que ve la empresa en su banner. Sin nada que mostrar trae solo `mostrar: false`, `nivel` y `hoy`; con
 * `mostrar: true` trae además el vencimiento, los días y el mensaje ya redactado, que se pinta como TEXTO (nunca como HTML). Nunca
 * lleva montos. Sin `.strict()`: la Entrega 2 suma campos, y un campo de más no rompe nada (los que no son de aquí se descartan).
 * Un aviso que se muestra sin mensaje no vale: un banner nunca sale en blanco.
 */
export const avisoPagoSchema = z.object({
  mostrar: z.boolean(),
  nivel: z.enum(NIVELES_PAGO),
  /** La fecha de RD del servidor, AAAA-MM-DD. */
  hoy: z.string(),
  vence: z.string().nullable().optional(),
  /** Días que faltan (0 es que vence hoy); null si ya venció. */
  dias_para_vencer: z.number().nullable().optional(),
  dias_atraso: z.number().optional(),
  /** Desde cuándo se suspende la emisión si sigue sin pagar; null si el bloqueo no aplica. */
  bloqueo_desde: z.string().nullable().optional(),
  bloqueada: z.boolean().optional(),
  mensaje: z.string().optional(),
}).refine((a) => !a.mostrar || (typeof a.mensaje === 'string' && a.mensaje.trim() !== ''), {
  message: 'Un aviso que se muestra trae su mensaje',
  path: ['mensaje'],
})
export type AvisoPago = z.infer<typeof avisoPagoSchema>

export const resumenCobrosSchema = z.object({
  /** La fecha de RD del servidor, AAAA-MM-DD. */
  hoy: z.string(),
  /** La fecha y hora de RD del servidor, 'AAAA-MM-DD HH:MM:SS' (el navegador puede estar en otra zona horaria). */
  ahora: z.string(),
  mes: z.string(),
  dias: z.number(),
  totales: z.object({
    pendiente: z.number(),
    vencido: z.number(),
    por_vencer: z.number(),
    cobrado_mes: z.number(),
    por_cobrar_mes: z.number(),
    facturado_mes: z.number(),
    cobros_abiertos: z.number(),
    cobros_vencidos: z.number(),
    clientes_con_saldo: z.number(),
    clientes_con_atraso: z.number(),
  }),
  antiguedad: z.array(z.object({ tramo: z.string(), etiqueta: z.string(), cobros: z.number(), monto: z.number() })),
  proximos: z.array(cobroSchema),
  atrasados: z.array(z.object({
    client_id: z.number(),
    cliente: clienteCobroSchema,
    cobros_vencidos: z.number(),
    saldo_vencido: z.number(),
    mas_antiguo: z.string(),
    dias_atraso: z.number(),
  })),
})
export type ResumenCobros = z.infer<typeof resumenCobrosSchema>

export const panelClienteSchema = z.object({
  cliente: clienteCobroSchema,
  config: configCobroSchema.nullable(),
  /**
   * Cuántas empresas de la unidad pagan (1 en una empresa y en el ámbito de una empresa): el monto de `config` es por cada una. Este
   * esquema lo comparten Cobros de tenants Y el de las empresas: si la web llega antes que la API (la web se publica sola y la API se
   * sube a mano), el campo falta y vale 1, para no romper el panel de ninguna empresa.
   */
  empresas_que_pagan: z.number().default(1),
  resumen: z.object({
    saldo_pendiente: z.number(),
    saldo_vencido: z.number(),
    cobros_abiertos: z.number(),
    cobros_vencidos: z.number(),
    total_cobrado: z.number(),
    total_facturado: z.number(),
    proximo_vencimiento: z.object({
      cobro_id: z.number(), periodo: z.string(), fecha_vencimiento: z.string(), saldo: z.number(),
    }).nullable(),
    vencido_desde: z.string().nullable(),
  }),
  /** Lo que se le sugiere al crear su próximo cobro a mano (con su configuración, monto y vencimiento). */
  sugerido: z.object({
    periodo: z.string(),
    monto: z.number().nullable(),
    fecha_vencimiento: z.string().nullable(),
    descripcion: z.string().nullable(),
  }),
  cobros: z.array(cobroConPagosSchema),
  recordatorios: z.array(recordatorioCobroSchema),
})
export type PanelCliente = z.infer<typeof panelClienteSchema>

/**
 * Un cliente al que hay que recordarle (o ya se le recordó): lo que debe vencido y lo que vence pronto, su último
 * recordatorio en CUALQUIERA de sus cobros y si ya toca otro. `cobro_id` es su cobro más urgente: ahí se anota.
 */
export const clienteRecordatorioSchema = z.object({
  client_id: z.number(),
  cliente: clienteCobroSchema,
  motivo: z.enum(['vencido', 'por_vencer']),
  cobros_vencidos: z.number(),
  cobros_por_vencer: z.number(),
  saldo_vencido: z.number(),
  saldo_por_vencer: z.number(),
  /** Vencimiento del cobro vencido más antiguo; null si no tiene ninguno vencido. */
  mas_antiguo: z.string().nullable(),
  /** Vencimiento del próximo cobro por vencer; null si no tiene ninguno. */
  proximo_vencimiento: z.string().nullable(),
  dias_atraso: z.number(),
  /** Recordatorios del cliente en todos sus cobros. */
  recordatorios: z.number(),
  ultimo: recordatorioCobroSchema.nullable(),
  requiere_recordatorio: z.boolean(),
  cobro_id: z.number(),
  periodo: z.string(),
})
export type ClienteRecordatorio = z.infer<typeof clienteRecordatorioSchema>

export const recordatoriosCobrosSchema = z.object({
  hoy: z.string(),
  ahora: z.string(),
  dias: z.number(),
  cada: z.number(),
  /** true = había más cobros de los que mira la lista (los más atrasados primero): los totales son de lo que se muestra. */
  truncado: z.boolean(),
  resumen: z.object({
    por_recordar: z.number(), recordados: z.number(), vencidos: z.number(), por_vencer: z.number(),
    clientes: z.number(), clientes_por_recordar: z.number(), clientes_recordados: z.number(),
  }),
  clientes: z.array(clienteRecordatorioSchema),
  items: z.array(cobroSchema.extend({
    requiere_recordatorio: z.boolean(),
    motivo: z.enum(['vencido', 'por_vencer']),
    /** El último recordatorio del CLIENTE (en cualquiera de sus cobros); el de este cobro es `ultimo_recordatorio`. */
    ultimo: recordatorioCobroSchema.nullable(),
  })),
})
export type RecordatoriosCobros = z.infer<typeof recordatoriosCobrosSchema>
export type ItemRecordatorio = RecordatoriosCobros['items'][number]

/** Respuesta de registrar un pago. `siguiente_nuevo` = el cobro del mes siguiente se generó en ESTA petición. */
export const pagoResultadoSchema = z.object({
  pago: pagoCobroSchema,
  cobro: cobroDetalleSchema,
  siguiente: cobroSchema.nullable(),
  siguiente_nuevo: z.boolean(),
  /** Por qué se generó o no el cobro siguiente cuando ESTE pago completó el cobro; null si no lo completó. */
  siguiente_motivo: z.enum(MOTIVOS_SIGUIENTE).nullable(),
  repetido: z.boolean(),
})
export type PagoResultado = z.infer<typeof pagoResultadoSchema>

export const cobroActualizadoSchema = z.object({
  cobro: cobroDetalleSchema,
  siguiente: cobroSchema.nullable(),
  siguiente_motivo: z.enum(MOTIVOS_SIGUIENTE).nullable(),
})
export type CobroActualizado = z.infer<typeof cobroActualizadoSchema>

export const recordatorioResultadoSchema = z.object({ recordatorio: recordatorioCobroSchema, cobro: cobroDetalleSchema })
export type RecordatorioResultado = z.infer<typeof recordatorioResultadoSchema>

export const pagoAnuladoSchema = z.object({ pago: pagoCobroSchema, cobro: cobroDetalleSchema })
export type PagoAnulado = z.infer<typeof pagoAnuladoSchema>

// ---------------------------------------------------------------------------
// Dinero y fechas de los formularios (sin React)
// ---------------------------------------------------------------------------

/**
 * Centavos de lo que escribió el usuario: "1500", "1,500.50", "1500.5", "RD$ 1,500". Solo números,
 * coma de miles opcional y hasta 2 decimales. null si no es un monto. Nunca pasa por float.
 */
export function centavosDeTexto(texto: string): number | null {
  const limpio = texto.trim().replace(/^RD\$\s*/i, '').replace(/\s/g, '')
  if (!/^\d{1,3}(,\d{3})*(\.\d{1,2})?$|^\d+(\.\d{1,2})?$/.test(limpio)) return null
  const [enteros, decimales = ''] = limpio.replace(/,/g, '').split('.')
  const centavos = Number(enteros) * 100 + Number(decimales.padEnd(2, '0'))
  return Number.isSafeInteger(centavos) ? centavos : null
}

/** Centavos de un monto de la API (número con a lo sumo 2 decimales). */
export function aCentavos(monto: number): number {
  return Math.round(monto * 100)
}

/** El monto como número para enviar a la API (centavos / 100: el mismo valor que el literal). */
export function deCentavos(centavos: number): number {
  return Math.round(centavos) / 100
}

/** Cómo se rellena un campo de monto: 150050 -> "1500.50", 150000 -> "1500.00". */
export function textoMontoCampo(centavos: number): string {
  return (centavos / 100).toFixed(2)
}

/** Fecha 'AAAA-MM-DD' que existe de verdad (no el 30 de febrero), entre 2000 y 2100. */
export function esFechaReal(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  if (!m) return false
  const [y, mes, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  if (y < 2000 || y > 2100) return false
  const f = new Date(Date.UTC(y, mes - 1, d))
  return f.getUTCFullYear() === y && f.getUTCMonth() === mes - 1 && f.getUTCDate() === d
}

/** Periodo AAAA-MM válido. */
export function esPeriodo(s: string): boolean {
  const m = /^(\d{4})-(\d{2})$/.exec(s)
  return !!m && Number(m[1]) >= 2000 && Number(m[1]) <= 2100 && Number(m[2]) >= 1 && Number(m[2]) <= 12
}

/** Primer problema de un monto escrito, o null si sirve. */
export function problemaDeMonto(texto: string): string | null {
  if (texto.trim() === '') return 'Escribe el monto.'
  const c = centavosDeTexto(texto)
  if (c === null) return 'El monto no es válido. Usa solo números, con hasta 2 decimales (por ejemplo 1500.50).'
  if (c <= 0) return 'El monto tiene que ser mayor que 0.'
  if (c > MAX_CENTAVOS) return 'El monto es demasiado grande. El máximo es RD$ 9,999,999,999.99.'
  return null
}

/** Para mensajes: 123456 -> "RD$ 1,234.56". */
export function textoDinero(centavos: number): string {
  return 'RD$ ' + (centavos / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

/** Una fecha y hora en formato de la API: 'AAAA-MM-DD HH:MM:00'. */
export function fechaHoraApi(fecha: string, hora: string): string {
  return `${fecha} ${hora}:00`
}

// ---------------------------------------------------------------------------
// Formularios
// ---------------------------------------------------------------------------

const montoCampo = z.string().superRefine((s, ctx) => {
  const p = problemaDeMonto(s)
  if (p) ctx.addIssue({ code: 'custom', message: p })
})
const descripcionCampo = z.string().trim().max(MAX_DESCRIPCION, `La descripción puede tener como máximo ${MAX_DESCRIPCION} caracteres.`)
const fechaCampo = (vacio: string) => z.string().superRefine((s, ctx) => {
  if (s === '') ctx.addIssue({ code: 'custom', message: vacio })
  else if (!esFechaReal(s)) ctx.addIssue({ code: 'custom', message: 'La fecha no es válida.' })
})

/** Crear o editar un cobro. `clientId` es null hasta que se elige el cliente. */
export const cobroFormSchema = z.object({
  clientId: z.number({ error: 'Elige un cliente.' }).int().positive('Elige un cliente.'),
  periodo: z.string().refine(esPeriodo, 'Elige el periodo (mes y año).'),
  fechaVencimiento: fechaCampo('Elige la fecha de vencimiento.'),
  monto: montoCampo,
  descripcion: descripcionCampo,
})
export type CobroForm = z.input<typeof cobroFormSchema>

/** Configuración mensual de un cliente. */
export const configFormSchema = z.object({
  monto: montoCampo,
  dia: z.string().superRefine((s, ctx) => {
    const n = Number(s)
    if (s.trim() === '' || !/^\d{1,2}$/.test(s.trim()) || n < 1 || n > 31) {
      ctx.addIssue({ code: 'custom', message: 'El día de vencimiento tiene que ser un número entre 1 y 31.' })
    }
  }),
  descripcion: descripcionCampo,
  activo: z.boolean(),
})
export type ConfigForm = z.input<typeof configFormSchema>

/**
 * Registrar un pago. El monto no puede pasar del saldo (en centavos) ni la fecha ser posterior
 * a hoy: `saldoCentavos` y `hoy` ('AAAA-MM-DD') son del momento en que se abre el formulario.
 */
export function pagoFormSchema(saldoCentavos: number, hoy: string) {
  return z.object({
    monto: montoCampo,
    fecha: z.string().superRefine((s, ctx) => {
      if (s === '') ctx.addIssue({ code: 'custom', message: 'Elige la fecha del pago.' })
      else if (!esFechaReal(s)) ctx.addIssue({ code: 'custom', message: 'La fecha no es válida.' })
      else if (s > hoy) ctx.addIssue({ code: 'custom', message: 'La fecha del pago no puede ser posterior a hoy.' })
    }),
    metodo: z.enum(METODOS_PAGO, { error: 'Elige cómo se pagó: efectivo o transferencia.' }),
    observaciones: z.string().trim().max(MAX_TEXTO, `Las observaciones pueden tener como máximo ${MAX_TEXTO} caracteres.`),
  }).superRefine((v, ctx) => {
    const c = centavosDeTexto(v.monto)
    if (c !== null && c > saldoCentavos) {
      ctx.addIssue({
        code: 'custom', path: ['monto'],
        message: `El pago no puede ser mayor que el saldo pendiente (${textoDinero(saldoCentavos)}).`,
      })
    }
  })
}
export type PagoForm = { monto: string; fecha: string; metodo: MetodoPago | ''; observaciones: string }

/** Anotar un recordatorio hecho a mano. `ahora` = 'AAAA-MM-DDTHH:MM' (hora local) para no aceptar el futuro. */
export function recordatorioFormSchema(ahora: string) {
  return z.object({
    fecha: z.string().superRefine((s, ctx) => {
      if (s === '') ctx.addIssue({ code: 'custom', message: 'Elige la fecha.' })
      else if (!esFechaReal(s)) ctx.addIssue({ code: 'custom', message: 'La fecha no es válida.' })
    }),
    hora: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Escribe la hora (por ejemplo 09:30).'),
    canal: z.enum(CANALES_RECORDATORIO, { error: 'Elige cómo se hizo el recordatorio.' }),
    nota: z.string().trim().max(MAX_TEXTO, `La nota puede tener como máximo ${MAX_TEXTO} caracteres.`),
  }).superRefine((v, ctx) => {
    if (esFechaReal(v.fecha) && /^([01]\d|2[0-3]):[0-5]\d$/.test(v.hora) && `${v.fecha}T${v.hora}` > ahora) {
      ctx.addIssue({ code: 'custom', path: ['fecha'], message: 'El recordatorio no puede ser de una fecha y hora que todavía no llegaron.' })
    }
  })
}
export type RecordatorioForm = { fecha: string; hora: string; canal: CanalRecordatorio | ''; nota: string }

/** El motivo (opcional) de cancelar un cobro o anular un pago. */
export const motivoFormSchema = z.object({
  motivo: z.string().trim().max(MAX_TEXTO, `El motivo puede tener como máximo ${MAX_TEXTO} caracteres.`),
})

/** El primer mensaje de error de cada campo: { monto: '...', fecha: '...' }. */
export function erroresPorCampo(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {}
  for (const issue of error.issues) {
    const campo = String(issue.path[0] ?? '_')
    out[campo] ??= issue.message
  }
  return out
}
