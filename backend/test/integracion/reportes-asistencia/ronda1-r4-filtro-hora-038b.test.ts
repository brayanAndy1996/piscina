// spec: 038-cupo-por-hora (pruebas protegidas)
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { enLima, type Objeto } from '../../utilidades/caja';
import { ponerCupo } from '../../utilidades/cupos-por-hora';
import { cambiarMatricula, en, marcarManual } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { sembrarCierre } from '../../utilidades/escenario-cierres';
import { crearAlumnoDeHorario } from '../../utilidades/escenario-horario';
import { prepararEscenarioDeMesSiguiente } from '../../utilidades/escenario-mes-siguiente';
import { asignarRecuperacionApi, cuerpoRecuperacion } from '../../utilidades/escenario-recuperaciones';
import { crearClaseDePrueba, crearEntrenadorDePrueba, crearPlanDePrueba } from '../../utilidades/planes-clases';

// Criterio 36 (R4; ronda 1, F3): el filtro `horaInicio` es el de la hora de la sesión, no el de la clase de origen: la fila de una hora no cambia al filtrarla.
// La clase del miércoles 12:00 se cierra el 16/12 y se recupera el lunes 21/12 a las 07:00; ese día asisten su alumno (recuperando) y el de la clase del lunes 07:00.

const DIA = '2026-12-21';

describe('R4 filtrado por hora: la hora es la de la sesión (criterio 36)', () => {
  let ctx: AppCarnet;
  let admin: string;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
    const esc = await prepararEscenarioDeMesSiguiente(ctx);
    const A = esc.e.A.id;
    await ponerCupo(A, '07:00', 10);
    await ponerCupo(A, '12:00', 10);
    const plan = await crearPlanDePrueba(A, {
      nombre: 'Uno por semana',
      veces_por_semana: 1,
      clases_por_mes: 4,
      precio: '40.00',
      dias_permitidos: [1, 2, 3, 4, 5, 6],
      franjas_permitidas: ['07:00', '12:00'],
      niveles_aplicables: ['BASICO', 'INTERMEDIO', 'AVANZADO'],
    });
    const clase = async (dia: number, hora: string) =>
      crearClaseDePrueba(A, (await crearEntrenadorDePrueba(A)).id, { dia_semana: dia, hora_inicio: hora });
    const lunes07 = await clase(1, '07:00');
    const miercoles12 = await clase(3, '12:00');

    const alumnos = [];
    ctx.reloj.fijar(enLima('2026-12-01', '10:00'));
    for (const suClase of [miercoles12, lunes07]) {
      const alumno = await crearAlumnoDeHorario(ctx, esc, { plan, claseIds: [suClase.id] });
      await cambiarMatricula(A, alumno.matriculaId, {
        anio: 2026,
        mes: 12,
        fecha_inicio: '2026-12-01',
        fecha_fin: '2026-12-31',
        estado: 'VIGENTE',
      });
      alumnos.push(alumno);
    }
    const cierre = await sembrarCierre(esc, { fecha: '2026-12-16', horaInicio: '12:00', horaFin: '13:00' });
    const antes = en(ctx, esc, enLima('2026-12-14', '10:00'));
    const asignada = await asignarRecuperacionApi(
      ctx,
      antes.admin,
      cierre.id,
      miercoles12.id,
      cuerpoRecuperacion({ fecha: DIA, horaInicio: '07:00' }),
    );
    expect(asignada.status, asignada.texto).toBe(200);

    const enClase = en(ctx, esc, enLima(DIA, '07:05'));
    for (const alumno of alumnos) {
      const marcada = await marcarManual(ctx, enClase.secretaria, alumno.alumnoId);
      expect(marcada.status, marcada.texto).toBeLessThan(300);
    }
    admin = enClase.admin;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  async function r4(horaInicio?: string): Promise<Objeto> {
    ctx.reloj.fijar(enLima(DIA, '07:05'));
    const filtro = horaInicio === undefined ? '' : `&horaInicio=${horaInicio}`;
    const respuesta = await ctx.http.enviar(
      'GET',
      `/api/reportes/asistencia-general?desde=2026-12-01&hasta=${DIA}${filtro}`,
      { cookie: admin },
    );
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    return respuesta.body as Objeto;
  }
  const filasDe = (cuerpo: Objeto, clave: 'porHora' | 'sesiones', horaInicio: string) =>
    (cuerpo[clave] as Objeto[]).filter((fila) => fila['horaInicio'] === horaInicio);

  it('la premisa: sin filtro, el lunes 07:00 tiene a los dos (uno recuperando su miércoles)', async () => {
    const todo = await r4();

    const lunes = filasDe(todo, 'porHora', '07:00').find((fila) => fila['diaSemana'] === 1);
    expect(lunes).toMatchObject({ cupo: 10, asistentes: 2 });
  });

  it.each(['07:00', '12:00'])(
    'filtrando por las %s, las filas por hora y las sesiones son las mismas de esa hora que sin filtro',
    async (hora) => {
      const todo = await r4();

      const filtrado = await r4(hora);

      expect(filtrado['porHora']).toEqual(filasDe(todo, 'porHora', hora));
      expect(filtrado['sesiones']).toEqual(filasDe(todo, 'sesiones', hora));
    },
  );
});
