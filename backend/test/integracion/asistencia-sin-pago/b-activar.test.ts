// spec: 043-pagos-pendientes (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sembrarCobro } from '../../utilidades/cobros';
import type { EscenarioDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, cambiarAlumno, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { estadoYCodigo, ir, prepararB } from '../cuenta-pago/utilidades-b';
import {
  activar,
  activarCrudo,
  alumno,
  type AlumnoSinPagar,
  asistir,
  auditorias,
  auditoriasNuevas,
  darPermiso,
  exigirOk,
  exigirRutasDe043b,
  idInexistente,
  LUN_1,
  MIE_3,
  permisos,
  ponerEnVerificacion,
} from './utilidades';

// Criterio 23 (crítico, D-43 punto 19, P-2): `PUT /api/alumnos/{id}/permiso-sin-pago` con `{ tope }` crea o cambia el permiso del mes en curso de Lima.

const ACTIVADO = 'PERMISO_SIN_PAGO_ACTIVADO';

describe('043b: activar el permiso (criterio 23)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;
  let ana: AlumnoSinPagar;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    exigirRutasDe043b(ctx.app);
    esc = await prepararB(ctx);
    ana = await alumno(esc);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const secretaria = (dia = LUN_1, hora = '10:00') => ir(ctx, esc, dia, hora).secretaria;

  it.each(['secretaria', 'admin'] as const)(
    'el rol %s crea el permiso de febrero: 200 con él, una fila con quién y sin clases usadas',
    async (rol) => {
      const cookies = ir(ctx, esc, LUN_1, '10:00');

      const cuerpo = exigirOk(await activar(ctx, cookies[rol], ana.alumnoId, 4), 'activar');

      expect(cuerpo).toMatchObject({ tope: 4, usadas: 0 });
      const actor = rol === 'admin' ? esc.e.adminA.id : esc.e.secretariaA.id;
      expect(await permisos(ana)).toMatchObject([
        { anio: 2027, mes: 2, tope: 4, usadas: 0, concedido_por: actor, retirado_en: null, retirado_por: null },
      ]);
    },
  );

  it('repetir el mismo tope responde 200 y no escribe ni audita', async () => {
    await darPermiso(ctx, secretaria(), ana.alumnoId, 4);
    const [filas, registro] = [await permisos(ana), await auditorias(ana.academiaId)];

    await darPermiso(ctx, secretaria(MIE_3, '11:00'), ana.alumnoId, 4);

    expect(await permisos(ana)).toEqual(filas);
    expect(await auditoriasNuevas(ana.academiaId, registro)).toEqual([]);
  });

  it('subirlo y bajarlo conserva lo usado; bajarlo hasta lo usado vale y menos es 409 TOPE_MENOR_A_LO_USADO sin escribir', async () => {
    await darPermiso(ctx, secretaria(), ana.alumnoId, 4);
    await asistir(ctx, esc, ana, LUN_1);
    await asistir(ctx, esc, ana, MIE_3);

    await darPermiso(ctx, secretaria(MIE_3, '19:00'), ana.alumnoId, 10);
    expect(await permisos(ana)).toMatchObject([{ tope: 10, usadas: 2 }]);
    await darPermiso(ctx, secretaria(MIE_3, '19:00'), ana.alumnoId, 2);
    expect(await permisos(ana)).toMatchObject([{ tope: 2, usadas: 2 }]);

    const [filas, registro] = [await permisos(ana), await auditorias(ana.academiaId)];
    const respuesta = await activar(ctx, secretaria(MIE_3, '19:00'), ana.alumnoId, 1);

    expect(estadoYCodigo(respuesta), respuesta.texto).toEqual([409, 'TOPE_MENOR_A_LO_USADO']);
    expect(await permisos(ana)).toEqual(filas);
    expect(await auditoriasNuevas(ana.academiaId, registro)).toEqual([]);
  });

  it.each([1, 31])('admite un tope de %i', async (tope) => {
    await darPermiso(ctx, secretaria(), ana.alumnoId, tope);
    expect(await permisos(ana)).toMatchObject([{ tope }]);
  });

  it.each([
    ['0', { tope: 0 }],
    ['32', { tope: 32 }],
    ['1.5', { tope: 1.5 }],
    ['un texto', { tope: '3' }],
    ['negativo', { tope: -1 }],
    ['nulo', { tope: null }],
    ['ausente', {}],
    ['con lo usado', { tope: 4, usadas: 0 }],
    ['con una academia', { tope: 4, academiaId: idInexistente() }],
    ['con un mes', { tope: 4, mes: '2027-03' }],
  ])('un cuerpo no válido (%s) es 400 y no escribe', async (_nombre, cuerpo) => {
    const respuesta = await activarCrudo(ctx, secretaria(), ana.alumnoId, cuerpo);

    expect(respuesta.status, respuesta.texto).toBe(400);
    expect(await permisos(ana)).toEqual([]);
  });

  it.each(['VIGENTE', 'FINALIZADA'] as const)(
    'con el mes en curso pagado (%s) es 409 MENSUALIDAD_VIGENTE',
    async (estado) => {
      const pagada = await alumno(esc, { pagados: ['2027-01'] });
      await sembrarCobro({
        academiaId: pagada.academiaId,
        planId: esc.e.plan.id,
        claseIds: [esc.e.lunes.id],
        desde: { anio: 2027, mes: 2 },
        meses: 1,
        conSolicitud: false,
        estado,
        alumnoId: pagada.alumnoId,
        dni: pagada.dni,
      });

      const respuesta = await activar(ctx, secretaria(), pagada.alumnoId, 4);

      expect(estadoYCodigo(respuesta), respuesta.texto).toEqual([409, 'MENSUALIDAD_VIGENTE']);
      expect(await permisos(pagada)).toEqual([]);
    },
  );

  it('un alumno INACTIVO es 409 ALUMNO_INACTIVO', async () => {
    await cambiarAlumno(ana.academiaId, ana.alumnoId, { estado: 'INACTIVO' });

    const respuesta = await activar(ctx, secretaria(), ana.alumnoId, 4);

    expect(estadoYCodigo(respuesta), respuesta.texto).toEqual([409, 'ALUMNO_INACTIVO']);
    expect(await permisos(ana)).toEqual([]);
  });

  it.each(['sin ninguna matrícula', 'solo con una matrícula cancelada'])(
    'sin un horario anterior (%s) es 409 SIN_HORARIO_PREVIO',
    async (caso) => {
      const nuevo = await alumno(esc, { pagados: [] });
      if (caso !== 'sin ninguna matrícula') {
        await sembrarCobro({
          academiaId: nuevo.academiaId,
          planId: esc.e.plan.id,
          claseIds: [esc.e.lunes.id],
          desde: { anio: 2027, mes: 1 },
          meses: 1,
          conSolicitud: false,
          estado: 'CANCELADA',
          alumnoId: nuevo.alumnoId,
          dni: nuevo.dni,
        });
      }

      const respuesta = await activar(ctx, secretaria(), nuevo.alumnoId, 4);

      expect(estadoYCodigo(respuesta), respuesta.texto).toEqual([409, 'SIN_HORARIO_PREVIO']);
      expect(await permisos(nuevo)).toEqual([]);
    },
  );

  it('un CLIENTE, un alumno que no existe y un id que no es un UUID son el mismo 404', async () => {
    const cliente = await alumno(esc, { pagados: [], estado: 'CLIENTE' });
    const cookie = secretaria();

    for (const id of [cliente.alumnoId, idInexistente(), 'no-es-un-id']) {
      const respuesta = await activar(ctx, cookie, id, 4);
      expect(estadoYCodigo(respuesta), `${id}: ${respuesta.texto}`).toEqual([404, 'NO_ENCONTRADO']);
    }
    expect(await permisos(cliente)).toEqual([]);
  });

  it('con el mes en curso en verificación sí se puede', async () => {
    await ponerEnVerificacion(esc, ana);

    await darPermiso(ctx, secretaria(), ana.alumnoId, 4);

    expect(await permisos(ana)).toMatchObject([{ anio: 2027, mes: 2, tope: 4 }]);
  });

  it('audita PERMISO_SIN_PAGO_ACTIVADO con quién, el mes y el tope anterior y el nuevo', async () => {
    await darPermiso(ctx, secretaria(), ana.alumnoId, 4);
    const primeras = await auditorias(ana.academiaId, ACTIVADO);
    expect(primeras).toHaveLength(1);
    expect(primeras[0]).toMatchObject({ actor_id: esc.e.secretariaA.id });
    expect(JSON.stringify(primeras[0])).toContain('2027-02');

    await darPermiso(ctx, secretaria(LUN_1, '10:01'), ana.alumnoId, 6);
    const todas = await auditorias(ana.academiaId, ACTIVADO);

    expect(todas).toHaveLength(2);
    const datos = JSON.stringify([todas[1]?.datos_antes, todas[1]?.datos_despues]);
    expect(datos).toContain('2027-02');
    expect(datos, 'el tope anterior').toMatch(/"[A-Za-z]*[Tt]ope[A-Za-z]*":4\b/);
    expect(datos, 'el tope nuevo').toMatch(/"[A-Za-z]*[Tt]ope[A-Za-z]*":6\b/);
    expect(JSON.stringify(todas), 'sin DNI').not.toContain(ana.dni);
  });

  it('el mes del permiso es el de Lima: el 31/01 a las 23:59:59.999 es enero y el 01/02 a las 00:00 es febrero', async () => {
    const deDiciembre = await alumno(esc, { pagados: ['2026-12'] });

    await darPermiso(ctx, secretaria('2027-01-31', '23:59:59.999'), deDiciembre.alumnoId, 2);
    expect(await permisos(deDiciembre)).toMatchObject([{ anio: 2027, mes: 1, tope: 2 }]);
    await darPermiso(ctx, secretaria(LUN_1, '00:00:00.000'), deDiciembre.alumnoId, 3);

    expect(await permisos(deDiciembre)).toMatchObject([
      { mes: 1, tope: 2 },
      { mes: 2, tope: 3, usadas: 0 },
    ]);
  });
});
