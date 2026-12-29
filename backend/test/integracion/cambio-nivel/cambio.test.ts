// spec: 029-ajustes-pruebas (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 23; D-43 punto 9, aprobada por Bryan el 22/12/2026): el cuerpo del cambio de nivel lleva `horario` (un `claseIds` es 400).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerMovimientos } from '../../utilidades/caja';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { en } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  ACCION_NIVEL,
  cambiarNivel,
  cambiarNivelConHorario,
  delBasico,
  delIntermedio,
  type EscenarioDeNivel,
  filaDelAlumno,
  instantaneaDeNivel,
  nivelCambiadoDe,
  prepararEscenarioDeNivel,
  cuerpoCambioDeNivel,
  horarioDe,
} from '../../utilidades/escenario-cambio-nivel';
import {
  cargarContratosDe010c,
  clasesDeLaMatricula,
  crearAlumnoDeHorario,
  filasDeClases,
  idsDeClases,
  ordenados,
  resumen,
} from '../../utilidades/escenario-horario';
import { DICIEMBRE, INSTANTES, matriculaDelMes, sembrarMatriculaDelMes } from '../../utilidades/escenario-renovacion';
import { leerMatriculas } from '../../utilidades/inscripciones';
import { leerPagos } from '../../utilidades/pagos';
import { nivelDelAlumno } from '../../utilidades/escenario-evaluaciones';

// Criterio 2.2 (crítico, HU-21, sección 2.1): `POST /api/alumnos/{id}/cambio-de-nivel` con `cambiarNivelSchema` (estricto: `nivelActual`, `nivel` distinto, `motivo` de 3 a 200 caracteres con 3 visibles y `horario` opcional `{ matriculaId, claseIds }` para una sola matrícula). En una transacción pasa `alumnos.nivel` a `nivel` (y `actualizado_en`) y, si vino `horario`, cambia las clases de esa matrícula como el
// criterio 35 de 010 (borra las que salen, inserta las que entran con `agregada_en` = «ahora»; dinero, clases totales y usadas no cambian). Responde 200 `{ alumno: { id, nivel }, matricula }` (`matricula` con la forma de la matrícula de `respuestaCambioHorarioSchema`, o `null` sin `horario`).
// Criterio 2.9 (prueba obligatoria): sin `horario`, las clases de las matrículas no cambian.
// Lecturas estrictas elegidas: (1) «ahora» es `RELOJ` (jueves 26/11/2026 a las 10:00 de Lima, dentro de la ventana de renovación de diciembre) y `agregada_en` es exactamente ese instante; (2) «`matricula` con la forma de `respuestaCambioHorarioSchema`» es el objeto `matricula` interno de ese esquema (`id`, `mes`, `clases`, `clasesTotales`, `clasesUsadas` y `ocurrenciasRestantes`), no un `{ matricula }` anidado;
// (3) cualquier rechazo (400, 404, 409) deja la base y la auditoría como estaban; (4) un cuerpo que no cumple el esquema responde 400 `SOLICITUD_INVALIDA` (como el cambio de horario de la 010c).

describe('el cambio de nivel directo (criterios 2.2 y 2.9)', () => {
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

  describe('con horario: el nivel y las clases de una matrícula cambian juntos', () => {
    it.each([
      ['la secretaria', 'secretaria'],
      ['el administrador', 'admin'],
    ] as const)(
      'criterio 2.2: %s pasa a un alumno BASICO a INTERMEDIO con las clases INTERMEDIO de sus tres días: 200 con { alumno: { id, nivel }, matricula } y las dos cosas guardadas',
      async (_nombre, rol) => {
        const alumno = await crearAlumnoDeHorario(ctx, esc);

        const respuesta = await cambiarNivelConHorario(
          ctx,
          cookies[rol],
          alumno.alumnoId,
          alumno.matriculaId,
          delIntermedio(esc),
        );

        const cambio = nivelCambiadoDe(respuesta);
        expect(Object.keys(cambio).sort()).toEqual(['alumno', 'matricula']);
        expect(cambio.alumno).toEqual({ id: alumno.alumnoId, nivel: 'INTERMEDIO' });
        expect(cambio.matricula).not.toBeNull();
        const matricula = cambio.matricula as NonNullable<typeof cambio.matricula>;
        expect(Object.keys(matricula).sort()).toEqual([
          'clases',
          'clasesTotales',
          'clasesUsadas',
          'id',
          'mes',
          'ocurrenciasRestantes',
        ]);
        expect(matricula).toMatchObject({
          id: alumno.matriculaId,
          mes: '2026-11',
          clasesTotales: 12,
          clasesUsadas: 0,
          ocurrenciasRestantes: 2,
        });
        expect(idsDeClases(matricula.clases)).toEqual(ordenados(delIntermedio(esc)));
        expect(await nivelDelAlumno(A(), alumno.alumnoId)).toBe('INTERMEDIO');
        expect(await clasesDeLaMatricula(A(), alumno.matriculaId)).toEqual(ordenados(delIntermedio(esc)));
      },
    );

    it('criterio 2.2: la matrícula de la respuesta cumple la forma de respuestaCambioHorarioSchema (estricto)', async () => {
      const { respuestaCambioHorarioSchema } = await cargarContratosDe010c();
      const alumno = await crearAlumnoDeHorario(ctx, esc);

      const respuesta = await cambiarNivelConHorario(
        ctx,
        cookies.secretaria,
        alumno.alumnoId,
        alumno.matriculaId,
        delIntermedio(esc),
      );

      const cambio = nivelCambiadoDe(respuesta);
      expect(respuestaCambioHorarioSchema.safeParse({ matricula: cambio.matricula }).success, respuesta.texto).toBe(
        true,
      );
      expect(
        respuestaCambioHorarioSchema.safeParse({ matricula: { ...cambio.matricula, dni: alumno.dni } }).success,
        'un campo de más en la matrícula',
      ).toBe(false);
    });

    it('criterio 2.2: la respuesta no lleva DNI, nombres, apellidos, datos del plan ni del pago', async () => {
      const alumno = await crearAlumnoDeHorario(ctx, esc);

      const respuesta = await cambiarNivelConHorario(
        ctx,
        cookies.secretaria,
        alumno.alumnoId,
        alumno.matriculaId,
        delIntermedio(esc),
      );

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(respuesta.texto).not.toContain(alumno.dni);
      expect(respuesta.texto).not.toMatch(/Valeria|Mendoza|monto|precio|pago/i);
    });

    it('criterio 2.2: las clases que entran llevan agregada_en = «ahora»; las que se quedan siguen con agregada_en nula y las que salen se borran', async () => {
      // Un alumno BASICO cuya matrícula ya está en clases INTERMEDIO (por ejemplo, el nivel quedó atrás de su horario): se quedan el miércoles y el viernes, entra el lunes de las 17:00 y sale el de las 18:00.
      const alumno = await crearAlumnoDeHorario(ctx, esc, { claseIds: delIntermedio(esc) });
      const nuevo = [esc.interLunes17.id, esc.interMiercoles.id, esc.interViernes.id];

      const respuesta = await cambiarNivelConHorario(
        ctx,
        cookies.secretaria,
        alumno.alumnoId,
        alumno.matriculaId,
        nuevo,
      );

      nivelCambiadoDe(respuesta);
      const filas = await filasDeClases(A(), alumno.matriculaId);
      expect(filas.map((fila) => fila.clase_id)).toEqual(ordenados(nuevo));
      const porClase = new Map(filas.map((fila) => [fila.clase_id, fila.agregada_en]));
      expect(porClase.get(esc.interLunes17.id)?.toISOString()).toBe(INSTANTES.jueves26.toISOString());
      expect(porClase.get(esc.interMiercoles.id), 'el miércoles se queda: agregada_en nula').toBeNull();
      expect(porClase.get(esc.interViernes.id), 'el viernes se queda: agregada_en nula').toBeNull();
      expect(porClase.has(esc.e.intermedioLunes.id), 'el lunes de las 18:00 salió').toBe(false);
    });

    it('criterio 2.2 (y 13 de la 038): los bloques nuevos entran con agregada_en = «ahora» (jueves 26/11 a las 10:00 de Lima) y el que conserva día y hora no la cambia', async () => {
      const alumno = await crearAlumnoDeHorario(ctx, esc, { claseIds: [esc.e.lunes.id] });

      nivelCambiadoDe(
        await cambiarNivelConHorario(ctx, cookies.secretaria, alumno.alumnoId, alumno.matriculaId, delIntermedio(esc)),
      );

      const filas = await filasDeClases(A(), alumno.matriculaId);
      expect(filas).toHaveLength(3);
      for (const fila of filas) {
        const esperada = fila.clase_id === esc.e.intermedioLunes.id ? undefined : INSTANTES.jueves26.toISOString();
        expect(fila.agregada_en?.toISOString(), fila.clase_id ?? 'sin clase').toBe(esperada);
      }
    });

    it('criterio 2.2: el dinero, las clases totales y usadas, los pagos y la caja no cambian; actualizado_en del alumno avanza', async () => {
      const alumno = await crearAlumnoDeHorario(ctx, esc, { clasesUsadas: 3 });
      const matriculasAntes = await leerMatriculas(A());
      const pagosAntes = await leerPagos(A());
      const movimientosAntes = await leerMovimientos(A());
      const alumnoAntes = await filaDelAlumno(A(), alumno.alumnoId);

      nivelCambiadoDe(
        await cambiarNivelConHorario(ctx, cookies.secretaria, alumno.alumnoId, alumno.matriculaId, delIntermedio(esc)),
      );

      expect(await leerMatriculas(A()), 'ninguna matrícula cambia (el dinero y las clases del mes tampoco)').toEqual(
        matriculasAntes,
      );
      expect(await leerPagos(A())).toEqual(pagosAntes);
      expect(await leerMovimientos(A())).toEqual(movimientosAntes);
      const alumnoDespues = await filaDelAlumno(A(), alumno.alumnoId);
      expect(alumnoDespues.nivel).toBe('INTERMEDIO');
      expect(alumnoDespues.actualizado_en.getTime()).toBeGreaterThan(alumnoAntes.actualizado_en.getTime());
    });

    it('criterio 2.2: puede bajar de nivel: un alumno INTERMEDIO pasa a BASICO con las clases BASICO', async () => {
      const alumno = await crearAlumnoDeHorario(ctx, esc, { nivel: 'INTERMEDIO', claseIds: delIntermedio(esc) });

      const respuesta = await cambiarNivelConHorario(
        ctx,
        cookies.secretaria,
        alumno.alumnoId,
        alumno.matriculaId,
        delBasico(esc),
        { nivelActual: 'INTERMEDIO', nivel: 'BASICO' },
      );

      expect(nivelCambiadoDe(respuesta).alumno.nivel).toBe('BASICO');
      expect(await clasesDeLaMatricula(A(), alumno.matriculaId)).toEqual(ordenados(delBasico(esc)));
    });

    it('criterio 2.2: con la matrícula de diciembre (M+1) dentro de la ventana de renovación, cambia las clases de esa matrícula y la de noviembre queda como estaba', async () => {
      const alumno = await crearAlumnoDeHorario(ctx, esc);
      await sembrarMatriculaDelMes(A(), esc.e.plan.id, [alumno.alumnoId], delBasico(esc), DICIEMBRE);
      const diciembre = await matriculaDelMes(A(), alumno.alumnoId, DICIEMBRE);

      const respuesta = await cambiarNivelConHorario(
        ctx,
        cookies.secretaria,
        alumno.alumnoId,
        diciembre.id,
        delIntermedio(esc),
      );

      const cambio = nivelCambiadoDe(respuesta);
      expect(cambio.matricula).toMatchObject({ id: diciembre.id, mes: '2026-12' });
      expect(await clasesDeLaMatricula(A(), diciembre.id)).toEqual(ordenados(delIntermedio(esc)));
      expect(await clasesDeLaMatricula(A(), alumno.matriculaId), 'noviembre no cambia').toEqual(
        ordenados(delBasico(esc)),
      );
      expect(await nivelDelAlumno(A(), alumno.alumnoId)).toBe('INTERMEDIO');
    });

    it('criterio 2.2: un horario con las mismas clases que ya tiene cambia el nivel (200) sin tocar las filas de las clases', async () => {
      const alumno = await crearAlumnoDeHorario(ctx, esc, { claseIds: delIntermedio(esc) });
      const antes = await filasDeClases(A(), alumno.matriculaId);

      const respuesta = await cambiarNivelConHorario(
        ctx,
        cookies.secretaria,
        alumno.alumnoId,
        alumno.matriculaId,
        delIntermedio(esc),
      );

      expect(nivelCambiadoDe(respuesta).alumno.nivel).toBe('INTERMEDIO');
      expect(await filasDeClases(A(), alumno.matriculaId)).toEqual(antes);
    });
  });

  describe('sin horario (criterio 2.9): solo cambia el nivel', () => {
    it('criterio 2.2 y 2.9: responde 200 con matricula en null, el nivel cambia y las clases, la matrícula y el dinero quedan como estaban', async () => {
      const alumno = await crearAlumnoDeHorario(ctx, esc);
      const matriculasAntes = await leerMatriculas(A());
      const clasesAntes = await filasDeClases(A(), alumno.matriculaId);

      const respuesta = await cambiarNivel(ctx, cookies.secretaria, alumno.alumnoId);

      const cambio = nivelCambiadoDe(respuesta);
      expect(Object.keys(cambio).sort()).toEqual(['alumno', 'matricula']);
      expect(cambio).toEqual({ alumno: { id: alumno.alumnoId, nivel: 'INTERMEDIO' }, matricula: null });
      expect(await nivelDelAlumno(A(), alumno.alumnoId)).toBe('INTERMEDIO');
      expect(await filasDeClases(A(), alumno.matriculaId)).toEqual(clasesAntes);
      expect(await leerMatriculas(A())).toEqual(matriculasAntes);
    });

    it('criterio 2.9: el alumno cambia de nivel sin clases del nivel nuevo (sin ningún horario de ese nivel en la academia): 200', async () => {
      const alumno = await crearAlumnoDeHorario(ctx, esc);

      const respuesta = await cambiarNivel(ctx, cookies.secretaria, alumno.alumnoId, {
        nivel: 'AVANZADO',
      });

      expect(nivelCambiadoDe(respuesta).alumno.nivel).toBe('AVANZADO');
      expect(await clasesDeLaMatricula(A(), alumno.matriculaId)).toEqual(ordenados(delBasico(esc)));
    });

    it('criterio 2.2: un alumno ALUMNO_VENCIDO (sin matrícula modificable) también cambia de nivel sin horario', async () => {
      const alumno = await crearAlumnoDeHorario(ctx, esc, { estadoDelAlumno: 'ALUMNO_VENCIDO' });

      const respuesta = await cambiarNivel(ctx, cookies.admin, alumno.alumnoId);

      expect(nivelCambiadoDe(respuesta).alumno.nivel).toBe('INTERMEDIO');
    });

    it('criterio 2.2: un doble clic con el mismo nivelActual: el primero es 200 y el segundo, 409 NIVEL_DESACTUALIZADO, con una sola entrada NIVEL_CAMBIADO', async () => {
      const alumno = await crearAlumnoDeHorario(ctx, esc);

      const primero = await cambiarNivel(ctx, cookies.secretaria, alumno.alumnoId);
      const segundo = await cambiarNivel(ctx, cookies.secretaria, alumno.alumnoId);

      expect(primero.status, primero.texto).toBe(200);
      expect(resumen(segundo), segundo.texto).toEqual([409, 'NIVEL_DESACTUALIZADO']);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_NIVEL)).toHaveLength(1);
    });

    it('criterio 2.2: varios cambios seguidos, cada uno con el nivel que acaba de ver, son 200 y dejan una entrada de auditoría por cambio', async () => {
      const alumno = await crearAlumnoDeHorario(ctx, esc);

      const uno = await cambiarNivel(ctx, cookies.secretaria, alumno.alumnoId, {
        nivelActual: 'BASICO',
        nivel: 'INTERMEDIO',
      });
      const dos = await cambiarNivel(ctx, cookies.secretaria, alumno.alumnoId, {
        nivelActual: 'INTERMEDIO',
        nivel: 'AVANZADO',
      });

      expect(uno.status, uno.texto).toBe(200);
      expect(dos.status, dos.texto).toBe(200);
      expect(await nivelDelAlumno(A(), alumno.alumnoId)).toBe('AVANZADO');
      expect(await leerAuditoriaDeAcademia(A(), ACCION_NIVEL)).toHaveLength(2);
    });
  });

  describe('el cuerpo (cambiarNivelSchema, estricto): 400 SOLICITUD_INVALIDA sin escribir ni auditar', () => {
    const MATRICULA_APARTE = '00000000-0000-4000-8000-0000000000aa';
    const LUNES_18 = { diaSemana: 1, horaInicio: '18:00' };
    const CASOS: [string, () => Record<string, unknown>][] = [
      ['un nivel igual a nivelActual', () => ({ nivelActual: 'BASICO', nivel: 'BASICO' })],
      ['un nivel que no existe', () => ({ nivel: 'EXPERTO' })],
      ['un nivel en minúsculas', () => ({ nivel: 'intermedio' })],
      ['sin nivel', () => ({ nivel: undefined })],
      ['sin nivelActual', () => ({ nivelActual: undefined })],
      ['un nivelActual que no existe', () => ({ nivelActual: 'EXPERTO' })],
      ['sin motivo', () => ({ motivo: undefined })],
      ['un motivo de dos caracteres', () => ({ motivo: 'ab' })],
      ['un motivo de solo espacios', () => ({ motivo: '        ' })],
      ['un motivo de tres espacios y un carácter', () => ({ motivo: '   a' })],
      ['un motivo de 201 caracteres', () => ({ motivo: 'x'.repeat(201) })],
      ['un campo de más (campoDeMas)', () => ({ campoDeMas: true })],
      ['un academiaId', () => ({ academiaId: '00000000-0000-4000-8000-00000000000b' })],
      ['un alumnoId', () => ({ alumnoId: '00000000-0000-4000-8000-00000000000a' })],
      ['un estado', () => ({ estado: 'INACTIVO' })],
      ['un horario sin matriculaId', () => ({ horario: { horario: [LUNES_18] } })],
      ['un horario sin horario', () => ({ horario: { matriculaId: MATRICULA_APARTE } })],
      [
        'un horario con una matriculaId que no es UUID',
        () => ({ horario: { matriculaId: 'no-es-uuid', horario: [] } }),
      ],
      ['un horario con horario vacío', () => ({ horario: { matriculaId: MATRICULA_APARTE, horario: [] } })],
      [
        'un horario con dos horas el mismo día',
        () => ({
          horario: { matriculaId: MATRICULA_APARTE, horario: [LUNES_18, { diaSemana: 1, horaInicio: '17:00' }] },
        }),
      ],
      [
        'un horario con claseIds',
        () => ({
          horario: { matriculaId: MATRICULA_APARTE, claseIds: ['00000000-0000-4000-8000-0000000000c1'] },
        }),
      ],
      [
        'un horario con un campo de más',
        () => ({ horario: { matriculaId: MATRICULA_APARTE, horario: [LUNES_18], motivo: 'otro' } }),
      ],
      [
        'un horario que es una lista (varias matrículas en un pedido)',
        () => ({ horario: [{ matriculaId: MATRICULA_APARTE, horario: [LUNES_18] }] }),
      ],
    ];

    it.each(CASOS)('con %s', async (_nombre, sobre) => {
      const alumno = await crearAlumnoDeHorario(ctx, esc);
      const antes = await instantaneaDeNivel(esc);

      const respuesta = await cambiarNivel(ctx, cookies.secretaria, alumno.alumnoId, sobre());

      expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(await instantaneaDeNivel(esc), 'un 400 no escribe').toBe(antes);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_NIVEL)).toEqual([]);
    });

    it('un cuerpo vacío responde 400 SOLICITUD_INVALIDA', async () => {
      const alumno = await crearAlumnoDeHorario(ctx, esc);
      const antes = await instantaneaDeNivel(esc);

      const respuesta = await ctx.http.post(
        `/api/alumnos/${alumno.alumnoId}/cambio-de-nivel`,
        {},
        { cookie: cookies.secretaria },
      );

      expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(await instantaneaDeNivel(esc)).toBe(antes);
    });

    it('un motivo de 3 y uno de 200 caracteres son válidos (los bordes del esquema)', async () => {
      const uno = await crearAlumnoDeHorario(ctx, esc);
      const dos = await crearAlumnoDeHorario(ctx, esc);

      const corto = await cambiarNivel(ctx, cookies.secretaria, uno.alumnoId, { motivo: 'abc' });
      const largo = await cambiarNivel(ctx, cookies.secretaria, dos.alumnoId, { motivo: 'x'.repeat(200) });

      expect(corto.status, corto.texto).toBe(200);
      expect(largo.status, largo.texto).toBe(200);
    });

    it('el cuerpo de referencia es válido y los helpers de la prueba arman lo que dice el esquema (guarda contra una prueba que pasa por un 400 de más)', async () => {
      const alumno = await crearAlumnoDeHorario(ctx, esc);

      const respuesta = await ctx.http.post(
        `/api/alumnos/${alumno.alumnoId}/cambio-de-nivel`,
        cuerpoCambioDeNivel({ horario: horarioDe(alumno.matriculaId, delIntermedio(esc)) }),
        { cookie: cookies.secretaria },
      );

      expect(respuesta.status, respuesta.texto).toBe(200);
    });
  });
});
