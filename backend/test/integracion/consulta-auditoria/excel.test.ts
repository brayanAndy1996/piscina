import { MENSAJE_AUDITORIA_DEMASIADO_GRANDE } from '@aquagestion/contratos';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AppReportes } from '../../utilidades/reportes';
import {
  cerrarApp036,
  cookieDe,
  crearApp036,
  crearEscenario036,
  detalle,
  type Escenario036,
  MARZO,
  sembrar,
  sql,
} from '../auditoria-consulta/utilidades';
import { leerHoja, rutaXlsx } from '../auditoria-consulta/utilidades-036b';

// Spec 036, criterios 26 a 28 (pruebas no protegidas): lo que las protegidas no fijan de la 036b.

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

describe('el Excel de la auditoría', () => {
  it('con más de 5 000, el 422 lleva el mensaje de la auditoría', async () => {
    await sql(
      e.A.id,
      `INSERT INTO auditoria (id, academia_id, fecha_hora, actor_tipo, accion, entidad)
       SELECT gen_random_uuid(), $1::uuid, TIMESTAMPTZ '2027-03-05 10:00-05', 'SISTEMA', 'CAJA_ABIERTA', 'caja' FROM generate_series(1, 5001)`,
      [e.A.id],
    );

    const r = await app().http.get(rutaXlsx(MARZO), admin);

    expect(r.status).toBe(422);
    expect(r.body?.['mensaje']).toBe(MENSAJE_AUDITORIA_DEMASIADO_GRANDE);
  }, 120_000);

  it('el filtro «quien=WEB» queda en la auditoría de la descarga y se lee con su nombre', async () => {
    const r = await app().http.get(rutaXlsx(`${MARZO}&quien=WEB&tipo=INSCRIPCIONES`), admin);
    expect(r.status, r.texto.slice(0, 200)).toBe(200);

    const [descarga] = await leerAuditoriaDeAcademia(e.A.id, 'AUDITORIA_DESCARGADA');
    expect(descarga!.datos_despues).toEqual({
      desde: '2027-03-01',
      hasta: '2027-03-08',
      tipo: 'INSCRIPCIONES',
      quien: 'WEB',
      cantidad: 0,
    });
    const d = await detalle(app(), admin, descarga!.id);
    expect(d.sobre).toBe('Auditoría');
    expect(d.hayOtrosDatos).toBe(false);
    expect(d.datos).toEqual([
      { dato: 'Desde', despues: '01/03/2027' },
      { dato: 'Hasta', despues: '08/03/2027' },
      { dato: 'Tipo', despues: 'Inscripciones' },
      { dato: 'Quién', despues: 'Persona desde la web' },
      { dato: 'Operaciones', despues: '0' },
    ]);
  });

  it('una persona o un alumno que no son de la academia salen como que no existen, sin su nombre ni su id', async () => {
    const r = await app().http.get(rutaXlsx(`${MARZO}&quien=${e.adminB.id}&alumnoId=${e.adminB.id}`), admin);
    expect(r.status, r.texto.slice(0, 200)).toBe(200);

    const { encabezado } = await leerHoja(r.cuerpo);

    expect(encabezado).toContain('Quién: Ya no existe');
    expect(encabezado).toContain('Alumno: Ya no existe');
    expect(encabezado).not.toContain(e.adminB.id);
    expect(encabezado).not.toContain(e.adminB.apellidos);
  });

  it('un motivo guardado en una operación sin columna de motivo no sale ni se anuncia', async () => {
    const id = await sembrar({
      academiaId: e.A.id,
      accion: 'CAJA_ABIERTA',
      actorId: e.adminA.id,
      entidad: 'caja',
      entidadId: e.cajaId,
      motivo: 'Motivo que no toca',
    });

    expect((await detalle(app(), admin, id)).motivo).toBeNull();
  });
});
