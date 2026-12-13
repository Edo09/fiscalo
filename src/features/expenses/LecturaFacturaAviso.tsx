import { Btn, Icon } from '@/components/ui'
import type { Proveedor } from '@/types/domain'
import { contenidoDelAviso, marcaDeCampo, TEXTO_MARCA, type LecturaAplicada } from './aplicadorDeLectura'

/* Lectura de una factura por foto (spec api-gratex docs/specs/lectura-factura-foto.md, entrega B).
   El aviso que queda sobre el formulario después de leer una factura: qué se llenó, qué no y por qué, y quién es el proveedor.
   Los textos salen de `contenidoDelAviso` (aplicadorDeLectura.ts), no se arman aquí.

   «Ver foto» abre en otra pestaña el archivo local (`blob:`): no sale del navegador salvo en la petición de lectura.
   «Deshacer lectura» devuelve lo que la lectura tocó. La X cierra el aviso y deja lo llenado.
   `proveedorActual` es el proveedor que muestra el formulario ahora: con él se advierte si no es el de la factura. */
export function LecturaFacturaAviso({ leida, proveedorActual, onDeshacer, onAgregar, onCerrar }: {
  leida: LecturaAplicada | null
  proveedorActual: Proveedor | null
  onDeshacer: () => void
  onAgregar: () => void
  onCerrar: () => void
}) {
  if (leida === null) return null
  const c = contenidoDelAviso(leida, proveedorActual)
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
        {c.cambioTipo && <div>{c.cambioTipo}</div>}
        {c.sinSeguridad.length > 0 && (
          <div style={{ marginTop: 4 }}>
            <span className="fw6">{c.encabezadoSinSeguridad}</span>
            <ul style={{ margin: '2px 0 0', paddingLeft: 20 }}>
              {c.sinSeguridad.map((linea, i) => <li key={`${i}-${linea}`}>{linea}</li>)}
            </ul>
          </div>
        )}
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
        {c.nombreEnFactura && <div className="muted" style={{ marginTop: 6 }}>{c.nombreEnFactura}</div>}
        {c.quedan && <div className="text-xs muted-3" style={{ marginTop: 6 }}>{c.quedan}</div>}
      </div>
    </div>
  )
}

/**
 * La marca junto a la etiqueta de un campo que la lectura miró: «leído de la foto» (discreta) si lo llenó con confianza alta;
 * «Revísalo» si lo llenó con confianza media o sin con qué comprobarlo, y «Escríbelo tú» si lo dejó para la persona (las dos con
 * insignia de aviso). Sin lectura, o si la persona ya cambió el campo, no pinta nada.
 */
export function MarcaLectura({ leida, campo, actual }: { leida: LecturaAplicada | null; campo: string; actual: unknown }) {
  const marca = marcaDeCampo(leida, campo, actual)
  if (marca === null) return null
  if (marca === 'leido') return <span className="text-xs muted-3" style={{ marginLeft: 8, fontWeight: 400 }}>{TEXTO_MARCA.leido}</span>
  return <span className="badge badge-warning" style={{ marginLeft: 8 }}>{TEXTO_MARCA[marca]}</span>
}
