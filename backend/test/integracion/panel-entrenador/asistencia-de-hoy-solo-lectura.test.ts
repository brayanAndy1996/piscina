// spec: 025-lista-alumnos (pruebas protegidas)
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 1; D-43 punto 9 y P4, aprobada por Bryan el 22/12/2026): `matricula_horarios` (y la vista `horarios_con_clase` para leer la clase) reemplaza a `matricula_clases` en las consultas y listas de tablas de este archivo. No se quitó ni se debilitó ninguna comprobación.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { insertarAuditoria, leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  AHORA_025B,
  insertarAsistenciaDeLaClase,
  insertarFaltaDeLaClase,
} from '../../utilidades/escenario-asistencia-de-hoy';
import {
  conLimiteCorto,
  crearAlumnoDe012,
  type EscenarioDelEntrenador,
  prepararEscenarioDelEntrenador,
  sesionesDe012,
} from '../../utilidades/escenario-entrenador';
import { codigoDe, grabarSentencias, instantaneaDeTodasLasTablas, pedirCrudo } from '../../utilidades/escenario-panel';
import {
  asistenciaDeHoyDe,
  exigirRutaDeLaAsistenciaDeHoy,
  exigirRutaDeLasClasesDeLaLista,
  pedirAsistenciaDeHoy,
  pedirClasesDeLaLista,
  RUTA_ASISTENCIA_DE_HOY,
  RUTA_CLASES_DE_LA_LISTA,
} from '../../utilidades/lista-alumnos-025b';
import { pedirLista, RUTA_LISTA } from '../../utilidades/lista-alumnos';
import { abrirRetenedor } from '../../utilidades/planes-clases';

// Criterio 35 (crítico, sección 2.1, RN-18, DR-5 de 012): con la sesión de un entrenador, `POST /api/alumnos/lista` (con y sin `claseId` de una clase suya) y `GET /api/alumnos/clases` responden 403 `SIN_PERMISO`, sin leer el cuerpo. Después de 20 llamadas a `GET /api/mi-horario/asistencia-de-hoy`, ninguna tabla cambia
// ni se audita (como el criterio 8 de 012); la lectura corre en `REPEATABLE READ`, sin bloqueos. La prueba de inventario del entrenador (criterio 9 de 012, `inventario-de-escrituras.test.ts`) pasa sin cambios: no se toca en esta entrega (las dos rutas nuevas son lecturas).
// Lecturas estrictas elegidas: «hoy» es el lunes 16/11/2026 a las 19:30 de Lima; «sin leer el cuerpo» es que un cuerpo inválido (un `claseId` que no es UUID, un `mes` sin clase, una página 0) recibe 403 y no 400, y que no se lee ninguna tabla del negocio; los rechazos no traen ni el apellido ni el id de la clase ni el de
// los alumnos; «ninguna tabla cambia» compara todas las tablas del negocio de A y de B (como dueño) y la auditoría de A y de B; «una sola transacción» es que las sentencias de las tablas de la lectura (`clases`, `alumnos`, `matriculas`, `matricula_clases`, `asistencias`, `inasistencias`) llegan todas dentro de una misma transacción
// (la de la sesión, que lee `usuarios` y `academias`, es otra), que empieza con BEGIN, termina con COMMIT y declara `REPEATABLE READ` en alguna de sus sentencias; «sin bloqueos» es que ninguna sentencia lleva `FOR UPDATE`, `FOR SHARE`, `FOR NO KEY UPDATE`, `FOR KEY SHARE`, `LOCK` ni `advisory` y que, con las filas del alumno, de sus matrículas y de la
// clase retenidas con `FOR UPDATE`, la ruta responde sin esperar.

describe('criterio 35: las rutas del personal siguen cerradas para el entrenador y la asistencia de hoy solo lee', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let suyo: AlumnoDeAsistencia;
  let conFalta: AlumnoDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDelEntrenador(ctx);
    exigirRutaDeLaAsistenciaDeHoy(ctx.app);
    exigirRutaDeLasClasesDeLaLista(ctx.app);
    sesiones = sesionesDe012(ctx, esc, AHORA_025B);
    suyo = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id], nombres: 'Ana', apellidos: 'SoloLecturaHoyZq' });
    conFalta = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id], nombres: 'Beto', apellidos: 'ConFaltaHoyZq' });
    await insertarAsistenciaDeLaClase(esc, suyo, esc.c1.id, { hora: '18:04' });
    await insertarFaltaDeLaClase(esc, conFalta, esc.c1.id);
    await insertarAuditoria(esc.e.A.id, 'ACCION_PREVIA_A');
  }, 120_000);
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const instantanea = () => instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);
  const pedir = (cookie: string = sesiones.e1) => pedirAsistenciaDeHoy(ctx.app, cookie);
  const TABLAS_DEL_NEGOCIO =
    /\b(alumnos|matriculas|matricula_horarios|horarios_con_clase|asistencias|inasistencias|configuraciones|pagos|planes|clases|fichas_medicas|apoderados)\b/i;

  describe('el entrenador no entra a las rutas del personal de la 025', () => {
    const CUERPOS: [string, () => unknown][] = [
      ['sin cuerpo', () => undefined],
      ['{}', () => ({})],
      ['con la clase suya', () => ({ claseId: esc.c1.id })],
      ['con la clase suya y el mes siguiente', () => ({ claseId: esc.c1.id, mes: 'SIGUIENTE' })],
      ['con la clase de otro entrenador', () => ({ claseId: esc.c2.id })],
      ['con un claseId que no es UUID', () => ({ claseId: 'no-es-un-uuid' })],
      ['con un mes sin clase', () => ({ mes: 'SIGUIENTE' })],
      ['con una página inválida', () => ({ pagina: 0 })],
      ['con el nombre de su alumno', () => ({ texto: 'SoloLecturaHoyZq', claseId: esc.c1.id })],
      ['con el DNI de su alumno', () => ({ texto: suyo.dni, claseId: esc.c1.id })],
    ];

    it.each(CUERPOS)(
      'criterio 35: POST /api/alumnos/lista %s responde 403 SIN_PERMISO (no 400), sin datos de la clase ni de sus alumnos',
      async (_nombre, cuerpo) => {
        const respuesta = await pedirLista(ctx.app, sesiones.e1, cuerpo());

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 200)).toEqual([403, 'SIN_PERMISO']);
        expect(respuesta.body?.['alumnos'], 'sin lista').toBeUndefined();
        expect(respuesta.body?.['clase'], 'sin clase').toBeUndefined();
        for (const valor of [
          'SoloLecturaHoyZq',
          'ConFaltaHoyZq',
          suyo.alumnoId,
          conFalta.alumnoId,
          suyo.dni,
          esc.c1.id,
        ]) {
          expect(respuesta.texto, `no puede aparecer «${valor}»`).not.toContain(valor);
        }
      },
    );

    it('criterio 35: GET /api/alumnos/clases responde 403 SIN_PERMISO, también con parámetros en la dirección, sin datos', async () => {
      for (const ruta of [
        RUTA_CLASES_DE_LA_LISTA,
        `${RUTA_CLASES_DE_LA_LISTA}?claseId=${esc.c1.id}&entrenadorId=${esc.E1.id}`,
        `${RUTA_CLASES_DE_LA_LISTA}?mes=SIGUIENTE`,
      ]) {
        const respuesta = await pedirClasesDeLaLista(ctx.app, sesiones.e1, { ruta });

        expect([respuesta.status, codigoDe(respuesta)], `${ruta}: ${respuesta.texto.slice(0, 200)}`).toEqual([
          403,
          'SIN_PERMISO',
        ]);
        expect(respuesta.body?.['clases'], 'sin clases').toBeUndefined();
        expect(respuesta.texto).not.toContain(esc.c1.id);
      }
    });

    it('criterio 35: los rechazos no cambian ninguna fila ni dejan auditoría, y el cuerpo inválido no lee ninguna tabla del negocio', async () => {
      const antes = await instantanea();
      const auditoriaAntes = await leerAuditoriaDeAcademia(A());

      const { sentencias } = await grabarSentencias(async () => {
        for (const [, cuerpo] of CUERPOS) await pedirLista(ctx.app, sesiones.e1, cuerpo());
        await pedirClasesDeLaLista(ctx.app, sesiones.e1);
      });

      expect(await instantanea()).toEqual(antes);
      expect(await leerAuditoriaDeAcademia(A())).toEqual(auditoriaAntes);
      expect(
        sentencias.filter(
          (sentencia) => TABLAS_DEL_NEGOCIO.test(sentencia) && !/\b(usuarios|academias)\b/i.test(sentencia),
        ),
        'ningún rechazo lee las tablas del negocio',
      ).toEqual([]);
    });

    it('criterio 35: el mismo entrenador sí entra a su asistencia de hoy (control: el 403 es de las rutas del personal y no de la sesión)', async () => {
      expect((await pedir()).status).toBe(200);
      expect((await pedirCrudo(ctx.app, 'GET', '/api/mi-horario', { cookie: sesiones.e1 })).status).toBe(200);
    });
  });

  describe('20 lecturas de la asistencia de hoy no cambian ninguna tabla ni dejan auditoría', () => {
    it('criterio 35: 20 llamadas (con y sin parámetros) responden 200 y dejan todas las tablas de A y de B idénticas, sin auditoría nueva', async () => {
      const antes = await instantanea();
      const auditoriaAntes = await leerAuditoriaDeAcademia(A());

      for (let vez = 0; vez < 20; vez += 1) {
        const respuesta = await pedirAsistenciaDeHoy(ctx.app, vez % 2 === 0 ? sesiones.e1 : sesiones.e2, {
          ruta:
            vez % 3 === 0 ? `${RUTA_ASISTENCIA_DE_HOY}?claseId=${esc.c1.id}&fecha=2026-11-17` : RUTA_ASISTENCIA_DE_HOY,
        });

        expect(respuesta.status, `vez ${vez + 1}: ${respuesta.texto.slice(0, 200)}`).toBe(200);
      }

      expect(await instantanea()).toEqual(antes);
      expect(await leerAuditoriaDeAcademia(A())).toEqual(auditoriaAntes);
      expect(await leerAuditoriaDeAcademia(esc.e.B.id)).toEqual([]);
    });

    it('criterio 35: las peticiones rechazadas de la ruta (403 del personal y del alumno, 401 sin sesión) tampoco cambian ninguna tabla ni dejan auditoría', async () => {
      const antes = await instantanea();
      const auditoriaAntes = await leerAuditoriaDeAcademia(A());

      for (const [cookie, estado] of [
        [sesiones.admin, 403],
        [sesiones.secretaria, 403],
        [suyo.cookie, 403],
        [undefined, 401],
      ] as const) {
        expect((await pedirAsistenciaDeHoy(ctx.app, cookie)).status).toBe(estado);
      }

      expect(await instantanea()).toEqual(antes);
      expect(await leerAuditoriaDeAcademia(A())).toEqual(auditoriaAntes);
    });
  });

  describe('una sola transacción de la academia REPEATABLE READ, sin bloqueos', () => {
    const TABLAS_DE_LA_LECTURA =
      /\b(clases|alumnos|matriculas|matricula_horarios|horarios_con_clase|asistencias|inasistencias|fichas_medicas|apoderados)\b/i;
    const BLOQUEOS = /\bfor\s+(update|share|no\s+key\s+update|key\s+share)\b|\block\s+table\b|advisory/i;
    const ESCRITURAS = /^(insert|update|delete|truncate|merge|alter|drop|create)\b/i;

    it('criterio 35: las lecturas llegan todas en una misma transacción REPEATABLE READ (con las matrículas y las asistencias), sin FOR UPDATE, FOR SHARE ni bloqueos consultivos y sin escribir', async () => {
      await pedir();

      const { resultado, sentencias, transacciones } = await grabarSentencias(() => pedir());

      expect(resultado.status, resultado.texto.slice(0, 200)).toBe(200);
      const conTablasDeLaLectura = transacciones.filter((transaccion) =>
        transaccion.some((sentencia) => TABLAS_DE_LA_LECTURA.test(sentencia)),
      );
      expect(conTablasDeLaLectura, 'las lecturas ocurren en una sola transacción').toHaveLength(1);
      const unica = conTablasDeLaLectura[0] as string[];
      expect(unica[0], 'la transacción empieza con BEGIN').toMatch(/^begin\b/i);
      expect(unica.at(-1), 'y termina con COMMIT').toMatch(/^commit\b/i);
      expect(
        unica.some((sentencia) => /isolation\s+level\s+repeatable\s+read/i.test(sentencia)),
        `la transacción declara REPEATABLE READ: ${unica.slice(0, 3).join(' | ')}`,
      ).toBe(true);
      expect(
        unica.some((sentencia) => /\bmatriculas\b/i.test(sentencia)),
        'lee las matrículas en esa transacción',
      ).toBe(true);
      expect(
        unica.some((sentencia) => /\basistencias\b/i.test(sentencia)),
        'lee las asistencias en esa transacción',
      ).toBe(true);
      expect(
        sentencias.filter((sentencia) => BLOQUEOS.test(sentencia)),
        'sin bloqueos',
      ).toEqual([]);
      expect(
        sentencias.filter((sentencia) => ESCRITURAS.test(sentencia)),
        'sin escrituras',
      ).toEqual([]);
    });

    it('criterio 35: con la fila del alumno, la de sus matrículas y la de su clase retenidas con FOR UPDATE, la ruta responde sin esperar', async () => {
      const retenedor = await abrirRetenedor(A());
      try {
        await retenedor.consultar('SELECT id FROM alumnos WHERE academia_id = $1::uuid AND id = $2::uuid FOR UPDATE', [
          A(),
          suyo.alumnoId,
        ]);
        await retenedor.consultar(
          'SELECT id FROM matriculas WHERE academia_id = $1::uuid AND alumno_id = $2::uuid ORDER BY id FOR UPDATE',
          [A(), suyo.alumnoId],
        );
        await retenedor.consultar('SELECT id FROM clases WHERE academia_id = $1::uuid AND id = $2::uuid FOR UPDATE', [
          A(),
          esc.c1.id,
        ]);

        const respuesta = await conLimiteCorto(pedir());

        expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(200);
        expect(asistenciaDeHoyDe(respuesta).clases[0]?.alumnos.length).toBe(2);
        expect(await retenedor.sesionesEsperando(), 'ninguna lectura espera una fila').toBe(0);
      } finally {
        await retenedor.liberar('ROLLBACK');
      }
    });
  });

  describe('la inexistencia de otras escrituras', () => {
    it('criterio 35: las rutas nuevas son solo lectura: POST /api/mi-horario/asistencia-de-hoy y POST /api/alumnos/clases responden 404 y no cambian nada', async () => {
      const antes = await instantanea();

      for (const [ruta, cookie] of [
        [RUTA_ASISTENCIA_DE_HOY, sesiones.e1],
        [RUTA_CLASES_DE_LA_LISTA, sesiones.secretaria],
      ] as const) {
        for (const metodo of ['POST', 'PUT', 'PATCH', 'DELETE']) {
          const respuesta = await pedirCrudo(ctx.app, metodo, ruta, { cookie, cuerpo: {} });

          expect(
            [respuesta.status, codigoDe(respuesta)],
            `${metodo} ${ruta}: ${respuesta.texto.slice(0, 200)}`,
          ).toEqual([404, 'NO_ENCONTRADO']);
        }
      }

      expect(await instantanea()).toEqual(antes);
      expect(RUTA_LISTA, 'la ruta de la lista no cambia').toBe('/api/alumnos/lista');
    });
  });
});
