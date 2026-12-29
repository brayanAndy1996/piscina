// spec: 034-reportes-asistencia (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Objeto } from '../../utilidades/caja';
import { ejecutarComo } from '../../utilidades/base-datos';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { extraerTextoPdf } from '../../utilidades/pdf';
import { type AppReportes, codigoDe, crearAppReportes, leerExcel, textoDelLibro } from '../../utilidades/reportes';
import {
  AHORA_034,
  type Academia034,
  type ClaseModelo,
  comprobarR4,
  comprobarR4EnCero,
  exigirRutasDe034a,
  instantanea034,
  R4,
  RANGO_034,
  rutaDe034,
  sembrar034,
  type Sembrado034,
} from '../../utilidades/reportes-034';
import { cookieDeUsuario } from '../../utilidades/usuarios';

// Criterio 7 (crítico, 2.1 «sus clases», D-42 punto 2, 012 DR-2 a DR-4; P2): el entrenador solo ve sus clases (R4). Con asistencias y faltas en c1, c2 (y c4) de E1 y en c3 de E2:
//   a) E1 solo recibe sesiones, cifras y filas de sus clases de ahora, en JSON y en los archivos; nada de c3;
//   b) si el administrador reasigna c3 a E1, la lectura siguiente de E1 trae c3 con su historia anterior y E2 deja de verla; una clase de E1 desactivada deja de salirle (y sigue en R4 del administrador);
//   c) un `claseId` que no es de sus clases (c3, de B, inventado) da 200 sin filas y en cero, igual para todos;
//   d) `entrenadorId` igual a su propio id (en minúsculas, MAYÚSCULAS o mezclado) da lo mismo que sin el filtro; cualquier otro, de A, de B o inventado, 403 SIN_PERMISO antes de leer, el mismo para todos;
//   e) la respuesta no lleva nombres de alumnos (criterio 15).
// Lecturas elegidas: (1) E1 es `e.entrenadorA` (Mario Castro) con las clases c1 (lunes 18:00), c2 (miércoles 18:00) y c4 (martes 18:00, la de la recuperación del cierre); E2 es Teodoro Ugarte, de c3 (lunes 19:00, INTERMEDIO, aforo 25);
// (2) la reasignación y la desactivación se hacen como dueño de las tablas y se deshacen después de cada prueba; (3) «igual para todos» se compara sin `generadoEn`; (4) «lo mismo que sin el filtro» se compara sin `generadoEn` ni `filtros`
// (que puede o no repetir el filtro propio).

const DE_E1 = ['c1', 'c2', 'c4'] as const;

describe('el entrenador solo ve sus clases en R4 (criterio 7)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let s: Sembrado034;
  let cookies: ReturnType<typeof cookiesDePagos>;
  let cookieE2: string;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_034 });
    e = await crearEscenarioDePagos();
    s = await sembrar034(e);
    cookies = cookiesDePagos(e, AHORA_034);
    cookieE2 = cookieDeUsuario(s.entrenador2, AHORA_034);
  });
  beforeEach(() => {
    exigirRutasDe034a(ctx.app);
    ctx.reloj.fijar(AHORA_034);
    ctx.reiniciarContadores();
  });
  afterEach(async () => {
    await cambiarClase(s.A.clases['c3']!.id, { entrenador_id: s.entrenador2.id, activo: true });
    await cambiarClase(s.A.clases['c1']!.id, { entrenador_id: e.entrenadorA.id, activo: true });
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const cambiarClase = (claseId: string, cambios: { entrenador_id?: string; activo?: boolean }) =>
    ejecutarComo(
      'propietario',
      `UPDATE clases SET entrenador_id = COALESCE($3::uuid, entrenador_id), activo = COALESCE($4::boolean, activo) WHERE academia_id = $1::uuid AND id = $2::uuid`,
      [e.A.id, claseId, cambios.entrenador_id ?? null, cambios.activo ?? null],
      { academiaId: e.A.id },
    );
  const r4 = (cookie: string, consulta = RANGO_034, formato?: 'xlsx' | 'pdf') =>
    ctx.http.get(rutaDe034(R4, formato, consulta), cookie);
  const sinGenerado = (cuerpo: Objeto | null, tambien: string[] = []): Objeto => {
    const copia = { ...(cuerpo as Objeto) };
    for (const clave of ['generadoEn', ...tambien]) delete copia[clave];
    return copia;
  };
  /** El modelo de A con c3 reasignada a E1 (la lectura de ahora lleva el entrenador de ahora, DR-4). */
  const conC3DeE1 = (): Academia034 => {
    const c3 = s.A.clases['c3'] as ClaseModelo;
    return {
      ...s.A,
      clases: {
        ...s.A.clases,
        c3: {
          ...c3,
          entrenadorId: e.entrenadorA.id,
          entrenador: { nombres: e.entrenadorA.nombres, apellidos: e.entrenadorA.apellidos },
        },
      },
    };
  };
  const rango = { desde: '2026-10-01', hasta: '2026-11-11' };

  it('criterio 7 a: E1 recibe solo las sesiones, las clases y los totales de c1, c2 y c4 (alcance SUS_CLASES), y nada de c3 ni de E2', async () => {
    const respuesta = await r4(cookies.entrenador);

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    comprobarR4(respuesta.body as Objeto, s.A, { ...rango, visibles: DE_E1 }, 'SUS_CLASES', 'R4 de E1');
    for (const huella of [s.A.clases['c3']!.id, 'Teodoro', 'Ugarte', 'INTERMEDIO'])
      expect(respuesta.texto, `algo de c3 («${huella}») en R4 de E1`).not.toContain(huella);
    for (const sesion of respuesta.body?.['sesiones'] as Objeto[])
      expect((sesion['entrenador'] as Objeto)['nombres'], 'todas las sesiones son de E1').toBe(e.entrenadorA.nombres);
  });

  it('criterio 7 a: E2 recibe solo c3, y AD las de las cuatro clases', async () => {
    const deE2 = await r4(cookieE2);
    const delAdmin = await r4(cookies.admin);

    comprobarR4(deE2.body as Objeto, s.A, { ...rango, visibles: ['c3'] }, 'SUS_CLASES', 'R4 de E2');
    comprobarR4(delAdmin.body as Objeto, s.A, rango, 'TODO', 'R4 de AD');
    for (const huella of [s.A.clases['c1']!.id, s.A.clases['c2']!.id, 'Mario', 'Castro'])
      expect(deE2.texto, `algo de E1 («${huella}») en R4 de E2`).not.toContain(huella);
  });

  it('criterio 7 a: los archivos de E1 (Excel y PDF) traen solo sus clases: nada de c3 ni de E2', async () => {
    for (const formato of ['xlsx', 'pdf'] as const) {
      const respuesta = await r4(cookies.entrenador, RANGO_034, formato);

      expect(respuesta.status, `${formato}: ${respuesta.texto.slice(0, 200)}`).toBe(200);
      const texto =
        formato === 'xlsx' ? textoDelLibro(await leerExcel(respuesta.cuerpo)) : extraerTextoPdf(respuesta.cuerpo).texto;
      for (const huella of [s.A.clases['c3']!.id, 'Teodoro', 'Ugarte', 'Intermedio', 'INTERMEDIO'])
        expect(texto, `algo de c3 («${huella}») en el archivo de E1 (${formato})`).not.toContain(huella);
      expect(texto, `el archivo de E1 trae sus clases (${formato})`).toContain('Castro');
    }
  });

  it('criterio 7 b: si el administrador reasigna c3 a E1, la lectura siguiente de E1 trae c3 con su historia anterior y E2 deja de verla', async () => {
    await cambiarClase(s.A.clases['c3']!.id, { entrenador_id: e.entrenadorA.id });

    const deE1 = await r4(cookies.entrenador);
    const deE2 = await r4(cookieE2);

    comprobarR4(
      deE1.body as Objeto,
      conC3DeE1(),
      { ...rango, visibles: [...DE_E1, 'c3'] },
      'SUS_CLASES',
      'R4 de E1 con c3',
    );
    expect(
      (deE1.body?.['sesiones'] as Objeto[]).some(
        (sesion) => (sesion['clase'] as Objeto)['id'] === s.A.clases['c3']!.id,
      ),
      'E1 ve las sesiones del 02/11 y del 09/11 de c3',
    ).toBe(true);
    expect(deE2.status, deE2.texto.slice(0, 300)).toBe(200);
    comprobarR4EnCero(deE2.body, 'R4 de E2 sin clases');
    expect(deE2.texto).not.toContain(s.A.clases['c3']!.id);
  });

  it('criterio 7 b: una clase de E1 desactivada deja de salirle (y sigue en R4 del administrador, que ve su historia)', async () => {
    await cambiarClase(s.A.clases['c1']!.id, { activo: false });

    const deE1 = await r4(cookies.entrenador);
    const delAdmin = await r4(cookies.admin);

    comprobarR4(deE1.body as Objeto, s.A, { ...rango, visibles: ['c2', 'c4'] }, 'SUS_CLASES', 'R4 de E1 sin c1');
    expect(deE1.texto).not.toContain(s.A.clases['c1']!.id);
    comprobarR4(delAdmin.body as Objeto, s.A, rango, 'TODO', 'R4 de AD con c1 desactivada');
    expect(delAdmin.texto, 'el administrador sigue viendo c1').toContain(s.A.clases['c1']!.id);
  });

  it('criterio 7 c: un claseId que no es de sus clases (c3 de E2, una clase de B o un id inventado) da 200 sin filas y en cero, el mismo cuerpo para los tres, sin repetir el id', async () => {
    const ajenas = [s.A.clases['c3']!.id, s.B.clases['b1']!.id, randomUUID()];

    const respuestas = [];
    for (const id of ajenas) respuestas.push(await r4(cookies.entrenador, `${RANGO_034}&claseId=${id}`));

    for (const [i, respuesta] of respuestas.entries()) {
      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
      comprobarR4EnCero(respuesta.body, `R4 de E1 con claseId ajeno ${i + 1}`);
      expect(respuesta.texto, 'no repite el id pedido').not.toContain(ajenas[i] as string);
    }
    expect(sinGenerado(respuestas[1]!.body), 'una clase de B igual que una inventada').toEqual(
      sinGenerado(respuestas[2]!.body),
    );
    expect(sinGenerado(respuestas[0]!.body), 'la de E2 igual que una inventada').toEqual(
      sinGenerado(respuestas[2]!.body),
    );
  });

  it('criterio 7 c: un claseId propio da solo esa clase', async () => {
    const respuesta = await r4(cookies.entrenador, `${RANGO_034}&claseId=${s.A.clases['c2']!.id}`);

    comprobarR4(
      respuesta.body as Objeto,
      s.A,
      { ...rango, visibles: DE_E1, claseId: s.A.clases['c2']!.id },
      'SUS_CLASES',
      'R4 de E1 solo c2',
    );
  });

  it('criterio 7 d: `entrenadorId` igual a su propio id (en minúsculas, MAYÚSCULAS o mezclado) da lo mismo que sin el filtro', async () => {
    const propio = e.entrenadorA.id;
    const mezclado = [...propio].map((c, i) => (i % 2 === 0 ? c.toUpperCase() : c.toLowerCase())).join('');
    const sinFiltro = await r4(cookies.entrenador);

    for (const variante of [propio.toLowerCase(), propio.toUpperCase(), mezclado]) {
      const respuesta = await r4(cookies.entrenador, `${RANGO_034}&entrenadorId=${variante}`);

      expect(respuesta.status, `${variante}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
      expect(sinGenerado(respuesta.body, ['filtros']), variante).toEqual(sinGenerado(sinFiltro.body, ['filtros']));
    }
  });

  it('criterio 7 d: cualquier otro `entrenadorId` (E2, de B o inventado) responde 403 SIN_PERMISO antes de leer, el mismo cuerpo para todos y también en los archivos', async () => {
    const antes = await instantanea034(e);
    const ajenos = [s.entrenador2.id, s.B.clases['b1']!.entrenadorId, randomUUID(), s.entrenador2.id.toUpperCase()];

    const respuestas = [];
    for (const id of ajenos) {
      for (const formato of [undefined, 'xlsx', 'pdf'] as const) {
        respuestas.push(await r4(cookies.entrenador, `${RANGO_034}&entrenadorId=${id}`, formato));
      }
    }

    for (const respuesta of respuestas) {
      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([403, 'SIN_PERMISO']);
      expect(respuesta.cacheControl).toBe('no-store');
      expect(respuesta.headers.get('content-disposition')).toBeNull();
    }
    expect(new Set(respuestas.map((r) => JSON.stringify(r.body))).size, 'el mismo cuerpo para todos').toBe(1);
    expect(ctx.lecturasAbiertas(), 'un 403 no lee nada').toBe(0);
    expect(await instantanea034(e)).toEqual(antes);
  });

  it('criterio 7 d: el administrador sí puede filtrar por cualquier entrenador (E2 solo da c3), y el filtro de uno de B da el reporte de A en cero', async () => {
    const deE2 = await r4(cookies.admin, `${RANGO_034}&entrenadorId=${s.entrenador2.id}`);
    const deB = await r4(cookies.admin, `${RANGO_034}&entrenadorId=${s.B.clases['b1']!.entrenadorId}`);

    comprobarR4(deE2.body as Objeto, s.A, { ...rango, entrenadorId: s.entrenador2.id }, 'TODO', 'R4 de AD por E2');
    expect(deB.status).toBe(200);
    comprobarR4EnCero(deB.body, 'R4 de AD por un entrenador de B');
  });

  it('criterio 7: los demás filtros se combinan con el alcance: horaInicio=19:00 (la hora de c3) no da nada a E1, y nivel=BASICO deja c1, c2 y c4', async () => {
    const aLas19 = await r4(cookies.entrenador, `${RANGO_034}&horaInicio=19:00`);
    const basico = await r4(cookies.entrenador, `${RANGO_034}&nivel=BASICO`);
    const intermedio = await r4(cookies.entrenador, `${RANGO_034}&nivel=INTERMEDIO`);

    comprobarR4EnCero(aLas19.body, 'E1 a las 19:00');
    comprobarR4(basico.body as Objeto, s.A, { ...rango, visibles: DE_E1, nivel: 'BASICO' }, 'SUS_CLASES', 'E1 BASICO');
    comprobarR4EnCero(intermedio.body, 'E1 INTERMEDIO');
  });

  it('criterio 7 e: la respuesta de E1 no lleva nombres, apellidos, DNI ni id de ningún alumno', async () => {
    const respuesta = await r4(cookies.entrenador);

    for (const alumno of Object.values(s.A.alumnos)) {
      for (const huella of [alumno.nombres, alumno.apellidos, alumno.dni, alumno.id])
        expect(respuesta.texto, `un alumno («${huella}») en R4 de E1`).not.toContain(huella);
    }
  });
});
