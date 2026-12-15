import { Btn, Icon } from '@/components/ui'
import type { Proveedor } from '@/types/domain'
import { TEXTO_MARCA } from './aplicadorDeLectura'
import { contenidoDelAvisoGasto, marcaDeCampoGasto, type CampoGasto, type LecturaAplicadaGasto } from './aplicadorDeLecturaGasto'

/* Lectura de un ticket o recibo por foto (spec api-gratex docs/specs/lectura-factura-gastos.md, entrega B).
   El aviso que queda sobre el formulario después de leer un ticket: qué se llenó, qué no y por qué, y quién es el proveedor.
   Los textos salen de `contenidoDelAvisoGasto` (aplicadorDeLecturaGasto.ts), no se arman aquí.

   Copia deliberada de LecturaFacturaAviso (el de las compras): su texto está fijado por pruebas y no se toca. Un gasto no cambia
   el tipo de comprobante, y trae un texto más: las líneas que la persona ya había escrito y no se tocaron.

   «Ver foto» abre en otra pestaña el archivo local (`blob:`): no sale del navegador salvo en la petición de lectura.
   «Deshacer lectura» devuelve lo que la lectura tocó. La X cierra el aviso y deja lo llenado.
   `proveedorActual` es el proveedor que muestra el formulario ahora: con él se advierte si no es el del papel. */
export function LecturaGastoAviso({ leida, proveedorActual, onDeshacer, onAgregar, onCerrar }: {
  leida: LecturaAplicadaGasto | null
  proveedorActual: Proveedor | null
  onDeshacer: () => void
  onAgregar: () => void
  onCerrar: () => void
}) {
  if (leida === null) return null
  const c = contenidoDelAvisoGasto(leida, proveedorActual)
  return (
    <div className="card card-pad mt-md" role="status" style={{ background: 'var(--info-soft)', borderColor: 'transparent' }}>
      <div className="row between gap-md" style={{ alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <span className="fw6">{c.titulo}</span>
        <div className="row gap-sm" style={{ alignItems: 'center' }}>
          <a className="btn btn-ghost btn-sm" href={c.fotoUrl} target="_blank" rel="noopener noreferrer">
            <Icon name="eye" />Ver foto
          </a>
          <Btn variant="secondary" size="sm" icon="history" onClick={onDeshacer}>Deshacer lectura</Btn>
          <Btn variant="ghost" size="sm" icon="x" onClick={onCerrar} aria-label="Cerrar el aviso de la lectura" title="Cerrar" />
        </div>
      </div>

      <div className="text-sm" style={{ marginTop: 6 }}>
        {c.resumen && <div>{c.resumen}</div>}
        {c.sinSeguridad.length > 0 && (
          <div style={{ marginTop: 4 }}>
            <span className="fw6">{c.encabezadoSinSeguridad}</span>
            <ul style={{ margin: '2px 0 0', paddingLeft: 20 }}>
              {c.sinSeguridad.map((linea, i) => <li key={`${i}-${linea}`}>{linea}</li>)}
            </ul>
          </div>
        )}
        {c.lineas && <div style={{ marginTop: 4 }}>{c.lineas}</div>}
        {c.montos && <div style={{ marginTop: 4 }}>{c.montos}</div>}
        {c.avisos.map((aviso, i) => <div key={`${i}-${aviso}`} style={{ marginTop: 4 }}>{aviso}</div>)}
        {c.proveedor && (
          <div className="row gap-sm" style={{ marginTop: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            {c.proveedor.tipo === 'buscando' && <Icon name="loader" size={14} className="spin" />}
            <span>{c.proveedor.linea}</span>
            {c.proveedor.puedeAgregar && (
              <Btn variant="secondary" size="sm" icon="user-plus" disabled={leida.agregando} onClick={onAgregar}>
                {leida.agregando ? 'Agregando…' : 'Agregar a mis proveedores'}
              </Btn>
            )}
          </div>
        )}
        {c.proveedorDistinto && (
          <div className="row gap-sm fw6" style={{ marginTop: 4, alignItems: 'flex-start' }}>
            <span style={{ color: 'var(--warning)', display: 'inline-flex', marginTop: 2 }}><Icon name="alert-circle" size={14} /></span>
            <span>{c.proveedorDistinto}</span>
          </div>
        )}
        {leida.errorAgregar && (
          <div className="err-msg" role="alert"><Icon name="alert-circle" size={13} />{leida.errorAgregar}</div>
        )}
        {c.nombreEnPapel && <div className="muted" style={{ marginTop: 6 }}>{c.nombreEnPapel}</div>}
        {c.quedan && <div className="text-xs muted-3" style={{ marginTop: 6 }}>{c.quedan}</div>}
      </div>
    </div>
  )
}

/**
 * La marca junto a la etiqueta de un campo que la lectura miró: «leído de la foto» (discreta) si lo llenó con confianza alta;
 * «Revísalo» si lo llenó con confianza media, y «Escríbelo tú» si lo dejó para la persona (las dos con insignia de aviso). Sin
 * lectura, o si la persona ya cambió el campo, no pinta nada. `enCelda`: va dentro de la celda de una tabla, debajo del campo.
 */
export function MarcaLecturaGasto({ leida, campo, actual, enCelda = false }: {
  leida: LecturaAplicadaGasto | null
  campo: CampoGasto
  actual: unknown
  enCelda?: boolean
}) {
  const marca = marcaDeCampoGasto(leida, campo, actual)
  if (marca === null) return null
  const izquierda = enCelda ? 0 : 8
  const marcaVista = marca === 'leido'
    ? <span className="text-xs muted-3" style={{ marginLeft: izquierda, fontWeight: 400 }}>{TEXTO_MARCA.leido}</span>
    : <span className="badge badge-warning" style={{ marginLeft: izquierda }}>{TEXTO_MARCA[marca]}</span>
  return enCelda ? <div style={{ marginTop: 3 }}>{marcaVista}</div> : marcaVista
}
