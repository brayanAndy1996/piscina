import { randomUUID } from 'node:crypto';
import { TIPOS_DE_AUDITORIA } from '@aquagestion/contratos';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { idDeAuditoriaOrdenado } from '../../../src/modulos/auditoria/id-ordenado';
import { conClienteComo } from '../../utilidades/base-datos';
import { type AppReportes } from '../../utilidades/reportes';
import { actualizarUsuario } from '../../utilidades/usuarios';
import { OPERACIONES } from '../auditoria-consulta/catalogo-de-la-spec';
import {
  cerrarApp036,
  cookieDe,
  crearApp036,
  crearEscenario036,
  enLima,
  type Escenario036,
  type Fila,
  listaDe,
  MARZO,
  pedirAuditoria,
  pedirDetalle,
  pedirOpciones,
  sembrar,
  sql,
  todasLasFilas,
} from '../auditoria-consulta/utilidades';

// Spec 036, criterios 8, 9, 17 y 18 (pruebas no protegidas): orden y páginas, filtros por tipo y por quién, consultar sin dejar rastro y las opciones.

let ctx: AppReportes | undefined;
let e: Escenario036;
let admin = '';
const app = (): AppReportes => ctx!;

beforeAll(async () => {
  ctx = await crearApp036();
});
afterAll(async () => {
  await cerrarApp036(ctx);
});
beforeEach(async () => {
  e = await crearEscenario036();
  admin = cookieDe(e.adminA);
});

const registrar = (datos: Partial<Parameters<typeof sembrar>[0]> & { accion: string }): Promise<string> =>
  sembrar({ academiaId: e.A.id, actorId: e.adminA.id, ...datos });

const ids = async (consulta: string): Promise<string[]> =>
  (await todasLasFilas(app(), admin, consulta)).map((fila) => fila.id);

const filas = async (consulta: string): Promise<Fila[]> =>
  listaDe(await pedirAuditoria(app(), admin, consulta)).operaciones;

describe('criterio 8: orden y páginas', () => {
  /** 120 registros: 60 en el mismo instante y 60 cada uno en el suyo. Devuelve sus ids del más nuevo al más antiguo. */
  async function sembrar120(): Promise<string[]> {
    const enOrden: string[] = [];
    const uno = async (fechaHora: Date): Promise<void> => {
      enOrden.unshift(
        await registrar({ id: idDeAuditoriaOrdenado(fechaHora), accion: 'CAJA_ABIERTA', fechaHora, entidad: 'caja' }),
      );
    };
    for (let i = 0; i < 30; i += 1) await uno(enLima('2027-03-02', `09:00:00.${String(i).padStart(3, '0')}`));
    for (let i = 0; i < 60; i += 1) await uno(enLima('2027-03-03', '10:00:00.000'));
    for (let i = 0; i < 30; i += 1) await uno(enLima('2027-03-04', `11:00:${String(i).padStart(2, '0')}.000`));
    return enOrden;
  }

  it('de 50 en 50, sin repetir ni saltar, aunque entre uno y otro se registre y haya muchos en el mismo instante', async () => {
    const enOrden = await sembrar120();
    const vistos: string[] = [];
    const tamanos: number[] = [];
    let consulta = MARZO;
    for (let pagina = 0; pagina < 3; pagina += 1) {
      const lista = listaDe(await pedirAuditoria(app(), admin, consulta));
      vistos.push(...lista.operaciones.map((fila) => fila.id));
      tamanos.push(lista.operaciones.length);
      expect(lista.hayMas).toBe(pagina < 2);
      consulta = `${MARZO}&despuesDe=${lista.operaciones.at(-1)!.id}`;
      // Una operación nueva entre un pedido y el siguiente no mueve las páginas.
      await registrar({ accion: 'CAJA_ABIERTA', fechaHora: enLima('2027-03-08', '12:00:00.000') });
    }
    expect(tamanos).toEqual([50, 50, 20]);
    expect(vistos).toEqual(enOrden);
  });

  it.each([
    ['por tipo', () => '&tipo=CAJA'],
    ['por persona', () => `&quien=${e.adminA.id}`],
  ])('las páginas %s dan lo mismo', async (_nombre, filtro) => {
    const enOrden = await sembrar120();
    expect(await ids(`${MARZO}${filtro()}`)).toEqual(enOrden);
  });

  it('con 50 exactos no hay más, y un despuesDe de un registro fuera del rango también vale como posición', async () => {
    for (let i = 0; i < 50; i += 1) await registrar({ accion: 'CAJA_ABIERTA' });
    const lista = listaDe(await pedirAuditoria(app(), admin, MARZO));
    expect([lista.operaciones.length, lista.hayMas]).toEqual([50, false]);
    const nuevo = await registrar({ accion: 'CAJA_ABIERTA', fechaHora: enLima('2027-03-08', '23:00:00.000') });
    expect(await ids(`desde=2027-03-01&hasta=2027-03-07&despuesDe=${nuevo}`)).toEqual([]);
  });

  it('sin registros, la lista vacía', async () => {
    const lista = listaDe(await pedirAuditoria(app(), admin, MARZO));
    expect([lista.operaciones, lista.hayMas]).toEqual([[], false]);
  });
});

describe('criterio 9: filtros por tipo y por quién', () => {
  it('cada operación del catálogo sale en su tipo y en ningún otro, y los tipos suman la lista sin filtro', async () => {
    const porTipo = new Map<string, string[]>();
    for (const operacion of OPERACIONES) {
      const id = await registrar({ accion: operacion.accion });
      porTipo.set(operacion.tipo, [...(porTipo.get(operacion.tipo) ?? []), id]);
    }
    porTipo.set('Otras', [
      await registrar({ accion: 'OPERACION_INVENTADA' }),
      await registrar({ accion: '__proto__' }),
    ]);

    const sumados: string[] = [];
    for (const { valor, nombre } of TIPOS_DE_AUDITORIA) {
      const encontrados = await ids(`${MARZO}&tipo=${valor}`);
      expect(encontrados.sort(), nombre).toEqual([...(porTipo.get(nombre) ?? [])].sort());
      sumados.push(...encontrados);
    }
    expect(sumados.sort()).toEqual((await ids(MARZO)).sort());
  });

  it('un tipo que no existe, 400 en tipo', async () => {
    for (const tipo of ['Caja', 'caja', 'NADA', '']) {
      const r = await pedirAuditoria(app(), admin, `${MARZO}&tipo=${tipo}`);
      expect([r.status, r.body], tipo).toMatchObject([400, { codigo: 'SOLICITUD_INVALIDA' }]);
      expect((r.body as { detalles: { errores: { campo: string }[] } }).detalles.errores[0]!.campo).toBe('tipo');
    }
  });

  it('quien: una persona activa o no, la web, AquaGestión o el sistema, y junto con el tipo y las fechas', async () => {
    const deAdmin = await registrar({ accion: 'CAJA_ABIERTA' });
    const deSecretaria = await registrar({ accion: 'PAGO_REGISTRADO', actorId: e.secretariaA.id });
    const deSecretariaEnCaja = await registrar({ accion: 'CAJA_CERRADA', actorId: e.secretariaA.id });
    const deLaWeb = await registrar({ accion: 'SOLICITUD_INSCRIPCION_CREADA', actorTipo: 'PUBLICO', actorId: null });
    const delSuperadmin = await registrar({
      accion: 'USUARIO_CREADO',
      actorTipo: 'SUPERADMIN',
      actorId: e.superadmin.id,
    });
    const delSistema = await registrar({ accion: 'CAJA_ABIERTA', actorTipo: 'SISTEMA', actorId: null });
    await actualizarUsuario(e.A.id, e.secretariaA.id, { estado: 'INACTIVO' });

    expect(await ids(`${MARZO}&quien=${e.secretariaA.id}`)).toEqual(
      expect.arrayContaining([deSecretaria, deSecretariaEnCaja]),
    );
    expect(await ids(`${MARZO}&quien=${e.secretariaA.id}`)).toHaveLength(2);
    expect(await ids(`${MARZO}&quien=${e.secretariaA.id.toUpperCase()}`)).toHaveLength(2);
    expect(await ids(`${MARZO}&quien=${e.secretariaA.id}&tipo=CAJA`)).toEqual([deSecretariaEnCaja]);
    expect(await ids(`${MARZO}&quien=WEB`)).toEqual([deLaWeb]);
    expect(await ids(`${MARZO}&quien=AQUAGESTION`)).toEqual([delSuperadmin]);
    expect(await ids(`${MARZO}&quien=SISTEMA`)).toEqual([delSistema]);
    expect(await ids(`${MARZO}&quien=WEB&tipo=INSCRIPCIONES`)).toEqual([deLaWeb]);
    expect(await ids(`${MARZO}&quien=WEB&tipo=CAJA`)).toEqual([]);
    expect(await ids(`${MARZO}&quien=SISTEMA&tipo=OTRAS`)).toEqual([]);
    expect(await ids(`desde=2027-03-07&hasta=2027-03-07&quien=${e.adminA.id}`)).toEqual([]);
    expect((await ids(MARZO)).length).toBe(6);
    expect(await ids(`${MARZO}&tipo=CAJA`)).toEqual(expect.arrayContaining([deAdmin, delSistema, deSecretariaEnCaja]));
  });

  it('con el alumno, la persona y el tipo a la vez', async () => {
    const suyo = await registrar({
      accion: 'NIVEL_CAMBIADO',
      entidad: 'alumno',
      entidadId: e.x.alumnoId,
      actorId: e.secretariaA.id,
    });
    await registrar({ accion: 'NIVEL_CAMBIADO', entidad: 'alumno', entidadId: e.x.alumnoId });
    await registrar({
      accion: 'CARNET_QR_REGENERADO',
      entidad: 'alumno',
      entidadId: e.x.alumnoId,
      actorId: e.secretariaA.id,
    });
    await registrar({
      accion: 'MATRICULA_MONTO_AJUSTADO',
      entidad: 'cobro',
      entidadId: e.x.cobroId,
      actorId: e.secretariaA.id,
    });
    const consulta = `${MARZO}&alumnoId=${e.x.alumnoId}&quien=${e.secretariaA.id}`;
    expect(await ids(consulta)).toHaveLength(3);
    const encontrados = await filas(`${consulta}&tipo=DATOS_DEL_ALUMNO`);
    expect(encontrados.map((fila) => fila.id)).toContain(suyo);
    expect(encontrados.map((fila) => fila.operacion).sort()).toEqual([
      'Cambió el QR de un alumno',
      'Cambió el nivel de un alumno',
    ]);
  });
});

describe('criterio 17: consultar no deja rastro ni cambia nada', () => {
  const huella = async (): Promise<string> => {
    const [fila] = await sql<{ h: string }>(
      e.A.id,
      `SELECT concat_ws(':', (SELECT count(*) FROM auditoria), (SELECT max(xmin::text::bigint) FROM auditoria),
                        (SELECT max(xmin::text::bigint) FROM usuarios), (SELECT max(xmin::text::bigint) FROM alumnos),
                        (SELECT max(xmin::text::bigint) FROM pagos)) AS h`,
    );
    return fila!.h;
  };

  it('la lista, el detalle y las opciones no escriben ni bloquean filas, y leen en una sola transacción', async () => {
    const id = await registrar({
      accion: 'PAGO_APROBADO',
      entidad: 'pago',
      entidadId: e.x.pagoId,
      despues: { estado: 'CONFIRMADO' },
    });
    const antes = await huella();
    await conClienteComo('propietario', async (cliente) => {
      await cliente.query('BEGIN');
      try {
        await cliente.query("SELECT set_config('app.academia_id', $1, true)", [e.A.id]);
        // Si la consulta pidiera un bloqueo de fila, se quedaría esperando a estos.
        for (const tabla of ['auditoria', 'usuarios', 'alumnos', 'pagos', 'cajas', 'cobros']) {
          await cliente.query(`SELECT 1 FROM ${tabla} FOR UPDATE`);
        }
        for (const pedir of [
          () => pedirAuditoria(app(), admin, MARZO),
          () => pedirAuditoria(app(), admin, `${MARZO}&alumnoId=${e.x.alumnoId}`),
          () => pedirDetalle(app(), admin, id),
          () => pedirOpciones(app(), admin),
        ]) {
          app().reiniciarContadores();
          const r = await pedir();
          expect(r.status, r.texto).toBe(200);
          expect(app().lecturasAbiertas()).toBe(1);
        }
      } finally {
        await cliente.query('ROLLBACK');
      }
    });
    expect(await huella()).toBe(antes);
  });
});

describe('criterio 18: las opciones', () => {
  it('los tipos con su nombre y el personal de la academia, también inactivo, por apellidos y sin DNI', async () => {
    await actualizarUsuario(e.A.id, e.entrenadorA.id, { estado: 'INACTIVO' });
    const r = await pedirOpciones(app(), admin);
    expect(r.status, r.texto).toBe(200);
    const cuerpo = r.body as unknown as {
      tipos: { valor: string; nombre: string }[];
      personas: { id: string; apellidos: string; rol: string; activo: boolean }[];
    };
    expect(cuerpo.tipos.map((tipo) => tipo.nombre)).toEqual([
      'Caja',
      'Pagos',
      'Ajustes de monto',
      'Horarios y clases del alumno',
      'Asistencia',
      'Inscripciones',
      'Datos del alumno',
      'Aprobaciones',
      'Clases particulares',
      'Planes, clases y cierres',
      'Configuración',
      'Usuarios y contraseñas',
      'Consultas y descargas',
      'Otras',
    ]);
    const personal = [e.adminA, e.secretariaA, e.entrenadorA, e.paola];
    expect(cuerpo.personas.map((p) => p.id).sort()).toEqual(personal.map((u) => u.id).sort());
    expect(cuerpo.personas.map((p) => p.apellidos)).toEqual(
      [...cuerpo.personas.map((p) => p.apellidos)].sort((a, b) => a.localeCompare(b, 'es')),
    );
    expect(cuerpo.personas.find((p) => p.id === e.entrenadorA.id)).toMatchObject({ rol: 'Entrenador', activo: false });
    for (const usuario of personal) expect(r.texto).not.toContain(usuario.dni);
    expect(r.cacheControl).toContain('no-store');
  });

  it('con cualquier parámetro, 400', async () => {
    const r = await pedirOpciones(app(), admin, `quien=${randomUUID()}`);
    expect([r.status, r.body]).toMatchObject([400, { codigo: 'SOLICITUD_INVALIDA' }]);
  });
});
