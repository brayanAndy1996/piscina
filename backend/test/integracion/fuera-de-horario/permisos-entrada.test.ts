// spec: 020-asistencia-otro-horario (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 23 y 29; D-43 punto 9, aprobada por Bryan el 22/12/2026): `SIN_CUPO` informa `detalles.horas` (antes `claseIds`).
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { horarioDeClases } from '../../utilidades/cupos-por-hora';
import { type AppCarnet, cambiarAlumno, crearAppCarnet, fijarQr } from '../../utilidades/escenario-carnet';
import { sembrarAlumno } from '../../utilidades/escenario-cierre';
import {
  camposConError,
  codigoDe,
  detallesDe,
  instantaneaCompleta,
  resumen,
} from '../../utilidades/escenario-clases-particulares';
import { en, enLima, marcar } from '../../utilidades/escenario-asistencia';
import { cookieDelAlumnoEn } from '../../utilidades/panel-alumno-lima';
import { cookieDeSesion } from '../../utilidades/superadmins';
import { respuestaAntesDe } from '../../utilidades/escenario-cierres';
import { llenarClase } from '../../utilidades/inscripciones';
import { abrirRetenedor } from '../../utilidades/planes-clases';
import { actualizarUsuario, cookieDeUsuario, fijarEstadoDeAcademia } from '../../utilidades/usuarios';
import {
  AHORA_020,
  type Escenario020,
  autorizadasDe,
  autorizar,
  autorizarCrudo,
  clasesEnCurso,
  clasesEnCursoCrudo,
  crearAlumno020,
  cuerpoAutorizar,
  prepararEscenarioDe020,
  retenerMatricula,
} from './ayudantes';

// Criterios 1, 2, 3, 17 y 21 (críticos, sección 2.1, RN-18, D-23, D-29, RNF-06, Ley 29733): `POST /api/asistencias/fuera-de-horario` y `GET /api/asistencias/fuera-de-horario/clases` llevan `@Permiso('AUTORIZAR_ASISTENCIA_OTRO_HORARIO')`: solo `ADMIN` y `SECRETARIA`; el entrenador y el alumno (el
// apoderado entra al panel con la cuenta del alumno) reciben 403 `SIN_PERMISO`; sin sesión, o con la del Superadmin, 401 `NO_AUTENTICADO`. Orden de las respuestas: sesión → academia → cambio obligatorio → permiso → cuerpo → recurso; el actor desactivado o con la versión de token cambiada
// responde 401 antes que cualquier 404 o 409 (`bloquearActorVigente`). El cuerpo es una unión estricta de `{ contenido, claseId, motivo, claveIdempotencia }` (QR) y `{ alumnoId, claseId, motivo, claveIdempotencia }` (manual); un campo de más, uno que falta, las dos identidades, un tipo
// equivocado o un motivo fuera de 3 a 200 caracteres visibles responde 400 sin tomar un solo bloqueo ni escribir. El alumno y la clase son de la academia de la sesión: un QR vacío, sin prefijo, de otra academia, regenerado o inventado responde el mismo 404 `QR_NO_RECONOCIDO`; un `alumnoId`
// que no es UUID, que no existe, de otra academia o de un `CLIENTE`, el mismo 404 `NO_ENCONTRADO`; una clase que no existe o es de otra academia, el mismo 404 `NO_ENCONTRADO`; el 404 del alumno va antes que el de la clase y el de la clase antes que cualquier regla del alumno. Los errores no filtran datos.
// Lecturas estrictas elegidas: (1) los códigos de siempre de la 002 y la 009 —403 `SIN_PERMISO` y 400 `SOLICITUD_INVALIDA`—, no los nombres `PERMISO_DENEGADO` y `VALIDACION` que menciona la spec: son los que dan el guardia de permisos y el validador globales; (2) el `claseId` que no es UUID es un 400
// (el esquema dice UUID), no un 404; (3) «ningún bloqueo» se comprueba con la matrícula, el alumno y la clase retenidos con `FOR UPDATE`: el 400 llega sin esperar; (4) todo corre con el reloj fijo el lunes 14/12/2026 a las 19:30 de Lima (la clase de las 19:00 en curso; la de las 18:00 del alumno ya terminó).

type Rol = 'admin' | 'secretaria' | 'entrenador' | 'alumno';
const ROLES: readonly Rol[] = ['admin', 'secretaria', 'entrenador', 'alumno'];
const CON_PERMISO: readonly Rol[] = ['admin', 'secretaria'];
const SIN_PERMISO: readonly Rol[] = ['entrenador', 'alumno'];

describe('permisos, entrada y aislamiento de la autorización fuera de horario (criterios 1, 2, 3, 17 y 21)', () => {
  let ctx: AppCarnet;
  let esc: Escenario020;
  let cookies: ReturnType<typeof en>;
  let alumno: Awaited<ReturnType<typeof crearAlumno020>>;
  let delAlumno: string;
  let usuarioDelAlumno: string;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe020(ctx);
    // `esc.e.alumnoA` es una cuenta ALUMNO sin fila en `alumnos`: el rol `alumno` es un alumno de verdad.
    alumno = await crearAlumno020(ctx, esc);
    usuarioDelAlumno = alumno.usuarioId;
    cookies = en(ctx, esc, AHORA_020);
    delAlumno = cookieDelAlumnoEn(alumno, AHORA_020);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const C = () => esc.lunes19.id;
  const cookieDe = (rol: Rol): string => (rol === 'alumno' ? delAlumno : cookies[rol]);
  const usuarioDe = (rol: Rol): string =>
    ({
      admin: esc.e.adminA.id,
      secretaria: esc.e.secretariaA.id,
      entrenador: esc.e.entrenadorA.id,
      alumno: usuarioDelAlumno,
    })[rol];
  const instantanea = () => instantaneaCompleta(ctx, esc);
  const nuevoAlumno = () => crearAlumno020(ctx, esc);

  describe('quién autoriza (criterio 1)', () => {
    it.each(CON_PERMISO)('el rol %s pasa el permiso: 201 con la asistencia autorizada', async (rol) => {
      const respuesta = await autorizar(ctx, cookieDe(rol), alumno, C());

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      expect(await autorizadasDe(A(), alumno.alumnoId)).toHaveLength(1);
    });

    it('el entrenador y el alumno reciben 403 SIN_PERMISO, con un cuerpo válido, con ids que no existen y con un cuerpo inválido, y no cambian ninguna fila', async () => {
      const antes = await instantanea();
      const cuerpos = [
        cuerpoAutorizar(alumno, C()),
        cuerpoAutorizar(alumno, C(), 'MANUAL'),
        cuerpoAutorizar({ alumnoId: randomUUID(), contenido: 'AQ1:inventado' }, randomUUID()),
        { motivo: 'no', claseId: 'no-es-uuid' },
      ];

      for (const rol of SIN_PERMISO) {
        for (const cuerpo of cuerpos) {
          const respuesta = await autorizarCrudo(ctx, cookieDe(rol), cuerpo);
          expect([respuesta.status, codigoDe(respuesta)], `${rol} ${JSON.stringify(cuerpo).slice(0, 80)}`).toEqual([
            403,
            'SIN_PERMISO',
          ]);
        }
      }

      expect(await instantanea()).toBe(antes);
    });

    it('sin sesión, 401 NO_AUTENTICADO; el Superadmin (no entra a la academia, D-29) y una cookie rota también reciben 401, y no se escribe nada', async () => {
      const antes = await instantanea();
      const respuestas = [
        await autorizar(ctx, undefined, alumno, C()),
        await autorizar(ctx, cookieDeSesion(esc.e.superadmin, AHORA_020), alumno, C()),
        await autorizar(ctx, 'aq_sesion=no-es-un-token', alumno, C()),
      ];

      for (const respuesta of respuestas) {
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 200)).toEqual([401, 'NO_AUTENTICADO']);
      }
      expect(await instantanea()).toBe(antes);
    });

    it('con el cambio de contraseña pendiente (primer ingreso), 403 CAMBIO_DE_CLAVE_OBLIGATORIO antes que el permiso, el cuerpo y el recurso, para todos los roles, y no se escribe nada', async () => {
      for (const rol of ROLES) await actualizarUsuario(A(), usuarioDe(rol), { debe_cambiar_clave: true });
      const antes = await instantanea();

      for (const rol of ROLES) {
        for (const cuerpo of [cuerpoAutorizar(alumno, C()), { motivo: 'no' }, cuerpoAutorizar(alumno, randomUUID())]) {
          const respuesta = await autorizarCrudo(ctx, cookieDe(rol), cuerpo);
          expect([respuesta.status, codigoDe(respuesta)], rol).toEqual([403, 'CAMBIO_DE_CLAVE_OBLIGATORIO']);
        }
      }
      expect(await instantanea()).toBe(antes);
    });

    it('con la academia suspendida responde 403 ACADEMIA_SUSPENDIDA, igual que GET /api/mi-panel, antes que el cambio pendiente y el permiso', async () => {
      await fijarEstadoDeAcademia(A(), 'SUSPENDIDA');
      await actualizarUsuario(A(), esc.e.secretariaA.id, { debe_cambiar_clave: true });

      for (const rol of ROLES) {
        const delPanel = await ctx.http.get('/api/mi-panel', { cookie: cookieDe(rol) });
        const respuesta = await autorizar(ctx, cookieDe(rol), alumno, C());

        expect([delPanel.status, codigoDe(delPanel)], `control: ${rol}`).toEqual([403, 'ACADEMIA_SUSPENDIDA']);
        expect([respuesta.status, respuesta.texto], rol).toEqual([delPanel.status, delPanel.texto]);
      }
    });

    it('subir la versión del token en la base deja sin valor la sesión anterior (401) y una sesión con la versión nueva vuelve a entrar (201)', async () => {
      await actualizarUsuario(A(), esc.e.secretariaA.id, { version_token: 3 });

      const antigua = await autorizar(ctx, cookies.secretaria, alumno, C());
      const vigente = await autorizar(
        ctx,
        cookieDeUsuario({ id: esc.e.secretariaA.id, academiaId: A(), rol: 'SECRETARIA' }, AHORA_020, {}, 3),
        alumno,
        C(),
      );

      expect([antigua.status, codigoDe(antigua)], 'la anterior').toEqual([401, 'NO_AUTENTICADO']);
      expect(vigente.status, `la nueva: ${vigente.texto.slice(0, 200)}`).toBe(201);
    });

    it('un actor desactivado recibe 401 NO_AUTENTICADO antes que cualquier 400, 404 o 409 (con un cuerpo inválido, con una clase que no existe y con un alumno que no puede entrar), y no se escribe nada', async () => {
      await actualizarUsuario(A(), esc.e.secretariaA.id, { estado: 'INACTIVO' });
      await cambiarAlumno(A(), alumno.alumnoId, { estado: 'INACTIVO' });
      const antes = await instantaneaCompleta(ctx, esc);
      const cuerpos = [
        { motivo: 'no' },
        cuerpoAutorizar(alumno, randomUUID()),
        cuerpoAutorizar({ alumnoId: randomUUID(), contenido: 'AQ1:inventado' }, C()),
        cuerpoAutorizar(alumno, C()),
      ];

      for (const cuerpo of cuerpos) {
        const respuesta = await autorizarCrudo(ctx, cookies.secretaria, cuerpo);
        expect([respuesta.status, codigoDe(respuesta)], JSON.stringify(cuerpo).slice(0, 80)).toEqual([
          401,
          'NO_AUTENTICADO',
        ]);
      }
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
    });

    it('el rol se lee de la base en cada petición: una secretaria que pasa a ENTRENADOR pierde el permiso al instante', async () => {
      const otro = await nuevoAlumno();
      const antes = await autorizar(ctx, cookies.secretaria, alumno, C());
      await actualizarUsuario(A(), esc.e.secretariaA.id, { rol: 'ENTRENADOR' });

      const despues = await autorizar(ctx, cookies.secretaria, otro, C());

      expect(antes.status, antes.texto).toBe(201);
      expect([despues.status, codigoDe(despues)]).toEqual([403, 'SIN_PERMISO']);
    });

    it('HEAD y los métodos no listados se comportan como las demás rutas de /api/asistencias: 404 NO_ENCONTRADO con la sesión del administrador y 401 sin sesión, sin escribir', async () => {
      const antes = await instantanea();

      for (const ruta of [
        '/api/asistencias/fuera-de-horario',
        `/api/asistencias/fuera-de-horario/clases?alumnoId=${alumno.alumnoId}`,
      ]) {
        for (const metodo of ['HEAD', 'PUT', 'PATCH', 'DELETE']) {
          for (const [cookie, esperado] of [
            [cookies.admin, 404],
            [undefined, 401],
          ] as const) {
            const respuesta = await ctx.http.enviar(metodo, ruta, {
              cookie,
              cuerpo: metodo === 'HEAD' ? undefined : {},
            });
            expect(respuesta.status, `${metodo} ${ruta} ${cookie === undefined ? 'sin sesión' : 'admin'}`).toBe(
              esperado,
            );
          }
        }
      }
      // `GET` en la ruta del `POST` y `POST` en la ruta de la consulta tampoco existen.
      expect((await ctx.http.get('/api/asistencias/fuera-de-horario', { cookie: cookies.admin })).status).toBe(404);
      expect(
        (
          await ctx.http.post('/api/asistencias/fuera-de-horario/clases', cuerpoAutorizar(alumno, C()), {
            cookie: cookies.admin,
          })
        ).status,
      ).toBe(404);
      expect(await instantanea()).toBe(antes);
    });
  });

  describe('la consulta de las clases en curso: permisos y orden (criterios 1 y 21)', () => {
    it.each(CON_PERMISO)('el rol %s pasa el permiso: 200', async (rol) => {
      const respuesta = await clasesEnCurso(ctx, cookieDe(rol), alumno.alumnoId);

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    });

    it('el entrenador y el alumno (el apoderado entra con la cuenta del alumno) reciben 403 SIN_PERMISO, con el alumno real, con uno que no existe y con una consulta inválida, y no se escribe nada', async () => {
      const antes = await instantanea();

      for (const rol of SIN_PERMISO) {
        for (const consulta of [
          `?alumnoId=${alumno.alumnoId}`,
          `?alumnoId=${randomUUID()}`,
          '?alumnoId=no',
          '',
          '?x=1',
        ]) {
          const respuesta = await clasesEnCursoCrudo(ctx, cookieDe(rol), consulta);
          expect([respuesta.status, codigoDe(respuesta)], `${rol} ${consulta}`).toEqual([403, 'SIN_PERMISO']);
        }
      }

      expect(await instantanea()).toBe(antes);
    });

    it('sin sesión, con la del Superadmin o con una cookie rota, 401 NO_AUTENTICADO; con el cambio de contraseña pendiente, 403 CAMBIO_DE_CLAVE_OBLIGATORIO; con la academia suspendida, 403 ACADEMIA_SUSPENDIDA', async () => {
      for (const cookie of [undefined, cookieDeSesion(esc.e.superadmin, AHORA_020), 'aq_sesion=no-es-un-token']) {
        const respuesta = await clasesEnCurso(ctx, cookie, alumno.alumnoId);
        expect([respuesta.status, codigoDe(respuesta)]).toEqual([401, 'NO_AUTENTICADO']);
      }
      await actualizarUsuario(A(), esc.e.secretariaA.id, { debe_cambiar_clave: true });
      const pendiente = await clasesEnCurso(ctx, cookies.secretaria, alumno.alumnoId);
      await fijarEstadoDeAcademia(A(), 'SUSPENDIDA');
      const suspendida = await clasesEnCurso(ctx, cookies.admin, alumno.alumnoId);

      expect([pendiente.status, codigoDe(pendiente)]).toEqual([403, 'CAMBIO_DE_CLAVE_OBLIGATORIO']);
      expect([suspendida.status, codigoDe(suspendida)]).toEqual([403, 'ACADEMIA_SUSPENDIDA']);
    });

    it('un actor desactivado recibe 401 antes que cualquier 400 o 404', async () => {
      await actualizarUsuario(A(), esc.e.secretariaA.id, { estado: 'INACTIVO' });

      for (const consulta of [
        `?alumnoId=${alumno.alumnoId}`,
        `?alumnoId=${randomUUID()}`,
        '?alumnoId=no',
        '',
        '?x=1',
      ]) {
        const respuesta = await clasesEnCursoCrudo(ctx, cookies.secretaria, consulta);
        expect([respuesta.status, codigoDe(respuesta)], consulta).toEqual([401, 'NO_AUTENTICADO']);
      }
    });
  });

  describe('el cuerpo (criterio 2)', () => {
    const invalidos: readonly (readonly [string, (a: typeof alumno, claseId: string) => Record<string, unknown>])[] = [
      ['un campo de más (academiaId)', (a, c) => cuerpoAutorizar(a, c, 'QR', { academiaId: randomUUID() })],
      ['un campo de más (autorizadoPor)', (a, c) => cuerpoAutorizar(a, c, 'QR', { autorizadoPor: randomUUID() })],
      ['un campo de más (metodo)', (a, c) => cuerpoAutorizar(a, c, 'MANUAL', { metodo: 'QR' })],
      ['sin la identidad (ni contenido ni alumnoId)', (a, c) => cuerpoAutorizar(a, c, 'QR', { contenido: undefined })],
      ['las dos identidades a la vez', (a, c) => cuerpoAutorizar(a, c, 'QR', { alumnoId: a.alumnoId })],
      ['sin claseId', (a, c) => cuerpoAutorizar(a, c, 'QR', { claseId: undefined })],
      ['sin motivo', (a, c) => cuerpoAutorizar(a, c, 'QR', { motivo: undefined })],
      ['sin claveIdempotencia', (a, c) => cuerpoAutorizar(a, c, 'QR', { claveIdempotencia: undefined })],
      ['un contenido que no es texto', (a, c) => cuerpoAutorizar(a, c, 'QR', { contenido: 123 })],
      ['un contenido de más de 200 caracteres', (a, c) => cuerpoAutorizar(a, c, 'QR', { contenido: 'A'.repeat(201) })],
      ['un alumnoId que no es texto', (a, c) => cuerpoAutorizar(a, c, 'MANUAL', { alumnoId: 123 })],
      ['un claseId que no es UUID', (a, c) => cuerpoAutorizar(a, c, 'QR', { claseId: 'no-es-un-uuid' })],
      ['un claseId que no es texto', (a, c) => cuerpoAutorizar(a, c, 'QR', { claseId: 7 })],
      ['una claveIdempotencia que no es UUID', (a, c) => cuerpoAutorizar(a, c, 'QR', { claveIdempotencia: 'abc' })],
      ['un motivo que no es texto', (a, c) => cuerpoAutorizar(a, c, 'QR', { motivo: 42 })],
      ['un motivo de 2 caracteres', (a, c) => cuerpoAutorizar(a, c, 'QR', { motivo: 'ab' })],
      ['un motivo de solo espacios', (a, c) => cuerpoAutorizar(a, c, 'QR', { motivo: '          ' })],
      ['un motivo de 201 caracteres', (a, c) => cuerpoAutorizar(a, c, 'QR', { motivo: 'a'.repeat(201) })],
      ['un cuerpo vacío', () => ({})],
    ];

    it.each(invalidos)('%s responde 400 SOLICITUD_INVALIDA, sin escribir ni auditar', async (_nombre, armar) => {
      const antes = await instantanea();

      const respuesta = await autorizarCrudo(ctx, cookies.secretaria, armar(alumno, C()));

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([
        400,
        'SOLICITUD_INVALIDA',
      ]);
      expect(await instantanea()).toBe(antes);
    });

    it('un motivo inválido señala el campo `motivo`, y una clave o una clase inválidas, `claveIdempotencia` y `claseId`', async () => {
      const motivo = await autorizarCrudo(
        ctx,
        cookies.secretaria,
        cuerpoAutorizar(alumno, C(), 'QR', { motivo: 'ab' }),
      );
      const clave = await autorizarCrudo(
        ctx,
        cookies.secretaria,
        cuerpoAutorizar(alumno, C(), 'QR', { claveIdempotencia: 'abc' }),
      );
      const clase = await autorizarCrudo(
        ctx,
        cookies.secretaria,
        cuerpoAutorizar(alumno, C(), 'QR', { claseId: 'no' }),
      );

      expect(camposConError(motivo)).toContain('motivo');
      expect(camposConError(clave)).toContain('claveIdempotencia');
      expect(camposConError(clase)).toContain('claseId');
    });

    it('un motivo de 3 y uno de 200 caracteres visibles se aceptan (201)', async () => {
      const otro = await nuevoAlumno();

      const corto = await autorizar(ctx, cookies.secretaria, alumno, C(), 'QR', { motivo: 'abc' });
      const largo = await autorizar(ctx, cookies.secretaria, otro, C(), 'MANUAL', { motivo: 'a'.repeat(200) });

      expect(corto.status, corto.texto.slice(0, 300)).toBe(201);
      expect(largo.status, largo.texto.slice(0, 300)).toBe(201);
    });

    it('un cuerpo inválido no toma ningún bloqueo: con la matrícula, el alumno y la clase retenidos con FOR UPDATE, el 400 llega sin esperar y no escribe', async () => {
      const retenedor = await abrirRetenedor(A());
      try {
        await retenerMatricula(A(), alumno.matriculaId)(retenedor);
        await retenedor.consultar('SELECT id FROM alumnos WHERE academia_id = $1::uuid AND id = $2::uuid FOR UPDATE', [
          A(),
          alumno.alumnoId,
        ]);
        await retenedor.consultar('SELECT id FROM clases WHERE academia_id = $1::uuid AND id = $2::uuid FOR UPDATE', [
          A(),
          C(),
        ]);

        const respuesta = await respuestaAntesDe(
          autorizarCrudo(ctx, cookies.secretaria, cuerpoAutorizar(alumno, C(), 'QR', { motivo: 'ab' })),
          5_000,
          'el 400 de un cuerpo inválido esperó un bloqueo: debía responder sin tomar ninguno',
        );

        expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(400);
      } finally {
        await retenedor.liberar('ROLLBACK');
      }
      expect(await autorizadasDe(A(), alumno.alumnoId)).toEqual([]);
    });
  });

  describe('el alumno y la clase son de la academia de la sesión (criterio 3)', () => {
    const mismoCuerpo = (respuestas: readonly { texto: string }[]) =>
      expect(new Set(respuestas.map((r) => r.texto)).size, 'el mismo cuerpo de error en todos').toBe(1);

    it('un QR vacío, sin prefijo, solo con el prefijo, inventado, de otro alumno de B o regenerado responde el mismo 404 QR_NO_RECONOCIDO, sin repetir lo recibido y sin escribir', async () => {
      const deB = await crearAlumno020(ctx, esc, { academia: 'B', claseIds: [esc.e.lunesB.id] });
      const regenerado = await crearAlumno020(ctx, esc);
      const viejo = regenerado.contenido;
      await fijarQr(A(), regenerado.alumnoId, { token: 'token-nuevo-despues-de-regenerar-el-qr-0123' });
      const antes = await instantanea();
      const contenidos = [
        '',
        alumno.token,
        'AQ1:',
        `AQ1:${randomUUID()}`,
        `AQ1:${'x'.repeat(190)}`,
        deB.contenido,
        viejo,
      ];

      const respuestas = [];
      for (const contenido of contenidos) {
        respuestas.push(
          await autorizarCrudo(ctx, cookies.secretaria, cuerpoAutorizar(alumno, C(), 'QR', { contenido })),
        );
      }

      for (const [i, respuesta] of respuestas.entries()) {
        expect([respuesta.status, codigoDe(respuesta)], `${contenidos[i]}: ${respuesta.texto.slice(0, 200)}`).toEqual([
          404,
          'QR_NO_RECONOCIDO',
        ]);
        const contenido = contenidos[i] ?? '';
        if (contenido.length > 3) expect(respuesta.texto, 'no repite lo recibido').not.toContain(contenido);
      }
      mismoCuerpo(respuestas);
      expect(await instantanea()).toBe(antes);
    });

    it('un alumnoId que no es UUID, que no existe, de otra academia o de un CLIENTE responde el mismo 404 NO_ENCONTRADO, sin repetir lo recibido y sin escribir', async () => {
      const deB = await crearAlumno020(ctx, esc, { academia: 'B', claseIds: [esc.e.lunesB.id] });
      const cliente = await sembrarAlumno(esc, { estado: 'CLIENTE', matriculas: [] });
      const antes = await instantanea();
      const ids = ['no-es-un-uuid', randomUUID(), deB.alumnoId, cliente.alumnoId];

      const respuestas = [];
      for (const alumnoId of ids) {
        respuestas.push(
          await autorizarCrudo(ctx, cookies.secretaria, cuerpoAutorizar({ alumnoId, contenido: '' }, C(), 'MANUAL')),
        );
      }

      for (const [i, respuesta] of respuestas.entries()) {
        expect([respuesta.status, codigoDe(respuesta)], `${ids[i]}: ${respuesta.texto.slice(0, 200)}`).toEqual([
          404,
          'NO_ENCONTRADO',
        ]);
        expect(respuesta.texto, 'no repite lo recibido').not.toContain(ids[i] as string);
      }
      mismoCuerpo(respuestas);
      expect(await instantanea()).toBe(antes);
    });

    it('una clase que no existe o es de otra academia responde el mismo 404 NO_ENCONTRADO (el mismo cuerpo en los dos casos), sin repetir el id y sin escribir', async () => {
      const antes = await instantanea();
      const ids = [randomUUID(), esc.lunes19B.id];

      const respuestas = [
        await autorizar(ctx, cookies.secretaria, alumno, ids[0] as string),
        await autorizar(ctx, cookies.secretaria, alumno, ids[1] as string, 'MANUAL'),
      ];

      for (const [i, respuesta] of respuestas.entries()) {
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 200)).toEqual([404, 'NO_ENCONTRADO']);
        expect(respuesta.texto).not.toContain(ids[i] as string);
      }
      mismoCuerpo(respuestas);
      expect(await instantanea()).toBe(antes);
    });

    it('el 404 del alumno va antes que el de la clase (un QR inventado con una clase que no existe responde QR_NO_RECONOCIDO) y el de la clase va antes que cualquier regla del alumno (un alumno inactivo con una clase que no existe responde 404, no ALUMNO_INACTIVO)', async () => {
      const inactivo = await nuevoAlumno();
      await cambiarAlumno(A(), inactivo.alumnoId, { estado: 'INACTIVO' });

      const delAlumno404 = await autorizar(
        ctx,
        cookies.secretaria,
        { alumnoId: '', contenido: 'AQ1:inventado' },
        randomUUID(),
      );
      const delaClase404 = await autorizar(ctx, cookies.secretaria, inactivo, randomUUID());

      expect(resumen(delAlumno404), delAlumno404.texto).toEqual([404, 'QR_NO_RECONOCIDO']);
      expect(resumen(delaClase404), delaClase404.texto).toEqual([404, 'NO_ENCONTRADO']);
    });

    it('la secretaria de B no ve a un alumno ni a una clase de A: el QR y el alumnoId de A con la sesión de B responden 404 y no escriben en ninguna de las dos', async () => {
      const antes = await instantanea();

      const porQr = await autorizar(ctx, cookies.secretariaB, alumno, esc.lunes19B.id, 'QR');
      const porId = await autorizar(ctx, cookies.secretariaB, alumno, esc.lunes19B.id, 'MANUAL');
      const claseDeA = await autorizar(
        ctx,
        cookies.secretariaB,
        { alumnoId: randomUUID(), contenido: '' },
        C(),
        'MANUAL',
      );

      expect(resumen(porQr)).toEqual([404, 'QR_NO_RECONOCIDO']);
      expect(resumen(porId)).toEqual([404, 'NO_ENCONTRADO']);
      expect(resumen(claseDeA)).toEqual([404, 'NO_ENCONTRADO']);
      expect(await instantanea()).toBe(antes);
    });
  });

  describe('los errores no filtran datos (criterio 17)', () => {
    it('SIN_CUPO dice solo qué día y hora no tienen cupo: detalles es { horas } y no aparece ningún inscrito, ni su nombre ni su DNI', async () => {
      const inscrito = await crearAlumno020(ctx, esc, {
        claseIds: [C()],
        nombres: 'Zulema',
        apellidos: 'Quispe Rojas',
        dni: '70912345',
      });
      await llenarClase(A(), C(), esc.e.plan.id, 19, { ahora: AHORA_020 });

      const respuesta = await autorizar(ctx, cookies.secretaria, alumno, C());

      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'SIN_CUPO']);
      expect(detallesDe(respuesta)).toEqual({ horas: horarioDeClases([C()]) });
      for (const dato of ['Zulema', 'Quispe', inscrito.dni, inscrito.alumnoId, inscrito.token]) {
        expect(respuesta.texto).not.toContain(dato);
      }
    });

    it('EN_SU_HORARIO muestra solo la hora de la sesión del propio alumno: detalles es { sesion: { horaInicio, horaFin } }', async () => {
      const dentro = en(ctx, esc, enLima('2026-12-14', '18:30'));

      const respuesta = await autorizar(ctx, dentro.secretaria, alumno, C());

      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'EN_SU_HORARIO']);
      expect(detallesDe(respuesta)).toEqual({ sesion: { horaInicio: '18:00', horaFin: '19:00' } });
      expect(respuesta.texto).not.toContain(alumno.dni);
    });

    it('CLAVE_YA_USADA no muestra la asistencia ajena: sin detalles, sin el id de la asistencia, sin el nombre, sin el DNI y sin el QR de quien la usó', async () => {
      const otro = await crearAlumno020(ctx, esc, { nombres: 'Wilmer', apellidos: 'Cardenas Paz', dni: '70123987' });
      const clave = randomUUID();
      const primera = await autorizar(ctx, cookies.secretaria, otro, C(), 'QR', { claveIdempotencia: clave });
      expect(primera.status, primera.texto).toBe(201);
      const asistenciaId = (primera.body?.['asistencia'] as { id: string }).id;

      const respuesta = await autorizar(ctx, cookies.secretaria, alumno, C(), 'QR', { claveIdempotencia: clave });

      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'CLAVE_YA_USADA']);
      expect(respuesta.body?.['detalles'] ?? null).toBeNull();
      for (const dato of ['Wilmer', 'Cardenas', otro.dni, otro.alumnoId, otro.token, asistenciaId]) {
        expect(respuesta.texto).not.toContain(dato);
      }
    });

    it('ninguna respuesta —el 201, el rechazo roja, el amarillo ni la consulta— lleva el DNI, el token del QR, la ficha médica ni el apoderado del alumno', async () => {
      const inactivo = await crearAlumno020(ctx, esc, {
        nombres: 'Rosario',
        apellidos: 'Huaman Diaz',
        dni: '70555123',
      });
      await cambiarAlumno(A(), inactivo.alumnoId, { estado: 'INACTIVO' });
      const respuestas = [
        await autorizar(ctx, cookies.secretaria, alumno, C()),
        await autorizar(ctx, cookies.secretaria, inactivo, C()),
        await autorizar(ctx, cookies.secretaria, alumno, C(), 'MANUAL'),
        await clasesEnCurso(ctx, cookies.secretaria, alumno.alumnoId),
      ];

      for (const respuesta of respuestas) {
        for (const dato of [alumno.dni, alumno.token, inactivo.dni, inactivo.token])
          expect(respuesta.texto).not.toContain(dato);
        expect(respuesta.texto).not.toMatch(/alergia|enfermedad|medicamento|tipo_sangre|seguro|apoderado|parentesco/i);
      }
    });

    it('los 404 de la consulta y del cuerpo tienen el mismo cuerpo exista o no la fila en otra academia', async () => {
      const deB = await crearAlumno020(ctx, esc, { academia: 'B', claseIds: [esc.e.lunesB.id] });

      const existeEnB = await autorizar(ctx, cookies.secretaria, deB, C(), 'MANUAL');
      const noExiste = await autorizar(
        ctx,
        cookies.secretaria,
        { alumnoId: randomUUID(), contenido: '' },
        C(),
        'MANUAL',
      );
      const consultaB = await clasesEnCurso(ctx, cookies.secretaria, deB.alumnoId);
      const consultaNada = await clasesEnCurso(ctx, cookies.secretaria, randomUUID());

      expect(existeEnB.texto).toBe(noExiste.texto);
      expect(consultaB.texto).toBe(consultaNada.texto);
      expect(resumen(consultaB)).toEqual([404, 'NO_ENCONTRADO']);
    });
  });

  describe('aislamiento de la consulta (criterio 21)', () => {
    it('con la sesión de A no aparecen las clases, los entrenadores ni la ocupación de B: la clase de B de las 19:00 no está en la lista y un alumnoId de B responde 404', async () => {
      const deB = await crearAlumno020(ctx, esc, { academia: 'B', claseIds: [esc.e.lunesB.id] });
      await llenarClase(esc.e.B.id, esc.lunes19B.id, esc.e.planB.id, 20, { ahora: AHORA_020 });

      const deA = await clasesEnCurso(ctx, cookies.secretaria, alumno.alumnoId);
      const pedidaDeB = await clasesEnCurso(ctx, cookies.secretaria, deB.alumnoId);

      const ids = (deA.body?.['clases'] as { id: string }[]).map((c) => c.id);
      expect(ids).toContain(C());
      expect(ids).not.toContain(esc.lunes19B.id);
      expect(deA.texto).not.toContain(esc.lunes19B.id);
      expect(resumen(pedidaDeB)).toEqual([404, 'NO_ENCONTRADO']);
    });

    it('la secretaria de B con un alumnoId de A recibe 404, y sus clases solo son las de B', async () => {
      const deB = await crearAlumno020(ctx, esc, { academia: 'B', claseIds: [esc.e.lunesB.id] });

      const ajeno = await clasesEnCurso(ctx, cookies.secretariaB, alumno.alumnoId);
      const propio = await clasesEnCurso(ctx, cookies.secretariaB, deB.alumnoId);

      expect(resumen(ajeno)).toEqual([404, 'NO_ENCONTRADO']);
      const ids = ((propio.body?.['clases'] ?? []) as { id: string }[]).map((c) => c.id);
      expect(propio.status, propio.texto).toBe(200);
      expect(ids).toEqual([esc.lunes19B.id]);
    });
  });

  // El marcado normal del alumno por su propia clase no cambia con esta historia: se usa como control de que los ayudantes arman a un alumno que sí puede marcar.
  it('control: el alumno de la prueba marca su clase de las 18:00 a las 18:05 (el marcado de siempre responde 201)', async () => {
    const dentro = en(ctx, esc, enLima('2026-12-14', '18:05'));

    const respuesta = await marcar(ctx, 'QR', dentro.secretaria, alumno);

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
  });
});
