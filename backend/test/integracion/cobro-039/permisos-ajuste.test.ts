// spec: 039-cobro (pruebas protegidas)
import { MATRIZ_PERMISOS } from '@aquagestion/contratos';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { en, type EscenarioDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  abrirCajaPara,
  crearAlumnoDeNoviembre,
  INSTANTES,
  instantaneaDeRenovacion,
  prepararEscenarioDeRenovacion,
  registrarRenovacion,
  renovacionDe,
  resumen,
  type Via,
} from '../../utilidades/escenario-renovacion';
import { rutaDe } from '../../utilidades/reportes';

// Criterios 8 y 10 (críticos, D-43 punto 13, D-42 punto 2, sección 2.1): la secretaria ajusta montos pero no ve R13 (lo pide `EXCEPCIONES_ADMINISTRADOR`); ajustar al renovar exige `AJUSTAR_MONTO_COBRO` además de poder cobrar.
// (El ajuste de una solicitud con cada rol está en `pagos/permisos`; la matriz, en `packages/contratos/src/permisos.test.ts`; R13 sin el permiso, en `reportes-asistencia/permisos-034b`.)

const AJUSTE = { montoAjustado: '100', motivo: 'Rebaja por hermanos' };

describe('039: permisos del ajuste', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;
  let cookies: ReturnType<typeof en>;
  const fila = MATRIZ_PERMISOS['AJUSTAR_MONTO_COBRO'] as Record<string, unknown>;
  let original: Record<string, unknown>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
    original = { ...fila };
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeRenovacion(ctx);
    await abrirCajaPara(esc, INSTANTES.viernes27);
    cookies = en(ctx, esc, INSTANTES.viernes27);
  });
  afterEach(() => {
    Object.assign(fila, original);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  it('la secretaria pide R13 (JSON, Excel o PDF) y recibe 403 SIN_PERMISO; el administrador, 200', async () => {
    for (const formato of [undefined, 'xlsx', 'pdf'] as const) {
      const ruta = rutaDe('excepciones', formato, 'desde=2026-11-01&hasta=2026-11-27');

      const secretaria = await ctx.http.get(ruta, { cookie: cookies.secretaria });
      const admin = await ctx.http.get(ruta, { cookie: cookies.admin });

      expect([secretaria.status, secretaria.body?.['codigo']], ruta).toEqual([403, 'SIN_PERMISO']);
      expect(admin.status, `${ruta}: ${admin.texto.slice(0, 200)}`).toBe(200);
    }
  });

  it('el selector de reportes de la secretaria no trae EXCEPCIONES y el del administrador sí', async () => {
    const nombres = async (cookie: string) => {
      const respuesta = await ctx.http.get(rutaDe('opciones-asistencia'), { cookie });
      expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(200);
      return JSON.stringify(respuesta.body?.['reportes']);
    };

    expect(await nombres(cookies.secretaria)).not.toContain('EXCEPCIONES');
    expect(await nombres(cookies.admin)).toContain('EXCEPCIONES');
  });

  it.each(['EFECTIVO', 'YAPE'] as const)(
    'un rol que cobra pero no tiene AJUSTAR_MONTO_COBRO no puede renovar con ajuste por %s (403 SIN_PERMISO sin escribir) y sí sin ajuste',
    async (via: Via) => {
      const alumno = await crearAlumnoDeNoviembre(ctx, esc);
      delete fila['SECRETARIA'];
      const antes = await instantaneaDeRenovacion(ctx, esc);

      const conAjuste = await registrarRenovacion(ctx, esc, via, cookies.secretaria, alumno.alumnoId, {
        total: '100.00',
        sobre: { ajuste: AJUSTE },
      });
      const sinEscribir = await instantaneaDeRenovacion(ctx, esc);
      const sinAjuste = await registrarRenovacion(ctx, esc, via, cookies.secretaria, alumno.alumnoId);

      expect(resumen(conAjuste.respuesta), conAjuste.respuesta.texto).toEqual([403, 'SIN_PERMISO']);
      expect(sinEscribir).toBe(antes);
      renovacionDe(sinAjuste.respuesta, 201);
    },
  );

  it('con su permiso, la secretaria renueva con ajuste (201): el control de la prueba anterior', async () => {
    const alumno = await crearAlumnoDeNoviembre(ctx, esc);

    const { respuesta } = await registrarRenovacion(ctx, esc, 'EFECTIVO', cookies.secretaria, alumno.alumnoId, {
      total: '100.00',
      sobre: { ajuste: AJUSTE },
    });

    expect(renovacionDe(respuesta, 201).pago.monto).toBe('100.00');
  });
});
