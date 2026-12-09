import { Dropdown, Icon, MenuItem } from '@/components/ui'
import type { AgrupacionVentas } from '@/api'
import { VISTAS_MAS, VISTAS_PRINCIPALES, vistaMasActiva } from '@/lib/ventasReporte'

/* FISCALO — Reportes > Ventas: las vistas como pestañas. Cinco a la vista y las otras siete en «Más ▾»; cuando la
   activa es una de las siete, el botón dice su nombre para que se sepa dónde se está. Lleva el mismo marcado y el
   mismo teclado que `Tabs` de `@/components/ui`, que no sirve tal cual porque no admite un menú entre sus pestañas. */
export function VentasPestanas({
  activa, onCambiar,
}: {
  activa: AgrupacionVentas
  onCambiar: (id: AgrupacionVentas) => void
}) {
  const mas = vistaMasActiva(activa)
  return (
    <div className="tabs" role="tablist">
      {VISTAS_PRINCIPALES.map((v) => (
        <div
          key={v.id}
          className={'tab' + (activa === v.id ? ' on' : '')}
          onClick={() => onCambiar(v.id)}
          role="tab"
          aria-selected={activa === v.id}
          tabIndex={0}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onCambiar(v.id) } }}
        >
          {v.etiqueta}
        </div>
      ))}
      <Dropdown
        align="left"
        width={220}
        trigger={
          <button
            type="button"
            role="tab"
            aria-haspopup="menu"
            aria-selected={mas !== null}
            className={'tab tab-mas' + (mas ? ' on' : '')}
          >
            {mas ? mas.etiqueta : 'Más'}
            <Icon name="chevron-down" size={14} />
          </button>
        }
      >
        {VISTAS_MAS.map((v) => (
          <MenuItem key={v.id} icon={activa === v.id ? 'check' : undefined} onClick={() => onCambiar(v.id)}>
            {v.etiqueta}
          </MenuItem>
        ))}
      </Dropdown>
    </div>
  )
}
