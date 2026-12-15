# Módulo de Gastos

Gestiona los gastos de la empresa en dos categorías:

1. **Gastos Menores** — pagos del personal (peajes, suministros). Tipo `E43`.
2. **Facturas de Proveedores** — comprobantes emitidos por la empresa a proveedores (`E41`, `E47`) y comprobantes de Crédito Fiscal recibidos del proveedor (`E31`, `B01`).

La empresa actúa como **emisor** para `E41/E43/E47` (el sistema genera la secuencia interna) y como **receptor** para `E31/B01` (el usuario digita el NCF que entregó el proveedor).

---

## Mapa de categorías y tipos

| categoria | tipo_gasto permitidos | NCF DGII | es_auto_emisión | NCF de dónde sale |
|---|---|---|---|---|
| `gastos_menores` | `E43` | 13 | **true** | secuencia interna (ncfModel) |
| `facturas_proveedores` | `E41` | 11 | **true** | secuencia interna (ncfModel) |
| `facturas_proveedores` | `E47` | 17 | **true** | secuencia interna (ncfModel) |
| `facturas_proveedores` | `E31` | 01 | false | lo digita el usuario |
| `facturas_proveedores` | `B01` | 01 | false | lo digita el usuario |
| `facturas_proveedores` | `E33` | 03 | false | lo digita el usuario (Nota de Débito recibida) |
| `facturas_proveedores` | `E34` | 04 | false | lo digita el usuario (Nota de Crédito recibida) |

Notas (E33/E34): el proveedor las emite contra una compra previa, por eso entran
como **recibidas** (el usuario digita el NCF). La Nota de Débito (03) y la Nota de
Crédito (04) existen también del lado de ingresos (`/api/facturas`); aquí se
registran cuando llegan **de un proveedor**.

`es_auto_emision` se **deriva** del `tipo_gasto` en el servidor (no se confía en el cliente):
tipos emitidos por la empresa = `E41, E43, E47`. El resto se considera recibido.

Combinación inválida → `400`. Ej:
`El tipo de comprobante E41 no se puede usar en gastos menores. Elige otro.`

---

## Endpoints

Base: `/api/gastos`. Todas las rutas requieren token vía `AuthMiddleware`
(`X-API-KEY: <token>` o `Authorization: Bearer <token>`).

| Método | Ruta | Acción |
|---|---|---|
| `GET` | `/api/gastos` | Lista paginada (`?page`, `?pageSize`, `?query`, `?categoria`) |
| `GET` | `/api/gastos/{id}` | Un gasto con sus líneas |
| `GET` | `/api/gastos?id={id}` | Igual que el anterior |
| `GET` | `/api/gastos/stats` | Estadísticas de gastos |
| `GET` | `/api/gastos/{id}/estado` | Consulta estado del e-CF en DGII (auto-emision) |
| `GET` | `/api/gastos/{id}/xml` | XML firmado del e-CF emitido |
| `POST` | `/api/gastos` | Crear un gasto |

Otros métodos → `405`.

### Parámetros de la lista
- `page` (default 1), `pageSize` (default 10)
- `query` — busca en `ncf`, `rnc_proveedor`, `nombre_proveedor`, `tipo_gasto`
- `categoria` — filtra por `gastos_menores` o `facturas_proveedores`

La lista también filtra por **ambiente activo** (`DGII_ECF_ENVIRONMENT`), igual que el resto de endpoints e-CF.

---

## Cuerpo del POST

### Campos
| Campo | Requerido | Notas |
|---|---|---|
| `categoria` | sí | `gastos_menores` \| `facturas_proveedores` |
| `tipo_gasto` | sí | debe estar permitido para la categoría |
| `rnc_proveedor` | sí | RNC/Cédula. En Compras (11/E41) = proveedor informal |
| `nombre_proveedor` | sí | |
| `ncf` | solo si recibido (E31/B01) | el que entregó el proveedor. En auto-emisión se ignora y se genera |
| `items[]` | sí (≥1) | líneas del gasto |
| `fecha` | no | default: hoy (`Y-m-d`) |
| `subtotal` | no | default: suma de `subtotal` de los items |
| `itbis` | no | default: suma de `itbis_amount` de los items |
| `total` | no | default: `subtotal + itbis` |
| `user_id` | no | default: el del token |

### Línea (item)
| Campo | Requerido | Notas |
|---|---|---|
| `description` | sí | (también acepta `descripcion`) |
| `amount` | sí | precio unitario (también `precio_unitario`) |
| `quantity` | no | default 1 (también `cantidad`) |
| `subtotal` | no | default `amount * quantity` |
| `itbis_amount` | no | default 0 |

---

## Ejemplos

### 1. Gasto Menor (E43 — auto-emisión)
La empresa emite, el sistema genera la secuencia. **No** se manda `ncf`.

```http
POST /api/gastos
X-API-KEY: <tu-token>
Content-Type: application/json

{
  "categoria": "gastos_menores",
  "tipo_gasto": "E43",
  "rnc_proveedor": "00112345678",
  "nombre_proveedor": "Juan Perez (peajes)",
  "fecha": "2026-06-03",
  "items": [
    { "description": "Peaje Las Americas", "amount": 60, "quantity": 2 },
    { "description": "Suministros oficina", "amount": 350, "quantity": 1 }
  ]
}
```
Total calculado = 470.

### 2. Factura de Proveedor (E31 — recibida)
Crédito Fiscal recibido. **Sí** se manda el `ncf` del proveedor.

```http
POST /api/gastos
X-API-KEY: <tu-token>
Content-Type: application/json

{
  "categoria": "facturas_proveedores",
  "tipo_gasto": "E31",
  "ncf": "E310000000123",
  "rnc_proveedor": "131880681",
  "nombre_proveedor": "Suplidora XYZ SRL",
  "fecha": "2026-06-03",
  "items": [
    { "description": "Materiales de construccion", "amount": 1000, "quantity": 1, "itbis_amount": 180 }
  ]
}
```
subtotal = 1000, itbis = 180, total = 1180.

### curl
```bash
# Gasto menor
curl -X POST http://localhost/api/gastos \
  -H "X-API-KEY: TU_TOKEN" -H "Content-Type: application/json" \
  -d '{"categoria":"gastos_menores","tipo_gasto":"E43","rnc_proveedor":"00112345678","nombre_proveedor":"Juan Perez","items":[{"description":"Peaje","amount":60,"quantity":2}]}'

# Factura proveedor
curl -X POST http://localhost/api/gastos \
  -H "X-API-KEY: TU_TOKEN" -H "Content-Type: application/json" \
  -d '{"categoria":"facturas_proveedores","tipo_gasto":"E31","ncf":"E310000000123","rnc_proveedor":"131880681","nombre_proveedor":"Suplidora XYZ","items":[{"description":"Materiales","amount":1000,"quantity":1,"itbis_amount":180}]}'
```

---

## Registrar desde la web

Gastos y Compras se registran en una **página**, no en un modal: el botón «Registrar gasto» / «Registrar compra» del
listado, o **Nueva ▸ Gasto menor / Compra** en la barra de arriba (vistas `gasto-nuevo` y `compra-nueva`, código en
`src/features/expenses/GastoFormView.tsx`). Al guardar vuelve al listado y abre el detalle del comprobante recién creado
(payload `gasto-creado`, de un solo uso): «atrás» y «adelante» del navegador no lo reabren.

La página tiene dos tarjetas: **Comprobante** (tipo, tipo de costos y gastos, NCF, proveedor y fecha) y **Monto**.

### E31 «solo el total»

Un E31 recibido ya trae su detalle en la factura del proveedor, así que por defecto la tarjeta Monto pide solo el **total**,
el **ITBIS** (opcional) y si es **servicio o bien** (el 606 los declara en campos distintos). Viaja como **una línea**:
`Factura <NCF>`, cantidad 1, unidad `43`, importe = total − ITBIS e `itbis_amount` = ITBIS, de modo que el API recalcula
exactamente el mismo total. No lleva producto, así que **no mueve inventario**.

- **Detallar líneas** pasa a las líneas (con productos del catálogo e inventario) y **Solo el total** regresa; cada modo
  conserva lo que se escribió y solo cuenta el que está a la vista. Los demás tipos (E41, E43, E47, E33, E34) siempre llevan líneas.
- Reglas (`src/features/expenses/montoTotal.ts`): el total es mayor que 0; el ITBIS es 0 o más y menor que el total (vacío = 0);
  ambos admiten hasta 2 decimales (un monto con más se rechaza: redondearlo cambiaría lo que la persona escribió).

### «Emitir a la DGII» y el botón verde

Con la bandera `gastos_envio_diferido` en `GET /api/branding` (el API ya sabe guardar un comprobante sin enviarlo), los tipos
que Fiscalpoint emite —**E41, E43 y E47**— muestran el interruptor **Emitir a la DGII**, encendido por defecto. Un E31, E33 o
E34 lo emite el proveedor (o no se emite aquí): no lleva interruptor y se registra como siempre.

- **Encendido:** «Registrar y enviar» asigna el e-NCF y envía el comprobante a la DGII, como antes.
- **Apagado:** el botón dice «Registrar sin enviar» y el comprobante queda **Por emitir** (`PENDIENTE_EMISION`), sin e-NCF y
  sin tocar la numeración; viaja `emitir: false` en el POST (si el esquema no lo dejara pasar, el comprobante saldría enviado
  contra lo pedido: `createGastoSchema` lo conserva y `scripts/test-gasto-envio-diferido.ts` lo vigila). Sin un rango de
  numeración se puede guardar igual: el aviso solo dice que para enviarlo hará falta uno (Configuración › Numeraciones e-CF).
  Tras guardar, el formulario **comprueba la respuesta** (`avisoSiNoQuedoSinEnviar`): si el API no lo dejó «Por emitir» (uno
  anterior ignora `emitir: false` y envía), no dice «sin enviar»: avisa con todas sus letras que **sí se envió** (con el e-NCF y
  que no se deshace), en un error que dura 12 s, y vuelve a leer la bandera (`['branding']`).
- **Botón verde «Enviar a la DGII»** (`src/features/expenses/EnviarGastoBtn.tsx`): sale en la lista, junto al estado de cada
  fila **Por emitir** (E41/E43/E47, sin NCF ni track id), y en el pie del detalle. Pide una **confirmación** («Se asignará un
  e-NCF y se enviará… No se puede deshacer.», con el foco en «Cancelar»), es de acción única (un doble clic no gasta dos e-NCF) y
  llama a `POST /api/gastos/{id}/emitir`. Con la respuesta 200 el aviso **sigue a lo que contestó la DGII**
  (`avisoTrasEnviar`), porque el API responde 200 también cuando el e-NCF ya está gastado y la DGII no lo aceptó: en verde
  «Enviado a la DGII · e-NCF» si quedó aceptado, en proceso o enviado; si la DGII **rechazó** el comprobante, un error («La DGII
  rechazó el comprobante… No se puede enviar de nuevo»); y **sin veredicto** claro (estado Error), una advertencia («…no lo
  envíes de nuevo: avisa a soporte»). Después recarga lo de gastos. Si falla muestra el texto del API tal cual: 409 (ya
  enviado, otro envío en curso, o el envío está apagado en ese servidor), 422 (no llegó a la DGII: sigue «Por emitir») o 502
  («no lo envíes de nuevo: avisa a soporte»: la DGII pudo recibirlo).
- Sin la bandera (API sin actualizar) no hay interruptor ni botón verde y la página se comporta como antes.

### Leer una factura de una foto (IA)

En **Registrar compra** (no en un gasto menor) hay una tarjeta **Leer de una foto**: se sube la foto o el PDF de la factura
del proveedor y el formulario se rellena con lo que lee la IA. Es una ayuda para no teclear, no un dato confiable: la
persona lo revisa contra el papel antes de registrar. Diseño y decisiones: `docs/specs/lectura-factura-foto.md` del repo del API.

- **Bandera.** La tarjeta sale solo con `lectura_factura_foto: true` en `GET /api/branding` (`useLecturaFactura()`). El API la
  pone en `true` si hay un proveedor de IA configurado en el servidor, la función no está apagada y la empresa está en el piloto
  (`IA_LECTURA_EMPRESAS`).
  Sin ella (API sin actualizar, sin llaves o empresa fuera del piloto) la página se comporta como antes.
- **Archivo.** JPG, PNG, WebP o PDF (sin `capture`: en el teléfono se elige cámara o galería). Las imágenes se reducen en el
  navegador a 2000 px de lado y se re-codifican en JPEG (calidad de 0.85 hasta 0.5 y, si hace falta, menos píxeles) hasta pesar
  1.5 MB o menos; re-codificar quita el EXIF y el GPS del teléfono (`src/lib/fotoFactura.ts`). Un PDF viaja tal cual y, si pasa
  de 1.5 MB, se explica y se sugiere una foto. El servidor decide el tipo por el contenido, no por la extensión.
- **Estados.** Preparando la imagen → «Leyendo la factura… puede tardar hasta 30 segundos», con **Cancelar** (tope de 75 s) →
  listo o error. Hay una sola lectura activa a la vez; cancelar no deja error y lo que llegue tarde se descarta
  (`lectorDeFacturas.ts`).
- **Qué se rellena** (`aplicarLectura`, `lecturaFactura.ts`, función pura probada en Node): un dato se rellena si el servidor lo
  validó y su confianza es alta o media. Con **media** queda marcado «Revísalo»; con **alta**, «leído de la foto» (la marca
  desaparece si la persona cambia el campo). Un dato dudoso o inválido queda como estaba y el aviso lo dice en «Sin seguridad
  (escríbelo tú)», con su «Posible: …».
  - **«Escríbelo tú».** Todo campo del formulario que la lectura miró y no rellenó (e-NCF y fecha de un comprobante recibido;
    total, ITBIS y servicio o bien en el modo «solo el total») lleva esa marca junto a su etiqueta, porque lo que muestra
    parecería leído: la fecha sigue siendo la de hoy y un ITBIS en blanco vale 0 en el 606. La marca sale en cuanto la persona
    escribe algo en el campo, al deshacer la lectura o al cerrar el aviso (`paraEscribir` en `aplicarLectura`;
    `valoresAlLeer` y `marcaDeCampo` en `aplicadorDeLectura.ts`).
  - **Tipo:** si el e-NCF leído es E31, E33 o E34 y el formulario está en otro tipo (la compra abre en E41), cambia por el mismo
    camino que un cambio a mano y el aviso lo cuenta.
  - **e-NCF y fecha:** solo en un comprobante recibido (E31, E33, E34); en un E41 o E47 el número lo asigna la empresa.
  - **Total, ITBIS y servicio o bien:** solo en el modo «solo el total» de un E31, y los montos solo si las cifras cuadran y la
    factura no trae otros cargos (propina legal, ISC…), que el formulario no separa y entrarían en la base del 606. Si no, el
    aviso dice qué se leyó y por qué no se usó, y la persona los escribe. En E33, E34 o con «Detallar líneas» se muestran de
    referencia («Total leído: RD$ 1,180.00»).
  - **Una cifra imposible no rellena ninguna.** Si el servidor manda `cuadre.estado = 'cifra_invalida'` (se leyó un total en
    cero, o un ITBIS mayor que el posible para ese total), no se rellena ni el total ni el ITBIS: una cifra que no puede ser
    deja en duda a la otra y un ITBIS en blanco vale 0. El aviso nombra la cifra con el motivo del servidor y muestra lo leído.
    Un `cuadra` que viene con una cifra inválida se contradice y se trata igual. Distinto es lo que simplemente no se leyó
    (`sin_subtotal`): ahí se rellena lo que sí se leyó, siempre con «Revísalo».
  - **Nunca** «Tipo de Costos y Gastos» (campo 3 del 606): es una decisión fiscal de la persona.
- **Deshacer.** Una lectura nueva reemplaza lo que había en esos campos y su aviso. **Deshacer lectura** devuelve el tipo y los
  campos que la lectura tocó a como estaban justo antes de leer (aunque la persona los haya editado después) y el proveedor
  solo si lo eligió la lectura. La **X** del aviso lo cierra y deja lo llenado. «Ver foto» abre el archivo local (`blob:`) en
  otra pestaña: la imagen no sale del navegador salvo en la petición de lectura.
- **Proveedor** (`proveedorDeLectura.ts`). Con el RNC leído se busca entre los proveedores propios y se elige solo si el RNC es
  exactamente el mismo; si la persona eligió a otro mientras se buscaba, se respeta lo suyo y el aviso lo dice. Si no está, se
  consulta la DGII y el aviso muestra «RNC … · razón social (DGII). No está en tus proveedores» con **Agregar a mis
  proveedores** (un clic de la persona, nunca automático); si la consulta falla, dice por qué y se elige a mano. Siempre se
  muestra también el nombre que dice la factura, para compararlo. Si el formulario sigue mostrando a un proveedor con otro RNC
  que el de la factura (una segunda foto, o uno elegido antes) y la lectura no encontró al de la factura entre los propios, el
  aviso lo advierte; la advertencia sigue al proveedor de ahora y desaparece cuando la persona lo corrige.
- **Errores.** Los textos del servidor llegan tal cual (la ruta no cuenta como escritura en `api/errores.ts`: leer no guarda
  nada): «Se acabaron las lecturas por foto de este mes (N). Registra la compra a mano.» (429), «La lectura por foto no está
  disponible ahora. Registra la compra a mano.» (503), «Esta función no está activada para tu empresa.» (403), «Elige una foto
  o un PDF de la factura.» (400), «El archivo pesa demasiado (máximo N MB).» (413), «Solo se leen fotos (JPG, PNG o WebP) y
  PDF.», «Por ahora solo se leen fotos (JPG, PNG o WebP). Sube una foto de la factura.» (cuando ningún proveedor de IA del
  servidor lee PDF) y «No parece una factura con comprobante fiscal.» (422) y «No pude leer este documento. Prueba con una
  foto más clara o regístralo a mano.» (502). Un fallo no toca el formulario ni el aviso anterior.
- **Privacidad.** Junto al botón: «Para leerla, la imagen se envía a un servicio de inteligencia artificial de un tercero.
  FiscalPoint no la guarda.» El texto no nombra al proveedor: el servidor puede leer con varios y cambiarlos sin tocar la
  pantalla. Cuando quedan 10 lecturas del mes o menos, el aviso dice «Te quedan N lecturas este mes».
- **Pruebas.** `scripts/test-lectura-factura.ts` (reglas, archivo, proveedor, cliente y errores) y
  `scripts/test-lectura-factura-pantalla.ts` (lector, aplicador, textos del aviso y cableado de los componentes: Node no corre
  JSX, así que los `.tsx` se vigilan por su código fuente) corren sin React ni red.

### Leer un ticket o una factura de una foto en un gasto menor (IA)

En **Registrar gasto** (gasto menor, E43) hay otra tarjeta **Leer de una foto**, hermana de la de la compra: «Subir foto o PDF de
la factura o ticket». Lee el comprobante y rellena **una línea** del gasto, para no teclear; la persona lo revisa contra el papel
antes de registrar. Diseño y decisiones: `docs/specs/lectura-factura-gastos.md` del repo del API.

- **Bandera.** La tarjeta sale solo con `lectura_factura_gasto: true` en `GET /api/branding` (`useLecturaGastoActiva()`) y solo
  en un gasto menor. El API la calcula con la misma regla que `lectura_factura_foto` (proveedor de IA configurado, función no
  apagada y empresa en el piloto `IA_LECTURA_EMPRESAS`): comparten llaves, piloto y **el mismo cupo del mes**. Sin ella (API sin
  actualizar, sin llaves o empresa fuera del piloto) el formulario se comporta como antes.
- **Petición.** La misma ruta, `POST /api/gastos/leer-factura`, con el campo multipart `perfil=gasto` (`leerGastoFoto`,
  `formularioLectura(archivo, nombre, 'gasto')`): el mismo archivo, la misma reducción de fotos y los mismos errores que la
  compra. Si el API es anterior y no conoce `perfil`, lee con las reglas de la compra (con NCF y fecha, sin concepto): esa
  respuesta se descarta (`comoLecturaGasto`) y la persona ve «No se pudo leer la factura. Registra el gasto a mano.» en vez de un
  formulario a medias.
- **Qué se rellena** (`aplicarLecturaGasto`, `lecturaGasto.ts`, función pura probada en Node). Un dato cuenta si el servidor lo
  validó y su confianza es alta o media (con **media** queda «Revísalo»; con **alta**, «leído de la foto»; la marca desaparece si
  la persona cambia el campo):
  - **Una sola línea:** concepto, importe, cantidad 1, unidad «Unidad» (43) y servicio o bien. Si el servicio o bien no se leyó
    con seguridad, se conserva el de la línea (de fábrica, servicio) y queda «Escríbelo tú».
  - **Importe = el total del papel, ITBIS = 0.** El e-CF de un gasto menor (E43) no lleva ITBIS (su esquema solo trae monto
    exento y total), así que el ITBIS impreso **no se separa**. Si el papel lo trae, el aviso lo dice: «El papel trae ITBIS
    (RD$ 744.30). Un gasto menor va sin ITBIS: puse el total completo como importe.»
  - **Cuándo no se rellena el importe:** si el total no se leyó con seguridad; si el servidor dice que las cifras no cuadran o que
    una cifra no puede ser (un total en cero, un ITBIS mayor que el posible); o si el documento trae otros cargos (propina legal,
    ISC…) que el formulario no separa. El aviso dice qué se leyó y por qué no se usó («Total leído: RD$ …») y la persona lo
    escribe; un total que no se pudo leer sale en «Sin seguridad (escríbelo tú)» con su «Posible: …». Sin subtotal impreso
    (un ticket simple) el total se rellena igual.
  - **Proveedor:** como en la compra: con el RNC leído se busca entre los proveedores propios y se elige solo si el RNC es el mismo;
    si no está, se consulta la DGII y el aviso ofrece **Agregar a mis proveedores** (un clic de la persona, nunca automático). Al
    elegirlo se enciende «Información del proveedor (opcional)» si estaba apagada. Siempre se muestra «En el papel dice: «…»».
    Una segunda foto que no elige a ningún proveedor (un ticket sin RNC) no le quita al formulario el que eligió la primera, pero el
    aviso lo advierte: «El proveedor elegido («…», RNC …) viene de una foto anterior y esta no lo confirma. Revisa que sea el de
    este comprobante.» (solo mientras el formulario siga mostrándolo; no sale si la lectura lo elige de nuevo, si su RNC es el del
    proveedor ni si la persona lo cambió o lo quitó). Es solo del gasto: la compra se comporta como antes.
  - **Nunca:** el e-NCF (lo asigna el sistema), la fecha (la pone el servidor al registrar), el «Tipo de Costos y Gastos» (campo 3
    del 606: decisión fiscal de la persona) ni el interruptor de emisión a la DGII.
  - **«Escríbelo tú».** Cada dato que la lectura miró y no rellenó lleva esa marca (junto a su campo, bajo la celda en la línea):
    la línea se ve vacía o con el valor de fábrica y parecería leída. Sale al escribir en el campo, al deshacer o al cerrar el
    aviso (`paraEscribir`; `marcaDeCampoGasto` en `aplicadorDeLecturaGasto.ts`).
- **Cuándo no toca las líneas.** Si la persona ya escribió algo en ellas (un producto, una descripción, un importe o un ITBIS), no
  se tocan: el aviso lo dice y muestra lo leído como referencia («Ya hay algo escrito en las líneas del gasto, así que no las
  toqué. Concepto leído: «…» · Total leído: RD$ …»); del formulario solo se aplica el proveedor. Una segunda foto **sí reemplaza**
  la línea mientras siga siendo exactamente la que escribió la lectura anterior.
- **Deshacer.** **Deshacer lectura** devuelve las líneas a como estaban justo antes de leer, pero **deja las que la persona
  agregó después de leer**: quita solo la línea que escribió la lectura (se reconoce por su id, con lo que la persona le haya
  editado) y, si ya hay otras líneas de la persona, no vuelven las vacías de antes (`lineasAlDeshacer` en `lecturaGasto.ts`); si no
  agregó nada, vuelven exactamente las de antes. Devuelve también el interruptor «Información del proveedor» si lo encendió la
  lectura y el proveedor solo si lo eligió la lectura. La **X** del aviso lo cierra y deja lo llenado. Tras deshacer, cerrar el aviso o salir de la pantalla el
  formulario ya no recuerda qué escribió la lectura: lo que quedó en las líneas se trata como de la persona y una foto nueva no lo
  reemplaza. «Ver foto» abre el archivo local (`blob:`) en otra pestaña.
- **Privacidad y cupo.** El mismo texto junto al botón que en la compra (la imagen se envía a un servicio de IA de un tercero;
  FiscalPoint no la guarda; no nombra al proveedor) y el mismo aviso «Te quedan N lecturas este mes» cuando quedan 10 o menos.
- **Código.** `lecturaGasto.ts` (reglas y textos), `aplicadorDeLecturaGasto.ts` (el perfil del gasto sobre el núcleo
  `aplicadorDeLectura.ts`, que la compra comparte sin cambios; avisos y marcas), `useLecturaGasto.ts`, `LecturaGastoPanel.tsx` y
  `LecturaGastoAviso.tsx`, cableados en `GastoFormView.tsx` junto al bloque de la compra.
- **Pruebas.** `scripts/test-lectura-gasto.ts` (reglas, sin React ni red) y `scripts/test-lectura-gasto-pantalla.ts` (el núcleo con un
  perfil de gasto, el aplicador, los textos del aviso y el cableado de los componentes por su código fuente). Los scripts de la
  compra no cambian.

### Al salir y al guardar

- Con algo escrito (NCF, proveedor, tipo de costo, líneas o montos), salir (menú, «Cancelar» o «atrás») pregunta antes de perderlo.
  No ofrece «Dejar como borrador».
- **Registrar** es de acción única: un doble clic emitiría dos e-CF y quemaría un número en la DGII.

---

## Emisión a DGII (auto-emision)

Los gastos que **emite la empresa** (E41/E43/E47) se envían a la DGII como e-CF real,
reusando el mismo pipeline de facturas (`ECFEmissionService`: build XML → firmar →
token → enviar). Los **recibidos** (E31/B01/E33/E34) solo se registran — ya los
emitió el proveedor.

### Guard de seguridad — `DGII_ECF_EMISSION_ENABLED`
La emisión real solo corre si la variable de entorno `DGII_ECF_EMISSION_ENABLED=true`.

- **`false` / ausente (default)**: los auto-emision se guardan como
  `estado_dgii = PENDIENTE_EMISION`, **sin llamar a DGII ni consumir secuencia**. La
  respuesta incluye un `aviso`. Protege el ambiente de producción `ecf`.
- **`true`**: emite de verdad (probar primero en `testecf`/`certecf`).

### Estados (`estado_dgii`)
`REGISTRADO` (recibido) · `PENDIENTE_EMISION` (guard apagado) · `ENVIADO` ·
`ACEPTADO` · `ACEPTADO_CONDICIONAL` · `RECHAZADO` · `EN_PROCESO` · `NO_ENCONTRADO` ·
`ERROR` (falló la emisión; se guarda igual para trazabilidad). La respuesta `201` trae un
`aviso` en español llano para el usuario (el caso que él puede resolver, como el rango
e-NCF agotado, o un texto genérico); el detalle técnico queda en `respuesta_dgii` y en el log.

### Consultar estado / XML
```
GET /api/gastos/{id}/estado   -> consulta DGII por track_id + NCF, actualiza el registro
GET /api/gastos/{id}/xml      -> XML firmado (Content-Type: application/xml)
```

### Mapeo gasto → e-CF
`rnc_proveedor`→`comprador.rnc`, `nombre_proveedor`→`comprador.razon_social`.
E43 (Gastos Menores) se emite **sin comprador** y `rnc_proveedor` es opcional.
El ITBIS por línea se calcula del `indicador_facturacion` (1=18%, 2=16%, 3/4=0) si
no se envía `itbis_amount`.

## Estadísticas — `GET /api/gastos/stats`

Análogo a `GET /api/facturas/stats`, pero sobre la tabla `gastos`. Cada comprobante
usa su propio tipo: `E41` (Compras/11), `E43` (Gastos Menores/13), `E47` (Pagos
Exterior/17), `E31`/`B01` (Crédito Fiscal/01 recibido). Filtra por ambiente activo.

Devuelve:
- `resumen` — `total_gastos`, `monto_total`, `subtotal_total`, `itbis_total`, `tipos_distintos`, `primer_gasto`, `ultimo_gasto`
- `por_tipo` — por `tipo_gasto`: `total`, `monto_total`, `subtotal_total`, `itbis_total`, `auto_emitidos`, `recibidos`, `nombre`
- `por_categoria` — por `categoria`: `total`, `monto_total`, `itbis_total`, `nombre`
- `por_mes` — últimos 12 meses: `mes`, `total`, `monto_total`
- `secuencias` — solo tipos auto-emitidos (`E41/E43/E47`): `type`, `secuencia_actual`, `total_emitidos`, `nombre`
- `ambiente_activo`

```json
{
  "status": true,
  "data": {
    "resumen": { "total_gastos": 12, "monto_total": 45200.00, "subtotal_total": 39800.00, "itbis_total": 5400.00, "tipos_distintos": 3, "primer_gasto": "2026-01-05", "ultimo_gasto": "2026-06-03" },
    "por_tipo": [
      { "tipo_gasto": "E31", "total": 4, "monto_total": 20000.00, "subtotal_total": 17000.00, "itbis_total": 3000.00, "auto_emitidos": 0, "recibidos": 4, "nombre": "Factura de Crédito Fiscal (01)" },
      { "tipo_gasto": "E41", "total": 5, "monto_total": 18000.00, "subtotal_total": 16000.00, "itbis_total": 2000.00, "auto_emitidos": 5, "recibidos": 0, "nombre": "Comprobante de Compras (11)" },
      { "tipo_gasto": "E43", "total": 3, "monto_total": 7200.00, "subtotal_total": 6800.00, "itbis_total": 400.00, "auto_emitidos": 3, "recibidos": 0, "nombre": "Comprobante para Gastos Menores (13)" }
    ],
    "por_categoria": [
      { "categoria": "facturas_proveedores", "total": 9, "monto_total": 38000.00, "itbis_total": 5000.00, "nombre": "Facturas de Proveedores" },
      { "categoria": "gastos_menores", "total": 3, "monto_total": 7200.00, "itbis_total": 400.00, "nombre": "Gastos Menores" }
    ],
    "por_mes": [ { "mes": "2026-06", "total": 2, "monto_total": 5000.00 } ],
    "secuencias": [
      { "type": "E41", "secuencia_actual": 5, "total_emitidos": 5, "nombre": "Comprobante de Compras (11)" },
      { "type": "E43", "secuencia_actual": 3, "total_emitidos": 3, "nombre": "Comprobante para Gastos Menores (13)" },
      { "type": "E47", "secuencia_actual": 0, "total_emitidos": 0, "nombre": "Comprobante para Pagos al Exterior (17)" }
    ],
    "ambiente_activo": "ecf"
  }
}
```

> Nota INGRESOS vs GASTOS: `/api/facturas/stats` cubre lo que la empresa **emite al
> vender** (01/E31, 02/E32, 15/E45, 14/E44, 16/E46, 03/E33, 04/E34). `/api/gastos/stats`
> cubre lo que **justifica costos** (01/E31 recibido, 11/E41, 13/E43, 17/E47,
> 03/E33, 04/E34 recibidas). Notas de Débito/Crédito aparecen en ambos lados.

## Respuestas

### Éxito (POST) → `201`
Ejemplo de gasto auto-emision **con el guard apagado** (default en producción):
`estado_dgii = PENDIENTE_EMISION`, `ncf = null` y un `aviso`. Con el guard en `true`
el `ncf` sería el e-NCF asignado y `estado_dgii` el devuelto por DGII (`ENVIADO`/`ACEPTADO`…),
más `track_id` y `codigo_seguridad`.

```json
{
  "status": true,
  "data": {
    "id": 1,
    "categoria": "gastos_menores",
    "tipo_gasto": "E43",
    "ncf": null,
    "rnc_proveedor": null,
    "nombre_proveedor": "Juan Perez (peajes)",
    "fecha": "2026-06-03",
    "subtotal": "470.00",
    "itbis": "0.00",
    "total": "470.00",
    "es_auto_emision": 1,
    "estado_dgii": "PENDIENTE_EMISION",
    "track_id": null,
    "codigo_seguridad": null,
    "ambiente": "ecf",
    "user_id": 3,
    "items": [
      { "id": 1, "description": "Peaje Las Americas", "amount": "60.00", "quantity": 2, "subtotal": "120.00", "itbis_amount": "0.00", "indicador_facturacion": 4, "indicador_bien_servicio": 2 }
    ],
    "aviso": "El gasto se guardó, pero no se envió a la DGII porque el envío de comprobantes electrónicos está desactivado. No se usó ningún número de comprobante."
  }
}
```

### Errores
| Código | Cuándo |
|---|---|
| `401` | token ausente o inválido |
| `404` | `GET /api/gastos/{id}` no existe |
| `405` | método no soportado |
| `422` | falta `categoria`, `tipo_gasto`, `rnc_proveedor`, `nombre_proveedor` o `items` |
| `400` | `tipo_gasto` no permitido para la categoría, falta `ncf` en recibido, NCF ya registrado para ese proveedor, o fallo al guardar (la bitácora guarda el detalle técnico; el `error` es texto para el usuario) |

Formato de error: `{ "status": false, "error": "<mensaje>" }`.

---

## Detalles de implementación

### Archivos
| Archivo | Rol |
|---|---|
| `db/migrations/007_add_gastos_module.sql` | tablas `gastos` + `gasto_items` |
| `db/migrations/008_add_gastos_ecf_emission.sql` | columnas de tracking DGII + indicadores fiscales |
| `src/Models/gastoModel.php` | CRUD + emisión e-CF + stats |
| `src/Controllers/gastosController.php` | GET lista/id/stats/estado/xml, POST |
| `src/Router.php` | case `gastos` |
| `.env.example` | flag `DGII_ECF_EMISSION_ENABLED` |

### Ruta (Router.php)
```php
    case 'gastos':
        // Modulo de Gastos (emitidos 11/13/17 y recibidos 01) - token required
        require_once 'src/Controllers/gastosController.php';
        break;
```
`/api/gastos/{id}/estado` y `/xml` caen en el mismo controlador (el router despacha
por el primer segmento `gastos`).

### Esquema
**`gastos`** (007): `id`, `categoria`, `tipo_gasto`, `ncf`, `rnc_proveedor`,
`nombre_proveedor`, `fecha`, `subtotal`, `itbis`, `total`, `es_auto_emision`,
`ambiente`, `user_id`, `created_at`, `updated_at`.
(008) `estado_dgii`, `track_id`, `codigo_seguridad`, `fecha_emision_dgii`,
`xml_firmado`, `respuesta_dgii`, `secuencia_utilizada`.
UNIQUE `(rnc_proveedor, ncf)`. Índices: `categoria`, `tipo_gasto`, `rnc_proveedor`,
`ambiente`, `estado_dgii`, `track_id`.

**`gasto_items`**: `id`, `gasto_id` (FK → `gastos.id` ON DELETE CASCADE),
`description`, `amount`, `quantity`, `subtotal`, `itbis_amount` + (008)
`indicador_facturacion`, `indicador_bien_servicio`.

### Flujo de emisión
La emisión real reusa `ECFEmissionService::emitir()` — que internamente **dispensa
la secuencia y envía** a DGII. Por eso el modelo, para auto-emision con el guard
encendido, llama `emitir()` **primero** y luego guarda con el resultado (igual que
`facturaController`/`saveFacturaConECF`). Si `emitir()` lanza, el gasto se guarda con
`estado_dgii = ERROR` para trazabilidad.

```php
if (!$esAutoEmision)        return $this->persistGasto($g, $items);     // recibido
if (!$this->emissionEnabled()) { /* PENDIENTE_EMISION, sin DGII */ }
$ecf = $this->emitirGastoDgii(...);   // build + firmar + enviar
// guarda ncf=e_ncf, track_id, estado, codigo_seguridad, xml_firmado
```

### Métodos del modelo
Lectura/CRUD: `getGasto`, `getGastoItems`, `getGastosPaginated`, `getGastosCount`,
`createGasto`, `updateGasto`, `deleteGasto`.
Emisión/e-CF: `getEcfData`, `updateEcfEstado`, `getXmlFirmado`, `getGastosStats`,
`getActiveAmbiente` (+ privados `emissionEnabled`, `emitirGastoDgii`,
`mapItemsForEcf`, `computeTotalesEcf`).
(`updateGasto`/`deleteGasto` existen para CRUD completo; el controlador no los
expone — un e-CF emitido es inmutable, se corrige emitiendo una E34.)

---

## Antes de usar
- Correr las migraciones `db/migrations/007_add_gastos_module.sql` y
  `db/migrations/008_add_gastos_ecf_emission.sql` (007 = registro, 008 = columnas
  de emisión e-CF).
- Para auto-emisión (`E41/E43/E47`): `ncf_sequences` debe tener la fila del tipo en
  el ambiente activo (ya viene de `tools/migration_ncf_ambiente.sql`).
- ⚠️ **Producción `ecf`**: dejar `DGII_ECF_EMISSION_ENABLED=false` hasta probar en
  `testecf`/`certecf`. Con el guard apagado nada se envía a DGII.
- Estilo: sin librerías externas; errores con try-catch; respuestas JSON con
  `http_response_code`; rutas protegidas con `AuthMiddleware`.
