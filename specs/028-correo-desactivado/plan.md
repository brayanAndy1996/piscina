# 028 · Plan técnico

## Módulos afectados

- `backend/src/infraestructura/entorno/entorno.ts`: `CORREO_PROVEEDOR`, `VALORES_DE_CORREO_PROVEEDOR`, `CorreoProveedor`,
  valor por defecto según `NODE_ENV` y prohibición en producción (criterios 1 a 3). `index.ts` exporta lo nuevo.
- `backend/src/infraestructura/correo/`: `enviador-correo-desactivado.ts` (nuevo), `correo.module.ts`
  (`CorreoModule.registrar(entorno)`), `estado.ts` (nuevo, `correoActivo`), `index.ts` (criterios 4 a 6).
- `backend/src/app.module.ts`: `CorreoModule` pasa a `CorreoModule.registrar(entorno)`.
- `backend/src/modulos/salud/`: `correo.controller.ts` (nuevo, `GET /api/salud/correo`) registrado en `salud.module.ts`
  (criterio 9).
- `packages/contratos/src/correo.ts` (nuevo) e `index.ts` (criterio 10).
- `frontend/src/lib/correo.ts` (nuevo, `useCorreoActivo`), `frontend/src/modulos/inscripcion/pasos/PasoDatos.tsx` y
  `frontend/src/modulos/pagos/DialogoRechazarPago.tsx` (criterios 11 a 13).
- `e2e/playwright.config.ts`: `CORREO_PROVEEDOR: 'ninguno'` en el entorno de la API (DT-10).
- `.env.example`, `docs/guia-local-windows.md`, `docs/guia-de-uso/index.html`, `README.md`, `docs/arquitectura.md`
  (criterios 15 y 16).
- **No cambian:** `inscripciones.service.ts`, `pagos/avisos.ts`, `verificacion.service.ts`, `cobros.service.ts`,
  `enviar-sin-esperar.ts`, `enviador-correo.ts`, `enviador-correo-simulado.ts`, `rutas-de-academia.ts`,
  `proteccion-de-prefijos.ts`, `MATRIZ_PERMISOS`, `backend/prisma/` y ninguna prueba ni utilidad protegida.

## Diseño

### Entorno

```ts
// entorno.ts (se suma; lo demás no cambia)
export const VALORES_DE_CORREO_PROVEEDOR = ['ninguno', 'simulado'] as const;
export type CorreoProveedor = (typeof VALORES_DE_CORREO_PROVEEDOR)[number];
// en Entorno:
readonly CORREO_PROVEEDOR: CorreoProveedor;

// en validarEntorno, después de TAREAS_PROGRAMADAS (nodeEnv ya está leído):
const correoTexto = env['CORREO_PROVEEDOR']?.trim();
let correoProveedor: CorreoProveedor = nodeEnv === 'test' ? 'simulado' : 'ninguno';
if (correoTexto) {
  const valor = VALORES_DE_CORREO_PROVEEDOR.find((posible) => posible === correoTexto);
  if (!valor) problemas.push('La variable CORREO_PROVEEDOR debe ser ninguno o simulado.');
  else if (valor === 'simulado' && nodeEnv === 'production')
    problemas.push('La variable CORREO_PROVEEDOR no puede ser simulado en producción.');
  else correoProveedor = valor;
}
```

`retirarVariablesSensibles` no cambia: la variable no es sensible.

### Enviador desactivado y módulo

```ts
// enviador-correo-desactivado.ts
@Injectable()
export class EnviadorCorreoDesactivado implements EnviadorCorreo {
  enviar(_mensaje: MensajeDeCorreo): Promise<void> {
    return Promise.resolve(); // no lee el mensaje, no registra, no guarda (criterio 4)
  }
}

// correo.module.ts
@Module({})
export class CorreoModule {
  static registrar(entorno: Entorno): DynamicModule {
    return {
      module: CorreoModule,
      global: true,
      providers: [
        {
          provide: ENVIADOR_CORREO,
          useClass: entorno.CORREO_PROVEEDOR === 'simulado' ? EnviadorCorreoSimulado : EnviadorCorreoDesactivado,
        },
      ],
      exports: [ENVIADOR_CORREO],
    };
  }
}

// estado.ts
export function correoActivo(entorno: Pick<Entorno, 'CORREO_PROVEEDOR'>): boolean {
  return entorno.CORREO_PROVEEDOR !== 'ninguno';
}
```

`overrideProvider(ENVIADOR_CORREO).useValue(...)` de `@nestjs/testing` reemplaza el proveedor por su token, venga de un
módulo estático o dinámico: las pruebas que ponen un enviador de prueba no notan el cambio (criterio 6). Cuando llegue el
proveedor real, se suma un valor a `VALORES_DE_CORREO_PROVEEDOR` y una rama aquí (P2); los servicios no cambian.

### Ruta del estado

```ts
// modulos/salud/correo.controller.ts
@Controller('salud/correo')
export class EstadoCorreoController {
  constructor(@Inject(ENTORNO) private readonly entorno: Entorno) {}
  @Get()
  obtener(@Res({ passthrough: true }) respuesta: Response): EstadoCorreo {
    respuesta.setHeader('Cache-Control', 'no-store');
    return { activo: correoActivo(this.entorno) };
  }
}
```

`/api/salud/*` no es ruta de academia (`NO_ES_DE_ACADEMIA` de `rutas-de-academia.ts`) ni de los prefijos `/api/a` y
`/api/plataforma`, así que no pasa por la protección de academia y el guard de permisos la deja pasar como a
`GET /api/salud` (spec 002). No toca `BaseDatos`.

### Web

```ts
// frontend/src/lib/correo.ts
export function useCorreoActivo(): boolean {
  const consulta = useQuery({
    queryKey: ['salud', 'correo'],
    queryFn: async () => (await pedirJson('/api/salud/correo', estadoCorreoSchema)).datos,
    staleTime: Infinity,
    retry: false,
  });
  return consulta.data?.activo === true;
}
```

- No se pasa el error a `useAlPerderSesion` ni se muestra (criterio 11). La clave no lleva la identidad de la sesión: el
  valor es de la instalación y la ruta no lee la sesión.
- `PasoDatos.tsx`: `ayuda={correoActivo ? 'Si lo escribes, ahí te llega el enlace para seguir tu solicitud.' : undefined}`
  (comprobar que `CampoTexto` no deja un `aria-describedby` vacío sin ayuda).
- `DialogoRechazarPago.tsx`: los textos del criterio 13; las constantes de texto pueden ir en `pagos/mensajes.ts`.
- El hook solo se usa en esos dos componentes. No se llama desde el marco del panel ni desde `MarcoPublico`, porque hay
  pruebas de componentes que fijan exactamente qué rutas pide el marco (`MarcoPanel.test.tsx`,
  `InicioDeRecepcion.test.tsx`, `InicioDelEntrenador.test.tsx`).
- En las pruebas de componentes, `simularApi` responde 404 a una ruta que no conoce: las pruebas existentes que abren el
  diálogo o el paso de datos ven el correo apagado y siguen encontrando los textos que buscan. Las pruebas nuevas simulan
  `GET /api/salud/correo` con `{ activo: true }`, `{ activo: false }`, 404, 500 y un cuerpo inválido.

## Pruebas protegidas afectadas

Ninguna se modifica (criterio 17). Por qué siguen pasando:

| Pruebas protegidas | Qué hacen con el correo | Por qué quedan intactas |
| --- | --- | --- |
| `inscripciones/correo-simulado.test.ts` (005, criterio 27) y el bloque "criterio 57 f" de `inscripciones/correo-destinatarios-respuestas-ronda1.test.ts` | Usan el enviador **por defecto** (sin reemplazarlo) y esperan la línea del simulado con `SEGUIMIENTO_SOLICITUD` y la academia | `crearEntornoDePruebas` fija `NODE_ENV=test`, y con eso el valor por defecto es `simulado` (criterio 2, DT-3): se inyecta `EnviadorCorreoSimulado`, sin cambios |
| `inscripciones/correo.test.ts`, `correo-datos-de-pago-023b.test.ts`, `correo-fallo-registro-ronda1.test.ts`, `correo-sin-esperar-ronda1.test.ts`, el resto de `correo-destinatarios-respuestas-ronda1.test.ts`, `envio-*.test.ts`, `idempotencia.test.ts`, `dni-registrado.test.ts`, `mes-siguiente-*.test.ts`, `panel-solicitudes-cancelar-foto.test.ts`, `descuentos/inscripcion-publica.test.ts` | Reemplazan `ENVIADOR_CORREO` con `EnviadorDePrueba` o `EnviadorProgramable` (`crearAppInscripciones({ correo })`, `inscripciones-ronda1.ts`) y miran los mensajes | `overrideProvider(ENVIADOR_CORREO)` reemplaza el proveedor del módulo dinámico igual que el del estático (criterio 6); el token se sigue cargando de `infraestructura/correo/index.ts` |
| `pagos/correo-pago-confirmado.test.ts`, `verificacion-correo-007b.test.ts`, `verificacion-*-007b.test.ts`, `recepcion-inscripcion.test.ts`, `comprobante-*-007b.test.ts`, `pagos-recepcion/*-023a.test.ts`, `mensualidades/renovacion-verificacion.test.ts`, `clases-particulares/{verificacion,comprobante,cobro-efectivo}.test.ts` | Igual, con las utilidades de 007, 007b, 010a, 016 y 023a | Igual: reemplazo por token; los servicios que arman los mensajes no cambian |
| `carnet/qr-*.test.ts`, `asistencia/token-fuera-de-sitio.test.ts` (con `crearAppCarnet` de `escenario-carnet.ts`) | Reemplazan siempre el enviador con uno de prueba | Igual |
| Pruebas protegidas del entorno (`entorno-001.test.ts`, `entorno-ronda*.test.ts`, `retirar-variables*.test.ts`, `asistencia/faltas-entorno.test.ts`, `lectura-env-ronda17.test.ts`) | Leen campos sueltos o listas de variables de `.env` y de `process.env` | No comparan la forma entera de `Entorno`; la variable nueva va comentada en `.env.example` (criterio 15), así que no cambia la lista de variables activas que leen las pruebas de `scripts/test/` |
| `configuracion/lectura.test.ts` (criterio 21 de 003, `toEqual` de `GET /api/a/{nombreCorto}`) | Fija el cuerpo exacto de la ruta pública de la academia | Esa ruta no cambia: el estado va en una ruta aparte (DT-5) |
| `packages/contratos/src/*-protegido.test.ts`, `frontend/src/modulos/seguimiento/EnlaceWhatsApp.test.tsx` | Fijan esquemas y la confirmación de la inscripción | Los esquemas existentes y `ConfirmacionInscripcion.tsx` no cambian |

No protegidas que se actualizan: `backend/src/infraestructura/entorno/entorno.test.ts` (el `toEqual` de
`validarEntorno(BASE)` suma `CORREO_PROVEEDOR: 'ninguno'`). Las de componentes de pagos y de inscripción no necesitan
cambios (404 → apagado) y se suman casos nuevos.

## Decisiones

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| **DT-1.** El interruptor elige qué clase se inyecta en `ENVIADOR_CORREO` (`CorreoModule.registrar(entorno)`); los servicios no cambian. | Una bandera en los servicios que salte `enviarSinEsperar` cuando el correo está apagado. | Conserva la lógica entera (D-37), no toca código de pagos ni inscripción y deja funcionar el reemplazo por token de las pruebas protegidas en cualquier modo. Los servicios siguen armando los mensajes, pero el enviador no hace nada: no hay envío ni intento. |
| **DT-2.** Variable `CORREO_PROVEEDOR` con valores cerrados (`ninguno`, `simulado`, y el del proveedor real después). | Un booleano `CORREO_ACTIVO=si/no`. | Un solo lugar elige si hay correo y con qué proveedor; el proveedor real solo suma un valor (P2). |
| **DT-3.** Por defecto `ninguno`, salvo con `NODE_ENV=test`, donde es `simulado`. | (a) Fijar `CORREO_PROVEEDOR=simulado` en `crearEntornoDePruebas`. (b) Por defecto `simulado` fuera de producción. | (a) obliga a modificar una utilidad protegida (`aplicacion.ts`). (b) dejaría la web prometiendo correos en desarrollo y el registro con líneas del simulado, contra lo que pidió Bryan ("desactivado y oculto"). |
| **DT-4.** `simulado` está prohibido con `NODE_ENV=production`. | Permitirlo. | En producción la web prometería correos que nunca salen. |
| **DT-5.** `GET /api/salud/correo`, pública y sin academia. | (a) Un campo en `GET /api/a/{nombreCorto}`. (b) Un campo en `GET /api/mi-academia`. (c) Una variable de Vite al compilar. | (a) La fija una prueba protegida con `toEqual` (criterio 21 de 003). (b) Pide sesión y el formulario de inscripción es público. (c) Serían dos configuraciones que se pueden desalinear, y cambiarla exigiría recompilar la web. `/api/salud` ya es pública, así que la ruta no toca la protección de rutas. |
| **DT-6.** La web trata "cargando", error y cuerpo inválido como apagado. | Suponer activo hasta saber. | Prometer un correo que no llega es peor que no mencionarlo. |
| **DT-7.** El enviador desactivado no registra nada, ni por envío ni al arrancar. | Una línea `debug` por envío o una `info` al arrancar. | "No se intenta ningún envío" y nada que diga a quién; una línea al arrancar podría romper pruebas que leen la salida del proceso. La guía local explica cómo saber el modo. |
| **DT-8.** `EnviadorCorreoDesactivado.enviar` no lee el mensaje. | Leer `academiaId` o `plantilla` para algo. | Garantiza por construcción que ningún dato del mensaje sale ni se registra (criterio 4). |
| **DT-9.** `activo` es `proveedor !== 'ninguno'` (el simulado cuenta como activo). | Activo solo con un proveedor real. | Con un proveedor real todavía inexistente, la web nunca podría mostrar los textos ni en desarrollo; el simulado no llega a producción (DT-4). |
| **DT-10.** La API de la E2E corre con `CORREO_PROVEEDOR=ninguno` fijo en `e2e/playwright.config.ts`. | Dejar que lo decida el `.env` o `NODE_ENV`. | La E2E se ve como producción y no depende del `.env` de cada uno; ninguna E2E mira correos. |

## Migraciones

- Ninguna.

## Riesgos

- **Un `CampoTexto` sin ayuda:** comprobar que no deja un `aria-describedby` que apunte a un elemento inexistente (lo
  revisa la E2E de diseño con axe en el paso de datos).
- **Pruebas de componentes que fijan las rutas pedidas:** el hook solo se usa en el paso de datos y en el diálogo de
  rechazo; si alguna prueba no protegida de esas pantallas fija la lista exacta de rutas, se actualiza sumando
  `GET /api/salud/correo`.
- **Capturas de la guía de uso:** las capturas del paso de datos y del diálogo de rechazo pierden la ayuda y la frase del
  correo; se regeneran si la guía las usa.
- **Prueba del criterio 7 con `ninguno`:** necesita una aplicación con `variables: { CORREO_PROVEEDOR: 'ninguno' }`
  (`crearAppConReloj` ya acepta `variables`) y las utilidades de escenario de 005, 007a y 007b; si alguna utilidad
  protegida no permite pasar `variables`, la prueba nueva arma su propia aplicación con `crearAppConReloj` y siembra con
  las funciones públicas de esas utilidades, sin modificarlas.
