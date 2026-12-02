// Toggle y checkbox controlados.
import type { HTMLAttributes, KeyboardEvent } from 'react'
import { Icon } from './Icon'

export interface SwitchProps {
  on: boolean
  onChange?: (value: boolean) => void
  /**
   * Nombre accesible. Con él el interruptor es un `role="switch"`: se alcanza con Tab y se cambia con Espacio o Enter.
   * Sin él queda como siempre (un adorno junto a un texto que ya lo nombra).
   */
  label?: string
}
export function Switch({ on, onChange, label }: SwitchProps) {
  const alternar = () => onChange?.(!on)
  const a11y: HTMLAttributes<HTMLSpanElement> = label === undefined ? {} : {
    role: 'switch',
    'aria-checked': on,
    'aria-label': label,
    tabIndex: 0,
    onKeyDown: (e: KeyboardEvent<HTMLSpanElement>) => {
      if (e.key !== ' ' && e.key !== 'Enter') return
      e.preventDefault() // el Espacio, si no, desplaza la página
      alternar()
    },
  }
  return <span className={'switch' + (on ? ' on' : '')} onClick={alternar} {...a11y}></span>
}
export function Checkbox({ on, onChange }: Omit<SwitchProps, 'label'>) {
  return (
    <span
      className={'checkbox' + (on ? ' on' : '')}
      onClick={(e) => { e.stopPropagation(); onChange?.(!on) }}
    >
      {on && <Icon name="check" size={12} />}
    </span>
  )
}
