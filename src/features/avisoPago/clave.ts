// La clave de TanStack Query del aviso de pago de la empresa de la sesión (GET /api/aviso-pago). Va aparte del hook para que quien cambia lo que
// el aviso dice (los cobros de la plataforma) pueda pedirlo de nuevo sin importar el hook ni el componente.
// Sin React ni '@/…': scripts/test-aviso-pago.ts lo carga con node tal cual.
export const CLAVE_AVISO_PAGO = ['aviso-pago'] as const
