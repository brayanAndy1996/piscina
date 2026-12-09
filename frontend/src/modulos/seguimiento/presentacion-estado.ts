import type { EstadoSolicitud } from '@aquagestion/contratos';
import { CalendarX, Check, Clock, type ComponenteIcono, TriangleAlert, X } from '../../componentes/iconos';

/**
 * Cómo se ve cada estado de la solicitud en el seguimiento (spec 021d, criterio 141; DT-64): el ícono decorativo de la insignia y el color
 * del borde superior de la tarjeta. El texto y el color de la insignia siguen en `ESTADO_EN_PALABRAS` (`lib/estado-solicitud.ts`), que
 * comparten el panel y la bandeja. «Comprobante en revisión» no lleva ícono: su insignia lleva el punto que late (`latido`).
 */
export const PRESENTACION_ESTADO: Readonly<Record<EstadoSolicitud, { icono: ComponenteIcono | null; borde: string }>> =
  {
    PENDIENTE_PAGO: { icono: Clock, borde: 'border-t-4 border-t-atencion' },
    EN_VERIFICACION: { icono: null, borde: 'border-t-4 border-t-informacion' },
    CONFIRMADA: { icono: Check, borde: 'border-t-4 border-t-exito' },
    PAGO_RECHAZADO: { icono: TriangleAlert, borde: 'border-t-4 border-t-atencion' },
    VENCIDA: { icono: CalendarX, borde: 'border-t-4 border-t-pizarra' },
    CANCELADA: { icono: X, borde: 'border-t-4 border-t-pizarra' },
  };
