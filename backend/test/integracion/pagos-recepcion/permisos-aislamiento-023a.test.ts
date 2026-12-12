// spec: 023-yape-recepcion-datos-pago (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { respuestaCobroSchema } from '@aquagestion/contratos';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { conFilaRetenida } from '../../utilidades/carreras';
import {
  AHORA_007,
  codigoDeRespuesta,
  cookiesDePagos,
  crearEscenarioDePagos,
  type EscenarioPagos,
  exigirRutasDePagos,
  instantaneaDeLaAcademia,
  pagoDe,
  sembrarCobrable,
  solicitudPanelDe,
} from '../../utilidades/escenario-pagos';
import {
  consultarPorToken,
  instantaneaConArchivos,
  pagosPendientesDe,
  RUTA_PENDIENTES,
  sembrarRechazada,
} from '../../utilidades/escenario-pagos-007b';
import { exigirRutaDe023a, MB5, registrar, registrarComprobante } from '../../utilidades/escenario-recepcion-023';
import { type RespuestaApi, sembrarSolicitud } from '../../utilidades/inscripciones';
import {
  type AppConAlmacen,
  archivosBajo,
  crearAppConAlmacen,
  exigirAlmacen,
  FIRMA_JPEG,
} from '../../utilidades/inscripciones-005b';
import { leerPagos } from '../../utilidades/pagos';
import { cookieDeSesion } from '../../utilidades/superadmins';
import { actualizarUsuario, fijarEstadoDeAcademia } from '../../utilidades/usuarios';

// Criterio 1 (crítico, HU-08, D-34): `PUT /api/solicitudes/{id}/comprobante` lleva `REGISTRAR_INSCRIPCION_Y_COBRO` (ADMIN y SECRETARIA, sección 2.1). Con una solicitud registrable y datos válidos responde 201 con `{ pago, solicitud }`
// (`respuestaCobroSchema`: el pago y el elemento del panel ya `EN_VERIFICACION`).
// Criterio 2 (crítico, RN-21, RNF-06, D-29): sin sesión, 401 sin leer el cuerpo; con el cambio de contraseña pendiente o la academia suspendida, lo mismo que las demás rutas del panel; `ENTRENADOR` y `ALUMNO` reciben 403 `SIN_PERMISO` sin que se
// lea el cuerpo (con `Connection: close`), sin guardar archivo, sin escribir y sin auditar. El Superadmin no tiene sesión de academia (D-29): 401.
// Criterio 3 (crítico, D-23): la academia sale solo de la sesión. Un `{id}` de otra academia, uno que no existe y uno que no es UUID responden el mismo 404 `NO_ENCONTRADO` (mismo cuerpo y mismas cabeceras), sin guardar archivo, sin escribir y sin
// auditar; un `?academiaId=` no cambia nada. Lo que registra recepción de la academia A nunca aparece en la bandeja, la lista ni el seguimiento de B.
// Criterio 6, parte `bloquearActorVigente` (crítico, DT-5 de 002): un actor desactivado o con la versión de token cambiada responde 401 antes que cualquier 404 o 409, sin escribir ni guardar archivo.
// Lecturas estrictas elegidas: (1) «sin leer el cuerpo» es una petición que declara 5 MiB y envía unos cientos de bytes (`largoDeclarado`), con un plazo de 5 s: la API responde sin esperar el resto; (2) el 403 sin leer el cuerpo cierra la conexión
// (`Connection: close`, como en las demás rutas de imagen con sesión); (3) «mismas cabeceras» es el conjunto de cabeceras de la respuesta sin las que cambian en cada petición (`date`, `x-request-id`); (4) el Superadmin, que no tiene sesión de
// academia, recibe 401 como una cookie que no es de la academia.

const SIN_ESPERAR = { largoDeclarado: MB5, plazoMs: 5000 } as const;
const INEXISTENTE = '00000000-0000-4000-8000-000000000000';

describe('permisos y aislamiento del registro del comprobante por recepción (criterios 1 a 3)', () => {
  let ctx: AppConAlmacen;
  let e: EscenarioPagos;
  let cookies: ReturnType<typeof cookiesDePagos>;

  beforeAll(async () => {
    ctx = await crearAppConAlmacen({ ahora: AHORA_007 });
  });
  beforeEach(async () => {
    exigirAlmacen(ctx);
    ctx.reloj.fijar(AHORA_007);
    ctx.vaciarAlmacen();
    e = await crearEscenarioDePagos();
    exigirRutasDePagos(ctx.app);
    exigirRutaDe023a(ctx.app);
    cookies = cookiesDePagos(e);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const todo = async () => ({
    academias: await instantaneaConArchivos(ctx, e),
    auditoriaB: JSON.stringify(await leerAuditoriaDeAcademia(e.B.id)),
  });
  const deB = () =>
    sembrarSolicitud(e.B.id, {
      planId: e.planB.id,
      claseIds: [e.lunesB.id],
      clasesTotales: 5,
      clasesPorMesPlan: 12,
      precioPlan: '100.00',
      monto: '42.00',
    });
  /** Las cabeceras de una respuesta sin las que cambian en cada petición. */
  const cabeceras = (respuesta: RespuestaApi): Record<string, string> =>
    Object.fromEntries(
      [...respuesta.headers.entries()].filter(([nombre]) => !['date', 'x-request-id'].includes(nombre)),
    );

  describe('criterio 1: quién puede y qué responde', () => {
    it.each([
      ['ADMIN', 'admin'],
      ['SECRETARIA', 'secretaria'],
    ] as const)(
      '%s registra el Yape de una solicitud PENDIENTE_PAGO: 201 con { pago, solicitud } del contrato, EN_VERIFICACION',
      async (_rol, cookie) => {
        const cliente = await sembrarCobrable(e);

        const respuesta = await registrar(ctx, cookies[cookie], cliente.solicitudId);

        expect(respuesta.status, respuesta.texto).toBe(201);
        expect(Object.keys(respuesta.body ?? {}).sort()).toEqual(['pago', 'solicitud']);
        expect(respuestaCobroSchema.safeParse(respuesta.body).success, 'cumple respuestaCobroSchema').toBe(true);
        const pago = pagoDe(respuesta);
        const solicitud = solicitudPanelDe(respuesta);
        expect(pago).toMatchObject({
          estado: 'PENDIENTE_VERIFICACION',
          metodo: 'YAPE',
          monto: '42.00',
          concepto: 'INSCRIPCION',
        });
        expect(solicitud).toMatchObject({
          id: cliente.solicitudId,
          codigo: cliente.codigo,
          estado: 'EN_VERIFICACION',
          reservaVenceEn: null,
          monto: '42.00',
        });
        expect(solicitud.pago?.id).toBe(pago.id);
        expect(respuesta.texto, 'la respuesta no lleva la clave del archivo').not.toContain('comprobante-');
      },
    );

    it('una PAGO_RECHAZADO también se registra: 201 y la solicitud queda EN_VERIFICACION', async () => {
      const rechazada = await sembrarRechazada(e);

      const respuesta = await registrar(ctx, cookies.secretaria, rechazada.solicitudId);

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(solicitudPanelDe(respuesta).estado).toBe('EN_VERIFICACION');
    });
  });

  describe('criterio 2: quién no puede', () => {
    it('sin sesión, con una cookie rota o con la sesión del Superadmin: 401 NO_AUTENTICADO sin esperar el cuerpo, antes que la cabecera, el tipo, el tamaño y el id; no escribe', async () => {
      const cliente = await sembrarCobrable(e);
      const antes = await todo();
      const sesiones: [string, string | undefined][] = [
        ['sin sesión', undefined],
        ['cookie rota', 'aq_sesion=no-es-un-token'],
        ['Superadmin', cookieDeSesion(e.superadmin, AHORA_007)],
      ];

      for (const [nombre, cookie] of sesiones) {
        const intentos: [string, () => Promise<RespuestaApi>][] = [
          [`${nombre}, 5 MiB declarados`, () => registrar(ctx, cookie, cliente.solicitudId, {}, SIN_ESPERAR)],
          [
            `${nombre}, sin cabecera`,
            () => registrar(ctx, cookie, cliente.solicitudId, {}, { ...SIN_ESPERAR, datos: null }),
          ],
          [
            `${nombre}, tipo malo`,
            () => registrar(ctx, cookie, cliente.solicitudId, {}, { ...SIN_ESPERAR, tipo: 'image/gif' }),
          ],
          [`${nombre}, un id que no existe`, () => registrar(ctx, cookie, INEXISTENTE, {}, SIN_ESPERAR)],
        ];
        for (const [descripcion, intento] of intentos) {
          const respuesta = await intento();
          expect(
            [respuesta.status, codigoDeRespuesta(respuesta)],
            `${descripcion}: ${respuesta.texto.slice(0, 200)}`,
          ).toEqual([401, 'NO_AUTENTICADO']);
        }
      }

      expect(await todo()).toEqual(antes);
    });

    it('con la academia suspendida: 403 ACADEMIA_SUSPENDIDA sin esperar el cuerpo, para todos los roles, sin escribir', async () => {
      const cliente = await sembrarCobrable(e);
      await fijarEstadoDeAcademia(e.A.id, 'SUSPENDIDA');
      const antes = await todo();

      for (const cookie of [cookies.admin, cookies.secretaria, cookies.entrenador, cookies.alumno]) {
        const respuesta = await registrar(ctx, cookie, cliente.solicitudId, {}, SIN_ESPERAR);
        expect([respuesta.status, codigoDeRespuesta(respuesta)], respuesta.texto).toEqual([403, 'ACADEMIA_SUSPENDIDA']);
      }

      expect(await todo()).toEqual(antes);
    });

    it('con el cambio de contraseña pendiente: 403 CAMBIO_DE_CLAVE_OBLIGATORIO sin esperar el cuerpo, antes que el permiso, sin escribir', async () => {
      const cliente = await sembrarCobrable(e);
      await actualizarUsuario(e.A.id, e.secretariaA.id, { debe_cambiar_clave: true });
      await actualizarUsuario(e.A.id, e.entrenadorA.id, { debe_cambiar_clave: true });
      const antes = await todo();

      for (const cookie of [cookies.secretaria, cookies.entrenador]) {
        const respuesta = await registrar(ctx, cookie, cliente.solicitudId, {}, SIN_ESPERAR);
        expect([respuesta.status, codigoDeRespuesta(respuesta)], respuesta.texto).toEqual([
          403,
          'CAMBIO_DE_CLAVE_OBLIGATORIO',
        ]);
      }

      expect(await todo()).toEqual(antes);
    });

    it('el entrenador y el alumno: 403 SIN_PERMISO sin leer el cuerpo y con la conexión cerrada, antes que la cabecera, el tipo, el tamaño y el id; ni archivo, ni escritura, ni auditoría', async () => {
      const cliente = await sembrarCobrable(e);
      const antes = await todo();
      const enorme = Buffer.concat([FIRMA_JPEG, Buffer.alloc(6 * 1024 * 1024)]);

      for (const [rol, cookie] of [
        ['entrenador', cookies.entrenador],
        ['alumno', cookies.alumno],
      ] as const) {
        const intentos: [string, () => Promise<RespuestaApi>][] = [
          [`${rol}, 5 MiB declarados`, () => registrar(ctx, cookie, cliente.solicitudId, {}, SIN_ESPERAR)],
          [
            `${rol}, sin cabecera`,
            () => registrar(ctx, cookie, cliente.solicitudId, {}, { ...SIN_ESPERAR, datos: null }),
          ],
          [
            `${rol}, tipo malo`,
            () => registrar(ctx, cookie, cliente.solicitudId, {}, { ...SIN_ESPERAR, tipo: 'image/gif' }),
          ],
          [`${rol}, sin tipo`, () => registrar(ctx, cookie, cliente.solicitudId, {}, { ...SIN_ESPERAR, tipo: null })],
          [
            `${rol}, cuerpo real de 6 MiB`,
            () => registrar(ctx, cookie, cliente.solicitudId, {}, { cuerpo: enorme, tipo: 'image/jpeg' }),
          ],
          [
            `${rol}, un texto como imagen`,
            () => registrar(ctx, cookie, cliente.solicitudId, {}, { cuerpo: Buffer.from('basura') }),
          ],
          [`${rol}, un id que no existe`, () => registrar(ctx, cookie, INEXISTENTE, {}, SIN_ESPERAR)],
          [`${rol}, un id que no es UUID`, () => registrar(ctx, cookie, 'no-es-un-uuid', {}, SIN_ESPERAR)],
        ];
        for (const [descripcion, intento] of intentos) {
          const respuesta = await intento();
          expect(
            [respuesta.status, codigoDeRespuesta(respuesta)],
            `${descripcion}: ${respuesta.texto.slice(0, 200)}`,
          ).toEqual([403, 'SIN_PERMISO']);
          expect(respuesta.headers.get('connection')?.toLowerCase(), `${descripcion}: la conexión se cierra`).toContain(
            'close',
          );
        }
      }

      expect(await todo()).toEqual(antes);
      expect(archivosBajo(ctx.raiz)).toEqual([]);
    });

    it.each(['desactivar', 'solo-version'] as const)(
      'el actor deja de estar vigente mientras la petición espera (%s): 401 NO_AUTENTICADO antes que cualquier 404 o 409, sin escribir y sin archivo',
      async (cambio) => {
        const cliente = await sembrarCobrable(e);
        const antes = await instantaneaDeLaAcademia(e.B.id);

        const { resultado, esperoElBloqueo } = await conFilaRetenida({
          academiaId: e.A.id,
          actorId: e.secretariaA.id,
          cambio,
          liberar: 'COMMIT',
          enviar: () => registrar(ctx, cookies.secretaria, cliente.solicitudId),
        });

        expect(
          esperoElBloqueo,
          'el registro debía quedar esperando la fila del actor: bloquearActorVigente va primero',
        ).toBe(true);
        expect([resultado.status, codigoDeRespuesta(resultado)], resultado.texto).toEqual([401, 'NO_AUTENTICADO']);
        expect(await leerPagos(e.A.id)).toEqual([]);
        expect(await leerAuditoriaDeAcademia(e.A.id, 'PAGO_COMPROBANTE_REGISTRADO')).toEqual([]);
        expect(archivosBajo(ctx.raiz)).toEqual([]);
        expect(await instantaneaDeLaAcademia(e.B.id)).toBe(antes);
      },
    );
  });

  describe('criterio 3: aislamiento entre academias', () => {
    it('un id que no es UUID, uno que no existe y uno de otra academia responden el mismo 404 NO_ENCONTRADO (mismo cuerpo y mismas cabeceras), sin archivo, sin escribir y sin auditar', async () => {
      const ajena = await deB();
      await sembrarCobrable(e);
      const antes = await todo();
      const ids = [
        'no-es-un-uuid',
        '123',
        `${randomUUID()}x`,
        'zzzzzzzz-zzzz-zzzz-zzzz-zzzzzzzzzzzz',
        randomUUID(),
        ajena.solicitudId,
      ];

      const respuestas: RespuestaApi[] = [];
      for (const id of ids) respuestas.push(await registrar(ctx, cookies.secretaria, id));

      for (const [i, respuesta] of respuestas.entries()) {
        expect([respuesta.status, codigoDeRespuesta(respuesta)], `${ids[i]}: ${respuesta.texto}`).toEqual([
          404,
          'NO_ENCONTRADO',
        ]);
        expect(respuesta.texto, `el cuerpo no lleva el id ${ids[i]}`).not.toContain(String(ids[i]));
        expect(respuesta.texto, 'el mismo cuerpo').toBe(respuestas[0]?.texto);
        expect(cabeceras(respuesta), 'las mismas cabeceras').toEqual(cabeceras(respuestas[0] as RespuestaApi));
      }
      expect(await todo()).toEqual(antes);
    });

    it('lo mismo desde B: la solicitud de A no existe para B (404 NO_ENCONTRADO) y no se escribe nada en A', async () => {
      const cliente = await sembrarCobrable(e);
      const antes = await todo();

      const respuesta = await registrar(ctx, cookies.secretariaB, cliente.solicitudId);

      expect([respuesta.status, codigoDeRespuesta(respuesta)], respuesta.texto).toEqual([404, 'NO_ENCONTRADO']);
      expect(await todo()).toEqual(antes);
    });

    it('un ?academiaId=<B> en la dirección no cambia nada: la solicitud de A se registra en A y B queda igual', async () => {
      const cliente = await sembrarCobrable(e);
      const antesB = await instantaneaDeLaAcademia(e.B.id);

      const respuesta = await registrar(
        ctx,
        cookies.secretaria,
        cliente.solicitudId,
        {},
        { consulta: `academiaId=${e.B.id}&x=1` },
      );

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect((await leerPagos(e.A.id)).map((p) => p.alumno_id)).toEqual([cliente.alumnoId]);
      expect(await leerPagos(e.B.id)).toEqual([]);
      expect(await instantaneaDeLaAcademia(e.B.id)).toBe(antesB);
    });

    it('con ?academiaId=<A> una solicitud de B sigue sin existir para la sesión de A (404), y con la sesión de B se registra en B', async () => {
      const ajena = await deB();

      const conA = await registrar(
        ctx,
        cookies.secretaria,
        ajena.solicitudId,
        {},
        { consulta: `academiaId=${e.A.id}` },
      );
      const conB = await registrar(
        ctx,
        cookies.secretariaB,
        ajena.solicitudId,
        {},
        { consulta: `academiaId=${e.A.id}` },
      );

      expect([conA.status, codigoDeRespuesta(conA)]).toEqual([404, 'NO_ENCONTRADO']);
      expect(conB.status, conB.texto).toBe(201);
      expect(await leerPagos(e.A.id)).toEqual([]);
      expect((await leerPagos(e.B.id)).map((p) => p.alumno_id)).toEqual([ajena.alumnoId]);
    });

    it('una cabecera con la academia (X-Academia-Id, X-Academia) no cambia nada: la solicitud de B sigue siendo un 404 para la sesión de A', async () => {
      const ajena = await deB();

      for (const cabecera of [{ 'x-academia-id': e.B.id }, { 'x-academia': 'academia-b' }] as Record<
        string,
        string
      >[]) {
        const respuesta = await registrar(ctx, cookies.secretaria, ajena.solicitudId, {}, { headers: cabecera });
        expect(respuesta.status, JSON.stringify(cabecera)).toBe(404);
      }
      expect(await leerPagos(e.B.id)).toEqual([]);
    });

    it('un academiaId en los datos de X-Pago-Datos responde 400 por campo de más, también con el id de una solicitud de otra academia (el 400 va antes que el 404)', async () => {
      const ajena = await deB();
      const cliente = await sembrarCobrable(e);

      const propia = await registrar(ctx, cookies.secretaria, cliente.solicitudId, { academiaId: e.B.id });
      const delOtro = await registrar(ctx, cookies.secretaria, ajena.solicitudId, { academiaId: e.B.id });

      expect([propia.status, codigoDeRespuesta(propia)]).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect([delOtro.status, codigoDeRespuesta(delOtro)]).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(await leerPagos(e.A.id)).toEqual([]);
    });

    it('lo que recepción registra en A no aparece en la bandeja, la lista ni el seguimiento de B', async () => {
      const cliente = await sembrarCobrable(e);
      const deLaB = await deB();
      const respuesta = await registrar(ctx, cookies.secretaria, cliente.solicitudId);
      expect(respuesta.status, respuesta.texto).toBe(201);

      const bandejaB = await ctx.http.get(RUTA_PENDIENTES, { cookie: cookies.secretariaB });
      const listaB = await ctx.http.get('/api/solicitudes?estado=TODAS', { cookie: cookies.secretariaB });
      const seguimientoDeAEnB = await consultarPorToken(ctx, cliente.token, 'academia-b');
      const bandejaA = await ctx.http.get(RUTA_PENDIENTES, { cookie: cookies.secretaria });

      expect(pagosPendientesDe(bandejaB)).toEqual([]);
      const solicitudesB = (listaB.body?.['solicitudes'] ?? []) as { id: string; estado: string }[];
      expect(solicitudesB.map((s) => [s.id, s.estado])).toEqual([[deLaB.solicitudId, 'PENDIENTE_PAGO']]);
      expect(seguimientoDeAEnB.status).toBe(404);
      expect(pagosPendientesDe(bandejaA).map((p) => p.solicitud.id)).toEqual([cliente.solicitudId]);
      expect(await leerPagos(e.B.id)).toEqual([]);
    });

    it('otro método HTTP sobre la dirección del comprobante responde como una ruta inexistente (solo existe PUT)', async () => {
      const cliente = await sembrarCobrable(e);
      const inexistente = `/api/solicitudes/${cliente.solicitudId}/no-existe-ninguna-ruta`;
      const antes = await todo();

      for (const metodo of ['GET', 'POST', 'PATCH', 'DELETE']) {
        const deLaRuta = await registrarComprobante(ctx, cliente.solicitudId, {
          cookie: cookies.secretaria,
          metodo,
          datos: null,
          tipo: null,
          cuerpo: Buffer.alloc(0),
        });
        const deUnaInexistente = await registrarComprobante(ctx, cliente.solicitudId, {
          cookie: cookies.secretaria,
          metodo,
          datos: null,
          tipo: null,
          cuerpo: Buffer.alloc(0),
          ruta: inexistente,
        });
        expect(deLaRuta.status, `${metodo}: ${deLaRuta.texto}`).toBe(deUnaInexistente.status);
        expect(deLaRuta.texto, metodo).toBe(deUnaInexistente.texto);
      }
      expect(await todo()).toEqual(antes);
    });
  });
});
