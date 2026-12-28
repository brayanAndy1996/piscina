// spec: 036-auditoria-avanzada (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppReportes } from '../../utilidades/reportes';
import { actualizarUsuario } from '../../utilidades/usuarios';
import {
  cerrarApp036,
  cookieDe,
  crearApp036,
  crearEscenario036,
  type Detalle,
  detalle,
  type Escenario036,
  exigirRutas036,
  listaDe,
  MARZO,
  pedirAuditoria,
  pedirDetalle,
  pedirOpciones,
  sembrar,
  sql,
} from './utilidades';

// Criterio 16 (crítico, deuda 034b-b): personas, planes, clases y cierres se muestran como se llaman hoy; lo desactivado, «(inactivo)»; un plan eliminado,
// con el nombre guardado y «(eliminado)»; una foto borrada, «Foto (borrada)»; lo que no existe, «Ya no existe»; un registro mal formado, «No se puede
// mostrar» en ese dato, y la lista y el detalle siguen respondiendo 200.

let ctx: AppReportes | undefined;
let e: Escenario036;
const app = (): AppReportes => ctx!;

beforeAll(async () => {
  ctx = await crearApp036();
});
afterAll(async () => {
  await cerrarApp036(ctx);
});
beforeEach(async () => {
  e = await crearEscenario036();
});

const registrar = (accion: string, datos: Partial<Parameters<typeof sembrar>[0]>): Promise<string> =>
  sembrar({ academiaId: e.A.id, accion, actorId: e.adminA.id, ...datos });
const abrir = (id: string): Promise<Detalle> => detalle(app(), cookieDe(e.adminA), id);
const filas = async (consulta = MARZO) =>
  listaDe(await pedirAuditoria(app(), cookieDe(e.adminA), consulta)).operaciones;

const dato = (d: Detalle, nombre: string | RegExp) =>
  d.datos.find((x) => (typeof nombre === 'string' ? x.dato === nombre : nombre.test(x.dato)));

describe('criterio 16: como se llaman hoy', () => {
  it('si a un alumno, una persona o un plan se les corrigió el nombre, el anterior no aparece', async () => {
    exigirRutas036(app().app);
    const clasePart = await registrar('CLASE_PARTICULAR_CREADA', {
      entidad: 'clase_particular',
      entidadId: e.x.clasePartId,
      despues: {
        alumnoId: e.x.alumnoId,
        entrenadorId: e.entrenadorA.id,
        fecha: '2027-03-12',
        horaInicio: '10:00',
        duracionMinutos: 60,
        precio: '50.00',
        estado: 'CREADA',
      },
    });
    const renovacion = await registrar('RENOVACION_REGISTRADA', {
      entidad: 'matricula',
      entidadId: e.x.matriculaId,
      despues: {
        mes: '2027-04',
        planId: e.planId,
        horario: [{ diaSemana: 1, horaInicio: '18:00' }],
        clasesTotales: 8,
        montoCalculado: '120.00',
        total: '120.00',
        metodo: 'YAPE',
        conPrioridad: false,
      },
    });
    const creado = await registrar('USUARIO_CREADO', {
      entidad: 'usuario',
      entidadId: e.secretariaA.id,
      despues: {
        id: e.secretariaA.id,
        dni: e.secretariaA.dni,
        nombres: 'Lucia',
        apellidos: 'Benites',
        rol: 'SECRETARIA',
        estado: 'ACTIVO',
      },
    });
    const planCambiado = await registrar('PLAN_ACTUALIZADO', {
      entidad: 'plan',
      entidadId: e.planId,
      antes: { precio: '120.00' },
      despues: { precio: '130.00' },
    });

    await sql(e.A.id, "UPDATE alumnos SET nombres = 'Carmela', apellidos = 'Huaranga' WHERE id = $1::uuid", [
      e.x.alumnoId,
    ]);
    await sql(e.A.id, "UPDATE usuarios SET nombres = 'Carmela', apellidos = 'Huaranga' WHERE id = $1::uuid", [
      e.x.usuario.id,
    ]);
    await sql(e.A.id, "UPDATE usuarios SET nombres = 'Mauro', apellidos = 'Cuadros' WHERE id = $1::uuid", [
      e.entrenadorA.id,
    ]);
    await sql(e.A.id, "UPDATE usuarios SET nombres = 'Lourdes', apellidos = 'Bermudez' WHERE id = $1::uuid", [
      e.secretariaA.id,
    ]);
    await sql(e.A.id, "UPDATE usuarios SET nombres = 'Rosaura', apellidos = 'Arias' WHERE id = $1::uuid", [
      e.adminA.id,
    ]);
    await sql(e.A.id, "UPDATE planes SET nombre = 'Plan renombrado' WHERE id = $1::uuid", [e.planId]);

    const d1 = await abrir(clasePart);
    expect(d1.alumno).toMatchObject({ nombres: 'Carmela', apellidos: 'Huaranga' });
    expect(dato(d1, 'Alumno')?.despues).toBe('Carmela Huaranga');
    expect(dato(d1, 'Entrenador')?.despues).toBe('Mauro Cuadros');
    expect(d1.quien.nombre).toBe('Rosaura Arias');
    expect(dato(await abrir(renovacion), 'Plan')?.despues).toBe('Plan renombrado');
    expect((await abrir(planCambiado)).sobre).toMatch(/Plan renombrado/);
    const d2 = await abrir(creado);
    expect(`${d2.sobre ?? ''} ${d2.datos.map((x) => x.despues).join(' ')}`).toContain('Lourdes Bermudez');

    const todo = JSON.stringify([await filas(), d1, await abrir(renovacion), d2]);
    for (const viejo of ['Camila', 'Huaman', 'Mario Castro', 'Lucia Benites', 'Rosa Alvarez', 'Plan dos veces']) {
      expect(todo).not.toContain(viejo);
    }
  });

  it('una persona desactivada y un alumno inactivo salen con su nombre y marcados como inactivos, también en las opciones y sin DNI', async () => {
    exigirRutas036(app().app);
    const id = await registrar('CLASE_PARTICULAR_CREADA', {
      actorId: e.secretariaA.id,
      entidad: 'clase_particular',
      entidadId: e.x.clasePartId,
      despues: {
        alumnoId: e.x.alumnoId,
        entrenadorId: e.entrenadorA.id,
        fecha: '2027-03-12',
        horaInicio: '10:00',
        duracionMinutos: 60,
        precio: '50.00',
        estado: 'CREADA',
      },
    });
    await actualizarUsuario(e.A.id, e.secretariaA.id, { estado: 'INACTIVO' });
    await actualizarUsuario(e.A.id, e.entrenadorA.id, { estado: 'INACTIVO' });
    await sql(e.A.id, "UPDATE alumnos SET estado = 'INACTIVO' WHERE id = $1::uuid", [e.x.alumnoId]);

    const d = await abrir(id);
    expect(d.quien.inactivo).toBe(true);
    expect(d.quien.nombre).toMatch(/^Lucia Benites( \(inactivo\))?$/);
    expect(d.alumno).toMatchObject({ inactivo: true, nombres: 'Camila' });
    expect(dato(d, 'Entrenador')?.despues).toBe('Mario Castro (inactivo)');
    expect(dato(d, 'Alumno')?.despues).toBe('Camila Huaman (inactivo)');

    const r = await pedirOpciones(app(), cookieDe(e.adminA));
    expect(r.status, r.texto).toBe(200);
    const personas = (r.body as { personas: { id: string; activo: boolean; nombres: string }[] }).personas;
    expect(personas.find((p) => p.id === e.secretariaA.id)).toMatchObject({ activo: false, nombres: 'Lucia' });
    expect(personas.find((p) => p.id === e.adminA.id)).toMatchObject({ activo: true });
    for (const persona of [e.secretariaA, e.adminA, e.entrenadorA]) expect(r.texto).not.toContain(persona.dni);
    // Un alumno no es personal.
    expect(personas.map((p) => p.id)).not.toContain(e.x.usuario.id);
    for (const persona of personas)
      expect(Object.keys(persona).sort()).toEqual(['activo', 'apellidos', 'id', 'nombres', 'rol']);
  });

  it('un plan eliminado sale con el nombre que guardó el registro y «(eliminado)»', async () => {
    exigirRutas036(app().app);
    const planId = randomUUID();
    const plan = {
      id: planId,
      nombre: 'Plan de verano',
      vecesPorSemana: 2,
      clasesPorMes: 8,
      duracionMinutos: 60,
      precio: '90.00',
      diasPermitidos: [1],
      franjasPermitidas: ['18:00'],
      nivelesAplicables: ['BASICO'],
      vigenciaInicio: null,
      vigenciaFin: null,
      activo: true,
    };
    const creado = await registrar('PLAN_CREADO', { entidad: 'plan', entidadId: planId, despues: plan });
    const eliminado = await registrar('PLAN_ELIMINADO', { entidad: 'plan', entidadId: planId, antes: plan });
    for (const id of [creado, eliminado]) expect((await abrir(id)).sobre).toContain('Plan de verano (eliminado)');
  });

  it('una foto borrada dice «Foto (borrada)»', async () => {
    exigirRutas036(app().app);
    const aprobada = await registrar('MULTIMEDIA_APROBADA', {
      entidad: 'multimedia',
      entidadId: e.x.multimediaId,
      antes: { estado: 'PENDIENTE' },
      despues: { estado: 'VISIBLE', alumnoId: e.x.alumnoId, entrenadorId: e.entrenadorA.id },
    });
    const borrada = await registrar('MULTIMEDIA_ELIMINADA', {
      entidad: 'multimedia',
      entidadId: e.x.multimediaId,
      antes: { estado: 'VISIBLE', alumnoId: e.x.alumnoId, mes: '2027-02' },
      despues: { estado: 'ELIMINADA' },
    });
    expect((await abrir(aprobada)).sobre).not.toBe('Foto (borrada)');
    for (const estado of ['PENDIENTE', 'VISIBLE']) {
      await sql(
        e.A.id,
        `UPDATE multimedia SET estado = '${estado}', resuelta_por = CASE WHEN '${estado}' = 'VISIBLE' THEN $2::uuid END,
                                   resuelta_en = CASE WHEN '${estado}' = 'VISIBLE' THEN now() END WHERE id = $1::uuid`,
        [e.x.multimediaId, e.adminA.id],
      );
    }
    await sql(
      e.A.id,
      "UPDATE multimedia SET estado = 'ELIMINADA', eliminada_en = now(), eliminada_por = $2::uuid WHERE id = $1::uuid",
      [e.x.multimediaId, e.adminA.id],
    );
    for (const id of [aprobada, borrada]) expect((await abrir(id)).sobre).toBe('Foto (borrada)');
  });

  it('lo referido que no existe dice «Ya no existe»', async () => {
    exigirRutas036(app().app);
    const ingreso = await registrar('CAJA_INGRESO_REGISTRADO', {
      entidad: 'movimiento_caja',
      entidadId: randomUUID(),
      despues: {
        cajaId: randomUUID(),
        numero: 1,
        concepto: 'MENSUALIDAD',
        metodo: 'EFECTIVO',
        monto: '10.00',
        alumnoId: randomUUID(),
        pagoId: randomUUID(),
      },
    });
    const evaluacion = await registrar('EVALUACION_CONFIRMADA', {
      entidad: 'propuesta_evaluacion',
      entidadId: randomUUID(),
      antes: { estado: 'PENDIENTE' },
      despues: { estado: 'CONFIRMADA', alumnoId: e.x.alumnoId, entrenadorId: randomUUID() },
    });
    const recuperacion = await registrar('RECUPERACION_AGENDADA', {
      entidad: 'clase_recuperable',
      entidadId: e.x.recuperableId,
      despues: { recuperacionAgendadaId: randomUUID(), claseId: randomUUID(), fecha: '2027-03-10' },
    });
    const clase = await registrar('CLASE_ACTUALIZADA', {
      actorId: randomUUID(),
      entidad: 'clase',
      entidadId: randomUUID(),
      antes: { activo: true },
      despues: { activo: false },
    });

    const d1 = await abrir(ingreso);
    expect(dato(d1, 'Alumno')?.despues).toBe('Ya no existe');
    expect(dato(d1, 'Caja')?.despues).toBe('Ya no existe');
    expect(d1.alumno).toBeNull();
    expect(dato(await abrir(evaluacion), 'Entrenador')?.despues).toBe('Ya no existe');
    expect(dato(await abrir(recuperacion), 'Clase')?.despues).toBe('Ya no existe');
    const d4 = await abrir(clase);
    expect(d4.sobre).toBe('Ya no existe');
    expect(d4.quien.nombre).toBe('Ya no existe');
    expect(await filas()).toHaveLength(4);
  });

  it('datos mal formados: «No se puede mostrar» en ese dato, y todo sigue en 200', async () => {
    exigirRutas036(app().app);
    const abierta = (despues: unknown, mas: Partial<Parameters<typeof sembrar>[0]> = {}) =>
      registrar('CAJA_ABIERTA', { entidad: 'caja', entidadId: e.cajaId, despues, ...mas });
    const noObjeto = [await abierta([1, 2, 3]), await abierta('CanarioTexto'), await abierta(42), await abierta(true)];
    const montos = [];
    for (const monto of ['CanarioMonto', true, { a: 1 }, 'NaN', ['1.00']]) {
      montos.push(await abierta({ fecha: '2027-03-08', montoInicial: monto }));
    }
    const fechaMala = await abierta({ fecha: 'CanarioFecha', montoInicial: '5.00' });
    const estadoInventado = await registrar('CIERRE_ANULADO', {
      entidad: 'cierre',
      entidadId: e.cierreId,
      antes: { estado: 'CANARIO_ESTADO' },
      despues: { estado: 'ANULADO' },
    });
    // Sin id o con un id que no es un uuid: no pueden romper la lectura ni los filtros.
    const sinId = [
      await abierta({ fecha: '2027-03-08', montoInicial: '5.00' }, { entidadId: null }),
      await abierta({ fecha: '2027-03-08', montoInicial: '5.00' }, { entidadId: 'CanarioNoEsUuid' }),
      await registrar('CAJA_INGRESO_REGISTRADO', {
        entidad: 'movimiento_caja',
        entidadId: 'x',
        despues: { alumnoId: 'CanarioAlumno', cajaId: 7, numero: 'uno' },
      }),
      await registrar('CLASES_EXTRA_ASIGNADAS', {
        entidad: 'matricula',
        entidadId: 'no',
        despues: { clases: 'CanarioClases' },
      }),
      await registrar('MATRICULA_HORARIO_CAMBIADO', {
        entidad: 'matricula',
        entidadId: e.x.matriculaId,
        antes: { horario: [null, 5] },
        despues: { horario: { a: 1 } },
      }),
      await registrar('PAGO_APROBADO', {
        entidad: 'pago',
        entidadId: 'no-es-uuid',
        antes: null,
        despues: { periodo: 'CanarioPeriodo', numeroTicket: {} },
      }),
      await registrar('CONFIGURACION_ACTUALIZADA', {
        entidad: 'configuracion',
        entidadId: null,
        antes: 'CanarioAntes',
        despues: [null],
      }),
      await registrar('ALUMNO_DATOS_EDITADOS', {
        entidad: 'alumno',
        entidadId: null,
        despues: { campos: 'CanarioCampos' },
      }),
      await registrar('CUPOS_POR_HORA_ACTUALIZADOS', {
        entidad: 'cupos_por_hora',
        entidadId: null,
        despues: { cupos: [null] },
      }),
    ];
    const todos = [...noObjeto, ...montos, fechaMala, estadoInventado, ...sinId];

    const todas = await filas();
    expect(todas.map((f) => f.id).sort()).toEqual([...todos].sort());
    for (const id of todos) {
      const r = await pedirDetalle(app(), cookieDe(e.adminA), id);
      expect(r.status, `${id}: ${r.texto}`).toBe(200);
      expect(r.texto).not.toMatch(/Canario|CANARIO/);
    }
    for (const id of noObjeto) {
      const d = await abrir(id);
      expect(dato(d, 'Fecha')?.despues).toBe('No se puede mostrar');
      expect(dato(d, 'Monto inicial')?.despues).toBe('No se puede mostrar');
    }
    for (const id of montos) {
      const d = await abrir(id);
      expect(dato(d, 'Monto inicial')?.despues).toBe('No se puede mostrar');
      expect(dato(d, 'Fecha')?.despues).toBe('08/03/2027');
    }
    expect(dato(await abrir(fechaMala), 'Fecha')?.despues).toBe('No se puede mostrar');
    expect(dato(await abrir(estadoInventado), 'Estado')?.antes).toBe('No se puede mostrar');
    // Los filtros tampoco se rompen con esas filas.
    for (const consulta of [`alumnoId=${e.x.alumnoId}`, `quien=${e.adminA.id}`, 'quien=SISTEMA']) {
      expect((await pedirAuditoria(app(), cookieDe(e.adminA), `${MARZO}&${consulta}`)).status, consulta).toBe(200);
    }
  });
});
