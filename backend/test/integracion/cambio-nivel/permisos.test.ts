// spec: 029-ajustes-pruebas (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AlumnoDeAsistencia, en } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  ACCION_NIVEL,
  cambiarNivel,
  cambiarNivelConHorario,
  delIntermedio,
  type EscenarioDeNivel,
  inexistente,
  instantaneaDeNivel,
  prepararEscenarioDeNivel,
} from '../../utilidades/escenario-cambio-nivel';
import { nivelDelAlumno } from '../../utilidades/escenario-evaluaciones';
import {
  clasesDeLaMatricula,
  codigoDeRespuesta,
  crearAlumnoDeHorario,
  ordenados,
} from '../../utilidades/escenario-horario';
import { INSTANTES } from '../../utilidades/escenario-renovacion';
import { type Objeto, type RespuestaApi } from '../../utilidades/inscripciones';
import { cookieDeSesion } from '../../utilidades/superadmins';
import { actualizarUsuario } from '../../utilidades/usuarios';

// Criterio 2.3 (crítico, sección 2.1, D-29): las dos rutas del cambio de nivel llevan `@Permiso('MODIFICAR_HORARIO_ALUMNO')`: `ADMIN` y `SECRETARIA` pasan; `ENTRENADOR` y `ALUMNO`, 403 `SIN_PERMISO`, sin escribir ni auditar; sin sesión o solo con la del Superadmin, 401; clave pendiente, 403 `CAMBIO_DE_CLAVE_OBLIGATORIO` (orden del criterio 3 de 013: sesión → cambio de contraseña → permiso → cuerpo → operación).
// Lecturas estrictas elegidas: (1) el rol se lee de la base en cada petición; (2) el 403 del permiso va antes que el 400 del cuerpo y que cualquier 404 o 409 de la operación; (3) el 401 y el 403 de la clave pendiente van antes que el permiso; (4) solo se prueba la ruta de escritura (la lectura 2.1 comparte el permiso y su prueba es obligatoria, no protegida).

type Rol = 'admin' | 'secretaria' | 'entrenador' | 'alumno';

describe('permisos del cambio de nivel directo (criterio 2.3)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeNivel;
  let alumno: AlumnoDeAsistencia;
  let galletas: ReturnType<typeof en>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeNivel(ctx);
    alumno = await crearAlumnoDeHorario(ctx, esc);
    galletas = en(ctx, esc, INSTANTES.jueves26);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const cookieDe = (rol: Rol): string => (rol === 'alumno' ? alumno.cookie : galletas[rol]);
  const enviar = (cookie: string | undefined, alumnoId: string, sobre: Objeto = {}): Promise<RespuestaApi> =>
    cambiarNivel(ctx, cookie, alumnoId, sobre);

  describe('quién puede cambiar el nivel', () => {
    it.each(['admin', 'secretaria'] as const)(
      'el rol %s pasa el permiso y cambia el nivel con las clases de la matrícula (200)',
      async (rol) => {
        const respuesta = await cambiarNivelConHorario(
          ctx,
          cookieDe(rol),
          alumno.alumnoId,
          alumno.matriculaId,
          delIntermedio(esc),
        );

        expect(respuesta.status, respuesta.texto.slice(0, 400)).toBe(200);
        expect(await nivelDelAlumno(A(), alumno.alumnoId)).toBe('INTERMEDIO');
        expect(await clasesDeLaMatricula(A(), alumno.matriculaId)).toEqual(ordenados(delIntermedio(esc)));
      },
    );

    it.each(['entrenador', 'alumno'] as const)(
      'el rol %s recibe 403 SIN_PERMISO sin escribir ni auditar, con una petición válida, con campos de más, con un alumno que no existe y con un id que no es UUID',
      async (rol) => {
        const antes = await instantaneaDeNivel(esc);

        const respuestas = [
          await enviar(cookieDe(rol), alumno.alumnoId),
          await cambiarNivelConHorario(ctx, cookieDe(rol), alumno.alumnoId, alumno.matriculaId, delIntermedio(esc)),
          await enviar(cookieDe(rol), alumno.alumnoId, { campoDeMas: true }),
          await enviar(cookieDe(rol), inexistente()),
          await enviar(cookieDe(rol), 'no-es-un-uuid'),
        ];

        for (const respuesta of respuestas) {
          expect([respuesta.status, codigoDeRespuesta(respuesta)], `${rol}: ${respuesta.texto.slice(0, 200)}`).toEqual([
            403,
            'SIN_PERMISO',
          ]);
        }
        expect(await instantaneaDeNivel(esc), 'un 403 no escribe').toBe(antes);
        expect(await leerAuditoriaDeAcademia(A(), ACCION_NIVEL)).toEqual([]);
      },
    );

    it('el alumno no cambia su propio nivel desde su cuenta: 403 SIN_PERMISO sobre su propio id', async () => {
      const respuesta = await enviar(alumno.cookie, alumno.alumnoId, { nivel: 'AVANZADO' });

      expect([respuesta.status, codigoDeRespuesta(respuesta)], respuesta.texto.slice(0, 200)).toEqual([
        403,
        'SIN_PERMISO',
      ]);
      expect(await nivelDelAlumno(A(), alumno.alumnoId)).toBe('BASICO');
    });

    it('el rol se lee de la base en cada petición: la secretaria que pasa a ENTRENADOR pierde el permiso al instante', async () => {
      await actualizarUsuario(A(), esc.e.secretariaA.id, { rol: 'ENTRENADOR' });

      const respuesta = await enviar(galletas.secretaria, alumno.alumnoId);

      expect([respuesta.status, codigoDeRespuesta(respuesta)], respuesta.texto.slice(0, 200)).toEqual([
        403,
        'SIN_PERMISO',
      ]);
      expect(await nivelDelAlumno(A(), alumno.alumnoId)).toBe('BASICO');
    });
  });

  describe('sesión y contraseña', () => {
    it('sin sesión, 401 NO_AUTENTICADO, aun con campos de más o un alumno que no existe; el Superadmin y una cookie rota también reciben 401', async () => {
      const antes = await instantaneaDeNivel(esc);

      const respuestas = [
        await enviar(undefined, alumno.alumnoId),
        await enviar(undefined, alumno.alumnoId, { campoDeMas: true }),
        await enviar(undefined, inexistente()),
        await enviar(cookieDeSesion(esc.e.superadmin, INSTANTES.jueves26), alumno.alumnoId),
        await enviar('aq_sesion=no-es-un-token', alumno.alumnoId),
      ];

      for (const respuesta of respuestas) {
        expect([respuesta.status, codigoDeRespuesta(respuesta)], respuesta.texto.slice(0, 200)).toEqual([
          401,
          'NO_AUTENTICADO',
        ]);
      }
      expect(await instantaneaDeNivel(esc)).toBe(antes);
    });

    it('con el cambio de contraseña pendiente, 403 CAMBIO_DE_CLAVE_OBLIGATORIO antes que el permiso, el cuerpo y el alumno', async () => {
      await actualizarUsuario(A(), esc.e.secretariaA.id, { debe_cambiar_clave: true });
      await actualizarUsuario(A(), esc.e.entrenadorA.id, { debe_cambiar_clave: true });
      await actualizarUsuario(A(), alumno.usuarioId, { debe_cambiar_clave: true });

      for (const rol of ['secretaria', 'entrenador', 'alumno'] as const) {
        for (const respuesta of [
          await enviar(cookieDe(rol), alumno.alumnoId),
          await enviar(cookieDe(rol), inexistente(), { campoDeMas: true }),
        ]) {
          expect([respuesta.status, codigoDeRespuesta(respuesta)], rol).toEqual([403, 'CAMBIO_DE_CLAVE_OBLIGATORIO']);
        }
      }
      expect(await nivelDelAlumno(A(), alumno.alumnoId)).toBe('BASICO');
    });

    it('con la clave de la secretaria ya cambiada, el cambio pasa (control del caso anterior): 200', async () => {
      await actualizarUsuario(A(), esc.e.entrenadorA.id, { debe_cambiar_clave: true });

      const respuesta = await enviar(galletas.secretaria, alumno.alumnoId);

      expect(respuesta.status, respuesta.texto).toBe(200);
    });
  });
});
