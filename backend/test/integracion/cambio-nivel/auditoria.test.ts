// spec: 029-ajustes-pruebas (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 28 y 34; D-43 punto 9, aprobada por Bryan el 22/12/2026): la auditoría lleva `horario` con día, hora y nivel (antes `claseIds`).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { horarioOrdenado } from '../../utilidades/cupos-por-hora';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { cambiarMatricula, en } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  ACCION_NIVEL,
  cambiarNivel,
  cambiarNivelConHorario,
  delBasico,
  delIntermedio,
  type EscenarioDeNivel,
  inexistente,
  prepararEscenarioDeNivel,
} from '../../utilidades/escenario-cambio-nivel';
import { ACCION_HORARIO, crearAlumnoDeHorario } from '../../utilidades/escenario-horario';
import { INSTANTES, NOVIEMBRE } from '../../utilidades/escenario-renovacion';
import { IP_RE, leerAlumnos, llenarClase } from '../../utilidades/inscripciones';

// Criterio 2.5 (crítico, RN-22, RNF-06): un cambio exitoso escribe una entrada `NIVEL_CAMBIADO` (entidad `alumno`, `entidadId`, actor `USUARIO`, IP, `motivo`, `datosAntes: { nivel }`, `datosDespues: { nivel }`, sin `solicitudId`) y, si las clases cambiaron, una `MATRICULA_HORARIO_CAMBIADO` (criterio 40 de 010, con el mismo `motivo`). Un `horario` con las mismas clases que ya tiene no escribe esa segunda entrada. Sin DNI, nombres ni datos médicos.
// Lecturas estrictas elegidas: (1) `datosAntes` y `datosDespues` de `NIVEL_CAMBIADO` tienen exactamente la clave `nivel`; (2) las entradas de `MATRICULA_HORARIO_CAMBIADO` tienen exactamente la clave `horario` (038b) con todas las clases de la matrícula antes y después, comparadas como conjuntos; (3) «el mismo motivo» es el del cuerpo, tal cual; (4) el cambio no escribe ninguna otra entrada de auditoría; (5) un rechazo no audita (los rechazos están
// en `errores.test.ts`; aquí se cuentan las entradas de acciones de nivel y de horario de uno de cada familia).

const IP = IP_RE;

describe('la auditoría del cambio de nivel directo (criterio 2.5)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeNivel;
  let cookies: ReturnType<typeof en>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeNivel(ctx);
    cookies = en(ctx, esc, INSTANTES.jueves26);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;

  it.each([
    ['la secretaria', 'secretaria', 'secretariaA'],
    ['el administrador', 'admin', 'adminA'],
  ] as const)(
    'criterio 2.5: un cambio con horario de %s escribe NIVEL_CAMBIADO y MATRICULA_HORARIO_CAMBIADO, con el actor, la IP y el mismo motivo, y ninguna otra',
    async (_nombre, rol, usuario) => {
      const alumno = await crearAlumnoDeHorario(ctx, esc);
      const antes = await leerAuditoriaDeAcademia(A());
      const motivo = 'Aprobó la evaluación y pasa al grupo intermedio';

      const respuesta = await cambiarNivelConHorario(
        ctx,
        cookies[rol],
        alumno.alumnoId,
        alumno.matriculaId,
        delIntermedio(esc),
        { motivo },
      );

      expect(respuesta.status, respuesta.texto).toBe(200);
      const todas = await leerAuditoriaDeAcademia(A());
      expect(todas, 'dos entradas nuevas y de ninguna otra acción').toHaveLength(antes.length + 2);
      const nivel = await leerAuditoriaDeAcademia(A(), ACCION_NIVEL);
      const horario = await leerAuditoriaDeAcademia(A(), ACCION_HORARIO);
      expect(nivel).toHaveLength(1);
      expect(horario).toHaveLength(1);
      expect(nivel[0]).toMatchObject({
        accion: ACCION_NIVEL,
        entidad: 'alumno',
        entidad_id: alumno.alumnoId,
        actor_tipo: 'USUARIO',
        actor_id: esc.e[usuario].id,
        motivo,
      });
      expect(nivel[0]?.ip).toMatch(IP);
      expect(nivel[0]?.datos_antes).toEqual({ nivel: 'BASICO' });
      expect(nivel[0]?.datos_despues, 'sin solicitudId: el cambio directo no sale de una recomendación').toEqual({
        nivel: 'INTERMEDIO',
      });
      expect(horario[0]).toMatchObject({
        accion: ACCION_HORARIO,
        entidad: 'matricula',
        entidad_id: alumno.matriculaId,
        actor_tipo: 'USUARIO',
        actor_id: esc.e[usuario].id,
        motivo,
      });
      expect(horario[0]?.ip).toMatch(IP);
      const antesDeClases = horario[0]?.datos_antes as { horario: unknown };
      const despuesDeClases = horario[0]?.datos_despues as { horario: unknown };
      expect(Object.keys(antesDeClases)).toEqual(['horario']);
      expect(Object.keys(despuesDeClases)).toEqual(['horario']);
      expect(antesDeClases.horario).toEqual(horarioOrdenado(delBasico(esc)).map((h) => ({ ...h, nivel: 'BASICO' })));
      expect(despuesDeClases.horario).toEqual(
        horarioOrdenado(delIntermedio(esc)).map((h) => ({ ...h, nivel: 'INTERMEDIO' })),
      );
    },
  );

  it('criterio 2.5: sin horario escribe solo NIVEL_CAMBIADO', async () => {
    const alumno = await crearAlumnoDeHorario(ctx, esc);
    const antes = await leerAuditoriaDeAcademia(A());

    const respuesta = await cambiarNivel(ctx, cookies.secretaria, alumno.alumnoId, { motivo: 'Subió de nivel' });

    expect(respuesta.status, respuesta.texto).toBe(200);
    const todas = await leerAuditoriaDeAcademia(A());
    expect(todas).toHaveLength(antes.length + 1);
    expect(await leerAuditoriaDeAcademia(A(), ACCION_NIVEL)).toHaveLength(1);
    expect(await leerAuditoriaDeAcademia(A(), ACCION_HORARIO)).toEqual([]);
    const [fila] = await leerAuditoriaDeAcademia(A(), ACCION_NIVEL);
    expect(fila?.motivo).toBe('Subió de nivel');
  });

  it('criterio 2.5: un horario con las mismas clases que ya tiene escribe NIVEL_CAMBIADO y no escribe MATRICULA_HORARIO_CAMBIADO', async () => {
    const alumno = await crearAlumnoDeHorario(ctx, esc, { claseIds: delIntermedio(esc) });
    const antes = await leerAuditoriaDeAcademia(A());

    const respuesta = await cambiarNivelConHorario(
      ctx,
      cookies.secretaria,
      alumno.alumnoId,
      alumno.matriculaId,
      // El mismo conjunto en otro orden: no es una diferencia.
      [...delIntermedio(esc)].reverse(),
    );

    expect(respuesta.status, respuesta.texto).toBe(200);
    expect(await leerAuditoriaDeAcademia(A())).toHaveLength(antes.length + 1);
    expect(await leerAuditoriaDeAcademia(A(), ACCION_NIVEL)).toHaveLength(1);
    expect(await leerAuditoriaDeAcademia(A(), ACCION_HORARIO)).toEqual([]);
  });

  it('criterio 2.5: dos cambios seguidos escriben dos entradas NIVEL_CAMBIADO, y el «antes» del segundo es el «después» del primero', async () => {
    const alumno = await crearAlumnoDeHorario(ctx, esc);

    await cambiarNivel(ctx, cookies.secretaria, alumno.alumnoId, { motivo: 'Primer cambio' });
    await cambiarNivel(ctx, cookies.admin, alumno.alumnoId, {
      nivelActual: 'INTERMEDIO',
      nivel: 'AVANZADO',
      motivo: 'Segundo cambio',
    });

    const filas = await leerAuditoriaDeAcademia(A(), ACCION_NIVEL);
    expect(filas.map((fila) => fila.motivo)).toEqual(['Primer cambio', 'Segundo cambio']);
    expect(filas.map((fila) => fila.datos_antes)).toEqual([{ nivel: 'BASICO' }, { nivel: 'INTERMEDIO' }]);
    expect(filas.map((fila) => fila.datos_despues)).toEqual([{ nivel: 'INTERMEDIO' }, { nivel: 'AVANZADO' }]);
  });

  it('criterio 2.5: la entrada de un cambio de la matrícula de diciembre es de esa matrícula', async () => {
    const alumno = await crearAlumnoDeHorario(ctx, esc, { mes: { anio: 2026, mes: 12 } });
    const viernes = en(ctx, esc, INSTANTES.viernes27);

    const respuesta = await cambiarNivelConHorario(
      ctx,
      viernes.secretaria,
      alumno.alumnoId,
      alumno.matriculaId,
      delIntermedio(esc),
    );

    expect(respuesta.status, respuesta.texto).toBe(200);
    const [fila] = await leerAuditoriaDeAcademia(A(), ACCION_HORARIO);
    expect(fila).toMatchObject({ entidad: 'matricula', entidad_id: alumno.matriculaId });
  });

  it('criterio 2.5: ninguna entrada lleva el DNI, los nombres, los apellidos ni datos médicos del alumno ni el DNI del actor (se comprueba el texto de las filas)', async () => {
    const alumno = await crearAlumnoDeHorario(ctx, esc);
    const datos = (await leerAlumnos(A())).find((fila) => fila.id === alumno.alumnoId);

    await cambiarNivelConHorario(ctx, cookies.secretaria, alumno.alumnoId, alumno.matriculaId, delIntermedio(esc));

    const filas = [
      ...(await leerAuditoriaDeAcademia(A(), ACCION_NIVEL)),
      ...(await leerAuditoriaDeAcademia(A(), ACCION_HORARIO)),
    ];
    expect(filas).toHaveLength(2);
    const texto = JSON.stringify(filas);
    expect(texto).not.toContain(alumno.dni);
    expect(texto).not.toContain(datos?.nombres ?? 'sin-nombres');
    expect(texto).not.toContain(datos?.apellidos ?? 'sin-apellidos');
    expect(texto).not.toContain(esc.e.secretariaA.dni);
    expect(texto).not.toMatch(/sangre|alergia|enfermedad|medicamento|seguro|emergencia/i);
  });

  describe('lo que no audita', () => {
    it('criterio 2.5: ningún rechazo audita: sin permiso, sin sesión, cuerpo inválido, alumno que no existe, nivel desactualizado, matrícula que no se puede cambiar, selección que no vale y sin cupo', async () => {
      const alumno = await crearAlumnoDeHorario(ctx, esc);
      const finalizada = await crearAlumnoDeHorario(ctx, esc);
      await cambiarMatricula(A(), finalizada.matriculaId, { estado: 'FINALIZADA' });
      // 038b: el cupo se comprueba en las horas que entran: el lunes a las 17:00 está lleno.
      await llenarClase(A(), esc.interLunes17.id, esc.e.plan.id, 20, { mes: NOVIEMBRE });
      const antes = await leerAuditoriaDeAcademia(A());

      const respuestas = [
        await cambiarNivel(ctx, cookies.entrenador, alumno.alumnoId),
        await cambiarNivel(ctx, alumno.cookie, alumno.alumnoId),
        await cambiarNivel(ctx, undefined, alumno.alumnoId),
        await cambiarNivel(ctx, cookies.secretaria, alumno.alumnoId, { motivo: 'ab' }),
        await cambiarNivel(ctx, cookies.secretaria, inexistente()),
        await cambiarNivel(ctx, cookies.secretaria, alumno.alumnoId, { nivelActual: 'AVANZADO' }),
        await cambiarNivelConHorario(
          ctx,
          cookies.secretaria,
          alumno.alumnoId,
          finalizada.matriculaId,
          delIntermedio(esc),
        ),
        // 038b, criterio 28: conservar las mismas horas se acepta; lo que no vale es un solo día en un plan de tres.
        await cambiarNivelConHorario(ctx, cookies.secretaria, alumno.alumnoId, alumno.matriculaId, [esc.e.lunes.id]),
        await cambiarNivelConHorario(ctx, cookies.secretaria, alumno.alumnoId, alumno.matriculaId, [
          esc.interLunes17.id,
          esc.interMiercoles.id,
          esc.interViernes.id,
        ]),
      ];

      expect(respuestas.map((respuesta) => respuesta.status)).toEqual([403, 403, 401, 400, 404, 409, 409, 409, 409]);
      expect(await leerAuditoriaDeAcademia(A())).toEqual(antes);
    });
  });
});
