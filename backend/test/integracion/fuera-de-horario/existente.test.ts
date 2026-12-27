// spec: 020-asistencia-otro-horario (pruebas protegidas)
// Actualizada por la 045a (spec 045-clases-extra, criterios 11, 12 y 18 y «Pruebas protegidas existentes que cambian»: 020, criterios 25 y 26; D-43 punto 15, aprobada por Bryan el 26/12/2026): con una autorizada a otra hora, la clase del alumno se marca durante su hora y se registra después (antes `ASISTENCIA_YA_REGISTRADA`). El escaneo fuera de su única clase y los casos de faltas y de recuperación agendada no cambian.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { crearAlumnoDeAgenda, sembrarAgendada } from '../../utilidades/escenario-agenda';
import { type AlumnoDeAsistencia, en, enLima, marcar } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { detallesDe, resumen } from '../../utilidades/escenario-clases-particulares';
import { ejecutarFaltas, inasistenciasDe, registrarPosterior } from '../../utilidades/escenario-faltas';
import {
  AHORA_020,
  autorizadasDe,
  autorizar,
  crearAlumno020,
  type Escenario020,
  LUNES_14,
  prepararEscenarioDe020,
  resultadoDe020,
  sembrarAutorizada,
  usadasDe,
} from './ayudantes';

// Criterio 25 (crítico; 045a, criterios 11, 12 y 18): con una autorizada hoy a otra hora, su clase se marca igual (201) mientras está en curso y descuenta otra; fuera de ella, con una sola clase ese día, todo responde como hoy (`ASISTENCIA_YA_REGISTRADA`).
// Criterio 26 (crítico, D-16; 045a, criterio 18): el registro posterior de su clase normal de ese día, a otra hora que la autorizada, responde 201, y el de una recuperación de ese día sigue su regla (D-33).
// Criterio 27 (crítico, D-08, HU-42, D-33): la consulta `candidatos` de la tarea de faltas no cambia: con una autorizada ese día, la clase normal del alumno no genera falta; con P-1, tampoco la de una recuperación o agendada que empieza a la misma hora que C; una recuperación o agendada a otra hora sí genera su falta si no asistió. Del criterio 8: una recuperación de cierre o agendada del mismo día, a otra
// hora, se sigue marcando (no cuenta para «una por día», D-33).
// Lecturas estrictas elegidas: (1) la «autorizada» se crea por la API (la autorización de las 19:30 en C, o de las 17:30 en una clase de los lunes de 17:00 a 18:00 cuando hace falta que el escaneo caiga dentro de su clase de las 18:00); (2) «sigue su regla» del posterior de una recuperación se prueba comparando con un alumno de control idéntico que no tiene ninguna autorizada: la respuesta es la misma; en cambio
// «se sigue marcando» de la agendada de otra hora es un 201 exigido; (3) la tarea de faltas se ejecuta a las 19:45 (su clase de las 18:00 y la de las 17:00 ya terminaron); (4) los casos de la tarea con una agendada a la misma hora que C parten de una autorizada sembrada (la autorización por la API no puede dejar esa pareja: la agendada de la misma hora estaría en curso y daría `EN_SU_HORARIO`);
// P-1 se lee como «la autorizada de ese día cubre también la sesión de recuperación o agendada que empieza a la misma hora que la clase autorizada»; (5) el control de cada caso es un alumno idéntico sin autorizada: sí recibe la falta.

describe('lo existente frente a la autorizada: el marcado, el registro posterior y la tarea de faltas (criterios 25 a 27)', () => {
  let ctx: AppCarnet;
  let esc: Escenario020;
  let cookies: ReturnType<typeof en>;
  let alumno: AlumnoDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe020(ctx);
    alumno = await crearAlumno020(ctx, esc);
    cookies = en(ctx, esc, AHORA_020);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const C = () => esc.lunes19.id;
  const en17 = () => Promise.resolve(esc.e.lunes17);
  const faltasDeHoy = async (a: AlumnoDeAsistencia) =>
    (await inasistenciasDe(A(), a.alumnoId)).filter((falta) => falta.fecha === LUNES_14);

  describe('el marcado después de la autorizada (criterio 25)', () => {
    it.each(['QR', 'MANUAL'] as const)(
      'autorizada por %s a las 19:30: el escaneo de su clase a las 19:35 responde 409 ASISTENCIA_YA_REGISTRADA con asistenciaDeHoy de la autorizada y no descuenta otra vez',
      async (via) => {
        resultadoDe020(await autorizar(ctx, cookies.secretaria, alumno, C(), via));
        const despues = en(ctx, esc, enLima(LUNES_14, '19:35'));

        const porQr = await marcar(ctx, 'QR', despues.secretaria, alumno);
        const manual = await marcar(ctx, 'MANUAL', despues.secretaria, alumno);

        for (const respuesta of [porQr, manual]) {
          expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'ASISTENCIA_YA_REGISTRADA']);
          expect(detallesDe(respuesta)['alerta']).toBe('AMARILLA');
          expect(detallesDe(respuesta)['asistenciaDeHoy']).toEqual({
            horaLlegada: '19:30',
            estadoLlegada: 'TARDE',
            metodo: via,
          });
        }
        expect(await usadasDe(A(), alumno.matriculaId)).toBe(1);
        expect(await autorizadasDe(A(), alumno.alumnoId)).toHaveLength(1);
      },
    );

    it('045a: autorizada a las 17:30 en una clase de las 17:00: el escaneo dentro de su clase de las 18:00 (18:10) la registra (201) y descuenta otra clase', async () => {
      const lunes17 = await en17();
      const antes = en(ctx, esc, enLima(LUNES_14, '17:30'));
      resultadoDe020(await autorizar(ctx, antes.secretaria, alumno, lunes17.id));
      const dentro = en(ctx, esc, enLima(LUNES_14, '18:10'));

      const respuesta = await marcar(ctx, 'QR', dentro.secretaria, alumno);

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      expect((respuesta.body?.['clase'] as { id: string }).id).toBe(alumno.claseId);
      expect(await usadasDe(A(), alumno.matriculaId)).toBe(2);
    });

    it('045a: una autorizada sembrada a las 19:00 del mismo día se trata igual que una hecha por la API: su clase de las 18:00 se marca (201)', async () => {
      await sembrarAutorizada(esc, { alumnoId: alumno.alumnoId, matriculaId: alumno.matriculaId, claseId: C() });
      const dentro = en(ctx, esc, enLima(LUNES_14, '18:10'));

      const respuesta = await marcar(ctx, 'QR', dentro.secretaria, alumno);

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      expect((respuesta.body?.['asistencia'] as { estadoLlegada: string }).estadoLlegada).toBe('PUNTUAL');
    });
  });

  describe('el registro posterior después de la autorizada (criterio 26)', () => {
    it('045a: el posterior de su clase normal de ese día, a otra hora que la autorizada, responde 201 y descuenta otra clase', async () => {
      resultadoDe020(await autorizar(ctx, cookies.secretaria, alumno, C()));

      const respuesta = await registrarPosterior(ctx, cookies.secretaria, alumno.alumnoId, LUNES_14, '18:20');

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      expect(await usadasDe(A(), alumno.matriculaId)).toBe(2);
    });

    it('el posterior de una recuperación agendada de ese día sigue su regla (D-33): responde lo mismo que para un alumno idéntico sin autorizada', async () => {
      const lunes17 = await en17();
      const conAutorizada = await crearAlumnoDeAgenda(ctx, esc, { conDiciembre: true });
      const control = await crearAlumnoDeAgenda(ctx, esc, { conDiciembre: true });
      for (const a of [conAutorizada, control]) {
        await sembrarAgendada(esc, {
          habilitacionId: a.h.id,
          alumnoId: a.alumnoId,
          claseId: esc.lunes19b.id,
          fecha: LUNES_14,
        });
      }
      const temprano = en(ctx, esc, enLima(LUNES_14, '17:30'));
      resultadoDe020(await autorizar(ctx, temprano.secretaria, conAutorizada, lunes17.id));
      const tarde = en(ctx, esc, enLima(LUNES_14, '20:30'));

      const delControl = await registrarPosterior(ctx, tarde.secretaria, control.alumnoId, LUNES_14, '19:10');
      const delAutorizado = await registrarPosterior(ctx, tarde.secretaria, conAutorizada.alumnoId, LUNES_14, '19:10');

      expect(resumen(delAutorizado), delAutorizado.texto.slice(0, 300)).toEqual(resumen(delControl));
      expect(
        resumen(delAutorizado)[1],
        'no es ASISTENCIA_YA_REGISTRADA: la recuperación no cuenta para «una por día»',
      ).not.toBe('ASISTENCIA_YA_REGISTRADA');
    });
  });

  describe('la recuperación agendada del mismo día a otra hora se sigue marcando (criterio 8, D-33)', () => {
    it('autorizada a las 17:30 en una clase de las 17:00, la agendada de las 19:00 se marca a las 19:10 (201) y descuenta de su habilitación, no de la matrícula', async () => {
      const lunes17 = await en17();
      const a = await crearAlumnoDeAgenda(ctx, esc, { conDiciembre: true });
      await sembrarAgendada(esc, {
        habilitacionId: a.h.id,
        alumnoId: a.alumnoId,
        claseId: esc.lunes19b.id,
        fecha: LUNES_14,
      });
      const temprano = en(ctx, esc, enLima(LUNES_14, '17:30'));
      resultadoDe020(await autorizar(ctx, temprano.secretaria, a, lunes17.id));
      const dentro = en(ctx, esc, enLima(LUNES_14, '19:10'));

      const respuesta = await marcar(ctx, 'QR', dentro.secretaria, a);

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      expect(Object.keys(respuesta.body ?? {})).toContain('recuperacionAgendada');
      expect(await usadasDe(A(), a.matriculaId), 'solo la autorizada descontó de la matrícula del día').toBe(1);
    });
  });

  describe('la tarea de faltas (criterio 27)', () => {
    it('con una autorizada ese día, su clase normal de las 18:00 no genera falta; un alumno idéntico sin autorizada sí la recibe', async () => {
      const control = await crearAlumno020(ctx, esc);
      resultadoDe020(await autorizar(ctx, cookies.secretaria, alumno, C()));

      await ejecutarFaltas(ctx, enLima(LUNES_14, '19:45'));

      expect(await faltasDeHoy(alumno), 'quien tiene la autorizada no recibe la falta de su clase normal').toEqual([]);
      expect((await faltasDeHoy(control)).map((falta) => falta.clase_id)).toEqual([control.claseId]);
    });

    it('con la autorizada sembrada en C a las 19:00, tampoco genera la falta de una agendada que empieza a la misma hora que C (19:00); la de un alumno idéntico sin autorizada sí', async () => {
      const conAutorizada = await crearAlumnoDeAgenda(ctx, esc, { conDiciembre: true });
      const control = await crearAlumnoDeAgenda(ctx, esc, { conDiciembre: true });
      for (const a of [conAutorizada, control]) {
        await sembrarAgendada(esc, {
          habilitacionId: a.h.id,
          alumnoId: a.alumnoId,
          claseId: esc.lunes19b.id,
          fecha: LUNES_14,
        });
      }
      await sembrarAutorizada(esc, {
        alumnoId: conAutorizada.alumnoId,
        matriculaId: conAutorizada.matriculaId,
        claseId: C(),
      });

      await ejecutarFaltas(ctx, enLima(LUNES_14, '20:15'));

      expect((await faltasDeHoy(conAutorizada)).filter((falta) => falta.clase_id === esc.lunes19b.id)).toEqual([]);
      expect((await faltasDeHoy(control)).filter((falta) => falta.clase_id === esc.lunes19b.id)).toHaveLength(1);
    });

    it('una agendada a otra hora (17:00) sí genera su falta si no asistió, aunque tenga la autorizada en C (19:00)', async () => {
      const lunes17 = await en17();
      const a = await crearAlumnoDeAgenda(ctx, esc, { conDiciembre: true });
      await sembrarAgendada(esc, {
        habilitacionId: a.h.id,
        alumnoId: a.alumnoId,
        claseId: lunes17.id,
        fecha: LUNES_14,
      });
      await sembrarAutorizada(esc, { alumnoId: a.alumnoId, matriculaId: a.matriculaId, claseId: C() });

      await ejecutarFaltas(ctx, enLima(LUNES_14, '19:45'));

      expect((await faltasDeHoy(a)).filter((falta) => falta.clase_id === lunes17.id)).toHaveLength(1);
      expect(
        (await faltasDeHoy(a)).filter((falta) => falta.clase_id === a.claseId),
        'su clase normal no genera falta con la autorizada del día',
      ).toEqual([]);
    });

    it('la tarea no crea faltas para los otros días ni cubre nada: sin autorizada, la falta de la clase normal sigue como siempre', async () => {
      const sola = await crearAlumno020(ctx, esc);

      await ejecutarFaltas(ctx, enLima(LUNES_14, '19:45'));

      const faltas = await faltasDeHoy(sola);
      expect(faltas).toHaveLength(1);
      expect(faltas[0]?.asistencia_id).toBeNull();
    });
  });
});
