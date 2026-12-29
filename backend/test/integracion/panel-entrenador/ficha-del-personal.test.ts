// spec: 012-panel-entrenador (pruebas protegidas)
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 1; D-43 punto 9 y P4, aprobada por Bryan el 22/12/2026): `matricula_horarios` (y la vista `horarios_con_clase` para leer la clase) reemplaza a `matricula_clases` en las consultas y listas de tablas de este archivo. No se quitó ni se debilitó ninguna comprobación.
import { randomUUID } from 'node:crypto';
import { edadEnFecha } from '@aquagestion/contratos';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { cambiarAlumno, type AppCarnet, crearAppCarnet, RUTA_MI_CARNET } from '../../utilidades/escenario-carnet';
import {
  AHORA_012,
  CLAVES_DE_LA_FICHA_DEL_PERSONAL,
  CLAVES_DE_LA_FICHA_MEDICA,
  CLAVES_DEL_ALUMNO_DEL_PERSONAL,
  CLAVES_DEL_APODERADO_DEL_PERSONAL,
  CLAVES_DEL_CONTACTO_DE_EMERGENCIA,
  crearAlumnoDe012,
  crearReservaDe24Horas,
  type EscenarioDelEntrenador,
  fichaDelPersonalDe,
  HOY_012,
  ordenar,
  prepararEscenarioDelEntrenador,
  prohibidosEnLaFichaDelPersonal,
  rutaFichaDelPersonal,
  sesionesDe012,
  sinNinguno,
} from '../../utilidades/escenario-entrenador';
import {
  clavesDe,
  codigoDe,
  grabarSentencias,
  instantaneaDeTodasLasTablas,
  pedirCrudo,
  sembrarDatosSensibles,
} from '../../utilidades/escenario-panel';
import { cookieDeSesion } from '../../utilidades/superadmins';
import { actualizarUsuario, cookieDeUsuario, fijarEstadoDeAcademia } from '../../utilidades/usuarios';

// Criterio 21 (crítico, RN-21, sección 2.1, D-23, DR-6): `GET /api/alumnos/{id}/ficha`, con `@Permiso('VER_FICHA_ALUMNO')` y alcance `TODO`, responde 200 con `fichaDelPersonalSchema` (estricto): `alumno` (`id`, `dni`, `nombres`, `apellidos`, `fechaNacimiento`, `edad`, `esMenor`, `telefono`, `correo`, `direccion`, `gradoColegio`, `nivel`, `estado`), `fichaMedica` (los campos del criterio 14, o `null`) y `apoderado` (`nombres`, `apellidos`,
// `dni`, `parentesco`, `telefono`, `correo`, o `null`). Sin consentimientos, QR, `foto_clave`, seguimiento, pagos ni montos. `ENTRENADOR` y `ALUMNO`, 403 `SIN_PERMISO`; las demás respuestas de acceso, las del criterio 4. Un `{id}` que no es UUID, inexistente, de otra academia o de un `CLIENTE`: 404 `NO_ENCONTRADO`. Con A y B, el alumno de B con la sesión de A responde 404. `HEAD`, 404 (`/alumnos` ya está en `PREFIJOS_SIN_HEAD`).
// Lecturas estrictas elegidas: las claves se comprueban a toda profundidad; el administrador y la secretaria reciben el mismo cuerpo; el alumno `INACTIVO` es visible para recepción (solo el `CLIENTE` es 404); «las demás respuestas de acceso, las del criterio 4» son sin sesión y Superadmin 401, cambio pendiente 403, academia suspendida igual a `GET /api/mi-panel` y sesión invalidada 401; los cuatro 404 tienen el mismo cuerpo que el 404 de la 008 de un alumno que no
// existe (`GET /api/alumnos/{id}/carnet`); `HEAD` responde 404 sin leer ninguna tabla del negocio; la ficha de recepción sí lleva el DNI, el teléfono, el correo, la dirección y el grado del alumno y el DNI y el correo del apoderado (no son «datos que no le tocan» a recepción), pero no los pagos, los consentimientos, el QR, la foto, el seguimiento ni los motivos.

const DATOS = 4;

describe('la ficha completa de recepción (criterio 21)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let menor: AlumnoDeAsistencia;
  let adulto: AlumnoDeAsistencia;
  let sensibles: { textos: string[]; identificadores: string[] };

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDelEntrenador(ctx);
    sesiones = sesionesDe012(ctx, esc);
    menor = await crearAlumnoDe012(esc, {
      claseIds: [esc.c1.id],
      conApoderado: true,
      fechaNacimiento: '2013-08-17',
      nombres: 'Ana',
      apellidos: 'FichaMenorZq',
    });
    await ejecutarComo(
      'propietario',
      `UPDATE alumnos SET grado_colegio = 'SECUNDARIA_4'::grado_colegio WHERE academia_id = $1::uuid AND id = $2::uuid`,
      [esc.e.A.id, menor.alumnoId],
      { academiaId: esc.e.A.id },
    );
    await ejecutarComo(
      'propietario',
      `UPDATE apoderados SET parentesco = 'MADRE'::parentesco WHERE academia_id = $1::uuid AND alumno_id = $2::uuid`,
      [esc.e.A.id, menor.alumnoId],
      { academiaId: esc.e.A.id },
    );
    sensibles = await sembrarDatosSensibles(esc, menor, { n: DATOS, conApoderado: true });
    adulto = await crearAlumnoDe012(esc, {
      claseIds: [esc.c2.id],
      fechaNacimiento: '1990-06-15',
      nombres: 'Bruno',
      apellidos: 'FichaAdultoZq',
    });
  }, 60_000);
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const pedir = (id: string, cookie?: string) => pedirCrudo(ctx.app, 'GET', rutaFichaDelPersonal(id), { cookie });
  const instantanea = () => instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);

  describe('lo que lleva', () => {
    it.each(['admin', 'secretaria'] as const)(
      '%s: 200 con las claves exactas, los datos personales, la ficha médica y el apoderado de un menor',
      async (rol) => {
        const respuesta = await pedir(menor.alumnoId, sesiones[rol]);

        const ficha = fichaDelPersonalDe(respuesta);
        expect(Object.keys(ficha).sort()).toEqual(CLAVES_DE_LA_FICHA_DEL_PERSONAL);
        expect(Object.keys(ficha.alumno).sort()).toEqual(CLAVES_DEL_ALUMNO_DEL_PERSONAL);
        expect(Object.keys(ficha.fichaMedica ?? {}).sort()).toEqual(CLAVES_DE_LA_FICHA_MEDICA);
        expect(Object.keys(ficha.fichaMedica?.contactoEmergencia ?? {}).sort()).toEqual(
          CLAVES_DEL_CONTACTO_DE_EMERGENCIA,
        );
        expect(Object.keys(ficha.apoderado ?? {}).sort()).toEqual(CLAVES_DEL_APODERADO_DEL_PERSONAL);
        expect(ficha.alumno).toEqual({
          id: menor.alumnoId,
          dni: menor.dni,
          nombres: 'Ana',
          apellidos: 'FichaMenorZq',
          fechaNacimiento: '2013-08-17',
          edad: edadEnFecha('2013-08-17', HOY_012),
          esMenor: true,
          telefono: `TEL-ALUMNO-UNICO-${DATOS}`,
          correo: `alumno.unico${DATOS}@ejemplo.invalid`,
          direccion: `Jr. Direccion Unica ${DATOS} Zq`,
          gradoColegio: 'SECUNDARIA_4',
          nivel: 'AVANZADO',
          estado: 'ALUMNO_ACTIVO',
        });
        expect(ficha.fichaMedica).toMatchObject({
          alergias: `ALERGIA-UNICA-${DATOS}`,
          enfermedades: `ENFERMEDAD-UNICA-${DATOS}`,
          medicamentos: `MEDICAMENTO-UNICO-${DATOS}`,
          seguro: `SEGURO-UNICO-${DATOS}`,
          contactoEmergencia: {
            nombre: `CONTACTO-EMERGENCIA-UNICO-${DATOS}`,
            telefono: `TEL-EMERGENCIA-UNICO-${DATOS}`,
          },
        });
        expect(ficha.apoderado).toEqual({
          nombres: `ApodNombre${DATOS}Zq`,
          apellidos: `ApodApellido${DATOS}Zq`,
          dni: `30${String(DATOS).padStart(2, '0')}${String(DATOS).padStart(2, '0')}01`,
          parentesco: 'MADRE',
          telefono: `TEL-APODERADO-UNICO-${DATOS}`,
          correo: `apoderado.unico${DATOS}@ejemplo.invalid`,
        });
        expect(clavesDe(ficha)).toEqual(
          ordenar([
            ...CLAVES_DE_LA_FICHA_DEL_PERSONAL,
            ...CLAVES_DEL_ALUMNO_DEL_PERSONAL,
            ...CLAVES_DE_LA_FICHA_MEDICA,
            ...CLAVES_DEL_CONTACTO_DE_EMERGENCIA,
            ...CLAVES_DEL_APODERADO_DEL_PERSONAL,
          ]),
        );
      },
    );

    it('el administrador y la secretaria reciben el mismo cuerpo', async () => {
      const deAdmin = await pedir(menor.alumnoId, sesiones.admin);
      const deSecretaria = await pedir(menor.alumnoId, sesiones.secretaria);

      expect(deAdmin.status, deAdmin.texto.slice(0, 200)).toBe(200);
      expect(deSecretaria.texto).toBe(deAdmin.texto);
    });

    it('un adulto sin apoderado: `apoderado: null` y los datos opcionales que no tiene, en null, con todas las claves', async () => {
      const respuesta = await pedir(adulto.alumnoId, sesiones.secretaria);

      const ficha = fichaDelPersonalDe(respuesta);
      expect(Object.keys(ficha.alumno).sort()).toEqual(CLAVES_DEL_ALUMNO_DEL_PERSONAL);
      expect(ficha.apoderado).toBeNull();
      expect(ficha.alumno).toMatchObject({
        id: adulto.alumnoId,
        dni: adulto.dni,
        esMenor: false,
        edad: edadEnFecha('1990-06-15', HOY_012),
        gradoColegio: null,
        estado: 'ALUMNO_ACTIVO',
      });
      expect(Object.keys(ficha.fichaMedica ?? {}).sort()).toEqual(CLAVES_DE_LA_FICHA_MEDICA);
    });

    it('un alumno INACTIVO también se ve en recepción, con su estado; solo el CLIENTE es 404', async () => {
      await cambiarAlumno(A(), adulto.alumnoId, { estado: 'INACTIVO' });

      const respuesta = await pedir(adulto.alumnoId, sesiones.admin);

      expect(fichaDelPersonalDe(respuesta).alumno.estado).toBe('INACTIVO');
    });

    it('sin consentimientos, QR, foto_clave, seguimiento, pagos ni montos: ninguno de los textos ni de los identificadores sembrados', async () => {
      const respuesta = await pedir(menor.alumnoId, sesiones.admin);

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
      const { textos, identificadores } = prohibidosEnLaFichaDelPersonal(sensibles, menor);
      expect(textos.length, 'se sembraron los textos únicos').toBeGreaterThan(5);
      sinNinguno(respuesta.texto, textos, 'GET /api/alumnos/{id}/ficha');
      sinNinguno(respuesta.texto, identificadores, 'GET /api/alumnos/{id}/ficha');
    });
  });

  describe('quién puede pedirla', () => {
    it.each(['entrenador', 'alumno'] as const)(
      '%s: 403 SIN_PERMISO (el entrenador, también con un alumno suyo), sin datos del alumno ni cambios',
      async (rol) => {
        const cookie = rol === 'entrenador' ? sesiones.e1 : menor.cookie;
        const suyo = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id], nombres: 'Suyo', apellidos: 'DeE1Zq' });
        const antes = await instantanea();

        for (const id of [menor.alumnoId, suyo.alumnoId, randomUUID(), 'no-es-un-uuid']) {
          const respuesta = await pedir(id, cookie);

          expect([respuesta.status, codigoDe(respuesta)], `${rol} ${id}: ${respuesta.texto.slice(0, 200)}`).toEqual([
            403,
            'SIN_PERMISO',
          ]);
          expect(respuesta.texto).not.toContain('FichaMenorZq');
          expect(respuesta.texto).not.toContain('DeE1Zq');
        }

        expect(await instantanea()).toEqual(antes);
      },
    );

    it('sin sesión, 401 NO_AUTENTICADO; el Superadmin y una cookie rota también reciben 401', async () => {
      const respuestas = [
        await pedir(menor.alumnoId),
        await pedir(menor.alumnoId, cookieDeSesion(esc.e.superadmin, AHORA_012)),
        await pedir(menor.alumnoId, 'aq_sesion=no-es-un-token'),
      ];

      for (const respuesta of respuestas) {
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 200)).toEqual([401, 'NO_AUTENTICADO']);
      }
    });

    it('con el cambio de contraseña pendiente, 403 CAMBIO_DE_CLAVE_OBLIGATORIO antes que el permiso, para el administrador, la secretaria, el entrenador y el alumno', async () => {
      await actualizarUsuario(A(), esc.e.adminA.id, { debe_cambiar_clave: true });
      await actualizarUsuario(A(), esc.e.secretariaA.id, { debe_cambiar_clave: true });
      await actualizarUsuario(A(), esc.E1.id, { debe_cambiar_clave: true });
      await actualizarUsuario(A(), menor.usuarioId, { debe_cambiar_clave: true });

      for (const cookie of [sesiones.admin, sesiones.secretaria, sesiones.e1, menor.cookie]) {
        const respuesta = await pedir(menor.alumnoId, cookie);

        expect([respuesta.status, codigoDe(respuesta)]).toEqual([403, 'CAMBIO_DE_CLAVE_OBLIGATORIO']);
      }
    });

    it('con la academia suspendida responde lo mismo que GET /api/mi-panel (y que GET /api/mi-carnet)', async () => {
      await fijarEstadoDeAcademia(A(), 'SUSPENDIDA');

      for (const cookie of [sesiones.admin, sesiones.secretaria, sesiones.e1, menor.cookie]) {
        const delPanel = await pedirCrudo(ctx.app, 'GET', '/api/mi-panel', { cookie });
        const delCarnet = await pedirCrudo(ctx.app, 'GET', RUTA_MI_CARNET, { cookie });
        const respuesta = await pedir(menor.alumnoId, cookie);

        expect([delPanel.status, codigoDe(delPanel)], 'control').toEqual([403, 'ACADEMIA_SUSPENDIDA']);
        expect([delCarnet.status, delCarnet.texto], 'control con /api/mi-carnet').toEqual([
          delPanel.status,
          delPanel.texto,
        ]);
        expect([respuesta.status, respuesta.texto]).toEqual([delPanel.status, delPanel.texto]);
      }
    });

    it('una sesión invalidada (subió version_token) responde 401, y una sesión con la versión nueva vuelve a entrar', async () => {
      await actualizarUsuario(A(), esc.e.secretariaA.id, { version_token: 2 });

      const antigua = await pedir(menor.alumnoId, sesiones.secretaria);
      const vigente = await pedir(
        menor.alumnoId,
        cookieDeUsuario({ id: esc.e.secretariaA.id, academiaId: A(), rol: 'SECRETARIA' }, AHORA_012, {}, 2),
      );

      expect([antigua.status, codigoDe(antigua)]).toEqual([401, 'NO_AUTENTICADO']);
      expect(vigente.status, vigente.texto.slice(0, 200)).toBe(200);
    });
  });

  describe('404 NO_ENCONTRADO', () => {
    it('un id que no es UUID, inexistente, de otra academia o de un CLIENTE: el mismo 404 de la 008, byte a byte; con la sesión de B, el alumno de B sí se ve', async () => {
      const deB = await crearAlumnoDe012(esc, {
        claseIds: [esc.e.lunesB.id],
        academia: 'B',
        nombres: 'Beto',
        apellidos: 'DeBZq',
      });
      const cliente = await crearReservaDe24Horas(esc, {
        claseIds: [esc.c1.id],
        nombres: 'Cora',
        apellidos: 'ClienteZq',
      });
      const deLa008 = await pedirCrudo(ctx.app, 'GET', `/api/alumnos/${randomUUID()}/carnet`, {
        cookie: sesiones.admin,
      });
      expect([deLa008.status, codigoDe(deLa008)], 'control: el 404 de la 008').toEqual([404, 'NO_ENCONTRADO']);

      const cuerpos = new Set<string>();
      for (const [caso, id] of [
        ['no es UUID', 'no-es-un-uuid'],
        ['no existe', randomUUID()],
        ['de otra academia', deB.alumnoId],
        ['es un CLIENTE', cliente.alumnoId],
      ] as const) {
        for (const cookie of [sesiones.admin, sesiones.secretaria]) {
          const respuesta = await pedir(id, cookie);

          expect([respuesta.status, codigoDe(respuesta)], `${caso}: ${respuesta.texto.slice(0, 200)}`).toEqual([
            404,
            'NO_ENCONTRADO',
          ]);
          expect(respuesta.texto, caso).not.toContain('DeBZq');
          expect(respuesta.texto, caso).not.toContain('ClienteZq');
          cuerpos.add(respuesta.texto);
        }
      }

      expect([...cuerpos], 'los cuatro casos tienen el mismo cuerpo').toHaveLength(1);
      expect([...cuerpos][0], 'y es el de la 008').toBe(deLa008.texto);
      const conLaDeB = await pedir(deB.alumnoId, sesiones.adminB);
      expect(fichaDelPersonalDe(conLaDeB).alumno.id, 'control: la sesión de B sí ve al alumno de B').toBe(deB.alumnoId);
    });
  });

  describe('HEAD', () => {
    it('HEAD /api/alumnos/{id}/ficha responde 404 sin cuerpo y sin leer ninguna tabla del negocio', async () => {
      const TABLAS =
        /\b(clases|alumnos|matriculas|matricula_horarios|horarios_con_clase|asistencias|inasistencias|fichas_medicas|apoderados)\b/i;
      await pedirCrudo(ctx.app, 'HEAD', rutaFichaDelPersonal(menor.alumnoId), { cookie: sesiones.admin });

      const { resultado, sentencias } = await grabarSentencias(() =>
        pedirCrudo(ctx.app, 'HEAD', rutaFichaDelPersonal(menor.alumnoId), { cookie: sesiones.admin }),
      );

      expect(resultado.status).toBe(404);
      expect(resultado.texto, 'un HEAD no tiene cuerpo').toBe('');
      expect(
        sentencias.filter((sentencia) => TABLAS.test(sentencia) && !/\b(usuarios|academias)\b/i.test(sentencia)),
        'ninguna lectura de las tablas del negocio',
      ).toEqual([]);
    });
  });
});
