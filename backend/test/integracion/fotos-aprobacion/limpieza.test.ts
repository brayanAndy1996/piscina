// spec: 041-entrenador-aprobaciones (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { AHORA_012 } from '../../utilidades/escenario-entrenador';
import {
  ejecutarLimpieza,
  existeClave,
  exigirModeloDe041b,
  type FotoSembrada,
} from '../../utilidades/escenario-multimedia';
import { type Escenario041b, escenario041b, filaDeFoto, fotoDeE1 } from '../../utilidades/fotos-041b';
import { AlmacenDeFallosDePrueba } from '../../utilidades/inscripciones-005b';

// Criterio 47 de la 041b (prueba obligatoria): la tarea reintenta también los archivos de las `RECHAZADA`; nunca toca los de una `PENDIENTE`, por vieja que sea. Los márgenes de `SUBIENDO` y `DESCARTADA` (014, criterio 33) no cambian (los prueban las pruebas de la 014).
// Lectura elegida: una `RECHAZADA` no tiene el margen de las `DESCARTADA` (su archivo ya terminó de escribirse): la primera vuelta borra sus dos archivos y anota `archivos_borrados_en`.

describe('la tarea de limpieza con rechazadas y pendientes (criterio 47 de la 041b)', () => {
  let ctx: AppCarnet;
  let fallos: AlmacenDeFallosDePrueba;
  let e: Escenario041b;

  beforeAll(async () => {
    ctx = await crearAppCarnet({
      envolverAlmacen: (real) => {
        fallos = new AlmacenDeFallosDePrueba(real);
        return fallos;
      },
    });
  });
  beforeEach(async () => {
    e = await escenario041b(ctx);
    await exigirModeloDe041b();
    fallos.fallarBorrar = false;
    fallos.llamadas.length = 0;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => e.esc.e.A.id;
  const existenLosDos = (f: FotoSembrada) =>
    existeClave(ctx.raiz, f.archivoClave) && existeClave(ctx.raiz, f.miniaturaClave);
  const noExisteNinguno = (f: FotoSembrada) =>
    !existeClave(ctx.raiz, f.archivoClave) && !existeClave(ctx.raiz, f.miniaturaClave);
  const borrados = () => fallos.llamadas.filter((l) => l.operacion === 'borrar').map((l) => l.clave);
  const despues = (minutos: number) => new Date(AHORA_012.getTime() + minutos * 60_000);
  const deB = () => ({ academiaId: e.esc.e.B.id, alumnoId: e.xB.alumnoId, subidoPor: e.EB.id });

  it('borra los dos archivos de las RECHAZADA sin anotar (de A y de B, cada una en la suya) y anota el borrado, sin tocar la fila ni el motivo', async () => {
    const deA = await fotoDeE1(ctx, e, 'RECHAZADA', { motivoRechazo: 'Salió movida' });
    const delaB = await fotoDeE1(ctx, e, 'RECHAZADA', deB());
    expect(existenLosDos(deA) && existenLosDos(delaB), 'control: sus archivos están').toBe(true);

    await ejecutarLimpieza(ctx, despues(1));

    expect(noExisteNinguno(deA) && noExisteNinguno(delaB)).toBe(true);
    const fila = await filaDeFoto(A(), deA.id);
    expect(fila).toMatchObject({ estado: 'RECHAZADA', motivo_rechazo: 'Salió movida' });
    expect(fila.archivos_borrados_en).not.toBeNull();
    expect((await filaDeFoto(e.esc.e.B.id, delaB.id)).archivos_borrados_en).not.toBeNull();
    for (const llamada of fallos.llamadas) {
      expect(llamada.clave.startsWith(`academias/${llamada.academiaId}/`), llamada.clave).toBe(true);
    }
  });

  it('si el borrado falla, queda para la vuelta siguiente, que lo termina', async () => {
    const foto = await fotoDeE1(ctx, e, 'RECHAZADA');
    fallos.fallarBorrar = true;
    await ejecutarLimpieza(ctx, despues(1));
    expect((await filaDeFoto(A(), foto.id)).archivos_borrados_en).toBeNull();
    expect(existenLosDos(foto)).toBe(true);
    fallos.fallarBorrar = false;

    await ejecutarLimpieza(ctx, despues(16));

    expect(noExisteNinguno(foto)).toBe(true);
    expect((await filaDeFoto(A(), foto.id)).archivos_borrados_en).not.toBeNull();
  });

  it('una RECHAZADA ya anotada no vuelve al almacén', async () => {
    await fotoDeE1(ctx, e, 'RECHAZADA', { archivosBorrados: true });
    fallos.llamadas.length = 0;

    await ejecutarLimpieza(ctx, despues(1));

    expect(borrados()).toEqual([]);
  });

  it('nunca toca una PENDIENTE, por vieja que sea: ni su estado, ni sus archivos, ni archivos_borrados_en', async () => {
    const vieja = await fotoDeE1(ctx, e, 'PENDIENTE', {
      anio: 2025,
      mes: 3,
      creadaEn: new Date('2025-03-01T15:00:00.000Z'),
    });
    const reciente = await fotoDeE1(ctx, e, 'PENDIENTE');
    const antes = [await filaDeFoto(A(), vieja.id), await filaDeFoto(A(), reciente.id)];
    fallos.llamadas.length = 0;

    await ejecutarLimpieza(ctx, despues(1));
    await ejecutarLimpieza(ctx, new Date('2027-06-01T15:00:00.000Z'));

    expect([await filaDeFoto(A(), vieja.id), await filaDeFoto(A(), reciente.id)]).toEqual(antes);
    expect(existenLosDos(vieja) && existenLosDos(reciente)).toBe(true);
    expect(borrados()).toEqual([]);
  });
});
