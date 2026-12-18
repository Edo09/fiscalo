# Plantillas de Factura (Representación Impresa) por Tenant

Cada tenant elige cómo se ve su factura PDF: una plantilla predefinida + un
color de acento + su logo. Para clientes que pidan un diseño totalmente a la
medida existe la vía `custom:*` (sección final). La cotización (y el conduce
de mercancía de Ferretería) no sigue esta plantilla: la arma el formato de
cotización del tenant (sección "Cotizaciones: las define el formato, no la
plantilla").

## Arquitectura

- **Motor:** `src/Utils/FacturaPdfGenerator.php`. Dueño de TODO el contenido
  exigido por la norma DGII de Representación Impresa: identificación del e-CF
  (título, e-NCF, fechas), receptor, tabla de items con las 6 columnas
  obligatorias (Cantidad | Descripción | Und. Medida | Precio | ITBIS | Valor),
  totales (Subtotal Gravado / Monto Exento / Total ITBIS / Total), QR del
  timbre + Código de Seguridad + Fecha Firma, NCF Modificado (E33/E34) y la
  paginación "Página X de Y".
- **Plantillas:** `src/Utils/Pdf/` — estrategia de dibujo (`FacturaTemplate`).
  Una plantilla solo decide CÓMO se ve cada bloque; por construcción no puede
  eliminar un elemento obligatorio de la RI.
- **Branding:** `BrandingResolver` lee `master.tenants` (`pdf_template`,
  `pdf_accent_color`, `logo_path`). Sin tenant resuelto (single-tenant) usa
  defaults: `clasico`, sin acento, logo global.

## Plantillas predefinidas

| Nombre | Diseño |
|---|---|
| `clasico` | El diseño histórico: logo izquierda, banda de tabla negra, sello + dos firmas. Default de todos los tenants. |
| `moderno` | Banda de acento a todo lo ancho (logo en recuadro blanco, contacto a la derecha), tabla y fila Total en acento, pie con regla fina sin sello. |
| `compacto` | Logo 45 mm, emisor condensado (Arial Narrow 8pt), cuerpo 8.5pt — más líneas por página. Pie mínimo. |

El acento (`pdf_accent_color`, hex `#RRGGBB`) colorea bandas/rellenos; el color
del texto sobre el acento lo decide `BrandingResolver::contrastText()`
(luminancia YIQ) — siempre legible, el tenant no lo elige.

## API — `/api/branding` (token del tenant; solo multi-tenant)

| Método | Ruta | Body | Notas |
|---|---|---|---|
| GET | `/api/branding` | — | `{template, accent_color, logo_path, has_custom_logo, logo_data_uri, available_templates, cotizacion_formato}`. `cotizacion_formato` (`gratex` \| `ferreteria` \| `estandar`) elige la pantalla de cotización (`src/features/cotizaciones/formatos/`) y, con `ferreteria`, muestra Conduces (`useFormatoTenant()`); los tenants `app` nuevos arrancan en `estandar`; solo lectura, se cambia por SQL en `master.tenants` |
| PUT | `/api/branding` | `{template?, accent_color?}` | 422 si plantilla desconocida o hex inválido. `accent_color: null` limpia. |
| POST | `/api/branding/logo` | multipart `logo` | PNG/JPG real (getimagesize), máx 2 MB. Guarda `logos/<tenant_id>.<ext>`. |
| DELETE | `/api/branding/logo` | — | Borra el logo; vuelve al global. |
| POST | `/api/branding/preview` | `{template?, accent_color?, no_electronica?}` | PDF de muestra base64 (`?format=download`), **sin persistir**. |

La herramienta de operaciones `public/upload_logo.php` (token propio) sigue
funcionando y puede fijar el logo de cualquier tenant (útil en onboarding de
integración). Ambas vías comparten `src/Utils/LogoStorage.php`.

## Cotizaciones: las define el formato, no la plantilla

El cuerpo de la cotización (título, columnas, totales, pie) y su formulario los
define el **formato de cotización** del tenant: `master.tenants.cotizacion_formato`.
Un tenant `app` nuevo arranca en `estandar` (el default de la columna desde la
master 025); `gratex` es lo que significan `NULL`, un nombre desconocido y la
propia Gratex, y `ferreteria` es para FERREHERRAMIENTAS VENTURA. La plantilla de
factura no cambia ese cuerpo:

- **`gratex`:** `CotizacionPdfGenerator.php`, como siempre. De la plantilla del
  tenant solo toma el membrete (`drawCompanyHeader(..., 'cotizacion')`).
  Ya no es el formato de los tenants nuevos: su papel lleva las condiciones y la
  cuenta bancaria de Gratex, así que no sirve para otra empresa.
- **`ferreteria`:** `FerreteriaCotizacionPdf.php`, con el formato de su hoja de
  Excel. Del branding usa solo el logo (`BrandingResolver::logoPath()`): cambiar
  `pdf_template` o `pdf_accent_color` no la cambia.
- **`estandar`:** el formato neutro de las empresas sin formato propio
  (`EstandarFormato.php` y `EstandarCotizacionPdf.php`; spec
  `api-gratex/docs/specs/cotizacion-formato-estandar.md`). Precios SIN ITBIS con
  el ITBIS encima por línea (18% / 16% / 0% / exento) y un descuento opcional
  bajo el Sub-total; Sub-total, ITBIS y Total son los mismos en la pantalla, en
  lo guardado y en el papel (la pantalla usa `totalesFerreteria` con cargos,
  abono y retención en 0: `totalesEstandar` en `estandar/schema.ts`). Código
  `COT-000001`.
  - **Papel:** cabecera con el emisor (solo lo que existe: sin teléfono o correo
    no sale su rótulo), «COTIZACIÓN», el código (o «VISTA PREVIA» antes de
    guardar) y la fecha; «COTIZADO A»; Cant. | Descripción | Precio | ITBIS |
    Importe; totales; «Notas y condiciones» a la izquierda de los totales y
    «Aceptada por (firma y sello)» al pie. Ni una palabra, cuenta o dato de
    Gratex. Del branding usa el logo y el acento (la banda de la tabla; sin
    acento, un neutro oscuro): no usa `pdf_template`.
  - **Notas y condiciones:** texto libre por cotización, hasta 2000 caracteres
    (el backend las limpia: CRLF → LF, extremos recortados; vacías = sin notas).
    Ahí cada empresa escribe sus condiciones de pago, su cuenta y la validez. Un
    PUT las reemplaza: sin `notas` quedan sin ellas. Columna
    `cotizaciones.notas` (migración de tenant 042).
  - **Correo:** «Enviar por correo al guardar» manda `sent_email: true` (solo el
    booleano envía) y la respuesta trae `data.correo = {enviado, aviso}`. Un
    correo que falla no deshace el guardado: la pantalla muestra el éxito, o el
    aviso como advertencia. Un PUT con `sent_email: true` vuelve a enviar; la
    vista previa nunca envía.
  - **Facturar:** e-CF o factura simple, con las mismas conversiones de
    Ferretería (`ferreteriaAFacturaPrefill` / `ferreteriaAFacturaSimplePrefill`).
    Sin Conduce. La factura simple trae además los cargos, el abono y la casilla
    de retención de la cotización a su propio grupo «Cargos y abonos» (solo las
    empresas con esta hoja lo tienen; `GET /api/branding` →
    `factura_simple_ajustes`); la retención la recalcula la factura sobre su
    Subtotal y la pantalla avisa si difiere de la de la cotización. La e-CF no
    copia cargos, retención ni abono (los cargos salen como aviso).
- Una cotización guardada conserva su formato (`cotizaciones.formato`; NULL =
  gratex) aunque el tenant cambie de formato después.
- **Conduce de mercancía (solo `ferreteria`):** el papel que va con la
  mercancía y que firma el cliente (`/api/conduces`) sale del mismo
  `FerreteriaCotizacionPdf.php`, en modo conduce (`documento => 'conduce'`):
  título CONDUCE DE MERCANCÍA, columnas Cantidad | Unidad | Descripción
  mercancías, sin precios ni totales, la cotización de origen (si el conduce
  tiene una: se puede crear sin cotización) y "Recibido por". Como la cotización, del branding usa solo el logo. Un tenant `gratex`
  o `estandar` no tiene conduces: el menú no los muestra y la API responde 422.
- **Frontend:** `src/features/cotizaciones/formatos/` (registro `FORMATOS`: una
  carpeta por formato; `estandar/` trae `schema.ts` —validación, cuerpo y
  resultado del correo— y `EstandarCotizacionForm.tsx`, copia recortada del
  editor de Ferretería). Para
  una cotización nueva, `useCotizacionFormato()` lee `cotizacion_formato` de
  `GET /api/branding`; una guardada se abre con el formulario de su formato.
  En single-tenant ese GET responde 409 y la cotización es `gratex`, igual que
  en el backend. Los conduces viven en `src/features/conduces/`; su página y su
  formulario esperan a `useFormatoTenant()` (ver `docs/roles-permisos.md`,
  "Vistas de un formato de cotización").
- **Se cambia solo por SQL** (no hay pantalla ni `PUT /api/branding` para esto):
  `UPDATE tenants SET cotizacion_formato = 'ferreteria' WHERE id = <id>;` (o
  `'estandar'`). La master 025 pone `estandar` como default de la columna y
  pasa a ese formato a los tenants `app` que estaban en `gratex`, menos Gratex
  (id 1). Volver atrás: `UPDATE tenants SET cotizacion_formato = 'gratex' WHERE
  id IN (...);` devuelve las cotizaciones NUEVAS al papel de Gratex; las ya
  creadas como `estandar` conservan su formato.
- Arquitectura y cómo agregar el formato de otro tenant:
  `api-gratex/docs/modules/cotizaciones-formatos.md`. Contrato del API:
  `api-gratex/docs/api/cotizaciones.md` y, para los conduces,
  `api-gratex/docs/api/conduces.md`.

## Diseños a la medida (`custom:*`)

Cuando un cliente pide su propio formato de factura:

1. **Copiar la base:** `src/Utils/Pdf/Custom/EjemploTemplate.php` →
   `src/Utils/Pdf/Custom/Tenant<id>Template.php` con clase
   `Tenant<id>Template`. Convención de nombre: `custom:tenant<id>` →
   `Tenant<id>Template.php` (snake_case → StudlyCaps + `Template`).
2. **Diseñar** sobreescribiendo los hooks:
   - `drawCompanyHeader($pdf, $emisor, $logoPath, $variant)` — identidad del
     emisor (corre en cada página; `$variant` es `factura` o `cotizacion`; la
     variante `cotizacion` solo la usa el formato `gratex`).
   - `drawFooter($pdf)` — firmas/sello (el motor agrega la paginación después).
   - `drawItemsTableHeader($pdf, $widths, $labels)` — banda de la tabla
     (anchos y etiquetas los fija el motor: no se puede quitar una columna).
   - `drawTotals($pdf, $filas)` — cuadro de totales (filas DGII del motor).
   - `style()` — `body_font_size`, `line_height`, `title_font_size`.
   - `layout()` — `doc_id_y` (inicio del bloque e-NCF/fechas), `table_start_y`
     (el motor lo acota a [36, 120] mm; la zona de totales/QR es intocable).
3. **Activar:** `UPDATE tenants SET pdf_template = 'custom:tenant<id>' WHERE id = <id>;`
   o `PUT /api/branding {"template": "custom:tenant<id>"}` (la API solo acepta
   la custom del propio tenant; las predefinidas son de todos).
4. **Verificar:** el cliente revisa con
   `POST /api/branding/preview {"template": "custom:tenant<id>"}` antes del
   go-live. Checklist DGII: emisor, e-NCF/fechas arriba a la derecha, receptor,
   6 columnas de items, totales, QR + código de seguridad + fecha firma,
   NCF Modificado en notas, "Página X de Y" en multipágina.

Si el archivo custom falta o la clase no extiende `FacturaTemplate`, el motor
cae a `clasico` — una factura siempre se puede imprimir.

## Reglas duras (no negociables)

- Fuentes: solo core de FPDF (Arial/Helvetica/Times/Courier) + la Arial Narrow
  vendorizada (`vendor/fpdf/font/arial-narrow.php`); cargarla con guard
  (`is_file` + try/catch), como hace `CompactoTemplate::narrowFont()`.
- No mover/cubrir/escalar la zona del QR del timbre (y≈205, x=8, 30 mm) ni el
  cuadro de totales (anclado a y=-40): el motor los dibuja en posición fija.
- Texto sobre acento: usar `textOver()` — nunca un color de texto fijo.
- DB: el branding vive en **master** (`tenants`), no en la DB del tenant
  (los tenants tipo `integracion` no tienen DB propia).
