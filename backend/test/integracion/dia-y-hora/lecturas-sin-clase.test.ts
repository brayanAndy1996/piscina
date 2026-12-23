// spec: 038-cupo-por-hora (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type FilaPedida, ponerHorario } from '../../utilidades/dia-y-hora';
import {
  type AlumnoDeAsistencia,
  crearAlumnoDeAsistencia,
  en,
  enLima,
  type EscenarioDeAsistencia,
  LUNES,
  marcar,
  resultadoDe,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { ejecutarFaltas } from '../../utilidades/escenario-faltas';
import { AHORA_007, cuerpoCobro, rutaCobro, rutaTicket, sembrarCobrable } from '../../utilidades/escenario-pagos';
import { prepararEscenarioDelPanel } from '../../utilidades/escenario-panel';
import type { Objeto, RespuestaApi } from '../../utilidades/inscripciones';
import { crearClaseDePrueba } from '../../utilidades/planes-clases';
import { cookieDeUsuario } from '../../utilidades/usuarios';

// Criterio 12 (crítico): el carnet, el seguimiento, la bandeja, el ticket, el panel del alumno, el listado de mensualidades y R7 muestran el día y la hora también sin clase, con `id: null` donde hay un id de clase; R5 los
// incluye; R4 los muestra como sesiones con `clase.id: null` y `entrenador: null`, un filtro por clase o por entrenador no los trae, el entrenador no los ve y R4 sigue cuadrando; la lista por clase de una clase
// inactiva trae las matrículas de su nivel, día y hora (DT-13).
// Lecturas elegidas: (1) «la bandeja» es la lista de solicitudes (`GET /api/solicitudes`), la única que trae las clases; (2) el ticket no trae hoy el horario: se comprueba que el cobro de una solicitud sin clase y
// su ticket responden; (3) de R4 no se fijan `aforo` ni `porcentajeOcupacion` de una sesión sin clase (la especificación no lo dice).

const HORARIO_MIXTO: readonly FilaPedida[] = [
  { dia: 1, hora: '07:00' },
  { dia: 3, hora: '18:00' },
];
const LUNES_07 = { diaSemana: 1, horaInicio: '07:00', horaFin: '08:00' };
const MIERCOLES_18 = { diaSemana: 3, horaInicio: '18:00', horaFin: '19:00' };

const ordenadas = (clases: unknown): Objeto[] =>
  [...(clases as Objeto[])].sort((a, b) => Number(a['diaSemana']) - Number(b['diaSemana']));

function cuerpoDe(respuesta: Pick<RespuestaApi, 'status' | 'body' | 'texto'>, estado = 200): Objeto {
  expect(respuesta.status, respuesta.texto.slice(0, 500)).toBe(estado);
  return respuesta.body as Objeto;
}

describe('las lecturas con un horario sin clase (criterio 12)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    ctx.reloj.fijar(AHORA_007);
    esc = await prepararEscenarioDelPanel(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const staff = (instante: Date = AHORA_007) => en(ctx, esc, instante);
  const deAlumno = (alumno: AlumnoDeAsistencia, instante: Date = AHORA_007) =>
    cookieDeUsuario({ id: alumno.usuarioId, academiaId: A(), rol: 'ALUMNO' }, instante);

  async function alumnoCon(filas: readonly FilaPedida[] = HORARIO_MIXTO): Promise<AlumnoDeAsistencia> {
    const alumno = await crearAlumnoDeAsistencia(ctx, esc, { claseIds: [esc.e.miercoles.id] });
    await ponerHorario(A(), alumno.matriculaId, filas);
    return alumno;
  }

  const sinId = [LUNES_07, MIERCOLES_18];
  const conId = () => [
    { id: null, ...LUNES_07 },
    { id: esc.e.miercoles.id, ...MIERCOLES_18 },
  ];

  it('criterio 12: el carnet (de la secretaria y el propio) muestra los dos días y horas', async () => {
    const alumno = await alumnoCon();

    const delStaff = cuerpoDe(
      await ctx.http.get(`/api/alumnos/${alumno.alumnoId}/carnet`, { cookie: staff().secretaria }),
    );
    const propio = cuerpoDe(await ctx.http.get('/api/mi-carnet', { cookie: deAlumno(alumno) }));

    for (const carnet of [delStaff, propio]) {
      expect(ordenadas((carnet['matricula'] as Objeto)['clases'])).toEqual(sinId);
    }
  });

  it('criterio 12: el panel del alumno muestra los dos días y horas', async () => {
    const alumno = await alumnoCon();

    const panel = cuerpoDe(await ctx.http.get('/api/mi-panel', { cookie: deAlumno(alumno) }));

    const actual = (panel['mensualidad'] as Objeto)['actual'] as Objeto;
    expect(ordenadas(actual['clases'])).toEqual(sinId);
  });

  it('criterio 12: el listado de mensualidades trae `id: null` en el día sin clase', async () => {
    const alumno = await alumnoCon();

    const listado = cuerpoDe(await ctx.http.get('/api/mensualidades?mes=2026-11', { cookie: staff().admin }));

    const fila = (listado['alumnos'] as { alumnoId: string; mensualidad: Objeto }[]).find(
      (f) => f.alumnoId === alumno.alumnoId,
    );
    expect(ordenadas(fila?.mensualidad['clases'])).toEqual(conId());
  });

  it('criterio 12: R7 (reporte de mensualidades) trae los dos días y horas', async () => {
    const alumno = await alumnoCon();

    const reporte = cuerpoDe(await ctx.http.get('/api/reportes/mensualidades?mes=2026-11', { cookie: staff().admin }));

    const fila = (reporte['alumnos'] as { alumnoId: string; mensualidad: Objeto }[]).find(
      (f) => f.alumnoId === alumno.alumnoId,
    );
    expect(ordenadas(fila?.mensualidad['clases'])).toEqual(sinId);
  });

  describe('una solicitud pendiente sin clase', () => {
    async function solicitud() {
      const cliente = await sembrarCobrable(esc.e, { claseIds: [esc.e.lunes.id] });
      await ponerHorario(A(), cliente.matriculaId, [{ dia: 1, hora: '07:00' }]);
      return cliente;
    }

    it('criterio 12: el seguimiento muestra el día y la hora', async () => {
      const cliente = await solicitud();

      const vista = cuerpoDe(await ctx.http.post('/api/a/academia-a/solicitudes/consulta', { token: cliente.token }));

      expect((vista['solicitud'] as Objeto)['clases']).toEqual([{ nivel: 'BASICO', ...LUNES_07 }]);
    });

    it('criterio 12: la lista de solicitudes trae el día y la hora con `id: null`', async () => {
      const cliente = await solicitud();

      const lista = cuerpoDe(await ctx.http.get('/api/solicitudes', { cookie: staff().secretaria }));

      const fila = (lista['solicitudes'] as { id: string; clases: Objeto[] }[]).find(
        (s) => s.id === cliente.solicitudId,
      );
      expect(fila?.clases).toEqual([{ id: null, nivel: 'BASICO', ...LUNES_07 }]);
    });

    it('criterio 12: se cobra y su ticket responde', async () => {
      const cliente = await solicitud();
      const cookie = staff().secretaria;
      const lista = cuerpoDe(await ctx.http.get('/api/solicitudes', { cookie }));
      const monto = (lista['solicitudes'] as { id: string; monto: string }[]).find((s) => s.id === cliente.solicitudId)
        ?.monto as string;

      const cobro = cuerpoDe(await ctx.http.post(rutaCobro(cliente.solicitudId), cuerpoCobro(monto), { cookie }), 201);

      cuerpoDe(await ctx.http.get(rutaTicket((cobro['pago'] as { id: string }).id), { cookie }));
    });
  });

  describe('la asistencia y la falta sin clase en las consultas y reportes', () => {
    const AL_FINAL = enLima(LUNES, '20:00');
    const RANGO = `desde=${LUNES}&hasta=${LUNES}`;

    /** Lunes 16/11: a las 07:00 sin clase asiste uno BASICO, uno INTERMEDIO y falta otro BASICO; a las 18:00 (con clase) asiste uno. */
    async function dia() {
      const sinClase = await alumnoCon([{ dia: 1, hora: '07:00' }]);
      const intermedio = await alumnoCon([{ dia: 1, hora: '07:00', nivel: 'INTERMEDIO' }]);
      const falta = await alumnoCon([{ dia: 1, hora: '07:00' }]);
      const conClase = await crearAlumnoDeAsistencia(ctx, esc);
      const temprano = staff(enLima(LUNES, '07:05')).secretaria;
      resultadoDe(await marcar(ctx, 'QR', temprano, sinClase));
      resultadoDe(await marcar(ctx, 'QR', temprano, intermedio));
      resultadoDe(await marcar(ctx, 'QR', staff(enLima(LUNES, '18:05')).secretaria, conClase));
      await ejecutarFaltas(ctx, enLima(LUNES, '19:00'));
      return { sinClase, intermedio, falta, conClase };
    }

    interface Sesion {
      clase: { id: string | null; nivel: string; horaInicio: string };
      entrenador: unknown;
      horaInicio: string;
      horaFin: string;
      puntuales: number;
      faltas: number;
    }

    const r4 = async (cookie: string, filtro = '') =>
      cuerpoDe(await ctx.http.get(`/api/reportes/asistencia-general?${RANGO}${filtro}`, { cookie }));
    const resumenDe = (reporte: Objeto) =>
      (reporte['sesiones'] as Sesion[])
        .map((s) => [s.horaInicio, s.clase.nivel, s.clase.id, s.puntuales, s.faltas])
        .sort((a, b) => `${a[0]}${a[1]}`.localeCompare(`${b[0]}${b[1]}`));

    it('criterio 12: R4 muestra las sesiones sin clase con `clase.id` y `entrenador` nulos, por nivel y hora, y los totales cuadran con lo registrado', async () => {
      await dia();

      const reporte = await r4(staff(AL_FINAL).admin);

      expect(resumenDe(reporte)).toEqual([
        ['07:00', 'BASICO', null, 1, 1],
        ['07:00', 'INTERMEDIO', null, 1, 0],
        ['18:00', 'BASICO', esc.e.lunes.id, 1, 0],
      ]);
      const sin = (reporte['sesiones'] as Sesion[]).filter((s) => s.clase.id === null);
      for (const sesion of sin) {
        expect(sesion.entrenador).toBeNull();
        expect(sesion.clase).toMatchObject({ horaInicio: '07:00', horaFin: '08:00', diaSemana: 1 });
        expect(sesion.horaFin).toBe('08:00');
      }
      expect(reporte['totales']).toMatchObject({ sesiones: 3, puntuales: 3, tardes: 0, faltas: 1 });
    });

    it('criterio 12: con la clase creada después, lo registrado sigue como sesión sin clase', async () => {
      await dia();
      await crearClaseDePrueba(A(), esc.e.entrenadorA.id, { nivel: 'BASICO', dia_semana: 1, hora_inicio: '07:00' });

      const reporte = await r4(staff(AL_FINAL).admin);

      expect(resumenDe(reporte)[0]).toEqual(['07:00', 'BASICO', null, 1, 1]);
    });

    it('criterio 12: un filtro por clase o por entrenador no trae las sesiones sin clase, y el entrenador no las ve', async () => {
      await dia();
      const soloLaClase = [['18:00', 'BASICO', esc.e.lunes.id, 1, 0]];
      const admin = staff(AL_FINAL).admin;

      expect(resumenDe(await r4(admin, `&claseId=${esc.e.lunes.id}`))).toEqual(soloLaClase);
      expect(resumenDe(await r4(admin, `&entrenadorId=${esc.e.entrenadorA.id}`))).toEqual(soloLaClase);
      expect(resumenDe(await r4(staff(AL_FINAL).entrenador))).toEqual(soloLaClase);
    });

    it.each(['xlsx', 'pdf'])('criterio 12: R4 en %s se genera con sesiones sin clase', async (formato) => {
      await dia();

      const respuesta = await ctx.http.get(`/api/reportes/asistencia-general/${formato}?${RANGO}`, {
        cookie: staff(AL_FINAL).admin,
      });

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    });

    it('criterio 12: R5, la consulta del mes y la del panel incluyen la asistencia y la falta sin clase, con sus horas', async () => {
      const { sinClase, falta } = await dia();
      const admin = staff(AL_FINAL).admin;
      const horas = { horaInicio: '07:00', horaFin: '08:00' };

      for (const alumno of [sinClase, falta]) {
        const r5 = cuerpoDe(
          await ctx.http.get(
            `/api/reportes/asistencia-alumno?alumnoId=${alumno.alumnoId}&desde=2026-11&hasta=2026-11`,
            { cookie: admin },
          ),
        );
        const consulta = cuerpoDe(
          await ctx.http.get(`/api/alumnos/${alumno.alumnoId}/asistencias?mes=2026-11`, { cookie: admin }),
        );
        const panel = cuerpoDe(
          await ctx.http.get('/api/mi-panel/asistencias?mes=2026-11', { cookie: deAlumno(alumno, AL_FINAL) }),
        );

        const delR5 = (r5['meses'] as { registros: Objeto[] }[])[0]?.registros;
        for (const registros of [delR5, consulta['registros'], panel['registros']]) {
          expect(
            (registros as { fecha: string; clase: Objeto }[]).map((r) => [r.fecha, r.clase]),
            alumno === falta ? 'la falta' : 'la asistencia',
          ).toEqual([[LUNES, horas]]);
        }
      }
    });
  });

  describe('la lista por clase de una clase inactiva (DT-13; 025, criterio 28)', () => {
    it('criterio 12: trae las matrículas de su nivel, día y hora aunque la vista ya no las una, y no las de otro nivel, día u hora', async () => {
      const inactiva = await crearClaseDePrueba(A(), esc.e.entrenadorA.id, {
        nivel: 'BASICO',
        dia_semana: 1,
        hora_inicio: '07:00',
        activo: false,
      });
      const suyo = await alumnoCon([{ dia: 1, hora: '07:00' }]);
      await alumnoCon([{ dia: 1, hora: '07:00', nivel: 'INTERMEDIO' }]);
      await alumnoCon([{ dia: 2, hora: '07:00' }]);
      await alumnoCon([{ dia: 1, hora: '08:00' }]);

      const lista = cuerpoDe(
        await ctx.http.post('/api/alumnos/lista', { claseId: inactiva.id }, { cookie: staff().admin }),
      );

      expect(lista['clase']).toMatchObject({ id: inactiva.id, activo: false });
      expect((lista['alumnos'] as { id: string }[]).map((a) => a.id)).toEqual([suyo.alumnoId]);
      expect(lista['total']).toBe(1);
    });
  });
});
