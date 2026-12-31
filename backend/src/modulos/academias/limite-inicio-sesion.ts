/**
 * Límite del inicio de sesión de la plataforma: 10 peticiones por conexión cada 60 segundos (DR-3, P-5; clave de conexión de la IP del
 * cliente desde la 027, criterio 19). Lo aplica un middleware de Express que corre antes del lector del cuerpo (criterio 75), con el
 * almacenamiento de `@nestjs/throttler`. No tiene límite de fallos aparte.
 */
export const LIMITE_INICIO_SESION = { name: 'sesion', ttl: 60_000, limit: 10 };

/** Nombre de la regla de la plataforma en el registro técnico (spec 027, criterio 22). */
export const REGLA_PLATAFORMA = 'plataforma';

/**
 * Límites del ingreso a una academia (`POST /api/a/{nombreCorto}/sesion`, spec 027, criterios 11 y 12; DT-6: los valores van en el código,
 * no en el `.env`). Cuentan por clave de conexión, sumando todas las academias: 60 peticiones por minuto, de cualquier resultado, y 10
 * fallos por minuto (un ingreso que no termina en 200). Los valores son propuestas técnicas (P-3), no reglas de negocio.
 */
export const LIMITE_INGRESO = { name: 'ingreso', ttl: 60_000, limit: 60 };
export const LIMITE_FALLOS_INGRESO = { name: 'ingreso-fallos', ttl: 60_000, limit: 10 };

/**
 * Límites por IP de las rutas públicas de `/api/a` (spec 005, criterio 33; DT-7 de 005). Cada regla tiene su contador (`nombre`), que
 * suma todas las academias y cuenta cada petición, sea cual sea su resultado, antes de leer el cuerpo y de buscar la academia. Los
 * patrones son sobre la ruta relativa a `/api/a` (`/delfines/inscripcion`) y no distinguen mayúsculas ni barra final, como el
 * enrutador de Express. El del ingreso (`LIMITE_INICIO_SESION`) no cambia. La foto (`PUT`, 10 por hora, 005b, PB10) y el comprobante (`PUT`, 10 por hora, 007b) tienen el suyo.
 */
export interface LimitePublico {
  readonly nombre: string;
  readonly metodo: 'GET' | 'POST' | 'PUT';
  readonly patron: RegExp;
  /** Ventana en milisegundos. */
  readonly ttl: number;
  readonly limite: number;
  /** `true`: ninguna cookie de sesión la salta, tampoco la de recepción (spec 048b, criterio 32). */
  readonly sinExencion?: boolean;
}

const MINUTO = 60_000;
const HORA = 60 * MINUTO;

export const LIMITES_PUBLICOS: readonly LimitePublico[] = Object.freeze([
  // `GET /api/a/{nombreCorto}` y `GET /api/a/{nombreCorto}/inscripcion` comparten el mismo contador.
  { nombre: 'lectura', metodo: 'GET', patron: /^\/[^/]+\/?$/i, ttl: MINUTO, limite: 60 },
  { nombre: 'lectura', metodo: 'GET', patron: /^\/[^/]+\/inscripcion\/?$/i, ttl: MINUTO, limite: 60 },
  { nombre: 'cotizacion', metodo: 'POST', patron: /^\/[^/]+\/inscripcion\/cotizacion\/?$/i, ttl: MINUTO, limite: 30 },
  { nombre: 'envio', metodo: 'POST', patron: /^\/[^/]+\/inscripcion\/?$/i, ttl: HORA, limite: 10 },
  { nombre: 'consulta', metodo: 'POST', patron: /^\/[^/]+\/solicitudes\/consulta\/?$/i, ttl: MINUTO, limite: 10 },
  // La foto de la solicitud (005b, criterio 33): 10 por hora por conexión, con su propio contador.
  { nombre: 'foto', metodo: 'PUT', patron: /^\/[^/]+\/solicitudes\/foto\/?$/i, ttl: HORA, limite: 10 },
  // El comprobante de Yape o transferencia (007b, criterio 43): 10 por hora por conexión, con su propio contador.
  { nombre: 'comprobante', metodo: 'PUT', patron: /^\/[^/]+\/solicitudes\/comprobante\/?$/i, ttl: HORA, limite: 10 },
  // El logo de la academia (022a, criterio 18, DT-10): 120 por minuto por conexión, con su propio contador (`HEAD` entra en el mismo, como en las lecturas). Cuenta también los 304 y los rechazos.
  { nombre: 'logo', metodo: 'GET', patron: /^\/[^/]+\/logo\/?$/i, ttl: MINUTO, limite: 120 },
  // Las imágenes de fondo (048b, criterio 32): 120 por minuto por conexión, sumando las dos formas y `HEAD`, con su propio contador. Cuenta antes de buscar la academia, sin exención.
  {
    nombre: 'fondo',
    metodo: 'GET',
    patron: /^\/[^/]+\/fondo\/(?:escritorio|celular)\/?$/i,
    ttl: MINUTO,
    limite: 120,
    sinExencion: true,
  },
  // La imagen del QR de Yape con el token (037b, criterio 6.6): 30 por minuto por conexión, con su propio contador (`HEAD` entra en el mismo). Cuenta también los rechazos.
  { nombre: 'qr-yape', metodo: 'GET', patron: /^\/[^/]+\/solicitudes\/qr-yape\/?$/i, ttl: MINUTO, limite: 30 },
]);
