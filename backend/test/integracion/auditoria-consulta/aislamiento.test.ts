// spec: 036-auditoria-avanzada (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { crearClaseDePrueba, crearPlanDePrueba } from '../../utilidades/planes-clases';
import { crearCajaDePrueba } from '../../utilidades/caja';
import { type AppReportes, type RespuestaReporte } from '../../utilidades/reportes';
import { crearUsuarioDePrueba } from '../../utilidades/usuarios';
import {
  type AlumnoCompleto,
  cerrarApp036,
  cookieDe,
  crearAlumnoConTodo,
  crearApp036,
  crearEscenario036,
  detalle,
  enLima,
  type Escenario036,
  exigirRutas036,
  listaDe,
  MARZO,
  pedirAuditoria,
  pedirDetalle,
  pedirOpciones,
  sembrar,
} from './utilidades';

// Criterio 4 (crítico, D-23): con registros en A y en B, del mismo DNI y en el mismo instante, el administrador de A recibe solo los de A en la lista, el
// detalle y las opciones. Un registro, alumno o persona de B en la dirección o en un filtro responde lo mismo que uno inventado. `?academiaId=`, un
// parámetro que no existe o uno repetido, 400. Cada lectura filtra por academia además de la RLS: la transacción es `REPEATABLE READ` (como los
// reportes de la 033) y, cambiando su `academiaId` a B, no sale nada de B ni de A.

let ctx: AppReportes | undefined;
let e: Escenario036;
let alumnoDeB: AlumnoCompleto;
let idsDeA: string[] = [];
let idsDeB: string[] = [];

const app = (): AppReportes => ctx!;

beforeAll(async () => {
  ctx = await crearApp036();
});
afterAll(async () => {
  await cerrarApp036(ctx);
});
beforeEach(async () => {
  e = await crearEscenario036();
  const entrenadorB = await crearUsuarioDePrueba({
    academiaId: e.B.id,
    rol: 'ENTRENADOR',
    nombres: 'Bernardo',
    apellidos: 'Del Otro Lado',
  });
  const planB = await crearPlanDePrueba(e.B.id, { nombre: 'Plan de la otra academia' });
  const claseB = await crearClaseDePrueba(
    e.B.id,
    entrenadorB.id,
    { nivel: 'BASICO', dia_semana: 1, hora_inicio: '18:00' },
    { cupo: 20 },
  );
  const cajaB = await crearCajaDePrueba(e.B.id, e.secretariaB.id, {
    fecha: '2027-03-08',
    abierta_en: enLima('2027-03-08', '09:00:00.000'),
  });
  alumnoDeB = await crearAlumnoConTodo(
    {
      academiaId: e.B.id,
      planId: planB.id,
      claseId: claseB.id,
      entrenadorId: entrenadorB.id,
      personalId: e.secretariaB.id,
      cajaId: cajaB.id,
    },
    { nombres: 'Zoraida', apellidos: 'Exterior', dni: e.x.dni },
  );
  const par = async (academiaId: string, actorId: string, alumno: AlumnoCompleto): Promise<string[]> => [
    await sembrar({
      academiaId,
      accion: 'NIVEL_CAMBIADO',
      actorId,
      entidad: 'alumno',
      entidadId: alumno.alumnoId,
      antes: { nivel: 'BASICO' },
      despues: { nivel: 'INTERMEDIO' },
    }),
    await sembrar({
      academiaId,
      accion: 'MATRICULA_MONTO_AJUSTADO',
      actorId,
      entidad: 'cobro',
      entidadId: alumno.cobroId,
      motivo: `Motivo de ${alumno.nombres}`,
      antes: { montoAjustado: null, total: '120.00' },
      despues: { montoAjustado: '100.00', total: '100.00' },
    }),
  ];
  idsDeA = await par(e.A.id, e.adminA.id, e.x);
  idsDeB = await par(e.B.id, e.adminB.id, alumnoDeB);
});

const sinRastroDeB = (texto: string): void => {
  for (const marca of [
    'Zoraida',
    'Exterior',
    'Elena',
    'Espinoza',
    'Fabiola',
    'Flores',
    'Bernardo',
    'otra academia',
    ...idsDeB,
  ]) {
    expect(texto).not.toContain(marca);
  }
};

const cuerpo404 = async (id: string): Promise<[number, unknown]> => {
  const r = await pedirDetalle(app(), cookieDe(e.adminA), id);
  return [r.status, r.body];
};

describe('criterio 4: dos academias', () => {
  it('la lista, el detalle y las opciones de A solo llevan lo de A', async () => {
    exigirRutas036(app().app);
    const admin = cookieDe(e.adminA);
    const respuesta = await pedirAuditoria(app(), admin, MARZO);
    const lista = listaDe(respuesta);
    expect(lista.operaciones.map((f) => f.id).sort()).toEqual([...idsDeA].sort());
    sinRastroDeB(respuesta.texto);

    for (const id of idsDeA) sinRastroDeB((await pedirDetalle(app(), admin, id)).texto);
    const opciones = await pedirOpciones(app(), admin);
    expect(opciones.status, opciones.texto).toBe(200);
    sinRastroDeB(opciones.texto);
    const personas = (opciones.body as { personas: { id: string }[] }).personas.map((p) => p.id);
    expect(personas).toEqual(expect.arrayContaining([e.adminA.id, e.secretariaA.id, e.entrenadorA.id]));
    for (const ajena of [e.adminB.id, e.secretariaB.id]) expect(personas).not.toContain(ajena);
    // El de B, con las mismas reglas, ve lo suyo (la prueba no pasa en vacío).
    expect(
      listaDe(await pedirAuditoria(app(), cookieDe(e.adminB), MARZO))
        .operaciones.map((f) => f.id)
        .sort(),
    ).toEqual([...idsDeB].sort());
  });

  it('un registro de B en la dirección responde exactamente como uno inventado', async () => {
    exigirRutas036(app().app);
    const inventado = await cuerpo404(randomUUID());
    expect(inventado[0]).toBe(404);
    for (const id of idsDeB) expect(await cuerpo404(id)).toEqual(inventado);
    // El de A sí se abre.
    await detalle(app(), cookieDe(e.adminA), idsDeA[0]!);
  });

  it('un alumno o una persona de B en un filtro responde como uno inventado: 200 con la lista vacía', async () => {
    exigirRutas036(app().app);
    const admin = cookieDe(e.adminA);
    for (const filtro of [
      `alumnoId=${alumnoDeB.alumnoId}`,
      `alumnoId=${randomUUID()}`,
      `quien=${e.adminB.id}`,
      `quien=${e.secretariaB.id}`,
      `quien=${randomUUID()}`,
      `alumnoId=${alumnoDeB.alumnoId}&quien=${e.adminB.id}`,
    ]) {
      const respuesta = await pedirAuditoria(app(), admin, `${MARZO}&${filtro}`);
      expect(listaDe(respuesta).operaciones, filtro).toEqual([]);
      sinRastroDeB(respuesta.texto);
    }
    // Con lo de A, el filtro sí encuentra (no pasa en vacío).
    expect(listaDe(await pedirAuditoria(app(), admin, `${MARZO}&alumnoId=${e.x.alumnoId}`)).operaciones).toHaveLength(
      2,
    );
    expect(listaDe(await pedirAuditoria(app(), admin, `${MARZO}&quien=${e.adminA.id}`)).operaciones).toHaveLength(2);
  });

  it('despuesDe con un registro de B o inventado, 400', async () => {
    exigirRutas036(app().app);
    const admin = cookieDe(e.adminA);
    for (const despuesDe of [idsDeB[0]!, randomUUID(), 'no-es-un-uuid']) {
      const r = await pedirAuditoria(app(), admin, `${MARZO}&despuesDe=${despuesDe}`);
      expect([r.status, (r.body as { codigo?: string }).codigo], despuesDe).toEqual([400, 'SOLICITUD_INVALIDA']);
      sinRastroDeB(r.texto);
    }
  });

  it('academiaId, un parámetro que no existe o uno repetido, 400 sin datos', async () => {
    exigirRutas036(app().app);
    const admin = cookieDe(e.adminA);
    const comprobar = (r: RespuestaReporte, caso: string): void => {
      expect([r.status, (r.body as { codigo?: string }).codigo], caso).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(r.texto, caso).not.toContain('Camila');
      sinRastroDeB(r.texto);
    };
    for (const consulta of [
      `academiaId=${e.B.id}`,
      `academiaId=${e.A.id}`,
      `${MARZO}&academiaId=${e.B.id}`,
      'personaId=x',
      'limite=1000',
      'page=2',
      'desde=2027-03-01&desde=2027-03-02',
      'tipo=a&tipo=b',
      `quien=${e.adminA.id}&quien=${e.adminB.id}`,
      `alumnoId=${e.x.alumnoId}&alumnoId=${alumnoDeB.alumnoId}`,
      `despuesDe=${idsDeA[0]}&despuesDe=${idsDeA[1]}`,
      'alumnoId=no-es-un-uuid',
      'quien=no-es-un-uuid',
      'quien=sistema',
    ]) {
      comprobar(await pedirAuditoria(app(), admin, consulta), consulta);
    }
    for (const consulta of [`academiaId=${e.B.id}`, 'nada=1', 'tipo=x', 'a=1&a=2']) {
      comprobar(await pedirOpciones(app(), admin, consulta), `opciones?${consulta}`);
    }
  });

  it('con la transacción de A y su academiaId cambiado a B, no sale nada (cada lectura filtra por academia además de la RLS)', async () => {
    exigirRutas036(app().app);
    const admin = cookieDe(e.adminA);
    const torcido = async (pedir: () => Promise<RespuestaReporte>): Promise<RespuestaReporte> => {
      app().torcerRls(e.B.id);
      try {
        const r = await pedir();
        expect(
          app().transaccionesTorcidas(),
          'la lectura no corre en una transacción REPEATABLE READ',
        ).toBeGreaterThanOrEqual(1);
        return r;
      } finally {
        app().torcerRls(null);
      }
    };
    for (const consulta of [
      MARZO,
      `${MARZO}&alumnoId=${e.x.alumnoId}`,
      `${MARZO}&alumnoId=${alumnoDeB.alumnoId}`,
      `${MARZO}&quien=${e.adminA.id}`,
    ]) {
      const r = await torcido(() => pedirAuditoria(app(), admin, consulta));
      expect(listaDe(r).operaciones, consulta).toEqual([]);
    }
    const opciones = await torcido(() => pedirOpciones(app(), admin));
    expect(opciones.status, opciones.texto).toBe(200);
    expect((opciones.body as { personas: unknown[] }).personas).toEqual([]);
    for (const id of [...idsDeA, ...idsDeB]) {
      const r = await torcido(() => pedirDetalle(app(), admin, id));
      expect(r.status, r.texto).toBe(404);
    }
  });
});
