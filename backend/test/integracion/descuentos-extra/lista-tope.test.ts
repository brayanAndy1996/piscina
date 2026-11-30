import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  crearDescuentoApi,
  cuerpoDescuento,
  editarDescuento,
  type Escenario015,
  leerDescuento,
  listarDescuentos,
  prepararEscenarioDe015,
} from '../../utilidades/escenario-descuentos';
import type { Objeto } from '../../utilidades/inscripciones';

// Criterio 8 de 015-codigos-descuento (no protegida): la lista devuelve como mucho 500 códigos, del más reciente al más antiguo, y `hayMas` dice si había más.

/** Siembra `cantidad` códigos de una vez: `TOPE00001`… con un `creado_en` un minuto posterior al anterior (el último es el más reciente). */
async function sembrarCodigos(academiaId: string, creadoPor: string, cantidad: number): Promise<void> {
  await ejecutarComo(
    'propietario',
    `INSERT INTO descuentos (id, academia_id, codigo, tipo, valor, fecha_inicio, fecha_fin, usos_maximos, usos_por_alumno, plan_ids, activo, creado_por, creado_en, actualizado_en)
     SELECT gen_random_uuid(), $1::uuid, 'TOPE' || lpad(n::text, 5, '0'), 'PORCENTAJE'::tipo_descuento, 10, DATE '2026-01-01', DATE '2026-12-31', 100, NULL, NULL, true,
            $2::uuid, TIMESTAMPTZ '2026-11-01 08:00:00-05' + n * INTERVAL '1 minute', TIMESTAMPTZ '2026-11-01 08:00:00-05' + n * INTERVAL '1 minute'
       FROM generate_series(1, $3::int) AS n`,
    [academiaId, creadoPor, cantidad],
    { academiaId },
  );
}

describe('la lista de códigos de descuento tiene un tope de 500 (criterio 8)', () => {
  let ctx: AppCarnet;
  let esc: Escenario015;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe015(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  it('con 501 códigos responde los 500 más recientes y hayMas true', async () => {
    await sembrarCodigos(esc.e.A.id, esc.e.adminA.id, 501);

    const respuesta = await listarDescuentos(ctx, esc.cookies.admin);

    expect(respuesta.status, respuesta.texto).toBe(200);
    const lista = respuesta.body?.['descuentos'] as Objeto[];
    expect(respuesta.body?.['hayMas']).toBe(true);
    expect(lista).toHaveLength(500);
    expect(lista[0]?.['codigo']).toBe('TOPE00501');
    expect(lista[499]?.['codigo']).toBe('TOPE00002');
    expect(
      lista.some((d) => d['codigo'] === 'TOPE00001'),
      'el más antiguo queda fuera',
    ).toBe(false);
  });

  it('con exactamente 500 códigos responde los 500 y hayMas false', async () => {
    await sembrarCodigos(esc.e.A.id, esc.e.adminA.id, 500);

    const respuesta = await listarDescuentos(ctx, esc.cookies.admin);

    expect(respuesta.status, respuesta.texto).toBe(200);
    const lista = respuesta.body?.['descuentos'] as Objeto[];
    expect(respuesta.body?.['hayMas']).toBe(false);
    expect(lista).toHaveLength(500);
    expect(lista[499]?.['codigo']).toBe('TOPE00001');
  });
});

describe('un porcentaje entero escrito con .00 se acepta (DT-47)', () => {
  let ctx: AppCarnet;
  let esc: Escenario015;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe015(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  it('el alta con "10.00" responde 201 y guarda 10, igual que con "10"; con "10.0" y "10.50" responde 400', async () => {
    const conCeros = await crearDescuentoApi(
      ctx,
      esc.cookies.admin,
      cuerpoDescuento({ codigo: 'CONCEROS', valor: '10.00' }),
    );
    const entero = await crearDescuentoApi(
      ctx,
      esc.cookies.admin,
      cuerpoDescuento({ codigo: 'ENTERO10', valor: '10' }),
    );
    const unDecimal = await crearDescuentoApi(
      ctx,
      esc.cookies.admin,
      cuerpoDescuento({ codigo: 'UNDEC10', valor: '10.0' }),
    );
    const medio = await crearDescuentoApi(
      ctx,
      esc.cookies.admin,
      cuerpoDescuento({ codigo: 'MEDIO10', valor: '10.50' }),
    );

    expect(conCeros.status, conCeros.texto).toBe(201);
    expect(entero.status, entero.texto).toBe(201);
    expect([unDecimal.status, medio.status]).toEqual([400, 400]);
    const idConCeros = (conCeros.body?.['descuento'] as Objeto)['id'] as string;
    const idEntero = (entero.body?.['descuento'] as Objeto)['id'] as string;
    expect((await leerDescuento(esc.e.A.id, idConCeros))?.valor).toBe(
      (await leerDescuento(esc.e.A.id, idEntero))?.valor,
    );
    expect(Number((await leerDescuento(esc.e.A.id, idConCeros))?.valor)).toBe(10);
  });

  it('el PATCH con "25.00" a un porcentaje responde 200 y guarda 25; con "25.50" responde 400 y no cambia nada', async () => {
    const alta = await crearDescuentoApi(ctx, esc.cookies.admin, cuerpoDescuento({ codigo: 'EDITAR10' }));
    const id = (alta.body?.['descuento'] as Objeto)['id'] as string;

    const bien = await editarDescuento(ctx, esc.cookies.admin, id, { valor: '25.00' });
    const mal = await editarDescuento(ctx, esc.cookies.admin, id, { valor: '25.50' });

    expect(bien.status, bien.texto).toBe(200);
    expect(mal.status, mal.texto).toBe(400);
    expect(Number((await leerDescuento(esc.e.A.id, id))?.valor)).toBe(25);
  });

  it('lo que devuelve la lista se puede reenviar tal cual en un PATCH', async () => {
    const alta = await crearDescuentoApi(ctx, esc.cookies.admin, cuerpoDescuento({ codigo: 'REENVIO10' }));
    const id = (alta.body?.['descuento'] as Objeto)['id'] as string;
    const lista = await listarDescuentos(ctx, esc.cookies.admin);
    const devuelto = (lista.body?.['descuentos'] as Objeto[]).find((d) => d['id'] === id) as Objeto;

    const respuesta = await editarDescuento(ctx, esc.cookies.admin, id, { valor: devuelto['valor'] });

    expect(devuelto['valor']).toBe('10.00');
    expect(respuesta.status, respuesta.texto).toBe(200);
  });
});
