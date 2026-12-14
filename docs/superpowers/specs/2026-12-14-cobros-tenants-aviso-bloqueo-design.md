# Cobros de tenants: aviso de vencimiento y bloqueo de emisión — diseño

- **Fecha:** 2026-12-14
- **Repos:** `api-gratex` (API PHP) y `fiscalo` (web React). Escrito contra `origin/master` 85511e9 de api-gratex y `origin/main` 7280168 de fiscalo.
- **Tamaño:** un proyecto mediano: una migración master, un cálculo nuevo, un candado dentro de la emisión de e-CF y dos piezas de pantalla. Se entrega en dos tiempos (ver «Entrega»).
- **Estado:** borrador pendiente de aprobación del dueño. Nada está construido ni commiteado.
- **Se apoya en:** `docs/modules/cobros.md` de api-gratex (sección «Cobros de tenants (la plataforma a sus empresas)») y los diseños `2026-11-19-cobros-tenants-*-design.md` de este repo.

## Intención

Palabras del dueño (2026-12-14): «Mañana es día 15, o sea día de cobro para mis tenants, los de integración me encargo yo por ahora, pero
para los que son tipo APP, quisiera enviarles un aviso configurable de que el día de pago está a punto de vencer. También poder tener la
habilidad de bloquearles la emisión de e-CF pasados los 5 días de pago; todo eso debería ser configurable.» Y, al elegir el canal: «Por el
momento solo Banner dentro de la APP».

Para qué: cobrar a tiempo sin llamar a cada empresa una por una. Hoy los recordatorios de Cobros de tenants son notas que alguien anota a
mano (la app no envía nada) y a la empresa no le llega ningún aviso ni consecuencia si no paga.

## Punto de partida (master de producción, 2026-12-14, solo lectura)

- Hay seis empresas tipo APP. **Cuatro son clientes que pagan**: están en producción (`ecf`), con el POS activo, fuera de cualquier grupo y con su cobro
  mensual configurado (día 15, activo). Las otras dos, Gratex (`ecf`) y Demo Fiscalo (`testecf`), están marcadas «No es un cliente». Las de integración las
  cobra el dueño a mano y quedan fuera.
- **No existe ningún cobro creado para las cuatro.** La única fila de `cobros` en toda la master es una prueba cancelada de Demo Fiscalo. El sistema
  crea el cobro del mes siguiente cuando se paga el anterior, y el primero se crea a mano («Nuevo cobro»; el periodo sugerido es el mes actual y el
  vencimiento sale del día configurado). Sin un cobro abierto no hay vencimiento del que contar el aviso ni los días de gracia: **para que esto sirva,
  el dueño tiene que crear los cobros de diciembre** (un clic por empresa). Generarlos por calendario queda fuera (ver «No metas»).
- Un cliente que no paga acumula **un solo** cobro vencido (el siguiente sale al pagarse el anterior), y un cobro cancelado corta la cadena
  (`docs/modules/cobros.md`, «Límites conocidos»). Esta propuesta cuenta los días desde el vencimiento de ese cobro.
- No hay tarea programada en el servidor: el dueño decidió «sin tarea programada» para la verificación automática de e-CF (2026-12-03) y el host
  no tiene un shell fiable.

## Metas, no metas y anti-metas

**Metas**
- La empresa APP ve un **banner dentro de la app** cuando su mensualidad está por vencer, ya venció o su emisión está bloqueada, sin que nadie
  envíe nada.
- Soporte configura el aviso (encendido, cuántos días antes, texto) y el bloqueo (encendido, a partir de cuántos días de vencido, texto), y puede
  dar a una empresa una excepción: no avisar, no bloquear, bloquear aunque lo general esté apagado, días de gracia propios o una prórroga.
- Con el bloqueo encendido, una empresa APP en producción (`ecf`) con un cobro vencido por más de N días no emite e-CF nuevos. **Pagar lo vencido la desbloquea al
  instante**, sin tocar nada más (quien debe más de un mes necesita un pago por cada mes atrasado).
- Soporte ve, antes de encender el bloqueo, en qué nivel está cada empresa hoy y desde cuándo se le bloquearía, y al encenderlo confirma sabiendo
  a quiénes bloquea en ese momento.

**No metas**
- Correo, WhatsApp o cualquier envío (decisión del dueño: solo banner por ahora; un correo «a la hora» necesitaría una tarea programada).
- Las empresas de integración (las lleva el dueño a mano): ni banner ni bloqueo.
- Generar los cobros por calendario: el primero sigue yendo a mano y el siguiente al pagarse el anterior.
- Banner dentro del POS (primera versión): el POS sigue vendiendo sin avisos.
- Banner en el cliente Express (otra aplicación, en una rama sin mergear; `/api/aviso-pago` no está en su lista de rutas permitidas). El candado sí le aplica:
  la edición la anuncia el cliente, así que exceptuar a Express sería un atajo para saltarlo. El dueño confirmó que ninguna de las cuatro empresas que pagan lo usa.
- Bloquear otra cosa que la emisión de e-CF **nuevos**: ni el acceso, ni ver o imprimir, ni cotizaciones, facturas simples o reportes, ni recibir y
  aprobar e-CF de proveedores, ni reenviar o consultar un e-CF que ya existía.
- Un botón «bloquear ya» sin cobro vencido, y reportes de bloqueos (se pueden añadir después sin cambiar nada de esto).

**Anti-metas** (un fallo aunque «funcione»)
- Bloquear a quien sí pagó, o por un error nuestro: el candado **falla abierto** (ante cualquier duda, se emite).
- Que una caja del POS se detenga a media venta.
- Que registrar el pago de lo vencido no desbloquee al instante, o que desbloquear exija tocar una marca guardada.
- Que una empresa vea montos o datos de otra, o que el banner muestre un monto.
- Que el código nuevo rompa a las empresas si sube antes que la migración.
- Que encender el bloqueo deje sin emitir a una empresa que nadie esperaba.

## Restricciones

- Todo se calcula en el momento de la petición (no hay tarea programada). El estado de un cobro se **deriva, no se guarda**
  (`docs/modules/cobros.md`): el estado de pago y el bloqueo también.
- «Hoy» es la fecha de RD (`src/ZonaHoraria.php`); los vencimientos son `DATE`.
- **Toda emisión de e-CF pasa por `ECFEmissionService::emitir`** (facturas y notas, gastos, POS e integración): es la única puerta. El reenvío
  automático de pendientes del POS reenvía el XML ya guardado y no pasa por ella.
- **El POS no se detiene:** cualquier fallo de `emitir` antes de guardar la venta la convierte en factura simple (`PosVenta::ventaComoFacturaSimple`:
  sin e-NCF ni ITBIS) y el cajero no ve ningún mensaje. En la app, una `EcfUsuarioException` se muestra con su `getMensajeUsuario()`.
- La migración master la corre el dueño en producción (verificador `tools/verificar_migraciones_master.sql`). Regla del proyecto: el código nuevo
  tiene que poder subir antes que ella sin cambiar nada (como `TenantResolver::inventarioEstricto`). **No hay migración de tenant.**
- PHP 8.3 en producción (el local es más nuevo: nada de sintaxis 8.4+), sin Composer y sin namespaces.
- Despliegue a mano por cPanel: primero la API, después la web. Las pruebas usan empresas inventadas, como el resto de las de Cobros de tenants.
- Construir sobre `origin/master` y `origin/main`: el checkout local de api-gratex está atrasado y divergido, con ediciones sin commitear del dueño, y el de
  fiscalo está en una rama de trabajo.

## Enfoques considerados

1. **Todo se calcula del cobro y el candado va dentro del servicio de emisión (elegido por el dueño, 2026-12-14).** Un solo cálculo, el «estado
   de pago» de la empresa, lo leen el banner y el candado. Nada guardado que se desactualice, un solo lugar que probar, no hay ruta que se
   olvide y se reutiliza el mensaje de usuario que ya tiene la emisión. Costo: unas consultas más a la master por emisión (se recuerdan dentro de la
   petición) y se toca el servicio central de emisión (lo cubren las pruebas y el «si falla, se emite»).
2. Candado en la puerta de la API (rechazar las rutas de emitir, como Express con sus rutas). Rechazado: hay que mantener una lista de rutas y la
   que se olvide queda abierta; en el POS la venta se rechazaría en vez de salir como factura simple, contra la regla de que la caja no se detiene.
3. Un estado «bloqueada» guardado por empresa, con interruptor. Rechazado: sin tarea programada nadie lo prende al sexto día ni lo apaga al pagar,
   salvo que algo lo recalcule en cada visita, que es el enfoque 1 con más piezas.

Para el banner: un **endpoint propio** (`GET /api/aviso-pago`) y no un campo más en el login o en `branding`: el dato es fresco (el pago se ve al
siguiente refresco), es pequeño y no toca esos contratos. Costo: una petición más al abrir la app y al volver a la pestaña.

## Diseño

### 1. El estado de pago de una empresa (derivado, nunca guardado)

Entra: el vencimiento del cobro abierto más antiguo de la unidad de la empresa, «hoy», el ambiente activo de la empresa (el mismo que usa `emitir`) y los ajustes efectivos. Sale:
`{ nivel, vence, dias_para_vencer, dias_atraso, bloqueo_desde, bloquearia_desde, bloqueada }`. Es una función **pura** (sin base de datos), en
`src/Utils/Cobros/`, probada por CLI como `CobroReglas`; el SQL va aparte.

| Nivel | Cuándo | Banner |
|---|---|---|
| `al_dia` | no hay cobro abierto, o vence en más de `aviso_dias_antes` días | no |
| `por_vencer` | vence en `aviso_dias_antes` días o menos (vence hoy incluido) | sí, si el aviso aplica |
| `vencido` | ya venció y no está bloqueada (el bloqueo no está habilitado —apagado, o la empresa no está en `ecf`—, o `dias_atraso` ≤ gracia, o hay una prórroga vigente) | sí, si el aviso aplica |
| `bloqueada` | el bloqueo está habilitado, `dias_atraso` > gracia y no hay una prórroga vigente | sí, siempre |

- **Los días:** `dias_atraso = hoy − vencimiento` (como en el resto de Cobros); `dias_para_vencer` es `null` si ya venció.
  `bloquearia_desde = max(vencimiento + gracia + 1, prorroga_hasta + 1)` (una prórroga lo empuja al día siguiente de su fecha) existe siempre que haya cobro
  abierto: es lo que ve soporte aunque el bloqueo esté apagado. `bloqueo_desde` es el mismo valor pero solo si el bloqueo está **habilitado** para esa
  empresa, también durante una prórroga: es el que usan el banner y los mensajes, así que durante la prórroga el aviso dice «Desde el {día siguiente a la
  prórroga} no podrás emitir…» y el bloqueo no llega por sorpresa.
- **Ejemplo con vencimiento el 15 y las cifras por defecto** (aviso 3 días antes, gracia 5):

  | Día | Nivel | Banner |
  |---|---|---|
  | hasta el 11 | `al_dia` | no |
  | 12 al 14 | `por_vencer` | «Tu mensualidad vence el 15 de diciembre (en N días).» |
  | 15 | `por_vencer` | «Tu mensualidad vence hoy.» |
  | 16 al 20 | `vencido` | «Tu mensualidad venció el 15 de diciembre (hace N días).» |
  | 21 en adelante | `bloqueada` (con el bloqueo encendido y en `ecf`) | «La emisión … está suspendida …» |

  Con el bloqueo apagado el 21 sigue siendo `vencido`. Con el bloqueo encendido, los textos de 12 a 20 añaden «Desde el 21 de diciembre no podrás emitir
  comprobantes electrónicos si sigue pendiente.»
- **Cobro abierto** = no cancelado y con saldo mayor que 0 (la misma definición que `ABIERTO` en `cobroModel`). Con varios, manda el de vencimiento más
  antiguo. **Un abono no desbloquea:** desbloquea pagar lo vencido, cancelarlo, o bajarlo hasta lo ya pagado.
  Ojo: el cobro siguiente se genera con el vencimiento de su propio mes, no a partir de la fecha del pago; quien paga un atraso de más de un mes recibe un
  cobro que ya nace vencido y sigue bloqueada hasta pagar también ese (un pago por mes atrasado). El dueño decidió (2026-12-14) que el plazo cuente **siempre
  desde el vencimiento**, también para un cobro que nace vencido; para dar respiro a una empresa se usa la prórroga.
- **La unidad:** una empresa sola es su unidad; en un grupo, la unidad es su cabeza (el cobro del grupo vive en la cabeza) y el estado vale para las
  empresas del grupo **que pagan**: las marcadas «No paga» (`cobro_sin_pago`, cuando la marca aplica) quedan `al_dia`. Es la misma definición de cabeza y
  de «paga» que ya usa `cobroModel`, no una segunda copia. Hoy ninguna empresa APP está en un grupo, así que esta parte todavía no se ejerce. Una unidad
  marcada «No es un cliente» (`cobro_excluidos`) es siempre `al_dia`, aunque tenga cobros viejos. Solo `tipo = app`; cualquier otro tipo es `al_dia`.
- **Ajustes efectivos** = lo general con la excepción de la empresa encima (la excepción manda):
  `aplica_aviso = excepcion.avisar ?? general.aviso_activo`;
  `bloqueo_habilitado = (excepcion.bloquear ?? general.bloqueo_activo)` **y el ambiente activo es `ecf`** (decisión del dueño: `testecf` y `certecf` nunca se
  bloquean, ni siquiera con `bloquear = 1`);
  `gracia = excepcion.dias_gracia ?? general.bloqueo_dias_gracia`. Una prórroga está vigente mientras `hoy ≤ prorroga_hasta`, y mientras lo está la empresa no
  queda `bloqueada` aunque el bloqueo esté habilitado.

### 2. Ajustes (migración master 027, dos tablas nuevas)

La migración sigue la convención del repo (`db/migrations/README.md`: `@db`, guardia, `PREPARE/EXECUTE`, idempotente, un solo `SELECT` final con
`todo_ok`) y se refleja en `db/master_schema.sql` (antes del bloque comentado «MIGRACION GRATEX»), en `tools/verificar_migraciones_master.sql` y en el
README. Número: `origin/master` llega hasta la 026; revisarlo otra vez antes de construir.

- **`cobro_politica`** (lo general; una sola fila, `id = 1`, que la migración inserta con los valores por defecto):

  | Columna | Valores | Por defecto |
  |---|---|---|
  | `aviso_activo` | 0/1 | 1 |
  | `aviso_dias_antes` | 1–30 | 3 |
  | `aviso_texto` | texto plano ≤ 500, o NULL | NULL (texto de la API) |
  | `bloqueo_activo` | 0/1 | **0** |
  | `bloqueo_dias_gracia` | 0–60 | 5 |
  | `bloqueo_texto` | texto plano ≤ 500, o NULL | NULL (texto de la API) |
  | `user_id`, `updated_at` | quién y cuándo (informativo, sin FK) | |

- **`cobro_politica_empresa`** (la excepción de una unidad; **sin fila = usa lo general**): `client_id` (PK, `tenants.id` de la unidad; FK con
  `ON DELETE CASCADE`, como las otras tablas de cobros en la master), `avisar` (NULL = lo general, 0 = no avisar, 1 = avisar), `bloquear` (NULL = lo
  general, 0 = nunca, 1 = siempre, aunque lo general esté apagado: sirve para probar con una sola empresa), `dias_gracia` (NULL = lo general),
  `prorroga_hasta` (`DATE`, NULL), `motivo` (texto corto), `user_id`, `created_at`, `updated_at`. Está en su propia tabla y no en `cobro_config` porque
  una excepción tiene que poder existir en una unidad sin cobro mensual configurado (`cobro_config` exige monto y día) y porque son dos asuntos que cambian por
  separado.
- Si la tabla no existe (código antes que migración) o no se puede leer, el cálculo devuelve «sin datos»: ni banner ni bloqueo. Si la tabla existe pero
  la fila general falta, valen los valores por defecto de arriba.
- Los textos se guardan como texto plano; la web los pinta como texto (nunca como HTML).

### 3. El candado en la emisión (Entrega 2)

- **Dónde:** en `ECFEmissionService::emitir`, en la rama de la app (la que no es integración), justo después de conocer el ambiente (`$ambienteEarly`) y
  **antes de la bifurcación entre «e_ncf dado» y «número dispensado»**, no junto a `dispenseNextECF`: `POST /api/facturas` pasa a `emitir` el `e_ncf` que venga
  en el cuerpo del cliente y, con un `e_ncf` dado, `emitir` no dispensa ningún número, así que un candado junto a `dispenseNextECF` se saltaría con solo añadir
  `"e_ncf"` al JSON. Así tampoco se quema un número. Es una llamada a una clase propia, `src/Utils/Cobros/…`, que `emitir` carga dentro de un `try`.
- **Qué bloquea:** cualquier e-CF **nuevo**, de cualquier tipo (facturas, notas de crédito y débito, compras, gastos menores y los demás), **solo cuando el
  ambiente activo es `ecf`**, la emisión real (decisión del dueño). Con `testecf`, `certecf` o sin ambiente resuelto (`$ambienteEarly` cae a `certecf`) el candado
  deja pasar.
- **Qué no bloquea:** el reenvío de un rechazado (`retomar_secuencia`: ya existía y el comprobante está en manos del cliente), el reenvío automático de
  pendientes del POS (reenvía el XML guardado), la consulta del estado, y todo lo que no sea emitir. Las peticiones sin empresa resuelta (herramientas de
  línea de comandos) y las de integración pasan siempre. `retomar_secuencia` es **la única excepción dentro de `emitir`**: la fija el servidor
  (`$reenvioDe !== null`, solo en `POST /api/facturas/{id}/reenviar`, que antes comprueba que sea una factura de la empresa que la DGII rechazó y cuyo número
  no se consumió), nunca el cuerpo del cliente; no hay otra marca de reenvío en la que se pueda confiar.
- **Cómo niega:** lanza `EcfUsuarioException` con un texto técnico («Emisión bloqueada por falta de pago: cobro vencido desde AAAA-MM-DD, N días de atraso,
  gracia G») y como mensaje de usuario el texto de bloqueo configurado (ver «Textos»). Qué ve cada quien:

  | Quien emite | Qué pasa cuando el candado niega |
  |---|---|
  | Facturas, notas y cotizaciones que se facturan (app) | respuesta `502` con el texto de bloqueo (como cualquier fallo de emisión de usuario) y una fila `EMIT` fallida en la bitácora |
  | POS | la venta sale como **factura simple**, sin mensaje al cajero (comportamiento vigente de la caja); la fila de bitácora `POS_VENTA_FACTURA_SIMPLE` suma el texto del bloqueo para que soporte lo distinga de cualquier otro fallo (hoy guarda solo la clase del fallo, a propósito, porque el mensaje técnico puede traer rutas del servidor; el texto para el usuario de una `EcfUsuarioException` no) |
  | Gasto nuevo E41/E43/E47 | se guarda **«Por emitir»** con un aviso (no en `ERROR`, que obliga a conciliar) y se envía cuando se pague |
  | Envío de un gasto «Por emitir» (`POST /api/gastos/{id}/emitir`) | `422` con el texto; el gasto **sigue «Por emitir»** (lo que esa ruta ya hace cuando la emisión falla antes de llegar a la DGII) |
  | Integración | no aplica |

  El caso del gasto nuevo pide una pre-consulta del mismo cálculo en `gastoModel` (hoy cualquier fallo de la emisión de un gasto recién registrado lo deja
  en `ERROR`); el candado de `emitir` queda como red de seguridad. El POS pide un cambio pequeño en `PosVenta` (la bitácora), fuera de `emitir`.
- **Falla abierto:** cualquier fallo del propio candado (la tabla o el archivo no están, la master no responde, una fecha ilegible) se manda al
  `error_log` y **la emisión sigue**. Solo la negativa deliberada corta.
- **Costo:** unas pocas consultas pequeñas a la master (cobro abierto más antiguo de la unidad, ajustes, excepción, marca de «No es un cliente»), una sola
  vez por petición.

### 4. API

Todo bajo el mismo controlador y las mismas reglas que Cobros de tenants (token, acceso global antes de la ruta, bitácora con `tenant_id` 0, el sobre
`{status, data|error, codigo?}`). `CobroReglas::ruta` gana las acciones nuevas (y `tools/test_cobros_tenants.php` su tabla de rutas).

| Método | Ruta | Qué hace |
|---|---|---|
| GET | `/api/cobros-tenants/politica` | Lo general (con el texto efectivo de cada mensaje y `hoy`) y, por cada unidad APP que es cliente, su ambiente, su excepción, sus ajustes efectivos y su estado de pago de hoy, incluido `bloquearia_desde` aunque el bloqueo esté apagado (la «simulación» de la pantalla). Acepta `bloqueo_activo` y `dias_gracia` opcionales para calcular con los valores del formulario sin guardarlos (lo usa la confirmación al encender el bloqueo, para no copiar la regla en TypeScript) |
| PUT | `/api/cobros-tenants/politica` | Cambia lo general (campos opcionales; cada uno validado y con su rango). Devuelve lo nuevo |
| PUT | `/api/cobros-tenants/clientes/{id}/politica` | Cambia la excepción de una unidad: `avisar`, `bloquear`, `dias_gracia`, `prorroga_hasta`, `motivo`. Todo en `null` borra la fila (vuelve a lo general). Una hermana de un grupo da `409 MIEMBRO_DE_GRUPO` (la excepción va en la cabeza, como el resto del cobro del grupo) y `prorroga_hasta` no puede ser anterior a hoy |
| GET | `/api/aviso-pago` | **Para la empresa de quien llama** (sale de su sesión, nunca de un parámetro): el banner. Cualquier usuario con sesión, de cualquier rol |

`GET /api/aviso-pago` responde, por ejemplo:
`{ "mostrar": true, "nivel": "por_vencer", "vence": "2026-12-15", "dias_para_vencer": 1, "dias_atraso": 0, "bloqueo_desde": null, "bloqueada": false, "mensaje": "Tu mensualidad vence mañana.", "hoy": "2026-12-14" }`.
Sin nada que mostrar: `{ "mostrar": false, "nivel": "al_dia", "hoy": … }`. Nunca lleva montos ni `bloquearia_desde`. Una empresa que no es `app`, o sin datos,
nunca muestra nada. Una empresa **bloqueada** siempre se muestra, aunque tenga `avisar = 0` o el aviso general esté apagado: tiene que poder ver por qué
no emite. La ruta se registra en el `Router` y en `config/permissions.php` como `'aviso-pago' => 'authenticated'` (sesión de usuario, sin rol; las credenciales
de integración ya se rechazan antes de llegar a las rutas de la app). Una ruta sin mapa no la bloquearía la compuerta, solo la registraría en el log, y
entonces el controlador tendría que exigir la sesión por su cuenta: mejor mapearla.

Bitácora de soporte (módulo `cobros-tenants`, `tenant_id` 0): `POLITICA` y `POLITICA_EMPRESA`, con el valor anterior y el nuevo; un cambio que no cambia
nada no deja fila.

### 5. Pantallas (fiscalo)

**El banner** (`AvisoPagoBanner`, en `AppShell` entre `Navbar` y `.content`; lo lee `GET /api/aviso-pago` con TanStack Query: refresco al volver a la
pestaña y cada 5 minutos; un error de la consulta no muestra nada). Tres tonos: informativo (`por_vencer`), de advertencia (`vencido`) y de peligro
(`bloqueada`). Solo el informativo se puede cerrar (hasta que cambie el nivel o el vencimiento, por sesión); los otros dos se quedan.

```
[i]  Tu mensualidad vence mañana. Desde el 21 de diciembre no podrás emitir comprobantes electrónicos si sigue pendiente.        [x]
[!]  Tu mensualidad venció el 15 de diciembre (hace 3 días). Desde el 21 de diciembre no podrás emitir comprobantes electrónicos si sigue pendiente.
[!!] La emisión de comprobantes electrónicos está suspendida porque tu mensualidad venció el 15 de diciembre. Se reactiva cuando se registre el pago; contacta a soporte.
```

**La pestaña «Avisos y bloqueo»** de Cobros de tenants (solo ese ámbito, junto a Clientes, Cobros y Recordatorios):

```
Avisos
  [x] Mostrar el banner desde [ 3 ] días antes del vencimiento
  Texto  [ Tu mensualidad {cuando}. {bloqueo}                                   ]
  Marcadores: {cuando} {vence} {bloqueo_desde} {gracia} {bloqueo}

Bloqueo de la emisión
  [ ] Bloquear a la empresa con más de [ 5 ] días de vencido
  Texto  [ La emisión de comprobantes electrónicos está suspendida porque …     ]
                                                                    [ Guardar ]

Empresas (hoy 14 de diciembre)
  Empresa         Ambiente  Vence    Nivel        Se bloquearía   Excepción
  Empresa de ej.  ecf       15 dic   Por vencer   desde el 21     Ninguna      [Excepción…]
  Otra de ej.     testecf   —        Al día       No aplica       No avisar    [Excepción…]
```

- «Se bloquearía» dice «No aplica» para una empresa que no está en `ecf`: `testecf` y `certecf` nunca se bloquean.
- «Excepción…» abre un modal (avisar: lo general / sí / no; bloquear: lo general / siempre / nunca; días de gracia propios; prórroga hasta una fecha; motivo).
  El menú de cada fila del directorio puede llevar el mismo atajo.
- **Encender el bloqueo pide confirmar** y nombra las empresas que quedarían bloqueadas en ese momento (las que ya pasaron su plazo), para que nadie quede sin
  poder emitir por sorpresa. Con ninguna, confirma sin lista.
- Servicios y esquemas Zod en `src/api/cobros.ts` y `src/api/schemas/cobros.ts`; el servicio del banner en su propio archivo.

### 6. Textos

Texto plano, con estos marcadores que sustituye la API (un marcador desconocido se deja como está; el resultado va sin espacios de más y con las fechas en
español, «15 de diciembre»): `{cuando}` («vence hoy», «vence mañana», «vence el 15 de diciembre (en 3 días)», «venció el 15 de diciembre (hace 2 días)»),
`{vence}`, `{bloqueo_desde}`, `{gracia}` y `{bloqueo}` (la frase «Desde el {bloqueo_desde} no podrás emitir comprobantes electrónicos si sigue pendiente.» si
el bloqueo está habilitado para esa empresa, y nada si no).

- Aviso por defecto (`por_vencer` y `vencido`): `Tu mensualidad {cuando}. {bloqueo}`
- Bloqueo por defecto (banner y mensaje de la emisión): `La emisión de comprobantes electrónicos está suspendida porque tu mensualidad venció el {vence}. Se reactiva cuando se registre el pago; contacta a soporte.`

El dueño puede cambiarlos para poner, por ejemplo, un teléfono de soporte.

## Entrega

La migración trae **todas** las columnas de una vez (el dueño la corre una sola vez). Orden de cada entrega: migración (con su verificador) → API (los
archivos por cPanel) → web.

1. **Entrega 1 — Aviso.** Migración 027; el cálculo de estado; el modelo de ajustes; las rutas de soporte (sin los campos del bloqueo) y `GET /api/aviso-pago`;
   el banner (`por_vencer` y `vencido`); la pestaña con el bloque «Avisos» y la tabla «Empresas». El bloqueo todavía no existe ni en la API ni en la pantalla.
2. **Entrega 2 — Bloqueo.** El candado en `emitir`, la pre-consulta de gastos y el texto del bloqueo en la bitácora del POS; los campos de bloqueo y de excepción en la API y en la pantalla (incluida la
   columna «Se bloquearía» y la confirmación al encender); el tono `bloqueada` del banner. El bloqueo sale **apagado**: el dueño lo enciende primero para una
   empresa (`bloquear = 1`) y, si todo va bien, en lo general.

Antes de la primera entrega, el dueño crea los cobros de diciembre de las cuatro empresas. Calendario (decisión del dueño): la Entrega 1 lo antes posible; la
Entrega 2 con calma, lista y probada antes del ciclo de enero (vencimiento el 15; primer día posible de bloqueo con las cifras por defecto, el 21). En diciembre
el bloqueo no se enciende; si un cobro de diciembre sigue sin pagar cuando se encienda, la confirmación de la pantalla lo nombra.

## Pruebas

- **API** (sin servidor y sin MySQL, con las pruebas por CLI del repo y SQLite en memoria; todas en la línea base de CI, `tools/express_baseline.php`): una
  suite nueva del cálculo de estado (los bordes: vence hoy, +1, gracia 5 → el día 6 bloquea y el 5 no, fin de mes, prórroga, la excepción de tres estados,
  un ambiente que no es `ecf` (nunca bloquea), empresa excluida, tipo integración, varios cobros abiertos, abono, marcadores de texto) y del modelo de ajustes (lo general, la excepción, las validaciones,
  un grupo); la prueba de Cobros de tenants (`tools/test_cobros_tenants.php`) gana las rutas y el cableado; y, en la Entrega 2, una suite del candado: niega
  cada tipo nuevo con el ambiente `ecf` (también el que trae `e_ncf` en el cuerpo), deja pasar `testecf`, `certecf` y un ambiente sin resolver, `retomar_secuencia`,
  la integración y la ausencia de empresa, **falla abierto** si la master o el archivo fallan, y no toma un
  número al negar.
- **Web:** `npm run typecheck`, `npm run lint` y el script de contrato `node scripts/test-cobros-tenants.ts`, con las respuestas reales del modelo de la API
  (los fixtures se regeneran con `php -d extension=php_pdo_sqlite.dll tools/test_cobros_tenants.php --fixtures=<ruta>/scripts/fixtures/cobros-tenants`).
- **En producción** (lo corre el dueño). El **banner** y el cálculo del estado se prueban con Demo Fiscalo (`testecf`, no cobra a nadie): quitarle «No es un
  cliente», reabrir su prueba cancelada de noviembre (vencimiento ya pasado), ver el aviso en una sesión de Demo y dejarla como estaba (cancelar el cobro y
  volver a marcarla «No es un cliente»). El **bloqueo** solo existe en `ecf`, así que Demo no sirve para probarlo: el primer ensayo bloquea de verdad a una
  empresa en `ecf`, y conviene que sea la propia (Gratex) en un momento tranquilo: quitarle «No es un cliente», crearle un cobro de 1.00 con vencimiento ya pasado,
  ponerle `bloquear = 1` y `dias_gracia = 0`, intentar emitir (negado, sin gastar número), registrar el pago, confirmar que emite (con una factura que de todos
  modos haya que hacer) y dejarla como estaba (anular el pago, cancelar el cobro, volver a marcarla «No es un cliente» y quitarle la excepción). Mientras el
  cobro de prueba está abierto, Gratex no puede emitir: que dure minutos.

## Riesgos y cómo se cubren

- **Fiscal.** Bloquear la emisión puede dejar a un contribuyente sin poder cumplir con la DGII, y en el POS las ventas seguirían como facturas simples (sin
  e-NCF ni ITBIS). Es una palanca comercial pesada, y es decisión del dueño usarla. Se cubre con: bloqueo apagado por defecto, banner antes, confirmación al
  encenderlo, excepciones y prórroga, y desbloqueo inmediato al pagar.
- **El servicio central de emisión.** Un error ahí afecta a todas las empresas: el candado falla abierto, vive en su propio archivo y se carga dentro de un
  `try`.
- **Sin cobros no hay banner.** Mientras el dueño no cree el cobro del mes, nada se muestra ni se bloquea (la pestaña «Empresas» lo deja ver: todas `al_dia`).
- **El banner puede tardar hasta 5 minutos** en cambiar tras un pago, salvo que la persona recargue o vuelva a la pestaña. El desbloqueo de la emisión, no:
  es inmediato.
- **Un cobro cancelado por error desbloquea** (y corta la cadena del mes siguiente): es una regla de Cobros de tenants que ya existe, no de esta propuesta.
- **Quien paga un atraso largo sigue bloqueada** hasta pagar también el cobro que nace vencido (un pago por mes atrasado): es lo que el dueño pidió; la prórroga
  es la válvula para darle respiro.

## Decididas por el dueño (2026-12-14)

1. Solo banner dentro de la app por ahora: ni correo ni envío alguno, y sin tarea programada.
2. El enfoque 1: todo se deriva del cobro abierto y el candado vive dentro del servicio de emisión.
3. El plazo cuenta **siempre desde el vencimiento** del cobro, también el que nace ya vencido (el que sale al pagar un atraso largo, o uno creado tarde); para
   dar respiro a una empresa se usa la prórroga.
4. Ninguna de las cuatro empresas que pagan usa la edición Express: el banner va solo en la app completa (el candado sigue valiendo para todas las peticiones).
5. Calendario: el aviso (Entrega 1) lo antes posible; el bloqueo (Entrega 2) con calma, para el ciclo de enero. En diciembre no se bloquea a nadie.
6. El bloqueo aplica **solo en el ambiente `ecf`** (la emisión real); `testecf` y `certecf` nunca se bloquean.

## Decisiones mías (a confirmar al aprobar)

1. **El aviso vale en cualquier ambiente; solo el candado se limita a `ecf`**: el estado de pago y el banner se calculan igual con `testecf` o `certecf` (así el
   banner se prueba con Demo Fiscalo), y en esas empresas el texto no promete un bloqueo que no llegará (`{bloqueo}` queda vacío y el nivel nunca pasa de `vencido`).
2. El banner lo ve **todo usuario** de la empresa (no solo el administrador) y nunca lleva montos.
3. Mostrar el banner desde **3 días** antes (1–30) y **5 días** de gracia (0–60), ambos por defecto y configurables; el bloqueo empieza el día
   `vencimiento + gracia + 1`.
4. **Cualquier saldo vencido bloquea**; los abonos no desbloquean.
5. Se bloquean los comprobantes **nuevos de cualquier tipo** (también notas de crédito y débito, gastos y compras). Reenviar un rechazado y consultar siguen
   funcionando.
6. **El POS queda como está:** sigue vendiendo y la venta bloqueada sale como factura simple, sin mensaje al cajero y sin banner en el POS.
7. Un **gasto nuevo bloqueado se guarda «Por emitir»** (no `ERROR`) y se envía después: pide una pre-consulta en `gastoModel`.
8. En un grupo, el estado vale para las empresas del grupo que pagan (hoy ninguna empresa APP está en un grupo).
9. Una excepción de tres estados (`avisar`, `bloquear`), días de gracia propios y prórroga hasta una fecha inclusive, con motivo.
10. Los textos son editables (texto plano, 500 caracteres) con cinco marcadores; el banner se actualiza cada 5 minutos.
11. Encender el bloqueo pide confirmación y nombra a las empresas que quedarían bloqueadas al instante; la lista la calcula el servidor con los valores del
    formulario.
12. El candado va **antes de la bifurcación del `e_ncf`** de `emitir` (el revisor comprobó que, junto a `dispenseNextECF`, se saltaba con un `e_ncf` en el
    cuerpo de la petición).
13. La bitácora del POS suma el texto del bloqueo a la venta que baja a factura simple (el comportamiento de la caja no cambia).
14. Una prórroga no esconde el bloqueo: el aviso dice desde cuándo llegaría.

## Qué se deja al constructor

Los nombres exactos de archivos y clases; la forma de compartir la definición de «cabeza de grupo» y de «paga» con `cobroModel`; el código HTTP de la negativa
en la app (hoy una `EcfUsuarioException` sale como `502`: conviene revisar cómo lo muestra la pantalla de facturas para que el texto de bloqueo se lea como tal);
el detalle de la pre-consulta de gastos; el SQL de «cobro abierto más antiguo por unidad» para la lista «Empresas» (una sola consulta para todas); el diseño
visual del banner y de la pestaña con los componentes de `src/components/ui`; los textos de error de validación; los archivos de documentación
(`docs/modules/cobros.md` de la API, `docs/cobros-module.md` de la web, el README de migraciones, el verificador master y el esquema); el registro de las
pruebas en la línea base; y el orden exacto de subida de archivos de cada entrega.
