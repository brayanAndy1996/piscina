// spec: 017-dias-cierre-recuperacion (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  asistenciasDe,
  crearAlumnoDeAsistencia,
  en,
  enLima,
  marcarManual,
  resultadoDe,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  anularCierreApi,
  cierreDe,
  codigoDe,
  cuerpoCierre,
  cuerpoCierreTodoElDia,
  detalleCierreApi,
  detalleDe,
  type Escenario017,
  LUNES_16,
  leerCierres,
  listaDe,
  listarCierresApi,
  prepararEscenarioDe017,
  registrarCierreApi,
  RUTA_CIERRES,
  sembrarCierre,
} from '../../utilidades/escenario-cierres';
import {
  cuerpoAlta,
  crearClaseApi,
  instantaneaDeLaAcademia,
  sembrarClase,
  sembrarPersona,
} from '../../utilidades/escenario-clases-particulares';
import { ejecutarFaltas, inasistenciasDe, registrarPosterior } from '../../utilidades/escenario-faltas';

// Criterio 5 (crítico, D-23): con A y B, cierres en la misma fecha y clases a la misma hora: la lista de A no trae cierres de B; cualquier ruta con el id de un cierre de B responde 404 `NO_ENCONTRADO`; los afectados de un cierre de A solo traen clases, alumnos y particulares de A; un cierre de B no cambia el
// marcado, el registro posterior, la tarea de faltas ni las particulares de A, ni impide registrar en A uno que se cruce. `?academiaId=`, un `academiaId` en el cuerpo (400, campo de más) o en una cabecera no cambian nada.
// Lecturas estrictas elegidas: (1) el lunes 16/11/2026 A y B tienen su clase de las 18:00 (la de A con el entrenador de A, la de B con el de B) y los dos cierres son de todo el día; (2) «no cambia el marcado» se prueba con un alumno de A que marca durante su clase (201) y con la falta del alumno de A (que sí se registra) a
// la vez que el de B (cuya academia cerró) no tiene falta; (3) el detalle de un cierre de A trae solo las clases de A (y ninguna cuyo id sea de B), los alumnos de A y la particular de A; (4) una cabecera `x-academia-id` o `x-academia` con la academia de B se ignora (la academia sale de la sesión).

describe('el aislamiento entre academias de los cierres (criterio 5)', () => {
  let ctx: AppCarnet;
  let esc: Escenario017;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe017(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const B = () => esc.e.B.id;

  describe('lectura, anulación y detalle', () => {
    it('la lista de A no trae los cierres de B y la de B no trae los de A, aunque sean de la misma fecha', async () => {
      const deA = await sembrarCierre(esc, { fecha: LUNES_16, todoElDia: true });
      const deB = await sembrarCierre(esc, { academia: 'B', fecha: LUNES_16, todoElDia: true });

      const listaA = listaDe(await listarCierresApi(ctx, esc.cookies.admin, '?desde=2026-11-01&hasta=2026-12-31'));
      const listaB = listaDe(await listarCierresApi(ctx, esc.cookies.adminB, '?desde=2026-11-01&hasta=2026-12-31'));

      expect(listaA.cierres.map((c) => c.id)).toEqual([deA.id]);
      expect(listaB.cierres.map((c) => c.id)).toEqual([deB.id]);
    });

    it('con el id de un cierre de B, el detalle y la anulación de A responden 404 NO_ENCONTRADO y B queda como estaba; y al revés', async () => {
      const deA = await sembrarCierre(esc, { fecha: LUNES_16, todoElDia: true });
      const deB = await sembrarCierre(esc, { academia: 'B', fecha: LUNES_16, todoElDia: true });
      const antesA = await instantaneaDeLaAcademia(A());
      const antesB = await instantaneaDeLaAcademia(B());

      const respuestas = [
        await detalleCierreApi(ctx, esc.cookies.admin, deB.id),
        await anularCierreApi(ctx, esc.cookies.admin, deB.id),
        await detalleCierreApi(ctx, esc.cookies.adminB, deA.id),
        await anularCierreApi(ctx, esc.cookies.adminB, deA.id),
      ];

      for (const respuesta of respuestas) {
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 200)).toEqual([404, 'NO_ENCONTRADO']);
      }
      expect(await instantaneaDeLaAcademia(A())).toBe(antesA);
      expect(await instantaneaDeLaAcademia(B())).toBe(antesB);
    });

    it('el detalle de un cierre de A trae solo las clases, los alumnos y las particulares de A, aunque B tenga clases, alumnos y particulares a la misma hora', async () => {
      const cierre = await sembrarCierre(esc, { fecha: LUNES_16, todoElDia: true });
      await sembrarCierre(esc, { academia: 'B', fecha: LUNES_16, todoElDia: true });
      const alumnoA = await crearAlumnoDeAsistencia(ctx, esc, { nombres: 'Lucia', apellidos: 'Alarcon Vega' });
      const alumnoB = await crearAlumnoDeAsistencia(ctx, esc, {
        academia: 'B',
        nombres: 'Bruno',
        apellidos: 'Zevallos Ramos',
      });
      const personaA = await sembrarPersona(esc.e.A.id, { nombres: 'Paola', apellidos: 'Rojas Diaz' });
      const personaB = await sembrarPersona(esc.e.B.id, { nombres: 'Renzo', apellidos: 'Tello Paz' });
      const particularA = await sembrarClase(esc, { alumnoId: personaA.id, fecha: LUNES_16, horaInicio: '10:00' });
      const particularB = await sembrarClase(esc, {
        academia: 'B',
        alumnoId: personaB.id,
        fecha: LUNES_16,
        horaInicio: '10:00',
      });

      const detalle = detalleDe(await detalleCierreApi(ctx, esc.cookies.admin, cierre.id));

      const idsDeClases = detalle.clases.map((c) => c.id);
      expect(idsDeClases).toContain(esc.e.lunes.id);
      expect(idsDeClases).not.toContain(esc.e.lunesB.id);
      expect(idsDeClases).not.toContain(esc.lunes19B.id);
      const idsDeAlumnos = detalle.clases.flatMap((c) => c.alumnos.map((a) => a.id));
      expect(idsDeAlumnos).toContain(alumnoA.alumnoId);
      expect(idsDeAlumnos).not.toContain(alumnoB.alumnoId);
      const idsDeParticulares = detalle.clasesParticulares.map((p) => p['id']);
      expect(idsDeParticulares).toEqual([particularA.id]);
      expect(idsDeParticulares).not.toContain(particularB.id);
      const texto = JSON.stringify(detalle);
      for (const ajeno of ['Bruno', 'Zevallos', 'Renzo', 'Tello', esc.entrenadorB.nombres]) {
        expect(texto, `el detalle de A no menciona a ${ajeno}, de B`).not.toContain(ajeno);
      }
    });
  });

  describe('escritura: la academia sale de la sesión', () => {
    it('?academiaId=, un academiaId en el cuerpo y las cabeceras de academia no cambian nada: el cierre se registra en la academia de la sesión', async () => {
      const antesB = await instantaneaDeLaAcademia(B());

      const conConsulta = await ctx.http.post(`${RUTA_CIERRES}?academiaId=${B()}`, cuerpoCierre(), {
        cookie: esc.cookies.admin,
      });
      const conCabecera = await ctx.http.post(RUTA_CIERRES, cuerpoCierre({ fecha: '2026-11-30' }), {
        cookie: esc.cookies.admin,
        headers: { 'x-academia-id': B(), 'x-academia': B() },
      });
      const conCuerpo = await registrarCierreApi(ctx, esc.cookies.admin, cuerpoCierre({ academiaId: B() }));

      expect(cierreDe(conConsulta).fecha).toBe('2026-11-23');
      expect(cierreDe(conCabecera).fecha).toBe('2026-11-30');
      expect([conCuerpo.status, codigoDe(conCuerpo)], conCuerpo.texto.slice(0, 200)).toEqual([
        400,
        'SOLICITUD_INVALIDA',
      ]);
      expect((await leerCierres(A())).map((c) => c.fecha).sort()).toEqual(['2026-11-23', '2026-11-30']);
      expect(await leerCierres(B())).toEqual([]);
      expect(await instantaneaDeLaAcademia(B())).toBe(antesB);
    });

    it('un cierre de B de todo el día no impide registrar en A uno que se cruce', async () => {
      await sembrarCierre(esc, { academia: 'B', fecha: LUNES_16, todoElDia: true });

      const respuesta = await registrarCierreApi(ctx, esc.cookies.admin, cuerpoCierreTodoElDia(LUNES_16));

      expect(cierreDe(respuesta).fecha).toBe(LUNES_16);
      expect(await leerCierres(A())).toHaveLength(1);
    });
  });

  describe('un cierre de B no cambia nada en A', () => {
    it('el marcado de un alumno de A durante su clase del lunes sigue dando 201, aunque B haya cerrado ese día', async () => {
      await sembrarCierre(esc, { academia: 'B', fecha: LUNES_16, todoElDia: true });
      const alumno = await crearAlumnoDeAsistencia(ctx, esc);
      const cookie = en(ctx, esc, enLima(LUNES_16, '18:05')).secretaria;

      const respuesta = await marcarManual(ctx, cookie, alumno.alumnoId);

      resultadoDe(respuesta, 201);
      expect(await asistenciasDe(A(), alumno.alumnoId)).toHaveLength(1);
    });

    it('el registro posterior de una clase terminada de A sigue funcionando aunque B haya cerrado ese día', async () => {
      await sembrarCierre(esc, { academia: 'B', fecha: LUNES_16, todoElDia: true });
      const alumno = await crearAlumnoDeAsistencia(ctx, esc);
      const cookie = en(ctx, esc, enLima(LUNES_16, '19:30')).secretaria;

      const respuesta = await registrarPosterior(ctx, cookie, alumno.alumnoId, LUNES_16, '18:10');

      resultadoDe(respuesta, 201);
      expect(await asistenciasDe(A(), alumno.alumnoId)).toHaveLength(1);
    });

    it('la tarea de faltas registra la falta del alumno de A y no la del alumno de B, que sí cerró ese día', async () => {
      await sembrarCierre(esc, { academia: 'B', fecha: LUNES_16, todoElDia: true });
      const alumnoA = await crearAlumnoDeAsistencia(ctx, esc);
      const alumnoB = await crearAlumnoDeAsistencia(ctx, esc, { academia: 'B' });

      await ejecutarFaltas(ctx, enLima(LUNES_16, '19:05'));

      expect((await inasistenciasDe(A(), alumnoA.alumnoId)).map((f) => f.fecha)).toEqual([LUNES_16]);
      expect(await inasistenciasDe(B(), alumnoB.alumnoId)).toEqual([]);
    });

    it('las particulares de A en esa fecha y hora se crean con normalidad (no hay HORARIO_CERRADO)', async () => {
      await sembrarCierre(esc, { academia: 'B', fecha: '2026-12-15', todoElDia: true });
      const persona = await sembrarPersona(A());

      const respuesta = await crearClaseApi(
        ctx,
        esc.cookies.admin,
        cuerpoAlta(persona.id, esc.e.entrenadorA.id, { fecha: '2026-12-15', horaInicio: '10:00' }),
      );

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
    });

    it('un cierre anulado por B (con su id) desde A responde 404 y un cierre propio de A se anula con normalidad', async () => {
      const deB = await sembrarCierre(esc, { academia: 'B', fecha: LUNES_16, todoElDia: true });
      const deA = await sembrarCierre(esc, { fecha: '2026-11-30', todoElDia: true });

      const ajeno = await anularCierreApi(ctx, esc.cookies.admin, deB.id);
      const propio = await anularCierreApi(ctx, esc.cookies.admin, deA.id);

      expect([ajeno.status, codigoDe(ajeno)]).toEqual([404, 'NO_ENCONTRADO']);
      expect(propio.status, propio.texto.slice(0, 300)).toBe(200);
      expect((await leerCierres(B())).map((c) => c.estado)).toEqual(['VIGENTE']);
    });
  });
});
