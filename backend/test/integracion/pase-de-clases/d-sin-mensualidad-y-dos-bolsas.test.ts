// spec: 045-clases-extra (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { asistenciasDe, clasesUsadasDe, marcar, rechazoDe, resultadoDe } from '../../utilidades/escenario-asistencia';
import { agendarApi, cuerpoAgendar, sembrarAgendada } from '../../utilidades/escenario-agenda';
import {
  habilitacionDe,
  habilitacionesDe,
  rechazoDeRecuperables,
  sembrarHabilitacion,
} from '../../utilidades/escenario-recuperables';
import { darPermiso, exigirRutasDe043b, sinPago, usadas as usadasDelPermiso } from '../asistencia-sin-pago/utilidades';
import { exigirBloqueada } from '../cuenta-pago/utilidades-b';
import {
  type AlumnoExtra,
  alumnoDeMarzo,
  cookieDelAlumno,
  enLima,
  type Escenario045,
  mesDe,
  sembrarExtra,
  sesiones,
  verExtras,
} from '../clases-extra/utilidades';
import {
  AHORA_ABRIL,
  alumnoConMarzoCerrado,
  cerrarMarzo,
  LUN19_ABR,
  LUN5_ABR,
  MAR6_ABR,
  MIE7_ABR,
  pagarAbril,
  pasar,
  prepararEscenarioDe045b,
  VIE16_ABR,
  VIE30_ABR,
} from './utilidades';

// Criterio 28 (crítico, RN-15, DR-8 de 018): se puede pasar, agendar y marcar una clase pasada aunque no haya pagado abril, también con la cuenta del panel bloqueada (043a). No abre la cuenta ni reemplaza la mensualidad; su horario normal sigue rechazado. Con un permiso sin pago a esa misma hora, se marca la pasada y no se gasta el permiso (043b).
// Criterio 29 (crítico, RN-24): con abril pagado y 2 clases de marzo pasadas, una agendada descuenta de las 2 y nunca de las 12 de abril; F de abril no las cuenta. Las dos pueden caer el mismo día a horas distintas, y cada lectura descuenta de la suya.

describe('las clases pasadas sin abril y junto a abril (criterios 28 y 29)', () => {
  let ctx: AppCarnet;
  let esc: Escenario045;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe045b(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const secretariaEn = (fecha: string, hora: string) => sesiones(ctx, esc, enLima(fecha, hora)).secretaria;
  const marcarEn = (a: AlumnoExtra, fecha: string, hora: string) => marcar(ctx, 'QR', secretariaEn(fecha, hora), a);
  const pasadas = async (a: AlumnoExtra) => (await habilitacionesDe(A(), a.alumnoId))[0];

  /** La secretaria pasa 2 clases de marzo y devuelve el id del pase. */
  async function pasarDos(a: AlumnoExtra, instante = AHORA_ABRIL): Promise<string> {
    const secretaria = sesiones(ctx, esc, instante).secretaria;
    return habilitacionDe(await pasar(ctx, secretaria, a.alumnoId, { cantidad: 2 }), 201).id;
  }

  /** La secretaria agenda una de las pasadas en esa clase y fecha. */
  async function agendar(paseId: string, claseId: string, fecha: string, instante = AHORA_ABRIL): Promise<void> {
    const secretaria = sesiones(ctx, esc, instante).secretaria;
    const respuesta = await agendarApi(ctx, secretaria, paseId, cuerpoAgendar(claseId, fecha));
    expect(respuesta.status, `agendar ${fecha}: ${respuesta.texto.slice(0, 300)}`).toBe(201);
  }

  describe('sin haber pagado abril (criterio 28)', () => {
    it('la secretaria pasa, agenda y marca: descuenta de lo pasado; su horario de las 18:00 sigue rechazado', async () => {
      const a = await alumnoConMarzoCerrado(esc);
      const pase = await pasarDos(a);
      await agendar(pase, esc.lunes19.id, LUN5_ABR);

      const respuesta = await marcarEn(a, LUN5_ABR, '19:05');
      const suHorario = await marcarEn(a, MIE7_ABR, '18:05');

      const resultado = resultadoDe(respuesta, 201);
      expect(resultado.clases).toEqual({ usadas: 1, totales: 2, restantes: 1 });
      expect((await asistenciasDe(A(), a.alumnoId)).map((fila) => [fila.tipo, fila.matricula_id])).toEqual([
        ['RECUPERACION', a.matriculaId],
      ]);
      expect((await pasadas(a))?.usadas).toBe(1);
      rechazoDe(suHorario, 'MENSUALIDAD_NO_VIGENTE', 'ROJA');
      expect(await clasesUsadasDe(A(), a.matriculaId)).toBe(9);
    });

    it('con la cuenta del panel bloqueada también: pasa, agenda y marca, y la cuenta sigue bloqueada', async () => {
      const a = await alumnoDeMarzo(esc, { usadas: 9, pagado: true });
      await cerrarMarzo(a);
      const el16 = enLima(VIE16_ABR, '10:00');
      ctx.reloj.fijar(el16);
      await exigirBloqueada(ctx, cookieDelAlumno(a, el16));

      const pase = await pasarDos(a, el16);
      await agendar(pase, esc.lunes19.id, LUN19_ABR, el16);
      const respuesta = await marcarEn(a, LUN19_ABR, '19:05');

      expect(resultadoDe(respuesta, 201).clases).toEqual({ usadas: 1, totales: 2, restantes: 1 });
      const despues = enLima(LUN19_ABR, '20:00');
      ctx.reloj.fijar(despues);
      await exigirBloqueada(ctx, cookieDelAlumno(a, despues));
    });

    it('con un permiso sin pago a esa misma hora, se marca la pasada y no se gasta el permiso', async () => {
      exigirRutasDe043b(ctx.app);
      const a = await alumnoConMarzoCerrado(esc);
      await darPermiso(ctx, sesiones(ctx, esc, AHORA_ABRIL).secretaria, a.alumnoId, 8);
      const pase = await sembrarHabilitacion(esc, {
        alumnoId: a.alumnoId,
        matriculaOrigenId: a.matriculaId,
        fechaLimite: VIE30_ABR,
        autorizadoEn: enLima('2027-04-01', '09:00'),
      });
      await sembrarAgendada(esc, {
        habilitacionId: pase.id,
        alumnoId: a.alumnoId,
        claseId: esc.e.lunes.id,
        fecha: LUN5_ABR,
        agendadaEn: enLima('2027-04-01', '09:30'),
      });

      const respuesta = await marcarEn(a, LUN5_ABR, '18:05');

      expect(resultadoDe(respuesta, 201).clases).toEqual({ usadas: 1, totales: 2, restantes: 1 });
      expect((await asistenciasDe(A(), a.alumnoId)).map((fila) => fila.tipo)).toEqual(['RECUPERACION']);
      expect(await usadasDelPermiso(a)).toEqual([0]);
      expect(await sinPago(a)).toEqual([]);
    });
  });

  describe('dos bolsas que no se mezclan (criterio 29)', () => {
    it('el mismo día, la de las 18:00 descuenta de abril y la pasada de las 19:00, de las 2 de marzo', async () => {
      const a = await alumnoConMarzoCerrado(esc);
      const abril = await pagarAbril(esc, a);
      const pase = await pasarDos(a);
      await agendar(pase, esc.lunes19.id, LUN5_ABR);

      const suya = await marcarEn(a, LUN5_ABR, '18:05');
      const despuesDeLaPrimera = [await clasesUsadasDe(A(), abril), (await pasadas(a))?.usadas];
      const pasada = await marcarEn(a, LUN5_ABR, '19:05');

      expect(resultadoDe(suya, 201).clases).toEqual({ usadas: 1, totales: 12, restantes: 11 });
      expect(despuesDeLaPrimera).toEqual([1, 0]);
      expect(resultadoDe(pasada, 201).clases).toEqual({ usadas: 1, totales: 2, restantes: 1 });
      expect(await clasesUsadasDe(A(), abril)).toBe(1);
      expect((await pasadas(a))?.usadas).toBe(1);
      expect(await clasesUsadasDe(A(), a.matriculaId)).toBe(9);
    });

    it('una extra de abril y una pasada el mismo día: cada una descuenta de la suya', async () => {
      const a = await alumnoConMarzoCerrado(esc);
      const abril = await pagarAbril(esc, a);
      const pase = await pasarDos(a);
      await agendar(pase, esc.martes08.id, MAR6_ABR);
      await sembrarExtra(esc, { ...a, matriculaId: abril }, esc.martes19.id, MAR6_ABR);

      const pasada = await marcarEn(a, MAR6_ABR, '08:05');
      const extra = await marcarEn(a, MAR6_ABR, '19:05');

      expect(resultadoDe(pasada, 201).clases).toEqual({ usadas: 1, totales: 2, restantes: 1 });
      expect(resultadoDe(extra, 201).clases).toEqual({ usadas: 1, totales: 12, restantes: 11 });
      expect([await clasesUsadasDe(A(), abril), (await pasadas(a))?.usadas]).toEqual([1, 1]);
    });

    it('con las 12 de abril ya usadas, la pasada se marca igual y abril no cambia; su horario, SIN_CLASES_RESTANTES', async () => {
      const a = await alumnoConMarzoCerrado(esc);
      const abril = await pagarAbril(esc, a, { usadas: 12 });
      const pase = await pasarDos(a);
      await agendar(pase, esc.lunes19.id, LUN5_ABR);

      const suya = await marcarEn(a, LUN5_ABR, '18:05');
      const pasada = await marcarEn(a, LUN5_ABR, '19:05');

      rechazoDe(suya, 'SIN_CLASES_RESTANTES', 'ROJA');
      expect(resultadoDe(pasada, 201).clases).toEqual({ usadas: 1, totales: 2, restantes: 1 });
      expect(await clasesUsadasDe(A(), abril)).toBe(12);
    });

    it('usadas las 2 pasadas, no se agenda una tercera ni se toma de abril: SIN_DISPONIBLES', async () => {
      const a = await alumnoConMarzoCerrado(esc);
      const abril = await pagarAbril(esc, a);
      const pase = await pasarDos(a);
      await agendar(pase, esc.lunes19.id, LUN5_ABR);
      await agendar(pase, esc.lunes19.id, LUN19_ABR);
      resultadoDe(await marcarEn(a, LUN5_ABR, '19:05'), 201);
      resultadoDe(await marcarEn(a, LUN19_ABR, '19:05'), 201);

      const tercera = await agendarApi(
        ctx,
        secretariaEn(LUN19_ABR, '20:30'),
        pase,
        cuerpoAgendar(esc.lunes19.id, '2027-04-26'),
      );
      const sinAgendar = await marcarEn(a, '2027-04-26', '19:05');

      expect(rechazoDeRecuperables(tercera, 'RECUPERABLE_NO_DISPONIBLE')['motivo']).toBe('SIN_DISPONIBLES');
      rechazoDe(sinAgendar, 'FUERA_DE_HORARIO', 'AMARILLA');
      expect((await pasadas(a))?.usadas).toBe(2);
      expect(await clasesUsadasDe(A(), abril)).toBe(0);
    });

    it('F de abril no cuenta las pasadas: ni al pasarlas, ni al agendarlas, ni al usarlas', async () => {
      const a = await alumnoConMarzoCerrado(esc);
      await pagarAbril(esc, a, { claseIds: [esc.e.lunes.id] });
      const mes = async () => mesDe(await verExtras(ctx, secretariaEn('2027-04-01', '10:00'), a.alumnoId));
      const antes = await mes();
      // Los lunes de abril son 5, 12, 19 y 26: 4 sesiones por venir de las 12.
      expect(antes).toMatchObject({ restantes: 12, enSuHorario: 4, extras: 0, porAsignar: 8 });

      const pase = await pasarDos(a);
      const alPasar = await mes();
      await agendar(pase, esc.lunes19.id, LUN5_ABR);
      const alAgendar = await mes();
      resultadoDe(await marcarEn(a, LUN5_ABR, '19:05'), 201);
      const alUsar = mesDe(await verExtras(ctx, secretariaEn(LUN5_ABR, '19:30'), a.alumnoId));

      expect(alPasar).toEqual(antes);
      expect(alAgendar).toEqual(antes);
      expect(alUsar).toMatchObject({ restantes: 12, extras: 0 });
      expect(alUsar.porAsignar).toBe(12 - alUsar.enSuHorario);
    });
  });
});
