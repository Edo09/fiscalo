// El equipo está habilitado como caja de OTRA empresa que la del usuario que acaba de identificarse
// (POST /api/pos/yo respondió EQUIPO_OTRA_EMPRESA; api-gratex docs/specs/pos.md A5b, decisión 44).
// En vez de dejarlo en un error se le ofrece habilitarlo para su empresa con la sesión que ya tiene
// (HabilitarEquipo le pide la caja; sin el permiso de Punto de venta, lo dice), o volver al PIN (la
// sesión se cierra). A un usuario de soporte no se le ofrece habilitarlo: haría de la PC de un
// cliente una caja de su propia empresa. Se le dice cómo entrar como soporte (el texto del servidor).
import { Btn, Icon } from '@/components/ui'
import { Marca } from './HabilitarEquipo'

interface Props {
  nombre: string
  /** El texto del servidor. */
  mensaje: string
  /** Es de soporte: sin "Habilitar para mi empresa", con el texto del servidor a la vista. */
  soporte: boolean
  onHabilitar: () => void
  onVolver: () => void
}

export function OtraEmpresaView({ nombre, mensaje, soporte, onHabilitar, onVolver }: Props) {
  return (
    <div className="pos-centro">
      <div className="pos-panel">
        <Marca />
        <h1 className="pos-titulo">Este equipo es de otra empresa</h1>
        {soporte ? (
          <>
            <p className="pos-sub">Hola, {nombre}. Esta computadora es caja de una empresa distinta a la de tu sesión.</p>
            <div className="pos-aviso"><Icon name="alert-triangle" size={16} /><span>{mensaje}</span></div>
            <Btn variant="primary" className="pos-boton-grande" onClick={onVolver}>Volver al PIN</Btn>
          </>
        ) : (
          <>
            <p className="pos-sub">
              Hola, {nombre}. Esta computadora está habilitada como caja de otra empresa, no de la tuya. Si ahora
              va a ser caja de tu empresa, habilítala para ella; si no, vuelve y entra con un usuario de esa empresa.
            </p>
            <div style={{ display: 'grid', gap: 10 }}>
              <Btn variant="primary" className="pos-boton-grande" onClick={onHabilitar}>Habilitar este equipo para mi empresa</Btn>
              <Btn className="pos-boton-grande" onClick={onVolver}>Volver al PIN</Btn>
            </div>
            <p className="pos-sub" style={{ margin: '14px 0 0', fontSize: 13, textAlign: 'center' }}>
              Hace falta permiso de Punto de venta en tu empresa.
            </p>
          </>
        )}
      </div>
    </div>
  )
}
