// spec: 017-dias-cierre-recuperacion (pruebas protegidas)
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 14; D-43 punto 9 y P3, aprobada por Bryan el 22/12/2026): las horas van de 06:00 a 20:00 (antes de 08:00 a 19:00) y las recuperaciones en domingo 13/12 pasan al sábado 19/12; las consultas a `matricula_clases` pasan a `matricula_horarios` (P4). No se quitó ninguna otra comprobación.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cambiarMatricula, crearAlumnoConPagoEnVerificacion, enLima, en } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  anularCierreComoDueno,
  AHORA_017,
  crearAlumnoDeDiciembre,
  type Escenario017,
  LUNES_7_DIC,
  sembrarCierre,
} from '../../utilidades/escenario-cierres';
import { instantaneaCompleta, sembrarClase } from '../../utilidades/escenario-clases-particulares';
import {
  ACCION_RECUPERACION_ASIGNADA,
  ACCION_RECUPERACION_CAMBIADA,
  asignarRecuperacionApi,
  CLAVES_DE_LA_RECUPERACION,
  codigoDe,
  cuerpoCambioDeRecuperacion,
  cuerpoRecuperacion,
  detallesDe,
  hora,
  leerRecuperacionDe,
  leerRecuperaciones,
  listaDeDetalles,
  prepararEscenarioDe017b,
  recuperacionDe,
  rutaRecuperacion,
  SABADO_12_DIC,
  sembrarRecuperacion,
  sinErroresDelServidor,
} from '../../utilidades/escenario-recuperaciones';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { ejecutarComo } from '../../utilidades/base-datos';
import { IP_RE, type Objeto, type RespuestaApi } from '../../utilidades/inscripciones';

// Criterios 25, 26 y 28 (críticos, HU-41, DR-7 a DR-9, RN-22): `PUT /api/cierres/{id}/recuperaciones/{claseId}` con `asignarRecuperacionSchema` (`{ fecha, horaInicio, motivo? }`, estricto) responde 200 con `{ recuperacion }` (`{ fecha, horaInicio, horaFin, asignadaEn, actualizadaEn }`). En este orden: 404 → cierre `ANULADO`, 409 `CIERRE_ANULADO` → ya tiene recuperación y su ventana empezó, 409 `RECUPERACION_YA_EMPEZO` → la misma fecha y hora que la
// guardada, 200 sin escribir ni auditar → cambio sin `motivo`, 409 `MOTIVO_OBLIGATORIO` (en la primera asignación el motivo es opcional y no se guarda) → 409 `HORARIO_NO_PERMITIDO` con `detalles.motivo` `PASADO`, `OTRO_MES` o `DIA_DE_LA_CLASE` → 409 `HORARIO_CERRADO` → 409 `ENTRENADOR_OCUPADO` con `detalles.choque` (`tipo` `CLASE`, `CLASE_PARTICULAR` o `RECUPERACION`) → 409
// `ALUMNOS_CON_CLASE_ESE_DIA` con `detalles.alumnos` (`{ nombres, apellidos }` de los alumnos afectados, también los `RESERVADA`, que ya tienen una clase suya ese día de la semana o una recuperación vigente esa fecha) → escribe. No toca cupos. Criterio 25: el `{claseId}` de otra academia, de una clase no afectada por ese cierre o que no existe responde el mismo 404 `NO_ENCONTRADO`; nada de otra academia interviene. Criterio 28: `RECUPERACION_ASIGNADA`
// (entidad `cierre`, `datosDespues: { claseId, fecha, horaInicio }`) y `RECUPERACION_CAMBIADA` (con `motivo`, `datosAntes` y `datosDespues`), con la IP y sin DNI; un 200 sin cambios o un rechazo no audita.
// Lecturas estrictas elegidas: (1) el cierre es el del lunes 7/12/2026 de 19:00 a 20:00 (la clase de los lunes de las 19:00 es afectada y la de las 18:00, no); un cierre de todo el día afecta a las dos; (2) con el reloj por defecto (miércoles 11/11/2026 a las 10:00) todo diciembre es futuro; (3) un 200 sin cambios responde la recuperación guardada (con su `actualizadaEn` anterior); (4) `detalles.choque` trae `{ tipo, fecha, horaInicio, horaFin }` como en la 016 (la fecha es la de la recuperación pedida); (5)
// `detalles.recuperaciones` y la forma de `detalles.cierre` no se fijan aquí; (6) un motivo que no cumple el esquema es 400 (campo `motivo`) y no `MOTIVO_OBLIGATORIO`, que es solo para el cambio sin motivo.

describe('asignar o cambiar la recuperación de una clase afectada (criterios 25, 26 y 28)', () => {
  let ctx: AppCarnet;
  let esc: Escenario017;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe017b(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const cierre19 = (sobre: Parameters<typeof sembrarCierre>[1] = {}) =>
    sembrarCierre(esc, { fecha: LUNES_7_DIC, horaInicio: '19:00', horaFin: '20:00', ...sobre });
  const asignar = (
    cierreId: string,
    claseId: string,
    cuerpo: Objeto = cuerpoRecuperacion(),
    cookie = esc.cookies.admin,
  ) => asignarRecuperacionApi(ctx, cookie, cierreId, claseId, cuerpo);
  const codigo = (r: RespuestaApi): [number, string | undefined] => [r.status, codigoDe(r)];
  const choqueDe = (r: RespuestaApi) => detallesDe(r)['choque'];
  const instantanea = () => instantaneaCompleta(ctx, esc);

  describe('la asignación y el cambio (criterio 26)', () => {
    it('la primera asignación responde 200 con la recuperación (claves exactas), la guarda con el actor y «ahora», y no toca cupos ni matrículas', async () => {
      const cierre = await cierre19();
      const clasesAntes = await ejecutarComo('propietario', 'SELECT * FROM clases ORDER BY id');
      const matriculaClasesAntes = await ejecutarComo(
        'propietario',
        'SELECT * FROM matricula_horarios ORDER BY matricula_id, dia_semana, hora_inicio',
      );

      const respuesta = await asignar(cierre.id, esc.lunes19.id);

      const recuperacion = recuperacionDe(respuesta);
      expect(Object.keys(recuperacion).sort()).toEqual(CLAVES_DE_LA_RECUPERACION);
      expect(recuperacion).toMatchObject({ fecha: SABADO_12_DIC });
      expect(recuperacion.horaInicio).toMatch(hora('19:00'));
      expect(recuperacion.horaFin).toMatch(hora('20:00'));
      expect(new Date(recuperacion.asignadaEn).toISOString()).toBe(AHORA_017.toISOString());
      expect(recuperacion.actualizadaEn).toBe(recuperacion.asignadaEn);
      expect(Object.keys(respuesta.body ?? {})).toEqual(['recuperacion']);
      const fila = await leerRecuperacionDe(A(), cierre.id, esc.lunes19.id);
      expect(fila).toMatchObject({
        fecha: SABADO_12_DIC,
        hora_inicio: '19:00',
        hora_fin: '20:00',
        asignada_por: esc.e.adminA.id,
        actualizado_por: esc.e.adminA.id,
      });
      expect((await ejecutarComo('propietario', 'SELECT * FROM clases ORDER BY id')).rows).toEqual(clasesAntes.rows);
      expect(
        (
          await ejecutarComo(
            'propietario',
            'SELECT * FROM matricula_horarios ORDER BY matricula_id, dia_semana, hora_inicio',
          )
        ).rows,
      ).toEqual(matriculaClasesAntes.rows);
    });

    it('en la primera asignación el motivo es opcional y no se guarda: con motivo responde 200 y la auditoría no lo lleva', async () => {
      const cierre = await cierre19();

      const respuesta = await asignar(cierre.id, esc.lunes19.id, cuerpoRecuperacion({ motivo: 'Un motivo que sobra' }));

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
      const [fila] = await leerAuditoriaDeAcademia(A(), ACCION_RECUPERACION_ASIGNADA);
      expect(fila?.motivo ?? null).toBeNull();
    });

    it('un cierre de todo el día afecta a las dos clases del lunes: las dos se asignan, cada una con su fila', async () => {
      const cierre = await sembrarCierre(esc, { fecha: LUNES_7_DIC, todoElDia: true });

      const a = await asignar(cierre.id, esc.lunes19.id, cuerpoRecuperacion({ horaInicio: '19:00' }));
      const b = await asignar(cierre.id, esc.e.lunes.id, cuerpoRecuperacion({ horaInicio: '10:00' }));

      expect([a.status, b.status]).toEqual([200, 200]);
      expect(await leerRecuperaciones(A())).toHaveLength(2);
    });

    it('el cambio con motivo responde 200, cambia la fecha y la hora, deja a quien la asignó y registra a quien la cambió y cuándo', async () => {
      const cierre = await cierre19();
      const primera = recuperacionDe(await asignar(cierre.id, esc.lunes19.id));
      const luego = new Date('2026-11-12T15:00:00.000Z');
      const sesiones = en(ctx, esc, luego);

      const respuesta = await asignar(
        cierre.id,
        esc.lunes19.id,
        cuerpoCambioDeRecuperacion({ fecha: '2026-12-19', horaInicio: '09:00' }),
        sesiones.admin2,
      );

      const cambiada = recuperacionDe(respuesta);
      expect(cambiada).toMatchObject({ fecha: '2026-12-19', asignadaEn: primera.asignadaEn });
      expect(cambiada.horaInicio).toMatch(hora('09:00'));
      expect(new Date(cambiada.actualizadaEn).toISOString()).toBe(luego.toISOString());
      expect(await leerRecuperacionDe(A(), cierre.id, esc.lunes19.id)).toMatchObject({
        fecha: '2026-12-19',
        hora_inicio: '09:00',
        hora_fin: '10:00',
        asignada_por: esc.e.adminA.id,
        actualizado_por: esc.e.adminA2.id,
      });
    });

    it('la misma fecha y hora que la guardada responde 200 sin escribir ni auditar (aunque venga sin motivo)', async () => {
      const cierre = await cierre19();
      const primera = recuperacionDe(await asignar(cierre.id, esc.lunes19.id));
      const antes = await instantanea();
      const auditoria = await leerAuditoriaDeAcademia(A());

      const repetida = await asignar(
        cierre.id,
        esc.lunes19.id,
        cuerpoRecuperacion(),
        en(ctx, esc, new Date('2026-11-12T15:00:00.000Z')).admin2,
      );

      expect(recuperacionDe(repetida)).toEqual(primera);
      expect(await instantanea()).toBe(antes);
      expect(await leerAuditoriaDeAcademia(A())).toHaveLength(auditoria.length);
    });
  });

  describe('el orden de las respuestas (criterio 26)', () => {
    it('404: la clase de otra academia, una clase no afectada, una clase o un cierre que no existen y los ids que no son UUID responden el mismo 404 NO_ENCONTRADO, sin escribir', async () => {
      const cierre = await cierre19();
      const cierreDeB = await sembrarCierre(esc, {
        academia: 'B',
        fecha: LUNES_7_DIC,
        horaInicio: '19:00',
        horaFin: '20:00',
      });
      const antes = await instantanea();
      const respuestas = [
        await asignar(cierre.id, esc.lunes19B.id),
        await asignar(cierre.id, esc.e.lunes.id),
        await asignar(cierre.id, esc.martes08.id),
        await asignar(cierre.id, randomUUID()),
        await asignar(cierre.id, 'no-es-un-uuid'),
        await asignar(randomUUID(), esc.lunes19.id),
        await asignar('no-es-un-uuid', esc.lunes19.id),
        await asignar(cierreDeB.id, esc.lunes19.id),
        await asignar(cierreDeB.id, esc.lunes19B.id),
        await asignarRecuperacionApi(ctx, esc.cookies.adminB, cierre.id, esc.lunes19.id),
      ];

      for (const respuesta of respuestas)
        expect(codigo(respuesta), respuesta.texto.slice(0, 200)).toEqual([404, 'NO_ENCONTRADO']);
      expect(new Set(respuestas.map((r) => r.texto)).size, 'el mismo cuerpo de error en todos los casos').toBe(1);
      expect(await instantanea()).toBe(antes);
    });

    it('un cierre anulado responde 409 CIERRE_ANULADO, también con una fecha que no vale (gana al resto)', async () => {
      const cierre = await cierre19({ estado: 'ANULADO' });

      const buena = await asignar(cierre.id, esc.lunes19.id);
      const mala = await asignar(cierre.id, esc.lunes19.id, cuerpoRecuperacion({ fecha: '2026-12-14' }));

      expect(codigo(buena)).toEqual([409, 'CIERRE_ANULADO']);
      expect(codigo(mala)).toEqual([409, 'CIERRE_ANULADO']);
      expect(await leerRecuperaciones(A())).toEqual([]);
    });

    it('con una ventana que ya empezó, cambiar o repetir responde 409 RECUPERACION_YA_EMPEZO (antes que el 200 sin cambios y que MOTIVO_OBLIGATORIO), y un instante antes todavía se repite con 200', async () => {
      const cierre = await cierre19();
      await sembrarRecuperacion(esc, {
        cierreId: cierre.id,
        claseId: esc.lunes19.id,
        fecha: SABADO_12_DIC,
        horaInicio: '19:00',
      });
      const antes = await instantanea();

      const alInicio = en(ctx, esc, enLima(SABADO_12_DIC, '19:00'));
      const repetida = await asignar(cierre.id, esc.lunes19.id, cuerpoRecuperacion(), alInicio.admin);
      const sinMotivo = await asignar(
        cierre.id,
        esc.lunes19.id,
        cuerpoRecuperacion({ fecha: '2026-12-19' }),
        alInicio.admin,
      );
      expect(codigo(repetida), repetida.texto.slice(0, 200)).toEqual([409, 'RECUPERACION_YA_EMPEZO']);
      expect(codigo(sinMotivo)).toEqual([409, 'RECUPERACION_YA_EMPEZO']);
      expect(await instantanea()).toBe(antes);

      const unInstanteAntes = en(ctx, esc, new Date(enLima(SABADO_12_DIC, '19:00').getTime() - 1));
      const todavia = await asignar(cierre.id, esc.lunes19.id, cuerpoRecuperacion(), unInstanteAntes.admin);
      expect(todavia.status, todavia.texto.slice(0, 200)).toBe(200);
    });

    it('cambiar una recuperación sin motivo responde 409 MOTIVO_OBLIGATORIO, sin escribir; con el motivo, 200', async () => {
      const cierre = await cierre19();
      await asignar(cierre.id, esc.lunes19.id);
      const antes = await instantanea();

      const sinMotivo = await asignar(cierre.id, esc.lunes19.id, cuerpoRecuperacion({ fecha: '2026-12-19' }));

      expect(codigo(sinMotivo), sinMotivo.texto.slice(0, 200)).toEqual([409, 'MOTIVO_OBLIGATORIO']);
      expect(await instantanea()).toBe(antes);
      const conMotivo = await asignar(cierre.id, esc.lunes19.id, cuerpoCambioDeRecuperacion({ fecha: '2026-12-19' }));
      expect(conMotivo.status, conMotivo.texto.slice(0, 200)).toBe(200);
    });

    it.each([
      [
        'PASADO: el día de la recuperación, a una hora que ya empezó',
        '2026-12-12T15:00:00.000Z',
        cuerpoRecuperacion({ horaInicio: '10:00' }),
        'PASADO',
      ],
      [
        'PASADO: el día anterior a «ahora»',
        '2026-12-12T15:00:00.000Z',
        cuerpoRecuperacion({ fecha: '2026-12-11' }),
        'PASADO',
      ],
      [
        'PASADO: una fecha pasada que además es lunes (PASADO gana a DIA_DE_LA_CLASE)',
        '2026-12-12T15:00:00.000Z',
        cuerpoRecuperacion({ fecha: '2026-12-07' }),
        'PASADO',
      ],
      ['OTRO_MES: el mes anterior (30/11)', undefined, cuerpoRecuperacion({ fecha: '2026-11-30' }), 'OTRO_MES'],
      [
        'OTRO_MES: el primer día del mes siguiente (1/1/2027)',
        undefined,
        cuerpoRecuperacion({ fecha: '2027-01-01' }),
        'OTRO_MES',
      ],
      [
        'OTRO_MES: un lunes del mes siguiente (OTRO_MES gana a DIA_DE_LA_CLASE)',
        undefined,
        cuerpoRecuperacion({ fecha: '2027-01-04' }),
        'OTRO_MES',
      ],
      [
        'DIA_DE_LA_CLASE: otro lunes del mismo mes',
        undefined,
        cuerpoRecuperacion({ fecha: '2026-12-14' }),
        'DIA_DE_LA_CLASE',
      ],
      [
        'DIA_DE_LA_CLASE: el mismo día del cierre',
        undefined,
        cuerpoRecuperacion({ fecha: LUNES_7_DIC, horaInicio: '10:00' }),
        'DIA_DE_LA_CLASE',
      ],
    ])('HORARIO_NO_PERMITIDO, %s', async (_nombre, instante, cuerpo, motivo) => {
      const cierre = await cierre19();
      const cookie = instante === undefined ? esc.cookies.admin : en(ctx, esc, new Date(instante)).admin;
      const antes = await instantanea();

      const respuesta = await asignar(cierre.id, esc.lunes19.id, cuerpo, cookie);

      expect(codigo(respuesta), respuesta.texto.slice(0, 200)).toEqual([409, 'HORARIO_NO_PERMITIDO']);
      expect(detallesDe(respuesta)['motivo']).toBe(motivo);
      expect(await instantanea()).toBe(antes);
    });

    it('PASADO se mide con el inicio de la ventana: un minuto antes del inicio se acepta; el mismo instante, no', async () => {
      const cierre = await cierre19();
      const dos = (instante: Date) => en(ctx, esc, instante).admin;

      const igual = await asignar(
        cierre.id,
        esc.lunes19.id,
        cuerpoRecuperacion({ horaInicio: '10:00' }),
        dos(enLima(SABADO_12_DIC, '10:00')),
      );
      const antes = await asignar(
        cierre.id,
        esc.lunes19.id,
        cuerpoRecuperacion({ horaInicio: '10:00' }),
        dos(new Date(enLima(SABADO_12_DIC, '10:00').getTime() - 1)),
      );

      expect([igual.status, detallesDe(igual)['motivo']]).toEqual([409, 'PASADO']);
      expect(antes.status, antes.texto.slice(0, 200)).toBe(200);
    });

    it('HORARIO_CERRADO: la ventana que se cruza con otro cierre vigente responde 409 con ese cierre, y la que lo toca sin cruzarlo, un cierre anulado o el de otra academia no la impiden', async () => {
      const cierre = await cierre19();
      const otro = await sembrarCierre(esc, { fecha: SABADO_12_DIC, horaInicio: '19:00', horaFin: '20:00' });
      await sembrarCierre(esc, { academia: 'B', fecha: '2026-12-19', todoElDia: true });
      await sembrarCierre(esc, { fecha: '2026-12-19', todoElDia: true, estado: 'ANULADO' });

      const cerrada = await asignar(cierre.id, esc.lunes19.id);
      const contigua = await asignar(cierre.id, esc.lunes19.id, cuerpoRecuperacion({ horaInicio: '18:00' }));
      const deB = await asignar(
        cierre.id,
        esc.lunes19.id,
        cuerpoCambioDeRecuperacion({ fecha: '2026-12-19', horaInicio: '10:00' }),
      );

      expect(codigo(cerrada), cerrada.texto.slice(0, 200)).toEqual([409, 'HORARIO_CERRADO']);
      expect(detallesDe(cerrada)['cierre']).toMatchObject({ id: otro.id });
      expect(contigua.status, contigua.texto.slice(0, 200)).toBe(200);
      expect(deB.status, deB.texto.slice(0, 200)).toBe(200);
    });

    it('ENTRENADOR_OCUPADO: una clase grupal del entrenador ese día de la semana a esa hora responde 409 con tipo CLASE; las horas contiguas no chocan', async () => {
      const cierre = await cierre19();
      // La clase de los martes de las 18:00 del entrenador de A: el martes 15/12.
      const choca = await asignar(
        cierre.id,
        esc.lunes19.id,
        cuerpoRecuperacion({ fecha: '2026-12-15', horaInicio: '18:00' }),
      );
      const antes = await asignar(
        cierre.id,
        esc.lunes19.id,
        cuerpoRecuperacion({ fecha: '2026-12-15', horaInicio: '17:00' }),
      );
      const despues = await asignar(
        cierre.id,
        esc.lunes19.id,
        cuerpoCambioDeRecuperacion({ fecha: '2026-12-15', horaInicio: '19:00' }),
      );

      expect(codigo(choca), choca.texto.slice(0, 200)).toEqual([409, 'ENTRENADOR_OCUPADO']);
      expect(choqueDe(choca)).toEqual({ tipo: 'CLASE', fecha: '2026-12-15', horaInicio: '18:00', horaFin: '19:00' });
      expect(antes.status, antes.texto.slice(0, 200)).toBe(200);
      expect(despues.status, despues.texto.slice(0, 200)).toBe(200);
    });

    it('ENTRENADOR_OCUPADO: una clase particular del entrenador que se cruza (no cancelada) responde 409 con tipo CLASE_PARTICULAR; una cancelada no choca', async () => {
      const cierre = await cierre19();
      await sembrarClase(esc, { estado: 'AUTORIZADA', fecha: SABADO_12_DIC, horaInicio: '19:00' });
      await sembrarClase(esc, { estado: 'CANCELADA', fecha: '2026-12-19', horaInicio: '19:00' });

      const choca = await asignar(cierre.id, esc.lunes19.id);
      const cancelada = await asignar(cierre.id, esc.lunes19.id, cuerpoRecuperacion({ fecha: '2026-12-19' }));

      expect(codigo(choca), choca.texto.slice(0, 200)).toEqual([409, 'ENTRENADOR_OCUPADO']);
      expect(choqueDe(choca)).toEqual({
        tipo: 'CLASE_PARTICULAR',
        fecha: SABADO_12_DIC,
        horaInicio: '19:00',
        horaFin: '20:00',
      });
      expect(cancelada.status, cancelada.texto.slice(0, 200)).toBe(200);
    });

    it('ENTRENADOR_OCUPADO: otra recuperación vigente de una clase del mismo entrenador a esa fecha y hora responde 409 con tipo RECUPERACION; la de un cierre anulado no choca', async () => {
      const cierre = await sembrarCierre(esc, { fecha: LUNES_7_DIC, todoElDia: true });
      await sembrarRecuperacion(esc, {
        cierreId: cierre.id,
        claseId: esc.e.lunes.id,
        fecha: SABADO_12_DIC,
        horaInicio: '19:00',
      });

      const choca = await asignar(cierre.id, esc.lunes19.id);
      const contigua = await asignar(cierre.id, esc.lunes19.id, cuerpoRecuperacion({ horaInicio: '18:00' }));

      expect(codigo(choca), choca.texto.slice(0, 200)).toEqual([409, 'ENTRENADOR_OCUPADO']);
      expect(choqueDe(choca)).toEqual({
        tipo: 'RECUPERACION',
        fecha: SABADO_12_DIC,
        horaInicio: '19:00',
        horaFin: '20:00',
      });
      expect(contigua.status, contigua.texto.slice(0, 200)).toBe(200);
    });

    it('ENTRENADOR_OCUPADO: la recuperación de un cierre anulado no choca', async () => {
      const viejo = await sembrarCierre(esc, { fecha: LUNES_7_DIC, todoElDia: true });
      await sembrarRecuperacion(esc, {
        cierreId: viejo.id,
        claseId: esc.e.lunes.id,
        fecha: SABADO_12_DIC,
        horaInicio: '19:00',
      });
      await anularCierreComoDueno(A(), viejo.id);
      const cierre = await cierre19();

      const respuesta = await asignar(cierre.id, esc.lunes19.id);

      expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(200);
    });

    it('ALUMNOS_CON_CLASE_ESE_DIA: un alumno afectado con otra clase suya ese día de la semana (también con la matrícula RESERVADA) responde 409 con su nombre y apellido', async () => {
      const cierre = await cierre19();
      const vigente = await crearAlumnoDeDiciembre(ctx, esc, {
        claseIds: [esc.lunes19.id, esc.martes08.id],
        nombres: 'Valeria',
        apellidos: 'Mendoza Salas',
      });
      const reservada = await crearAlumnoConPagoEnVerificacion(ctx, esc, {
        claseIds: [esc.lunes19.id, esc.martes08.id],
      });
      await cambiarMatricula(A(), reservada.matriculaId, {
        anio: 2026,
        mes: 12,
        fecha_inicio: '2026-12-01',
        fecha_fin: '2026-12-31',
      });
      const sinOtra = await crearAlumnoDeDiciembre(ctx, esc, { claseIds: [esc.lunes19.id] });

      const choca = await asignar(
        cierre.id,
        esc.lunes19.id,
        cuerpoRecuperacion({ fecha: '2026-12-15', horaInicio: '10:00' }),
      );
      const libre = await asignar(
        cierre.id,
        esc.lunes19.id,
        cuerpoRecuperacion({ fecha: '2026-12-16', horaInicio: '10:00' }),
      );

      expect(codigo(choca), choca.texto.slice(0, 300)).toEqual([409, 'ALUMNOS_CON_CLASE_ESE_DIA']);
      const alumnos = listaDeDetalles(detallesDe(choca), 'alumnos');
      expect(alumnos.map((a) => Object.keys(a).sort())).toEqual(alumnos.map(() => ['apellidos', 'nombres']));
      expect(alumnos).toHaveLength(2);
      expect(alumnos).toContainEqual({ nombres: 'Valeria', apellidos: 'Mendoza Salas' });
      expect(choca.texto).not.toContain(vigente.dni);
      expect(choca.texto).not.toContain(reservada.dni);
      expect(choca.texto).not.toContain(sinOtra.dni);
      expect(libre.status, libre.texto.slice(0, 300)).toBe(200);
    });

    it('ALUMNOS_CON_CLASE_ESE_DIA: un alumno afectado con otra recuperación vigente esa fecha también la impide', async () => {
      const cierre = await sembrarCierre(esc, { fecha: LUNES_7_DIC, todoElDia: true });
      await crearAlumnoDeDiciembre(ctx, esc, {
        claseIds: [esc.lunes19.id, esc.e.lunes.id],
        nombres: 'Camila',
        apellidos: 'Rojas Vega',
      });
      await sembrarRecuperacion(esc, {
        cierreId: cierre.id,
        claseId: esc.e.lunes.id,
        fecha: SABADO_12_DIC,
        horaInicio: '10:00',
      });

      const choca = await asignar(cierre.id, esc.lunes19.id, cuerpoRecuperacion({ horaInicio: '15:00' }));

      expect(codigo(choca), choca.texto.slice(0, 300)).toEqual([409, 'ALUMNOS_CON_CLASE_ESE_DIA']);
      expect(listaDeDetalles(detallesDe(choca), 'alumnos')).toEqual([{ nombres: 'Camila', apellidos: 'Rojas Vega' }]);
    });

    it('el orden entre los 409: HORARIO_CERRADO gana a ENTRENADOR_OCUPADO y este, a ALUMNOS_CON_CLASE_ESE_DIA', async () => {
      const cierre = await cierre19();
      await crearAlumnoDeDiciembre(ctx, esc, { claseIds: [esc.lunes19.id, esc.e.martes.id] });
      const cierreDelMartes = await sembrarCierre(esc, { fecha: '2026-12-15', horaInicio: '18:00', horaFin: '19:00' });
      const alMartes = cuerpoRecuperacion({ fecha: '2026-12-15', horaInicio: '18:00' });

      const cerrado = await asignar(cierre.id, esc.lunes19.id, alMartes);
      await anularCierreComoDueno(A(), cierreDelMartes.id);
      const ocupado = await asignar(cierre.id, esc.lunes19.id, alMartes);

      expect(codigo(cerrado), cerrado.texto.slice(0, 200)).toEqual([409, 'HORARIO_CERRADO']);
      expect(codigo(ocupado), ocupado.texto.slice(0, 200)).toEqual([409, 'ENTRENADOR_OCUPADO']);
    });
  });

  describe('lo de otra academia no interviene (criterio 25)', () => {
    it('un cierre, una recuperación y una clase de B a la misma fecha y hora no cambian nada en A (ni HORARIO_CERRADO ni ENTRENADOR_OCUPADO ni alumnos de B)', async () => {
      const cierre = await cierre19();
      const deB = await sembrarCierre(esc, {
        academia: 'B',
        fecha: LUNES_7_DIC,
        horaInicio: '19:00',
        horaFin: '20:00',
      });
      await sembrarRecuperacion(esc, {
        academia: 'B',
        cierreId: deB.id,
        claseId: esc.lunes19B.id,
        fecha: SABADO_12_DIC,
        horaInicio: '19:00',
      });
      await sembrarCierre(esc, { academia: 'B', fecha: SABADO_12_DIC, horaInicio: '08:00', horaFin: '10:00' });

      const respuesta = await asignar(cierre.id, esc.lunes19.id);

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
      expect(await leerRecuperaciones(esc.e.B.id)).toHaveLength(1);
    });

    it('la academia de la sesión manda: ?academiaId=, una cabecera o un academiaId en el cuerpo (400) no cambian nada', async () => {
      const cierre = await cierre19();
      const antes = await instantanea();

      const enLaDireccion = await ctx.http.enviar(
        'PUT',
        `${rutaRecuperacion(cierre.id, esc.lunes19B.id)}?academiaId=${esc.e.B.id}`,
        {
          cookie: esc.cookies.admin,
          cuerpo: cuerpoRecuperacion(),
        },
      );
      const enElCuerpo = await asignar(cierre.id, esc.lunes19.id, cuerpoRecuperacion({ academiaId: esc.e.B.id }));

      expect(codigo(enLaDireccion)).toEqual([404, 'NO_ENCONTRADO']);
      expect(codigo(enElCuerpo)).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(await instantanea()).toBe(antes);
    });
  });

  describe('la auditoría (criterio 28)', () => {
    it('RECUPERACION_ASIGNADA: entidad cierre, el actor, la IP y datosDespues { claseId, fecha, horaInicio }, sin DNI', async () => {
      const cierre = await cierre19();

      await asignar(cierre.id, esc.lunes19.id, cuerpoRecuperacion(), esc.cookies.admin2);

      const filas = await leerAuditoriaDeAcademia(A(), ACCION_RECUPERACION_ASIGNADA);
      expect(filas).toHaveLength(1);
      expect(filas[0]).toMatchObject({
        entidad: 'cierre',
        entidad_id: cierre.id,
        actor_tipo: 'USUARIO',
        actor_id: esc.e.adminA2.id,
      });
      expect(filas[0]?.ip).toMatch(IP_RE);
      const despues = filas[0]?.datos_despues as Objeto;
      expect(despues).toMatchObject({ claseId: esc.lunes19.id, fecha: SABADO_12_DIC });
      expect(String(despues['horaInicio'])).toMatch(hora('19:00'));
      expect(JSON.stringify(filas[0])).not.toContain(esc.e.adminA2.dni);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_RECUPERACION_CAMBIADA)).toEqual([]);
    });

    it('RECUPERACION_CAMBIADA: con el motivo, datosAntes y datosDespues; un 200 sin cambios y cualquier rechazo no auditan', async () => {
      const cierre = await cierre19();
      await asignar(cierre.id, esc.lunes19.id);

      await asignar(
        cierre.id,
        esc.lunes19.id,
        cuerpoCambioDeRecuperacion({ fecha: '2026-12-19', horaInicio: '09:00', motivo: 'Se cambió por el torneo' }),
      );
      await asignar(cierre.id, esc.lunes19.id, cuerpoRecuperacion({ fecha: '2026-12-19', horaInicio: '09:00' }));
      await asignar(cierre.id, esc.lunes19.id, cuerpoRecuperacion({ fecha: '2026-12-14' }));
      await asignar(cierre.id, esc.lunes19B.id);

      const filas = await leerAuditoriaDeAcademia(A(), ACCION_RECUPERACION_CAMBIADA);
      expect(filas).toHaveLength(1);
      expect(filas[0]).toMatchObject({
        entidad: 'cierre',
        entidad_id: cierre.id,
        actor_id: esc.e.adminA.id,
        motivo: 'Se cambió por el torneo',
      });
      expect(filas[0]?.ip).toMatch(IP_RE);
      expect(filas[0]?.datos_antes).toMatchObject({ claseId: esc.lunes19.id, fecha: SABADO_12_DIC });
      expect(filas[0]?.datos_despues).toMatchObject({ claseId: esc.lunes19.id, fecha: '2026-12-19' });
      expect(String((filas[0]?.datos_despues as Objeto)['horaInicio'])).toMatch(hora('09:00'));
      expect(await leerAuditoriaDeAcademia(A(), ACCION_RECUPERACION_ASIGNADA)).toHaveLength(1);
    });
  });

  describe('el cuerpo (criterio 26)', () => {
    it.each([
      ['sin fecha', { fecha: undefined }, 'fecha'],
      ['con la fecha en otro formato', { fecha: '12/12/2026' }, 'fecha'],
      ['sin horaInicio', { horaInicio: undefined }, 'horaInicio'],
      ['con una hora que no es en punto (19:30)', { horaInicio: '19:30' }, 'horaInicio'],
      ['con una hora antes de las 06:00', { horaInicio: '05:00' }, 'horaInicio'],
      ['con una hora de las 21:00 (después de la última)', { horaInicio: '21:00' }, 'horaInicio'],
      ['con segundos', { horaInicio: '19:00:00' }, 'horaInicio'],
      ['con un campo de más', { horaFin: '20:00' }, 'horaFin'],
    ])('el cuerpo %s responde 400 SOLICITUD_INVALIDA con el campo, sin escribir', async (_nombre, sobre, campo) => {
      const cierre = await cierre19();
      const antes = await instantanea();

      const respuesta = await asignar(cierre.id, esc.lunes19.id, cuerpoRecuperacion(sobre));

      expect(codigo(respuesta), respuesta.texto.slice(0, 300)).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(respuesta.texto).toContain(campo);
      expect(await instantanea()).toBe(antes);
    });

    it('el cuerpo va antes que el recurso: un cuerpo inválido con un cierre que no existe responde 400, no 404', async () => {
      const respuesta = await asignar(randomUUID(), randomUUID(), cuerpoRecuperacion({ horaInicio: '19:30' }));

      expect(codigo(respuesta)).toEqual([400, 'SOLICITUD_INVALIDA']);
    });
  });

  it('sinErroresDelServidor: ninguna de las respuestas de arriba es un 5xx (comprobación de la última)', async () => {
    const cierre = await cierre19();

    sinErroresDelServidor([await asignar(cierre.id, esc.lunes19.id), await asignar(cierre.id, randomUUID())]);
  });
});
