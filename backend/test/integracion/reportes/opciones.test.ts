// spec: 033-reportes-dinero (pruebas protegidas)
// Actualizada por la 039b (spec 039-cobro, criterios 15 y 17, aprobada por Bryan): el ajuste sembrado es del cobro. No cambia lo que se comprueba.
// Actualizada por la 039a (spec 039-cobro, criterios 7 y 13; D-43 puntos 11 y 13, aprobada por Bryan el 23/12/2026): las opciones traen `ajustadores` (quien hizo algún ajuste) en lugar de `codigos`, y R9 es `AJUSTES_DE_MONTO`.
// Actualizada por la 044 (spec 044-reporte-inscripciones-en-linea, criterio 4; D-43 punto 21, aprobada por Bryan el 26/12/2026): `opciones` suma `INSCRIPCIONES_EN_LINEA` al final para el administrador (de seis a siete reportes); la secretaria no lo recibe.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Objeto } from '../../utilidades/caja';
import { ejecutarComo } from '../../utilidades/base-datos';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { sembrarSolicitud } from '../../utilidades/inscripciones';
import { crearPlanDePrueba } from '../../utilidades/planes-clases';
import { crearUsuarioDePrueba, type UsuarioDePrueba } from '../../utilidades/usuarios';
import {
  type AppReportes,
  AHORA_033,
  claves,
  CLAVES_DE_OPCIONES,
  crearAppReportes,
  cuerpoJson,
  exigirRutasDeReportes,
  nombreDeOpcion,
  rutaDe,
} from '../../utilidades/reportes';

// Criterio 40 (crítico; 2.1, D-23): `GET /api/reportes/opciones` (sin parámetros) responde a quien tiene `TODO` o `SU_CAJA`:
//   - `reportes`: los que puede ver, en el orden de la tabla del criterio 1 (AD, los siete; S, R1, R2, R3 y R8);
//   - `personas`: para AD, los administradores y secretarias de A (activos o no), por apellidos y nombres; para S, solo ella;
//   - `planes`: los planes de A (id, nombre y si está activo), por nombre;
//   - `entrenadores` y `ajustadores`: para AD, los entrenadores de A (por apellidos) y quienes hicieron algún ajuste de monto en A (id, nombres y apellidos, por apellidos y nombres); para S, listas vacías.
//   Nada de B ni del Superadmin; sin DNI.
// Lecturas elegidas: (1) la forma de cada elemento de `reportes` no está fijada en el contrato (un texto o un objeto con su nombre): se lee con `nombreDeOpcion`; (2) en la entrega 033a solo existen R1, R2 y R3, y R8, R9 y R14 llegan con la 033b:
// la prueba exige que los tres primeros sean R1, R2 y R3 en ese orden, que todos sean nombres de reporte válidos y que la secretaria no reciba R9 ni R14; (3) los órdenes se comparan con nombres de ASCII sin tildes (el orden de la base y el
// de JavaScript coinciden); (4) los ajustes se siembran en matrículas sin pago (quién ajustó se lee de la matrícula), así que no hay cobros ni planes de apoyo que se mezclen con los de la prueba.

const NOMBRES_DE_REPORTE = [
  'INGRESOS',
  'INGRESOS_DIARIOS',
  'CIERRES_CAJA',
  'PAGOS_YAPE_TRANSFERENCIA',
  'AJUSTES_DE_MONTO',
  'PAGOS_ENTRENADORES',
  'INSCRIPCIONES_EN_LINEA',
];

const porApellidosYNombres = <T extends { nombres: string; apellidos: string }>(lista: readonly T[]): T[] =>
  [...lista].sort((x, y) => x.apellidos.localeCompare(y.apellidos, 'es') || x.nombres.localeCompare(y.nombres, 'es'));
const persona = (usuario: Pick<UsuarioDePrueba, 'id' | 'nombres' | 'apellidos'>) => ({
  id: usuario.id,
  nombres: usuario.nombres,
  apellidos: usuario.apellidos,
});

describe('las opciones de filtro según el alcance (criterio 40)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let cookies: ReturnType<typeof cookiesDePagos>;
  let anaAlvarez: UsuarioDePrueba;
  let zapataInactiva: UsuarioDePrueba;
  let zoilaAbanto: UsuarioDePrueba;
  let planesDeA: { id: string; nombre: string; activo: boolean }[];

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_033 });
    e = await crearEscenarioDePagos();
    cookies = cookiesDePagos(e, AHORA_033);
    anaAlvarez = await crearUsuarioDePrueba({ academiaId: e.A.id, rol: 'ADMIN', nombres: 'Ana', apellidos: 'Alvarez' });
    zapataInactiva = await crearUsuarioDePrueba({
      academiaId: e.A.id,
      rol: 'SECRETARIA',
      nombres: 'Inactiva',
      apellidos: 'Zapata',
      estado: 'INACTIVO',
    });
    zoilaAbanto = await crearUsuarioDePrueba({
      academiaId: e.A.id,
      rol: 'ENTRENADOR',
      nombres: 'Zoila',
      apellidos: 'Abanto',
    });
    const sinUso = await crearPlanDePrueba(e.A.id, { nombre: 'Aaa plan inactivo', activo: false });
    const ultimo = await crearPlanDePrueba(e.A.id, { nombre: 'Zeta plan' });
    planesDeA = [
      { id: sinUso.id, nombre: 'Aaa plan inactivo', activo: false },
      { id: e.plan.id, nombre: 'Plan 3 por semana', activo: true },
      { id: ultimo.id, nombre: 'Zeta plan', activo: true },
    ];
    await sembrarAjuste(e.A.id, e.plan.id, e.secretariaA.id);
    await sembrarAjuste(e.A.id, e.plan.id, anaAlvarez.id);
    await sembrarAjuste(e.A.id, e.plan.id, anaAlvarez.id);
    await sembrarAjuste(e.B.id, e.planB.id, e.secretariaB.id);
  });
  /** Una matrícula vencida (no ocupa nada) con el monto ajustado por `ajustadoPor`, como dueño. */
  async function sembrarAjuste(academiaId: string, planId: string, ajustadoPor: string): Promise<void> {
    const cliente = await sembrarSolicitud(academiaId, { planId, claseIds: [], estado: 'VENCIDA' });
    await ejecutarComo(
      'propietario',
      `UPDATE cobros SET monto_ajustado = 100, motivo_ajuste = 'Ajuste de prueba', ajustado_por = $3::uuid, ajustado_en = now()
        WHERE academia_id = $1::uuid AND id = (SELECT cobro_id FROM matriculas WHERE academia_id = $1::uuid AND id = $2::uuid)`,
      [academiaId, cliente.matriculaId, ajustadoPor],
      { academiaId },
    );
  }
  beforeEach(() => {
    exigirRutasDeReportes(ctx.app);
    ctx.reloj.fijar(AHORA_033);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const opcionesDe = async (cookie: string): Promise<Objeto> =>
    cuerpoJson(await ctx.http.get(rutaDe('opciones'), cookie));
  const dnis = () =>
    [
      e.adminA,
      e.adminA2,
      e.secretariaA,
      e.secretariaA2,
      e.entrenadorA,
      e.alumnoA,
      e.adminB,
      e.secretariaB,
      e.alumnoB,
      anaAlvarez,
      zapataInactiva,
      zoilaAbanto,
    ].map((u) => u.dni);

  it('criterio 40: el administrador de A recibe las cinco listas con la forma del contrato', async () => {
    const opciones = await opcionesDe(cookies.admin);

    expect(claves(opciones)).toEqual(CLAVES_DE_OPCIONES);
    for (const lista of CLAVES_DE_OPCIONES) expect(Array.isArray(opciones[lista]), lista).toBe(true);
  });

  it('criterio 40: «reportes» trae los que puede ver el administrador, con R1, R2 y R3 primero y en ese orden, y todos son nombres de reporte válidos y sin repetir', async () => {
    const nombres = ((await opcionesDe(cookies.admin))['reportes'] as unknown[]).map(nombreDeOpcion);

    expect(nombres.slice(0, 3)).toEqual(['INGRESOS', 'INGRESOS_DIARIOS', 'CIERRES_CAJA']);
    for (const nombre of nombres) expect(NOMBRES_DE_REPORTE, nombre).toContain(nombre);
    expect(new Set(nombres).size).toBe(nombres.length);
    const ordenDeLaTabla = NOMBRES_DE_REPORTE.filter((nombre) => nombres.includes(nombre));
    expect(nombres, 'en el orden de la tabla del criterio 1').toEqual(ordenDeLaTabla);
  });

  it('criterio 40: «reportes» de la secretaria trae R1, R2 y R3 primero y nunca R9 ni R14 (P2, 2.1)', async () => {
    const nombres = ((await opcionesDe(cookies.secretaria))['reportes'] as unknown[]).map(nombreDeOpcion);

    expect(nombres.slice(0, 3)).toEqual(['INGRESOS', 'INGRESOS_DIARIOS', 'CIERRES_CAJA']);
    expect(nombres).not.toContain('AJUSTES_DE_MONTO');
    expect(nombres).not.toContain('PAGOS_ENTRENADORES');
    expect(nombres, '044, criterio 4: la secretaria nunca lo recibe').not.toContain('INSCRIPCIONES_EN_LINEA');
    for (const nombre of nombres)
      expect(['INGRESOS', 'INGRESOS_DIARIOS', 'CIERRES_CAJA', 'PAGOS_YAPE_TRANSFERENCIA'], nombre).toContain(nombre);
  });

  it('criterio 40: para el administrador, «personas» son los administradores y las secretarias de A, activos o no, por apellidos y nombres, con id, nombres y apellidos y nada más', async () => {
    const personas = (await opcionesDe(cookies.admin))['personas'] as Objeto[];

    const esperadas = porApellidosYNombres(
      [e.adminA, e.adminA2, e.secretariaA, e.secretariaA2, anaAlvarez, zapataInactiva].map(persona),
    );
    expect(personas).toEqual(esperadas);
    expect(
      personas.map((p) => p['id']),
      'ni el entrenador ni el alumno ni nadie de B',
    ).not.toContain(e.entrenadorA.id);
    expect(personas.map((p) => p['id'])).not.toContain(e.alumnoA.id);
    expect(personas.map((p) => p['id'])).not.toContain(e.adminB.id);
    expect(
      personas.map((p) => p['id']),
      'la persona inactiva sigue en la lista',
    ).toContain(zapataInactiva.id);
  });

  it('criterio 40: para la secretaria, «personas» es solo ella', async () => {
    const personas = (await opcionesDe(cookies.secretaria))['personas'] as Objeto[];

    expect(personas).toEqual([persona(e.secretariaA)]);
  });

  it('criterio 40: «planes» son los planes de A (id, nombre y si está activo), por nombre, y no el plan de B aunque se llame igual; la secretaria recibe los mismos', async () => {
    const delAdmin = (await opcionesDe(cookies.admin))['planes'] as Objeto[];
    const deLaSecretaria = (await opcionesDe(cookies.secretaria))['planes'] as Objeto[];

    expect(delAdmin).toEqual(planesDeA);
    expect(deLaSecretaria).toEqual(planesDeA);
    expect(delAdmin.map((plan) => plan['id'])).not.toContain(e.planB.id);
  });

  it('criterio 40: para el administrador, «entrenadores» son los de A por apellidos y «ajustadores» quienes hicieron algún ajuste en A, una vez cada uno; para la secretaria, dos listas vacías', async () => {
    const delAdmin = await opcionesDe(cookies.admin);
    const deLaSecretaria = await opcionesDe(cookies.secretaria);

    const entrenadorDelEscenario = {
      id: e.intermedioLunes.entrenador_id,
      nombres: 'Nombre de prueba',
      apellidos: 'Apellido de prueba',
    };
    expect(delAdmin['entrenadores']).toEqual(
      porApellidosYNombres([persona(e.entrenadorA), persona(zoilaAbanto), entrenadorDelEscenario]),
    );
    expect(delAdmin['ajustadores']).toEqual(porApellidosYNombres([persona(e.secretariaA), persona(anaAlvarez)]));
    expect(deLaSecretaria['entrenadores']).toEqual([]);
    expect(deLaSecretaria['ajustadores']).toEqual([]);
  });

  it('criterio 40: el administrador de B recibe solo lo de B: sus dos personas, su plan, su entrenador y quien ajustó', async () => {
    const deB = await opcionesDe(cookies.adminB);

    expect(deB['personas']).toEqual(porApellidosYNombres([persona(e.adminB), persona(e.secretariaB)]));
    expect((deB['planes'] as Objeto[]).map((plan) => plan['id'])).toEqual([e.planB.id]);
    expect(deB['ajustadores']).toEqual([persona(e.secretariaB)]);
    expect((deB['entrenadores'] as Objeto[]).map((entrenador) => entrenador['id'])).toEqual([e.lunesB.entrenador_id]);
  });

  it('criterio 40: ninguna respuesta de opciones lleva un DNI, ni nada de la otra academia, ni el id de la academia', async () => {
    const deA = await ctx.http.get(rutaDe('opciones'), cookies.admin);
    const deLaSecretaria = await ctx.http.get(rutaDe('opciones'), cookies.secretaria);
    const deB = await ctx.http.get(rutaDe('opciones'), cookies.adminB);

    for (const respuesta of [deA, deLaSecretaria, deB]) {
      for (const dni of dnis()) expect(respuesta.texto, `el DNI ${dni}`).not.toContain(dni);
      expect(respuesta.texto).not.toContain(e.A.id);
      expect(respuesta.texto).not.toContain(e.B.id);
    }
    for (const huella of [e.adminB.id, e.secretariaB.id, e.planB.id, 'Elena', 'Fabiola'])
      expect(deA.texto, huella).not.toContain(huella);
    for (const huella of [e.adminA.id, e.secretariaA.id, e.plan.id, anaAlvarez.id, 'Rosa', 'Lucia'])
      expect(deB.texto, huella).not.toContain(huella);
  });
});
