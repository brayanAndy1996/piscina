// spec: 049-limite-alumnos (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { exigirRutas049, exigirTabla049, rutaLimite } from '../../utilidades/escenario-limite-alumnos';
import { cookieDeSesion } from '../../utilidades/superadmins';
import { crearEscenario, type Escenario } from '../../utilidades/usuarios';
import {
  AHORA_036,
  cerrarApp036,
  cookieDe,
  crearApp036,
  detalle,
  esperarDatos,
  exigirRutas036,
  MARZO,
  todasLasFilas,
} from '../auditoria-consulta/utilidades';
import { exigirRutaXlsx, leerHoja, rutaXlsx } from '../auditoria-consulta/utilidades-036b';
import type { AppReportes } from '../../utilidades/reportes';

// Criterio 25 (prueba obligatoria del catálogo de la 036; D-42 punto 6): el administrador ve el cambio del límite hecho por el Superadmin como «Cambió el límite de
// alumnos», tipo Configuración, hecho por «Mybra Tech», con el límite anterior y el nuevo («Sin límite» si es nulo), en la lista, en el detalle y en el Excel.

const NOMBRE = 'Cambió el límite de alumnos';

describe('criterio 25: el cambio del límite en la auditoría de la academia', () => {
  let ctx: AppReportes | undefined;
  let e: Escenario;

  beforeAll(async () => {
    ctx = await crearApp036();
  });
  beforeEach(async () => {
    e = await crearEscenario();
    exigirRutas049(ctx!.app);
    exigirRutas036(ctx!.app);
    await exigirTabla049();
  });
  afterAll(async () => {
    await cerrarApp036(ctx);
  });

  const poner = async (limite: number | null): Promise<void> => {
    const respuesta = await ctx!.http.enviar('PUT', rutaLimite(e.A.id), cookieDeSesion(e.superadmin, AHORA_036), {
      limite,
    });
    expect(respuesta.status, respuesta.texto).toBe(200);
  };

  it('en la lista y en el detalle: «Mybra Tech», tipo Configuración, sin IP, con el antes y el después en palabras', async () => {
    await poner(150);
    await poner(null);
    const admin = cookieDe(e.adminA);

    const filas = (await todasLasFilas(ctx!, admin, MARZO)).filter((fila) => fila.operacion === NOMBRE);

    expect(filas).toHaveLength(2);
    const detalles = [];
    for (const fila of filas) {
      expect(fila.tipo).toBe('Configuración');
      expect(fila.quien).toEqual({ nombre: 'Mybra Tech', rol: null, inactivo: false });
      const d = await detalle(ctx!, admin, fila.id);
      expect(d.ip).toBeNull();
      expect(d.hayOtrosDatos).toBe(false);
      expect(d.motivo).toBeNull();
      detalles.push(d);
    }
    const conSinLimiteAntes = detalles.find((d) => d.datos.some((x) => x.antes === 'Sin límite'));
    const conSinLimiteDespues = detalles.find((d) => d.datos.some((x) => x.despues === 'Sin límite'));
    expect(conSinLimiteAntes, 'el primer cambio parte de «Sin límite»').toBeDefined();
    expect(conSinLimiteDespues, 'el segundo cambio llega a «Sin límite»').toBeDefined();
    esperarDatos(conSinLimiteAntes!.datos, [{ dato: /l[ií]mite/i, antes: 'Sin límite', despues: '150' }]);
    esperarDatos(conSinLimiteDespues!.datos, [{ dato: /l[ií]mite/i, antes: '150', despues: 'Sin límite' }]);
  });

  it('el administrador de otra academia no lo ve', async () => {
    await poner(150);

    const filas = await todasLasFilas(ctx!, cookieDe(e.adminB), MARZO);

    expect(filas.filter((fila) => fila.operacion === NOMBRE)).toEqual([]);
    expect((await todasLasFilas(ctx!, cookieDe(e.adminA), MARZO)).filter((f) => f.operacion === NOMBRE)).toHaveLength(
      1,
    );
  });

  it('también en el Excel', async () => {
    exigirRutaXlsx(ctx!.app);
    await poner(150);

    const respuesta = await ctx!.http.get(rutaXlsx(MARZO), cookieDe(e.adminA));
    expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(200);
    const hoja = await leerHoja(respuesta.cuerpo);

    const fila = hoja.filas.find((f) => f.operacion === NOMBRE);
    expect(fila, hoja.texto).toBeDefined();
    expect(fila).toMatchObject({ tipo: 'Configuración', quien: 'Mybra Tech' });
    expect(fila?.antes).toContain('Sin límite');
    expect(fila?.despues).toContain('150');
  });
});
