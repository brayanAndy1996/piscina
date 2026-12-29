// spec: 031-inscripcion-anticipada (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 16 y 31; D-43 punto 9, aprobada por Bryan el 22/12/2026): las clases ya no llevan aforo. No cambia ninguna comprobación.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { en } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { type EscenarioMesSiguiente, prepararEscenarioDeMesSiguiente } from '../../utilidades/escenario-mes-siguiente';
import { camposConError, codigoDe } from '../../utilidades/inscripciones';
import { crearEntrenadorDePrueba } from '../../utilidades/planes-clases';
import { crearClaseConVigencia, instantaneaDeVigencia, leerVigencia, T18_DIC } from '../../utilidades/vigencia-clases';

// Criterios 3 y 11 (ataque ronda 1 de 031a, F2, DT-16): el año de `vigenciaInicio` y de `vigenciaFin` va de 2000 a 2100, los dos incluidos. Fuera de ese rango (`'1999-12'`, `'0099-02'`, `'0000-01'`, `'2101-01'`), `POST /api/clases`, `POST /api/clases/lote` y el `PATCH` responden 400
// `SOLICITUD_INVALIDA` en ese campo, sin escribir ni auditar, nunca 500; `'2000-01'` y `'2100-12'` se aceptan.
// Lecturas elegidas: (1) «sin escribir ni auditar» se comprueba con la instantánea de las clases (con `actualizado_en`) y de la auditoría de A y de B; (2) los mensajes del 400 no se fijan aquí (los fija la prueba de contratos); (3) «nunca 500» se comprueba con el estado exacto 400 de cada caso;
// (4) el año aceptado se comprueba en la base: `2000-01` se guarda como `2000-01-01` y `2100-12` como `2100-12-31`; (5) el PATCH se prueba sobre una clase sin matrículas (no hay meses con ocupación que impidan el cambio).

const FUERA_DEL_RANGO = ['1999-12', '0099-02', '0000-01', '2101-01'] as const;
const CAMPOS = ['vigenciaInicio', 'vigenciaFin'] as const;
const BASE_EN_LA_BASE: Record<
  (typeof CAMPOS)[number],
  { mes: string; dia: string; columna: 'vigencia_inicio' | 'vigencia_fin' }[]
> = {
  vigenciaInicio: [
    { mes: '2000-01', dia: '2000-01-01', columna: 'vigencia_inicio' },
    { mes: '2100-12', dia: '2100-12-01', columna: 'vigencia_inicio' },
  ],
  vigenciaFin: [
    { mes: '2000-01', dia: '2000-01-31', columna: 'vigencia_fin' },
    { mes: '2100-12', dia: '2100-12-31', columna: 'vigencia_fin' },
  ],
};

describe('el año de la vigencia de las clases va de 2000 a 2100 en la API (criterios 3 y 11, F2)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioMesSiguiente;
  let cookies: ReturnType<typeof en>;
  let entrenadorId: string;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeMesSiguiente(ctx);
    cookies = en(ctx, esc, T18_DIC);
    entrenadorId = (await crearEntrenadorDePrueba(esc.e.A.id)).id;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const instantanea = () => instantaneaDeVigencia([A(), esc.e.B.id]);
  const clasesDeLaApp = async (): Promise<{ id: string }[]> => {
    const respuesta = await ctx.http.enviar('GET', '/api/clases', { cookie: cookies.admin });
    return (respuesta.body?.['clases'] as { id: string }[] | undefined) ?? [];
  };
  const cuerpoCrear = (vigencia: Record<string, unknown>) => ({
    nivel: 'BASICO',
    diaSemana: 2,
    horaInicio: '09:00',
    entrenadorId,
    ...vigencia,
  });
  const cuerpoLote = (vigencia: Record<string, unknown>) => ({
    nivel: 'BASICO',
    diasSemana: [2, 4],
    horaInicio: '09:00',
    entrenadorId,
    ...vigencia,
  });
  const crear = (vigencia: Record<string, unknown>) =>
    ctx.http.enviar('POST', '/api/clases', { cookie: cookies.admin, cuerpo: cuerpoCrear(vigencia) });
  const crearLote = (vigencia: Record<string, unknown>) =>
    ctx.http.enviar('POST', '/api/clases/lote', { cookie: cookies.admin, cuerpo: cuerpoLote(vigencia) });
  const editar = (claseId: string, vigencia: Record<string, unknown>) =>
    ctx.http.enviar('PATCH', `/api/clases/${claseId}`, { cookie: cookies.admin, cuerpo: vigencia });

  describe.each(CAMPOS)('en %s', (campo) => {
    describe.each(FUERA_DEL_RANGO)('con %s', (mes) => {
      it('criterio 3: POST /api/clases responde 400 SOLICITUD_INVALIDA en el campo, sin escribir ni auditar', async () => {
        const antes = await instantanea();

        const respuesta = await crear({ [campo]: mes });

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
        expect(camposConError(respuesta)).toEqual([campo]);
        expect(await instantanea()).toBe(antes);
      });

      it('criterio 3: POST /api/clases/lote responde 400 SOLICITUD_INVALIDA en el campo, sin escribir ni auditar', async () => {
        const antes = await instantanea();

        const respuesta = await crearLote({ [campo]: mes });

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
        expect(camposConError(respuesta)).toEqual([campo]);
        expect(await instantanea()).toBe(antes);
      });

      it('criterio 3: PATCH /api/clases/{id} responde 400 SOLICITUD_INVALIDA en el campo, sin escribir ni auditar', async () => {
        const clase = await crearClaseConVigencia(A(), { dia: 5, hora: '09:00' });
        const antes = await instantanea();

        const respuesta = await editar(clase.id, { [campo]: mes });

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
        expect(camposConError(respuesta)).toEqual([campo]);
        expect(await instantanea()).toBe(antes);
        expect(await leerVigencia(A(), clase.id)).toEqual({ vigencia_inicio: null, vigencia_fin: null });
      });
    });

    describe.each(BASE_EN_LA_BASE[campo])('con $mes (el límite que se acepta)', ({ mes, dia, columna }) => {
      it('criterio 3: POST /api/clases lo acepta (201) y lo guarda como el día del mes', async () => {
        const respuesta = await crear({ [campo]: mes });

        expect(respuesta.status, respuesta.texto).toBe(201);
        const creada = respuesta.body?.['clase'] as { id: string; [clave: string]: unknown };
        expect(creada[campo]).toBe(mes);
        expect((await leerVigencia(A(), creada.id))[columna]).toBe(dia);
      });

      it('criterio 3: POST /api/clases/lote lo acepta (201) en las dos clases del lote', async () => {
        const respuesta = await crearLote({ [campo]: mes });

        expect(respuesta.status, respuesta.texto).toBe(201);
        const creadas = (respuesta.body?.['clases'] as { id: string }[] | undefined) ?? [];
        expect(creadas).toHaveLength(2);
        for (const clase of creadas) expect((await leerVigencia(A(), clase.id))[columna]).toBe(dia);
        expect((await clasesDeLaApp()).length).toBeGreaterThanOrEqual(2);
      });

      it('criterio 3: PATCH /api/clases/{id} lo acepta (200) y lo guarda como el día del mes', async () => {
        const clase = await crearClaseConVigencia(A(), { dia: 5, hora: '09:00' });

        const respuesta = await editar(clase.id, { [campo]: mes });

        expect(respuesta.status, respuesta.texto).toBe(200);
        expect((await leerVigencia(A(), clase.id))[columna]).toBe(dia);
      });
    });
  });
});
