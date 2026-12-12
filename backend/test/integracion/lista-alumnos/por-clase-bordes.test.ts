// spec: 025-lista-alumnos (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  enLima,
  type EscenarioDeAsistencia,
  prepararEscenarioDeAsistencia,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { DICIEMBRE, ENERO_2027, NOVIEMBRE, sembrarAlumno } from '../../utilidades/escenario-cierre';
import { AHORA_007, cookiesDePagos } from '../../utilidades/escenario-pagos';
import { rutaAprobacion, rutaRechazo, sembrarEnVerificacion } from '../../utilidades/escenario-pagos-007b';
import { sembrarSolicitud } from '../../utilidades/inscripciones';
import {
  clasesDeLaListaDe,
  exigirRutaDeLasClasesDeLaLista,
  pedirClasesDeLaLista,
} from '../../utilidades/lista-alumnos-025b';
import { idsDeLaLista, listaDe, pedirLista } from '../../utilidades/lista-alumnos';

// Criterio 26 (crítico, RN-28, RNF-12): con `RELOJ` fijo y `TZ=Asia/Tokyo`, una reserva con `reserva_vence_en = T` sale con «Pago pendiente» con «ahora» = T − 1 ms y no sale con «ahora» = T; un Yape en verificación (sin vencimiento) sale
// hasta que se aprueba (pasa a `pagoPendiente: false` en la siguiente petición) o se rechaza (deja de salir, como en la ocupación); con «ahora» el 31/12/2026 a las 23:59:59.999 de Lima, `SIGUIENTE` es `2027-01`, y el 01/01/2027 a las 00:00,
// `EN_CURSO` es `2027-01` (quien solo tenía diciembre ya no sale).
// Lecturas estrictas elegidas: el proceso corre con `TZ=Asia/Tokyo` (el 31/12 a las 23:59:59.999 de Lima ya es el 1/1 en Tokio y en UTC); cada instante firma de nuevo las sesiones del personal (`cookiesDePagos`) porque la sesión del personal dura 12 horas; la clase
// es el lunes BASICO de 18:00 a 19:00 de A; la reserva vence el 12/11/2026 a las 10:00:00.000 de Lima; la aprobación y el rechazo se hacen por la API (la caja de hoy está abierta con el reloj en `AHORA_007`); «sale» es que el id de la persona está entre las filas de la
// vista de la clase; el conteo de `GET /api/alumnos/clases` en el mismo instante coincide con la vista de la clase.

const ZONA_ORIGINAL = process.env['TZ'];
const ZONA = 'Asia/Tokyo';

describe(`criterio 26: bordes de la reserva y del mes de la vista por clase con el proceso en TZ=${ZONA}`, () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;

  beforeAll(async () => {
    process.env['TZ'] = ZONA;
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    process.env['TZ'] = ZONA;
    esc = await prepararEscenarioDeAsistencia(ctx);
    ctx.reloj.fijar(AHORA_007);
  }, 120_000);
  afterAll(async () => {
    await ctx?.cerrarTodo();
    if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
    else process.env['TZ'] = ZONA_ORIGINAL;
  });

  const clase = () => esc.e.lunes;
  /** Fija el reloj en `instante` y pide la vista de la clase con las sesiones del personal firmadas para ese instante. */
  async function vista(instante: Date, cuerpo: Record<string, unknown> = {}) {
    ctx.reloj.fijar(instante);
    const cookies = cookiesDePagos(esc.e, instante);
    return pedirLista(ctx.app, cookies.secretaria, { claseId: clase().id, ...cuerpo });
  }
  async function conteo(instante: Date) {
    exigirRutaDeLasClasesDeLaLista(ctx.app);
    ctx.reloj.fijar(instante);
    const cookies = cookiesDePagos(esc.e, instante);
    const clases = clasesDeLaListaDe(await pedirClasesDeLaLista(ctx.app, cookies.secretaria));
    return { mes: clases.mes, clase: clases.clases.find((una) => una.id === clase().id) };
  }

  describe('el vencimiento de la reserva de 24 horas', () => {
    const T = enLima('2026-11-12', '10:00:00.000');

    it('«ahora» = T − 1 ms: la reserva sale con pagoPendiente true; «ahora» = T y T + 1 ms: ya no sale (y total 0), con la vista y con el conteo de las clases', async () => {
      const cliente = await sembrarSolicitud(esc.e.A.id, {
        planId: esc.e.plan.id,
        claseIds: [clase().id],
        ahora: AHORA_007,
        mes: NOVIEMBRE,
        reservaVenceEn: T,
        nombres: 'Rita',
        apellidos: 'ReservaBordeZq',
      });
      const antes = new Date(T.getTime() - 1);

      const unMsAntes = await vista(antes);
      const conteoAntes = await conteo(antes);
      const justo = await vista(T);
      const conteoJusto = await conteo(T);
      const despues = await vista(new Date(T.getTime() + 1));

      expect(idsDeLaLista(unMsAntes), 'T − 1 ms: sale').toEqual([cliente.alumnoId]);
      expect(listaDe(unMsAntes).alumnos[0]).toMatchObject({
        estado: 'CLIENTE',
        mensualidad: null,
        pagoPendiente: true,
      });
      expect(listaDe(unMsAntes).total).toBe(1);
      expect(conteoAntes.clase).toMatchObject({ total: 1, pagoPendiente: 1 });
      expect([listaDe(justo).alumnos, listaDe(justo).total], 'T: ya no sale').toEqual([[], 0]);
      expect(conteoJusto.clase).toMatchObject({ total: 0, pagoPendiente: 0 });
      expect([listaDe(despues).alumnos, listaDe(despues).total], 'T + 1 ms: no sale').toEqual([[], 0]);
      expect(listaDe(justo).clase, 'la clase sí existe').toMatchObject({ id: clase().id });
    });

    it('el borde no depende del mes: la misma reserva en la vista del mes siguiente no sale nunca (es de noviembre)', async () => {
      await sembrarSolicitud(esc.e.A.id, {
        planId: esc.e.plan.id,
        claseIds: [clase().id],
        ahora: AHORA_007,
        mes: NOVIEMBRE,
        reservaVenceEn: T,
      });

      const siguiente = await vista(new Date(T.getTime() - 1), { mes: 'SIGUIENTE' });

      expect([listaDe(siguiente).mes, listaDe(siguiente).alumnos]).toEqual(['2026-12', []]);
    });
  });

  describe('el Yape en verificación, que no vence', () => {
    const verificacion = (apellidos: string) =>
      sembrarEnVerificacion(esc.e, {
        claseIds: [clase().id],
        ahora: AHORA_007,
        mes: NOVIEMBRE,
        nombres: 'Yolanda',
        apellidos,
      });

    it('sale con pagoPendiente true a cualquier hora, también 18 días después y a la última hora del mes', async () => {
      const cliente = await verificacion('YapeSinVencerZq');

      for (const instante of [AHORA_007, enLima('2026-11-29', '10:00'), enLima('2026-11-30', '23:59:59.999')]) {
        const respuesta = await vista(instante);

        expect(idsDeLaLista(respuesta), instante.toISOString()).toEqual([cliente.alumnoId]);
        expect(listaDe(respuesta).alumnos[0]).toMatchObject({ estado: 'CLIENTE', pagoPendiente: true });
      }
    });

    it('al aprobarlo, la persona pasa a alumno con pagoPendiente false en la siguiente petición y el conteo baja a cero pendientes', async () => {
      const cliente = await verificacion('YapeAprobadoZq');
      const antes = await vista(AHORA_007);
      expect(listaDe(antes).alumnos[0]).toMatchObject({ estado: 'CLIENTE', pagoPendiente: true });
      const cookies = cookiesDePagos(esc.e, AHORA_007);

      const aprobacion = await ctx.http.post(rutaAprobacion(cliente.pagoId), {}, { cookie: cookies.secretaria });
      expect(aprobacion.status, aprobacion.texto.slice(0, 300)).toBe(200);

      const despues = await vista(AHORA_007);
      expect(idsDeLaLista(despues)).toEqual([cliente.alumnoId]);
      expect(listaDe(despues).alumnos[0]).toMatchObject({ estado: 'ALUMNO_ACTIVO', pagoPendiente: false });
      expect((await conteo(AHORA_007)).clase).toMatchObject({ total: 1, pagoPendiente: 0 });
    });

    it('al rechazarlo, la persona deja de salir (como en la ocupación) y el total baja a cero', async () => {
      const cliente = await verificacion('YapeRechazadoZq');
      expect(idsDeLaLista(await vista(AHORA_007)), 'control: antes sale').toEqual([cliente.alumnoId]);
      const cookies = cookiesDePagos(esc.e, AHORA_007);

      const rechazo = await ctx.http.post(
        rutaRechazo(cliente.pagoId),
        { motivo: 'La imagen no se lee, sube otra foto' },
        { cookie: cookies.secretaria },
      );
      expect(rechazo.status, rechazo.texto.slice(0, 300)).toBe(200);

      const despues = await vista(AHORA_007);
      expect([listaDe(despues).alumnos, listaDe(despues).total]).toEqual([[], 0]);
      expect((await conteo(AHORA_007)).clase).toMatchObject({ total: 0, pagoPendiente: 0 });
    });
  });

  describe('el cambio de mes y de año en America/Lima', () => {
    const ultimoInstanteDeDiciembre = enLima('2026-12-31', '23:59:59.999');
    const primerInstanteDeEnero = enLima('2027-01-01', '00:00:00.000');

    it('el 31/12/2026 a las 23:59:59.999 de Lima, EN_CURSO es 2026-12 y SIGUIENTE es 2027-01; el 01/01/2027 a las 00:00, EN_CURSO es 2027-01 y quien solo tenía diciembre ya no sale', async () => {
      const soloDiciembre = await sembrarAlumno(esc, {
        estado: 'ALUMNO_ACTIVO',
        matriculas: [{ mes: DICIEMBRE, estado: 'VIGENTE' }],
        claseIds: [clase().id],
        nombres: 'Dora',
        apellidos: 'SoloDiciembreZq',
      });
      const soloEnero = await sembrarAlumno(esc, {
        estado: 'ALUMNO_ACTIVO',
        matriculas: [{ mes: ENERO_2027, estado: 'VIGENTE' }],
        claseIds: [clase().id],
        nombres: 'Enrique',
        apellidos: 'SoloEneroZq',
      });

      const enCursoEl31 = await vista(ultimoInstanteDeDiciembre);
      const siguienteEl31 = await vista(ultimoInstanteDeDiciembre, { mes: 'SIGUIENTE' });
      const enCursoEl1 = await vista(primerInstanteDeEnero);
      const siguienteEl1 = await vista(primerInstanteDeEnero, { mes: 'SIGUIENTE' });

      expect([listaDe(enCursoEl31).mes, idsDeLaLista(enCursoEl31)], '31/12 EN_CURSO').toEqual([
        '2026-12',
        [soloDiciembre.alumnoId],
      ]);
      expect([listaDe(siguienteEl31).mes, idsDeLaLista(siguienteEl31)], '31/12 SIGUIENTE').toEqual([
        '2027-01',
        [soloEnero.alumnoId],
      ]);
      expect([listaDe(enCursoEl1).mes, idsDeLaLista(enCursoEl1)], '01/01 EN_CURSO').toEqual([
        '2027-01',
        [soloEnero.alumnoId],
      ]);
      expect([listaDe(siguienteEl1).mes, idsDeLaLista(siguienteEl1)], '01/01 SIGUIENTE').toEqual(['2027-02', []]);
      expect(enCursoEl1.texto, 'quien solo tenía diciembre ya no sale').not.toContain(soloDiciembre.alumnoId);
    });

    it('el conteo de las clases usa el mismo mes: 2026-12 el 31/12 a las 23:59:59.999 y 2027-01 el 01/01 a las 00:00', async () => {
      await sembrarAlumno(esc, {
        estado: 'ALUMNO_ACTIVO',
        matriculas: [{ mes: DICIEMBRE, estado: 'VIGENTE' }],
        claseIds: [clase().id],
      });
      await sembrarAlumno(esc, {
        estado: 'ALUMNO_ACTIVO',
        matriculas: [{ mes: ENERO_2027, estado: 'VIGENTE' }],
        claseIds: [clase().id],
      });
      await sembrarAlumno(esc, {
        estado: 'ALUMNO_ACTIVO',
        matriculas: [{ mes: ENERO_2027, estado: 'VIGENTE' }],
        claseIds: [clase().id],
      });

      const el31 = await conteo(ultimoInstanteDeDiciembre);
      const el1 = await conteo(primerInstanteDeEnero);

      expect(el31.mes).toBe('2026-12');
      expect(el31.clase).toMatchObject({ total: 1 });
      expect(el1.mes).toBe('2027-01');
      expect(el1.clase).toMatchObject({ total: 2 });
    });
  });
});
