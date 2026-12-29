// spec: 018-clases-recuperables (pruebas protegidas)
// A4 aprobado por Bryan el 06/12/2026 (solo montaje: lo que se esperaba no cambia).
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 16 y 29; D-43 punto 9, aprobada por Bryan el 22/12/2026): las clases ya no llevan aforo; el cupo se siembra en la hora.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { en } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  AHORA_AGENDA,
  type AlumnoDeAgenda,
  CLAVES_DE_RECUPERACIONES_DEL_ENTRENADOR,
  CLAVES_DEL_ALUMNO_DE_LA_RECUPERACION,
  crearAlumnoDeAgenda,
  hora,
  instantaneaTotal,
  LUNES_14_DIC,
  LUNES_7_DIC,
  MIERCOLES_9_DIC,
  prepararEscenarioDe018b,
  RUTA_RECUPERACIONES_DEL_ENTRENADOR,
  recuperacionesDelEntrenadorApi,
  sembrarAgendada,
  sembrarAgendadaAsistida,
} from '../../utilidades/escenario-agenda';
import type { EscenarioMesSiguiente } from '../../utilidades/escenario-mes-siguiente';
import { FORMATO_UUID, pedirCrudo } from '../../utilidades/escenario-panel';
import { cookieDelEntrenadorEn } from '../../utilidades/panel-entrenador-lima';
import { actualizarFila, crearClaseDePrueba, crearEntrenadorDePrueba } from '../../utilidades/planes-clases';
import type { UsuarioDePrueba } from '../../utilidades/usuarios';

// Criterio 37 (crítico, RN-18, RN-21): `GET /api/mi-horario/recuperaciones`, con `@Permiso('VER_FICHA_ALUMNO')` y alcance `SUS_ALUMNOS` (`exigirAlcanceDelEntrenador`), responde `{ hoy, recuperaciones }`: las agendadas `AGENDADA` con fecha desde hoy en clases suyas (por el `entrenador_id` actual), con `fecha`, la clase (hora y nivel) y `alumno { nombres, apellidos }`.
// Sin ids, DNI, ficha médica ni apoderado; no da acceso a la ficha (DR-12). `?entrenadorId=` se ignora. `Cache-Control: no-store`. Los permisos de los otros roles y el orden de las comprobaciones están en `permisos.test.ts` de esta carpeta.
// Lecturas estrictas elegidas: (1) el reloj va en el miércoles 9/12/2026 a las 10:00 de Lima, así que «desde hoy» incluye la del 9/12 y deja fuera la del 7/12; (2) el contrato no fija las claves de la clase: se aceptan la `fecha`, el `alumno { nombres, apellidos }` y la hora y el nivel planos o dentro de `clase` (`horaInicio`, `horaFin`, `nivel`), y ninguna otra clave; (3) «las agendadas AGENDADA» son las que no se canceló: la cancelada no sale; la ya asistida no se prueba (el contrato no dice si se lista);
// (4) el orden no se fija: se compara el conjunto de fechas; (5) «clases suyas» es por el `entrenador_id` actual de la clase: si el administrador se la reasigna a otro entrenador, la agendada pasa a verla el nuevo y la deja de ver el anterior; (6) el segundo entrenador es de A con una clase del viernes de 17:00; (7) los métodos de escritura sobre la ruta no responden 2xx ni 5xx.

const AHORA = AHORA_AGENDA;
const VIERNES_11_DIC = '2026-12-11';
const SABADO_12_DIC = '2026-12-12';

describe('las recuperaciones agendadas en las clases del entrenador (criterio 37)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioMesSiguiente;
  let entrenador2: UsuarioDePrueba;
  let viernes17: { id: string };
  let alumno: AlumnoDeAgenda;
  let otro: AlumnoDeAgenda;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe018b(ctx);
    entrenador2 = await crearEntrenadorDePrueba(esc.e.A.id, { nombres: 'Rafael', apellidos: 'Montes' });
    viernes17 = await crearClaseDePrueba(
      esc.e.A.id,
      entrenador2.id,
      {
        nivel: 'BASICO',
        dia_semana: 5,
        hora_inicio: '17:00',
      },
      { cupo: 20 },
    );
    alumno = await crearAlumnoDeAgenda(ctx, esc, {
      habilitacion: { cantidad: 4 },
      nombres: 'Lucia',
      apellidos: 'Vargas',
    });
    otro = await crearAlumnoDeAgenda(ctx, esc, { habilitacion: { cantidad: 4 }, nombres: 'Mateo', apellidos: 'Rios' });
    ctx.reloj.fijar(AHORA);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const cookie1 = () => en(ctx, esc, AHORA).entrenador;
  const cookie2 = () => cookieDelEntrenadorEn(entrenador2, AHORA);
  const pedir = (cookie: string = cookie1(), consulta = '') => {
    ctx.reloj.fijar(AHORA);
    return recuperacionesDelEntrenadorApi(ctx, cookie, consulta);
  };
  const agendar = (a: AlumnoDeAgenda, claseId: string, fecha: string, sobre: Record<string, unknown> = {}) =>
    sembrarAgendada(esc, { habilitacionId: a.h.id, alumnoId: a.alumnoId, claseId, fecha, ...sobre });
  interface ItemApi {
    fecha: string;
    alumno: { nombres: string; apellidos: string };
    clase?: { horaInicio: string; horaFin: string; nivel: string };
    horaInicio?: string;
    horaFin?: string;
    nivel?: string;
  }
  const itemsDe = (respuesta: { status: number; texto: string; body: Record<string, unknown> | null }): ItemApi[] => {
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    return respuesta.body?.['recuperaciones'] as ItemApi[];
  };
  const fechasDe = (items: ItemApi[]): string[] => items.map((item) => item.fecha).sort();

  it('responde { hoy, recuperaciones }; cada una trae la fecha, la hora y el nivel de la clase y el alumno { nombres, apellidos }, y nada más; Cache-Control no-store', async () => {
    await agendar(alumno, esc.lunes19.id, LUNES_14_DIC);

    const respuesta = await pedir();

    expect(Object.keys(respuesta.body ?? {}).sort()).toEqual(CLAVES_DE_RECUPERACIONES_DEL_ENTRENADOR);
    expect(respuesta.body?.['hoy']).toBe('2026-12-09');
    const [item, ...resto] = itemsDe(respuesta);
    expect(resto).toEqual([]);
    expect(item?.fecha).toBe(LUNES_14_DIC);
    expect(Object.keys(item ?? {}).filter((clave) => !['fecha', 'alumno', 'clase'].includes(clave))).toSatisfy(
      (planas: string[]) => planas.every((clave) => ['horaInicio', 'horaFin', 'nivel'].includes(clave)),
    );
    expect(Object.keys(item?.alumno ?? {}).sort()).toEqual(CLAVES_DEL_ALUMNO_DE_LA_RECUPERACION);
    expect(item?.alumno).toEqual({ nombres: 'Lucia', apellidos: 'Vargas' });
    const clase = item?.clase ?? item;
    expect(clase?.horaInicio).toMatch(hora('19:00'));
    expect(clase?.horaFin).toMatch(hora('20:00'));
    expect(clase?.nivel).toBe(esc.lunes19.nivel);
    expect(String(respuesta.headers.get('cache-control'))).toContain('no-store');
  });

  it('no trae ids, DNI, token, ficha médica ni apoderado del alumno', async () => {
    await agendar(alumno, esc.lunes19.id, LUNES_14_DIC);

    const respuesta = await pedir();

    expect(respuesta.texto).not.toMatch(FORMATO_UUID);
    for (const privado of [alumno.alumnoId, alumno.dni, alumno.token, alumno.contenido]) {
      expect(respuesta.texto).not.toContain(privado);
    }
    for (const clave of ['dni', 'fichaMedica', 'apoderado', 'telefono', 'edad', 'avisoMedico', 'id']) {
      expect(respuesta.texto).not.toContain(`"${clave}"`);
    }
  });

  it('un entrenador sin agendadas en sus clases recibe una lista vacía', async () => {
    await agendar(alumno, viernes17.id, VIERNES_11_DIC);

    const respuesta = await pedir();

    expect(respuesta.body).toEqual({ hoy: '2026-12-09', recuperaciones: [] });
  });

  describe('qué agendadas aparecen', () => {
    it('salen las pendientes de hoy en adelante; no la de ayer (7/12), ni la cancelada, ni la de otros entrenadores', async () => {
      await agendar(alumno, esc.lunes19.id, LUNES_14_DIC);
      await agendar(alumno, esc.miercoles10.id, MIERCOLES_9_DIC);
      await agendar(alumno, esc.lunes19.id, LUNES_7_DIC);
      await agendar(otro, esc.sabado17.id, SABADO_12_DIC, { estado: 'CANCELADA' });
      await agendar(otro, viernes17.id, VIERNES_11_DIC);

      const delPrimero = itemsDe(await pedir(cookie1()));
      const delSegundo = itemsDe(await pedir(cookie2()));

      expect(fechasDe(delPrimero)).toEqual([MIERCOLES_9_DIC, LUNES_14_DIC]);
      expect(delPrimero.map((item) => item.alumno.nombres)).toEqual(['Lucia', 'Lucia']);
      expect(fechasDe(delSegundo)).toEqual([VIERNES_11_DIC]);
      expect(delSegundo[0]?.alumno).toEqual({ nombres: 'Mateo', apellidos: 'Rios' });
    });

    it('una agendada ya asistida del 9/12 no cambia lo que ve el otro entrenador', async () => {
      await sembrarAgendadaAsistida(esc, {
        habilitacionId: otro.h.id,
        alumnoId: otro.alumnoId,
        claseId: esc.miercoles10.id,
        fecha: MIERCOLES_9_DIC,
        matriculaOrigenId: otro.origenId,
        llegadaEn: AHORA,
      });

      const delSegundo = await pedir(cookie2());

      expect(delSegundo.body).toEqual({ hoy: '2026-12-09', recuperaciones: [] });
    });

    it('«clases suyas» es por el entrenador actual: si el administrador reasigna la clase, la agendada pasa al nuevo entrenador', async () => {
      await agendar(alumno, esc.lunes19.id, LUNES_14_DIC);
      await actualizarFila('propietario', 'clases', esc.e.A.id, esc.lunes19.id, { entrenador_id: entrenador2.id });

      const delPrimero = itemsDe(await pedir(cookie1()));
      const delSegundo = itemsDe(await pedir(cookie2()));

      expect(delPrimero).toEqual([]);
      expect(fechasDe(delSegundo)).toEqual([LUNES_14_DIC]);
    });
  });

  describe('solo lo suyo', () => {
    it('?entrenadorId= (o ?academiaId=) de otro no cambia nada', async () => {
      await agendar(alumno, esc.lunes19.id, LUNES_14_DIC);
      await agendar(otro, viernes17.id, VIERNES_11_DIC);

      const sinParametro = await pedir(cookie1());
      const conParametro = await pedir(cookie1(), `?entrenadorId=${entrenador2.id}&academiaId=${esc.e.B.id}`);

      expect(conParametro.texto).toBe(sinParametro.texto);
      expect(fechasDe(itemsDe(conParametro))).toEqual([LUNES_14_DIC]);
    });

    it('un entrenador de B no ve las agendadas de A, y el de A no ve las de B', async () => {
      const deB = await crearAlumnoDeAgenda(ctx, esc, { academia: 'B', habilitacion: { cantidad: 4, academia: 'B' } });
      ctx.reloj.fijar(AHORA);
      await agendar(alumno, esc.lunes19.id, LUNES_14_DIC);
      await sembrarAgendada(esc, {
        academia: 'B',
        habilitacionId: deB.h.id,
        alumnoId: deB.alumnoId,
        claseId: esc.lunes19B.id,
        fecha: LUNES_14_DIC,
      });
      const entrenadorB = { id: esc.lunes19B.entrenador_id, academiaId: esc.e.B.id } as unknown as UsuarioDePrueba;

      const delDeB = await pedir(cookieDelEntrenadorEn(entrenadorB, AHORA));
      const delDeA = await pedir();

      expect(fechasDe(itemsDe(delDeB))).toEqual([LUNES_14_DIC]);
      expect(delDeB.texto).not.toContain(alumno.dni);
      expect(delDeB.texto).not.toContain('Lucia');
      expect(fechasDe(itemsDe(delDeA))).toEqual([LUNES_14_DIC]);
      expect(delDeA.texto).not.toContain(deB.dni);
    });
  });

  describe('solo lectura', () => {
    it('los métodos de escritura no responden 2xx ni 5xx, y la consulta no cambia nada', async () => {
      await agendar(alumno, esc.lunes19.id, LUNES_14_DIC);
      const antes = await instantaneaTotal(esc);

      const respuestas = [];
      for (const metodo of ['POST', 'PUT', 'PATCH', 'DELETE']) {
        respuestas.push(
          await pedirCrudo(ctx.app, metodo, RUTA_RECUPERACIONES_DEL_ENTRENADOR, {
            cookie: cookie1(),
            cuerpo: { claseId: esc.lunes19.id, fecha: LUNES_14_DIC },
          }),
        );
      }
      await pedir();
      await pedir();

      for (const respuesta of respuestas) {
        expect(respuesta.status, `${respuesta.status} ${respuesta.texto.slice(0, 100)}`).toBeGreaterThanOrEqual(400);
        expect(respuesta.status).toBeLessThan(500);
      }
      expect(await instantaneaTotal(esc)).toBe(antes);
    });
  });
});
