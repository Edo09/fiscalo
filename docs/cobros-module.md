# Módulo de Cobros (web)

Pantalla de **Cobros** (cuentas por cobrar por cliente) de Fiscalpoint. El contrato de la API, las
reglas de negocio y los valores por defecto están en el repo de la API:
`api-gratex/docs/modules/cobros.md`. Este archivo es el mapa del lado web.

Vista `cobros` (`ViewId`), item **Cobros** en el grupo *Ventas* (módulo RBAC `cobros`), acceso
**Nueva › Cobro** en el navbar y botón **Cobros** en la ficha del cliente (abre el panel de ese cliente).

Hay una **segunda pantalla con el mismo cuerpo**, **Cobros de tenants** (vista `cobros-tenants`, solo cuentas de soporte): lo que
la *plataforma* le cobra a las empresas que usan Fiscalpoint. Ver "Cobros de tenants" más abajo.

## Mapa de archivos

| Capa | Archivo | Qué hace |
|---|---|---|
| Tipos y esquemas | `src/api/schemas/cobros.ts` | Esquemas **Zod** de las respuestas (los tipos se infieren de ellos), reglas de los formularios (monto, fecha, saldo, hora) y el dinero en centavos |
| Servicio | `src/api/cobros.ts`, `src/api/rutas-cobros.ts`, `src/api/qs.ts` | `crearApiCobros(base)` devuelve una función por endpoint; hay dos instancias, `apiCobros` (`/api/cobros`) y `apiCobrosTenants` (`/api/cobros-tenants`), y las funciones sueltas de siempre (`listCobros`…) son las del ámbito de empresa. Cada respuesta se valida con su esquema (si no encaja, un `ApiError` claro). Las rutas salen de `rutas-cobros.ts` (sin dependencias: se prueba con Node) |
| Datos | `src/features/cobros/hooks.ts`, `claves.ts` | **TanStack Query**: consultas con caché y mutaciones. Leen el servicio y las claves del **ámbito** de la pantalla (`useAmbitoCobros`): las claves cuelgan de una raíz por ámbito (`['cobros']` o `['cobros-tenants']`) y toda mutación invalida la raíz de **su** ámbito **al terminar, salga bien o mal** (`onSettled`; en la plataforma también vuelve a pedir el aviso de pago de la sesión, `invalidar.ts`). También `useRelojServidor`, `useBuscarTenants` y los de la pestaña Avisos (`usePoliticaCobros`, `useGuardarPolitica`, `useGuardarExcepcionPolitica`) |
| Interfaz | `src/features/cobros/store.ts` | **Zustand, solo estado de interfaz**: pestaña, filtros, página, panel del cliente abierto (y con qué pestaña), ventana de los recordatorios y modal abierto. **Un store por ámbito** (`cobrosUiEmpresa` y `cobrosUiTenants`, de `crearCobrosUi()`); `useCobrosUi(selector)` lee el del ámbito en que se pinta. Los modales guardan ids, nunca copias de un cobro. Los dos se reinician al cambiar de sesión (los ids son de una empresa) |
| Ámbito | `src/features/cobros/ambito.ts`, `ambitos.ts` | El contexto (`AmbitoCobrosContext`, `useAmbitoCobros`) y los dos ámbitos armados (`AMBITO_EMPRESA`, `AMBITO_TENANTS`): servicio, claves, store de interfaz y los pocos textos que cambian (`TextosAmbito`) |
| Pantalla | `src/features/cobros/CobrosView.tsx` | `CobrosView` (empresa) y `CobrosTenantsView` (plataforma) ponen su ámbito en el contexto y pintan el mismo cuerpo: dashboard, pestañas (Cobros / Recordatorios; la plataforma suma Clientes y Avisos y bloqueo), panel y modales; al salir de la vista cierra el modal y el panel |
| Componentes | `src/features/cobros/components/` | `DashboardCobros`, `ListadoCobros` (`FiltrosCobros` + `TablaCobros`), `ClientePanel` (`HistorialCobros`, `ConfigClienteForm`), `RecordatoriosSection`, `CobroFormModal`, `PagoFormModal`, `MotivoModals` (cancelar y anular pago), `RecordatorioFormModal`, `ElegirClienteModal`, `DirectorioTenants` (la pestaña Clientes de la plataforma), `QuitarClienteModal` ("No es cliente"), `AvisosBloqueoTab` (la pestaña Avisos de la plataforma) con `ExcepcionPoliticaModal`, `SelectorCliente` y `TenantCombobox` (el buscador del ámbito), `EstadoCobroBadge`, `ModalesCobros` |
| Utilidades | `format.ts`, `directorio.ts`, `formatPolitica.ts`, `clave.ts`, `reloj.ts` | Textos, tonos y la regla del vencimiento (sin React); los filtros y contadores del directorio de tenants; las etiquetas, el borrador de los ajustes y la excepción de la pestaña Avisos; clave de idempotencia (UUID); la hora de RD a partir de la que manda el servidor |
| Estilos | `src/styles/cobros.css` | Lo que `styles.css` no trae (barras de antigüedad, listas, método de pago, avisos, capa de los modales sobre el panel) |

Los **clientes** se reutilizan: en una empresa, `ClientCombobox` (el buscador de siempre, a través de `SelectorCliente`) elige el
cliente en el formulario de cobro, en el filtro de la tabla y en "Cobro mensual de un cliente". No hay un módulo de clientes nuevo.

Se tocaron tres componentes compartidos, siempre con una prop opcional que no cambia nada para quien no la pasa:
`Modal` (`bloqueado`: no se cierra mientras se guarda; la X lleva `aria-label`), `Drawer` (`cerrarConEscape`) y
`Tabs` (`role="tablist"`/`tab`, se opera con el teclado).

## Decisiones de la pantalla

- **El estado de un cobro no se calcula aquí**: lo manda la API (derivado del saldo, el vencimiento y la fecha de
  hoy en hora de RD). La web solo le pone color (`TONO_ESTADO`): azul pendiente, ámbar parcial, rojo vencido,
  verde pagado, gris cancelado. Un vencido con abonos sigue "Vencido" y lleva además una pastilla "Parcial"
  (`EstadoCobroBadge`); el filtro **Parcial** lista todo lo que tiene abonos y todavía debe, venza o no.
- **Dinero en centavos** (`centavosDeTexto`, `aCentavos`): nada de sumar floats. El campo de monto acepta
  `1500`, `1,500.50`, `RD$ 1,500`; más de 2 decimales no pasan.
- **Pago**: el formulario lee el cobro de ahora (saldo real), no una copia vieja; el monto no pasa del saldo ni la
  fecha es de mañana. Genera **una clave de idempotencia por apertura del formulario**: si la respuesta se
  pierde y se repite con los mismos datos, la API devuelve el mismo pago en vez de registrar otro. Si la API dice
  que esa clave ya es de otra operación (otro monto, un pago que se anuló, otro cobro), el formulario cambia de
  clave: lo que se mande después es un pago distinto.
- **Al completarse un cobro** el aviso dice qué pasó con el del mes siguiente (`siguiente_motivo`): se generó (y, si
  nació vencido, que ya está vencido), el cliente no tiene cobro mensual, lo tiene apagado, o ya existía
  (`textoSiguiente`).
- **Un guardado en curso no se interrumpe**: los modales usan `bloqueado` mientras guardan (ni la X, ni Escape, ni
  tocar fuera, ni Cancelar), y un formulario solo cierra **su** modal (`cerrarModal(modal)`), no otro que se abrió
  después. Cerrar y reabrir a medio guardar creaba otra clave y podía duplicar un pago parcial.
- **Los formularios no se desmontan por un refetch fallido**: solo un error **sin dato** impide abrir un cobro.
  Con dato (la red se cayó al refrescar) el formulario sigue, con un aviso de que los datos pueden estar viejos;
  desmontarlo borraba lo escrito. Las mutaciones invalidan la caché también al fallar (un 409 o un tiempo agotado
  dejan datos viejos en pantalla).
- **Un formulario espera el primer dato fresco al abrirse** (`useDetalleParaFormulario`): toma su estado inicial al
  montarse (el monto por defecto de un pago, los campos de una edición) y, con el dato viejo de la caché (de antes de
  cancelar o reabrir el cobro, del pago de otro usuario), arrancaba con valores que ya no valen: al pagar un cobro recién
  reabierto el monto salía en RD$ 0.00, y guardar una edición habría pisado el cambio de otro.
- **Hora de RD, no la del navegador**: el dashboard trae `hoy` y `ahora` del servidor; `useRelojServidor` los lee de
  la caché y les suma el tiempo transcurrido. La fecha de un pago y la hora de un recordatorio salen de ahí: un
  usuario de soporte en otra zona horaria ya no ve su fecha "de mañana" rechazada.
- **Vencimiento sugerido** al crear un cobro: la API manda el periodo, el monto y el vencimiento sugeridos de la
  configuración del cliente (`sugerido` del panel); lo que la persona toca ya no se pisa, y el vencimiento sin
  tocar sale del día del cliente y del periodo que hay en el formulario. `vencimientoDe` repite la regla del
  servidor (día 31 → último día del mes corto) solo para mostrar la fecha antes de guardar.
- **Dentro del panel del cliente** (un `Drawer`, z-index 101) no se usa el menú desplegable (z-index 90 quedaría
  detrás): las acciones son botones de ícono, y los modales abiertos desde el panel van dentro de
  `.cobros-capa-modal` para quedar encima. Con un modal abierto el panel no responde a Escape (`cerrarConEscape`).
- **"Cobro mensual de un cliente"** abre el panel del cliente en la pestaña *Cobro mensual*; el panel avisa cuando el
  cobro mensual está activo pero el cliente no tiene ningún cobro abierto (nada se generará solo).
- **Recordatorios por cliente**: una fila por cliente (lo que debe vencido y por vencer, su último recordatorio, si
  toca otro). *Anotar* lo registra en su cobro más urgente, pero cuenta para el cliente entero. Solo un registro: la
  pantalla lo dice, Fiscalpoint no envía WhatsApp ni correos. La ventana (7, 15 o 30 días) vive en el store: la usan la
  sección y el contador de la pestaña. Si la API corta la lista (`truncado`), la pantalla lo avisa.
- **Filtros**: lo que se escribe (nombre, periodo, fechas) queda en el campo y solo un valor completo y válido llega al
  servidor; una fecha a medias no dispara una consulta que fallaría. "Limpiar filtros" también borra la búsqueda.
- **Navegación**: "Nueva › Cobro" manda un objeto nuevo en cada clic (`CobrosView` actúa sobre la señal, no sobre un
  booleano), así que el alta se abre también la segunda vez.
- **Accesibilidad**: el interruptor de "generar el cobro del mes siguiente" es un botón `role="switch"`, los pagos de
  un cobro se abren con un botón (`aria-expanded`), las pestañas se operan con el teclado y los avisos llevan el
  texto en el color del tema (el color semántico solo en el fondo, el filo y el ícono: 4.5:1 de contraste o más).

## Cobros de tenants (la pantalla de soporte)

Segunda pantalla con el **mismo cuerpo** que Cobros, para lo que **la plataforma** le cobra a las empresas que usan Fiscalpoint
(`api-gratex/docs/modules/cobros.md`, "Cobros de tenants"). Vista `cobros-tenants`, item **Cobros de tenants** en *Administración*
(justo después de la Bitácora), solo para cuentas de soporte (`acceso_global`).

- **Un ámbito, no dos copias.** `CobrosView` y `CobrosTenantsView` ponen su ámbito (`AMBITO_EMPRESA` / `AMBITO_TENANTS`) en un contexto y
  todo lo de abajo (hooks, filtros, panel, formularios) lo lee. Cambia el servicio (`/api/cobros` o `/api/cobros-tenants`), la raíz de las
  claves de caché, el store de interfaz y unos pocos textos (`TextosAmbito`); el resto de la pantalla habla de "cliente" en las dos.
- **Nada se mezcla.** El id de un cliente de una empresa y el de un tenant son ids de tablas distintas: por eso cada ámbito tiene su store
  (filtros, panel, modal), sus claves de caché y su frescura (`'cobros-tenants'` es volátil, como `'cobros'`). Los dos stores se reinician al
  cambiar de sesión.
- **El buscador de tenants** (`TenantCombobox`, vía `SelectorCliente`) reemplaza al de Clientes en el formulario de cobro, en el filtro de la
  tabla y en "Cobro mensual de una empresa": consulta `GET /api/cobros-tenants/clientes?query=&limite=`, trae a todas (las activas primero) con una
  línea de detalle (`detalleTenant`: RNC, si es de integración, el ambiente si no es producción, si está inactiva y si ya tiene cobro mensual).
- **La pestaña Clientes es el directorio de tenants y es lo que se ve al entrar** (`DirectorioTenants`; `AmbitoCobros.directorio` solo es
  `true` en la plataforma, y su store abre en esa pestaña). Sin ella, quien cobra no veía a sus tenants hasta que tuvieran un cobro: la tabla de
  cobros empieza vacía. Cada fila trae la empresa (nombre, RNC y lo que sale de lo normal: integración, certificación, inactiva), su cobro mensual
  (monto, día, activo; o "Sin configurar"), lo que debe (pendiente y vencido, con los días de atraso), su próximo vencimiento, y los botones
  **Configurar** (abre su panel en *Cobro mensual*) o **Nuevo cobro**, más un menú; un clic en la fila abre su historial. La búsqueda por nombre o
  RNC la hace el servidor (`useDirectorioTenants`, con demora al teclear, hasta 500 empresas por respuesta: con más, un aviso pide afinar la
  búsqueda); los filtros rápidos (**Con saldo**, **Vencidos**, **Sin cobro mensual**, con su contador) y el tipo de empresa (**Con base propia** /
  **De integración**: la mayoría de las de integración se crearon solo para certificar) se aplican aquí (`directorio.ts`, sin React). El pie suma
  lo que deben las empresas de la lista, en centavos. Los contadores y la lista salen de la misma consulta que el contador de la pestaña.
- **"No es cliente": quitar de la lista sin borrar.** No todos los tenants son clientes (varios se crearon solo para certificar, o son de
  prueba), y uno con e-CF emitidos no se puede borrar: las llaves foráneas lo impiden y se perdería su historial fiscal. El menú de cada fila
  trae **No es cliente (quitar de la lista)** (`QuitarClienteModal`: motivo opcional de hasta 150 caracteres, `PUT
  /api/cobros-tenants/clientes/{id}/excluido`): la empresa sale de la lista, de los contadores y de los buscadores (el del formulario de cobro
  y el del filtro), pero **sigue existiendo** con todo lo suyo. Si hay alguna marcada aparece **Mostrar las que no son clientes (N)**: las trae
  atenuadas, con su motivo, y **Volver a la lista** (botón y menú; `useExcluirTenant`) la devuelve. Con cobros abiertos o con su cobro mensual
  activo la API responde 409 (`TIENE_COBROS_ABIERTOS` / `CONFIG_ACTIVA`) y el modal muestra su texto: hay que cobrarlos o desactivar el cobro
  mensual primero. El directorio pide siempre las marcadas (`excluidos=1`, cada una trae `excluido` y `motivo_exclusion`) y la pantalla decide
  si las muestra (`clientesDelDirectorio`, `contarExcluidos` y `filtrarDirectorio` con `conExcluidos`, en `directorio.ts`); los buscadores
  no las piden. Quedan en la bitácora de la API como `EXCLUDE` / `INCLUDE`.
- **Solo soporte, sin fail-open.** `NavItem.soloAccesoGlobal` (`navSoloAccesoGlobal`, `puedeVerItem`, `debeSalirDeVista`): sin
  `acceso_global: true` en la sesión no se muestra el item (ni a un admin, ni con todos los módulos), y quien llegue por otro camino (la vista
  guardada en el navegador) es sacado al dashboard. Es solo comodidad: el servidor responde 403 a quien no tiene el acceso global. El acceso
  global **no** da el módulo `cobros` de las empresas (son cuentas por cobrar distintas).
- **Orden de despliegue**: las migraciones master 021 (cobros de tenants) y 022 (`cobro_excluidos`, de "No es cliente") y la API van antes que la
  web; sin ellas la pantalla muestra el error de la API (y con la API vieja el directorio falla: `excluido` y `motivo_exclusion` son parte
  obligatoria del contrato de cada tenant).

## Aviso de vencimiento (el banner y la pestaña Avisos y bloqueo)

La plataforma le avisa a cada empresa **tipo app** que su suscripción está por vencer o vencida con un **banner dentro de la app**
(`api-gratex/docs/modules/cobros.md`, "Aviso de vencimiento"). No se envía correo ni WhatsApp. Dos piezas del lado web:

- **El banner de la empresa** (`src/features/avisoPago/`, montado en `App.tsx` entre la barra superior y el contenido; lo ve cualquier empresa, no
  solo soporte). `useAvisoPago` consulta `GET /api/aviso-pago` (`src/api/avisoPago.ts`, validado con `avisoPagoSchema`) al entrar, cada 5 minutos y al
  volver a la ventana, sin reintentos. Si una consulta de fondo falla se conserva el último aviso bueno; sin dato (cargando, un error en la primera
  consulta, una respuesta que no encaja) no se pinta nada. Lo que cambia el aviso en Cobros de tenants (un pago, una anulación, un cobro, los
  ajustes, una excepción) lo vuelve a pedir al terminar la acción (`invalidarTrasAccion`; solo en el ámbito de la plataforma, `cambiaElAvisoDePago`):
  soporte que está dentro de la empresa ve quitarse el banner sin recargar, y el resto de sus usuarios lo ven en su siguiente consulta.
  `AvisoPagoBanner` pinta el mensaje que ya trae redactado el servidor, como **texto** (nunca como HTML). El banner **no se puede cerrar**, en ningún
  nivel (pedido del dueño, 2026-12-15): no tiene botón ni recuerda nada en el navegador, y solo lo quita un pago (el servidor deja de mandarlo y la
  web deja de pintarlo en la siguiente consulta). **Va siempre en rojo**, sea cual sea el nivel (pedido del dueño, 2026-12-15): el texto va en
  `--text` y el rojo se ve en el fondo (`--danger-soft`), el borde y el icono de 20 px (`--danger`; en `aviso-pago.css`, `--danger` sobre su fondo
  suave no llega a 4.5:1 en el tema claro, y al icono solo se le pide 3:1). `scripts/test-aviso-pago.ts` lo prueba sin navegador: que no hay botón de
  cerrar, que lo que cambia el aviso lo vuelve a pedir, el contrato con los avisos reales, el texto sin HTML, el cableado y el contraste del texto y
  del icono en los dos temas.
- **La pestaña Avisos y bloqueo** de Cobros de tenants (`AvisosBloqueoTab`, solo la plataforma, después de Recordatorios; `pestanaVisible` en `store.ts` la
  descarta, como a Clientes, en una pantalla sin directorio). Arriba, los **ajustes generales**: el interruptor «Mostrar el banner», «Días antes del
  vencimiento» (1 a 30), el texto (hasta 500 caracteres; vacío usa el por defecto, que se muestra de ayuda junto a la lista de marcadores `{cuando}`,
  `{vence}`, `{bloqueo}`, `{bloqueo_desde}` y `{gracia}`) y **Guardar**, apagado mientras no haya cambios o los días no valgan. Solo se manda lo que
  cambió (`PUT /api/cobros-tenants/politica`) y un error de la API (422) se muestra con su texto. Abajo, la tabla **Empresas (hoy …)** con cada
  empresa tipo app: ambiente, vencimiento, nivel de pago (Al día / Por vencer / Vencido / Bloqueada, en verde, azul, ámbar y rojo; el banner de la empresa va siempre en rojo) y su
  **excepción**. **Excepción…** abre `ExcepcionPoliticaModal` (Avisar: lo general / sí / no, lo del bloqueo —ver la sección siguiente— y un motivo opcional; **Quitar excepción** manda las cinco claves en
  `null`: `PUT /api/cobros-tenants/clientes/{id}/politica`). La pestaña guarda solo el id de la empresa que se edita: el modal recibe su fila de ahora.
  Las etiquetas, el borrador del formulario y la excepción son funciones puras de `formatPolitica.ts`. El texto por defecto y los topes se copian del
  servidor; `scripts/test-cobros-tenants.ts` (sección 14) compara ese texto con la respuesta real (`politica.json`) para que no se separen.
- **Orden de despliegue**: la migración master 027 (`cobro_politica`) y la API van antes que la web. Con la web nueva y la API sin la migración el banner
  no sale (la API responde «no mostrar») y los ajustes de soporte fallan con el error de la API.
- **Solo la edición completa**: la edición Express es otro front (otra rama) y no monta este banner.

## Bloqueo de la emisión (la pestaña Avisos y bloqueo y el banner del bloqueo)

La plataforma puede **bloquear la emisión de e-CF** a una empresa tipo app que no paga (`api-gratex/docs/modules/cobros.md`, "Bloqueo de la emisión"; el
candado vive en la API, dentro de `ECFEmissionService::emitir`). **Viene apagado**: hoy no se bloquea a nadie. Solo cuenta en el ambiente `ecf`
(producción): las empresas en pruebas o certificación nunca se bloquean. Del lado web son cuatro piezas:

- **El bloque «Bloqueo de la emisión»** de la pestaña (`AvisosBloqueoTab`, componente `AjustesGenerales`): el interruptor «Bloquear la emisión si no se
  paga», los «Días de gracia» (0 a 60; el bloqueo empieza al día siguiente del último día de gracia, contado siempre desde el vencimiento) y el mensaje de
  bloqueo (hasta 500 caracteres; vacío usa el por defecto, con los mismos marcadores que el texto del aviso). El aviso y el bloqueo comparten **un solo
  formulario y un solo Guardar**: lo que se escribe en una tarjeta no se pierde al guardar la otra. Solo se manda lo que cambió.
- **Encender el bloqueo, o acortar sus días de gracia, pide confirmación** (`requiereConfirmarBloqueo`): antes de guardar, `useSimularBloqueo` pide a la API
  `GET /api/cobros-tenants/politica?bloqueo_activo=1&dias_gracia=N`, que calcula con esos números (y no guarda nada) a quién dejaría sin poder emitir
  ahora mismo, y `ConfirmarBloqueoModal` lo dice con los nombres (`empresasQueSeBloquean`, `textoConfirmarBloqueo`; si nadie quedaría bloqueado, también lo
  dice). El `PUT` solo se hace al confirmar: Cancelar, la X o un error de la simulación no guardan nada. Apagar el bloqueo o alargar la gracia se guarda sin
  preguntar. La simulación es una lectura (`useSimularBloqueo` no invalida la caché).
- **La tabla y la excepción**: la tabla Empresas suma la columna **Se bloquearía** (desde cuándo se bloquearía a esa empresa con los ajustes de hoy;
  «No aplica» si no está en producción; `textoSeBloquearia`) y el nivel **Bloqueada** sale en rojo. El modal de la excepción (ahora «Excepción del aviso y
  del bloqueo») suma **Bloquear** (lo general / siempre / nunca), **Días de gracia propios** (en blanco, los de lo general) y **Prórroga hasta** (una fecha
  desde hoy: hasta ese día, inclusive, no se la bloquea). El `PUT` de la excepción manda siempre las **cinco** claves (`avisar`, `bloquear`,
  `dias_gracia`, `prorroga_hasta`, `motivo`): lo que el modal no toca viaja igual que estaba (una prórroga que ya venció no se reenvía) y **Quitar
  excepción** las manda todas en `null`. Un `PUT` con menos de cinco claves lo rechaza la API con un 422.
- **El banner del bloqueo**: a una empresa bloqueada, `GET /api/aviso-pago` le dice nivel `bloqueada` y `AvisoPagoBanner` lo pinta igual que cualquier aviso
  (siempre en rojo), pero con `role="alert"`, ícono de alerta y **sin botón de cerrar** (`puedeCerrarse` solo deja cerrar el aviso previo). El mensaje es el texto de bloqueo que ya trae
  redactado el servidor, como **texto**. Al intentar emitir, la API responde 502 con ese mismo texto y la pantalla lo muestra como un error normal: el
  formulario de facturas solo trata un 502 como emisión incierta cuando la respuesta trae `factura_id` (`src/features/invoices/enVuelo.ts`), y un bloqueo
  no deja ninguna factura (el candado corre antes de reservar el e-NCF) y su respuesta no trae `factura_id`.
  El 502 trae además `"codigo": "EMISION_BLOQUEADA_PAGO"` y `humanizar` (`src/api/errores.ts`, `CODIGO_EMISION_BLOQUEADA`) lo muestra **tal cual**, sin pasarlo
  por el filtro de textos técnicos: soporte escribe el texto a su gusto y el filtro reescribiría una dirección con `https://`, un texto que empieza en
  minúscula o uno que junta las palabras ID y XML («Si sigue pasando, avisa a soporte»). Los gastos no llevan ese código: el aviso de un gasto nuevo bloqueado
  (`createGasto`, `src/api/gastos.ts`) y el `422` del envío de uno «Por emitir» pasan por el filtro, y un texto que el filtro reescriba llega como el mensaje
  genérico de gastos; el banner rojo muestra siempre el texto completo. Se prueba en `scripts/check-errores.ts`.
- **Orden de despliegue**: el mismo del aviso (la migración master 027 ya trae las columnas del bloqueo). La API va antes que la web: los esquemas exigen
  `bloqueo_activo`, `bloqueo_dias_gracia`, `bloqueo_texto`, `texto_bloqueo_efectivo` y, por empresa, `bloquearia_desde`, `bloqueo_desde`, `bloqueada` y
  `efectivo`; con la web primero la pestaña mostraría «una respuesta que no entendemos». En la API, `CobroBloqueoEmision.php` se sube antes que
  `ECFEmissionService.php`, `gastoModel.php` y `PosVenta.php`.
- **Pruebas**: `scripts/test-cobros-tenants.ts` (secciones 13 a 15: contrato con las respuestas reales, simulación, topes y textos copiados del servidor,
  las funciones de `formatPolitica.ts` y el cableado de la pestaña) y `scripts/test-aviso-pago.ts` (sección 6: la pantalla del bloqueo leída como texto; y el
  banner, siempre en rojo, en las secciones 1 a 5).

## Pruebas

```bash
node scripts/test-cobros.ts          # contrato, formularios, formato, reloj, store y navegación (sin navegador)
node scripts/test-cobros-tenants.ts  # el ámbito de tenants: contrato (con el directorio y "No es cliente"), rutas, claves, un store por ámbito, navegación solo para soporte y filtros del directorio; el aviso de vencimiento y el bloqueo: contrato, rutas, servicio, la simulación, las funciones puras y la pestaña Avisos y bloqueo
node scripts/test-vocabulario.ts      # el vocabulario: lo que se lee en pantalla dice «suscripción», nunca «mensualidad» (mira los textos con el compilador de TypeScript, no los comentarios)
node scripts/test-aviso-pago.ts       # el banner de la empresa (siempre en rojo, también el del bloqueo): reglas, contrato con los avisos reales, texto sin HTML, cableado y contraste; y la pantalla del bloqueo leída como texto
node_modules/.bin/tsc --noEmit
node_modules/.bin/eslint src scripts
npm run build
```

`scripts/test-cobros.ts` valida las **respuestas reales del modelo de la API** (`scripts/fixtures/cobros/*.json`)
contra los esquemas Zod: si la API cambia de forma y el esquema no, falla ahí. Para regenerar los fixtures, en
`api-gratex` (con `pdo_sqlite`):

```bash
php -d extension=php_pdo_sqlite.dll tools/test_cobros.php --fixtures=<ruta de fiscalo-react>/scripts/fixtures/cobros
php -d extension=php_pdo_sqlite.dll tools/test_cobros_tenants.php --fixtures=<ruta de fiscalo-react>/scripts/fixtures/cobros-tenants
php -d extension=php_pdo_sqlite.dll tools/test_cobros_politica.php --fixtures=<ruta de fiscalo-react>/scripts/fixtures/cobros-tenants
```

Los tenants de `scripts/fixtures/cobros-tenants/` son inventados (nombres y RNC de mentira): el repo es público.

> `npm run lint` (`eslint .`) también revisa `ds-bundle/` (el bundle del sistema de diseño), que ya fallaba antes
> de Cobros; `eslint src scripts` es lo que cubre el código de la app.

> **Orden de despliegue**: los esquemas exigen los campos nuevos de la API (`siguiente_motivo`, `ahora`, `clientes`,
> `truncado`). Se sube primero la API (con las migraciones aplicadas) y después la web; con la web primero, las
> pantallas de Cobros mostrarían "una respuesta que no entendemos" hasta que se suba la API.
