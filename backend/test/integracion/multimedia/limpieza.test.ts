// spec: 014-multimedia (pruebas protegidas)
// Ajustada por el ataque de la ronda 1 (spec 014-multimedia, criterio 33 y DT-27, aprobada por el orquestador el 30/11/2026): una `DESCARTADA` solo queda con `archivos_borrados_en` anotado si su `creado_en` es anterior a «ahora» menos 30 minutos (15 de la subida y 15 de margen) y la tarea borró sus dos archivos en esa vuelta; las `SUBIENDO` que la tarea descarta y que tienen menos de 30 minutos se descartan sin anotar. Los casos que sembraban una `SUBIENDO` vencida de 25, 30 o 15 minutos y esperaban el borrado anotado en la misma vuelta ahora usan una de 45 o 31 minutos, y el caso del borde de 15:01 comprueba que no se anota y que la vuelta que cumple 30:01 sí. No se quitó ni se debilitó nada más.
// Actualizada por la 041b (spec 041-entrenador-aprobaciones, criterios 42 y 47; D-43): la tarea reintenta también los archivos de las `RECHAZADA` (sin el margen de las `DESCARTADA`) y nunca toca los de una `PENDIENTE`. No se quitó ni se cambió nada más.)
import { SchedulerRegistry } from '@nestjs/schedule';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { crearAppDePruebas } from '../../utilidades/aplicacion';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { cargarClaseDeCierre } from '../../utilidades/escenario-cierre';
import { AHORA_012, type EscenarioDelEntrenador } from '../../utilidades/escenario-entrenador';
import { sinTablas } from '../../utilidades/escenario-evaluaciones';
import { FaltasService } from '../../../src/modulos/asistencia';
import {
  borrarClave,
  claseDelServicioDeLimpieza,
  crearAlumnoDe014,
  ejecutarLimpieza,
  existeClave,
  exigirFuncionalidadDe014,
  exigirModeloDe041b,
  type FotoSembrada,
  fotoPorId,
  NOMBRE_DE_LA_TAREA_DE_LIMPIEZA,
  prepararEscenarioDeMultimedia,
  sembrarFoto,
} from '../../utilidades/escenario-multimedia';
import { instantaneaDeTodasLasTablas } from '../../utilidades/escenario-panel';
import { AlmacenDeFallosDePrueba, lineasJson, TEXTO_DE_RUTA_EN_EL_ERROR } from '../../utilidades/inscripciones-005b';
import { crearDestinoDeRegistro } from '../../utilidades/modulos';
import { crearUsuarioDePrueba, fijarEstadoDeAcademia } from '../../utilidades/usuarios';

// Criterio 25 (crítico, D-23, RNF-05): la tarea de limpieza. `LimpiezaMultimediaTarea` corre cada 15 minutos y una vez al arrancar (con `TAREAS_PROGRAMADAS=activas`, como la de faltas de 009b): lee las academias `ACTIVA` con `comoPlataforma` y procesa cada una en su propia transacción de la academia, con un bloqueo consultivo por academia; el fallo de una no detiene a las demás. En cada una:
//   - las filas `SUBIENDO` con `creado_en` de hace más de `MULTIMEDIA_SUBIDA_VENCE_MINUTOS` (15) pasan a `DESCARTADA`;
//   - para las `ELIMINADA` y `DESCARTADA` con `archivos_borrados_en` nulo, después de confirmar esa transacción, borra los dos archivos (borrar es idempotente) y pone `archivos_borrados_en` en otra; si el almacén falla, queda para la siguiente vuelta, con un `warn` solo con la academia y el tipo del error.
// Pruebas (llamando al servicio, sin el reloj del sistema): una `SUBIENDO` de 14:59 no se toca y una de 15:01 se descarta; los archivos de una `ELIMINADA` cuyo borrado falló se borran en la vuelta siguiente; dos vueltas a la vez no se pisan; en A y B, cada vuelta solo toca filas y archivos de su academia; la tarea no escribe auditoría. El nombre de la tarea es `limpieza-multimedia` (DT-20).
// SUPUESTO (declarado en `escenario-multimedia.ts`): el servicio es `LimpiezaMultimediaService` de `backend/src/modulos/multimedia/limpieza.service.ts`, con el método público `limpiar(ahora)`, registrado aunque las tareas estén inactivas.
// Lecturas estrictas elegidas: «de 14:59» y «de 15:01» son `creado_en` 14 minutos 59 segundos y 15 minutos 1 segundo antes del instante que se le pasa a la vuelta; una vuelta termina de borrar y de anotar `archivos_borrados_en` antes de volver (la prueba no espera después); «dos vueltas a la vez no se pisan» es: sin errores en el registro técnico, cada fila `SUBIENDO` vencida termina `DESCARTADA` y cada archivo
// pendiente termina borrado, con `archivos_borrados_en` puesto, y lo que no estaba pendiente no cambia (no hay bloqueo entre las dos vueltas que se pueda observar desde afuera); «cada vuelta solo toca filas y archivos de su academia» es que toda llamada del almacén lleva una clave que empieza por `academias/{su academia}/`; una academia suspendida no se procesa y sus pendientes se limpian
// al reactivarla; «no escribe auditoría» es la auditoría de las dos academias igual antes y después y ninguna otra tabla distinta de `multimedia` cambia; el registro de arranque se prueba con una aplicación con `TAREAS_PROGRAMADAS=activas` y las tres tareas con servicios de doble.

const MINUTO = 60_000;
const AHORA = new Date(AHORA_012.getTime() + 60 * MINUTO);

describe('la tarea de limpieza de multimedia (criterio 25)', () => {
  const { destino, lineas } = crearDestinoDeRegistro();
  let ctx: AppCarnet;
  let fallos: AlmacenDeFallosDePrueba;
  let esc: EscenarioDelEntrenador;
  let alumnoA: { alumnoId: string };
  let alumnoB: { alumnoId: string };
  let entrenadoraB: { id: string };

  beforeAll(async () => {
    ctx = await crearAppCarnet({
      nivelRegistro: 'trace',
      destinoRegistro: destino,
      envolverAlmacen: (real) => {
        fallos = new AlmacenDeFallosDePrueba(real);
        return fallos;
      },
    });
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeMultimedia(ctx);
    alumnoA = await crearAlumnoDe014(esc, { claseIds: [esc.c1.id], nombres: 'Ana', apellidos: 'LimpiezaZq' });
    alumnoB = await crearAlumnoDe014(esc, {
      claseIds: [esc.e.lunesB.id],
      academia: 'B',
      nombres: 'Bruna',
      apellidos: 'LimpiezaBZq',
    });
    entrenadoraB = await crearUsuarioDePrueba({ academiaId: esc.e.B.id, rol: 'ENTRENADOR' });
    await exigirFuncionalidadDe014(ctx);
    fallos.alGuardar = undefined;
    fallos.alBorrar = undefined;
    fallos.fallarGuardar = false;
    fallos.fallarBorrar = false;
    fallos.llamadas.length = 0;
    lineas.length = 0;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const B = () => esc.e.B.id;
  const deA = (sobre: Partial<Parameters<typeof sembrarFoto>[1]> = {}) =>
    sembrarFoto(ctx, { academiaId: A(), alumnoId: alumnoA.alumnoId, subidoPor: esc.E1.id, ...sobre });
  const deB = (sobre: Partial<Parameters<typeof sembrarFoto>[1]> = {}) =>
    sembrarFoto(ctx, { academiaId: B(), alumnoId: alumnoB.alumnoId, subidoPor: entrenadoraB.id, ...sobre });
  const hace = (minutos: number, segundos = 0) => new Date(AHORA.getTime() - minutos * MINUTO - segundos * 1000);
  const existenLosDos = (foto: FotoSembrada) =>
    existeClave(ctx.raiz, foto.archivoClave) && existeClave(ctx.raiz, foto.miniaturaClave);
  const noExisteNinguno = (foto: FotoSembrada) =>
    !existeClave(ctx.raiz, foto.archivoClave) && !existeClave(ctx.raiz, foto.miniaturaClave);
  const estado = async (academiaId: string, foto: FotoSembrada) => (await fotoPorId(academiaId, foto.id))!;
  const vuelta = (ahora: Date = AHORA) => ejecutarLimpieza(ctx, ahora);

  describe('las filas SUBIENDO que vencen', () => {
    it('una SUBIENDO de hace 14 minutos 59 segundos no se toca (ni sus archivos) y una de hace 15 minutos 1 segundo se descarta sin anotar archivos_borrados_en (criterio 33); la vuelta que cumple 30 minutos de su creado_en borra sus dos archivos y lo anota', async () => {
      const reciente = await deA({ estado: 'SUBIENDO', creadaEn: hace(14, 59) });
      const vencida = await deA({ estado: 'SUBIENDO', creadaEn: hace(15, 1) });

      await vuelta();

      const filaReciente = await estado(A(), reciente);
      expect(filaReciente.estado, 'la de 14:59 no se toca').toBe('SUBIENDO');
      expect(filaReciente.archivos_borrados_en).toBeNull();
      expect(existenLosDos(reciente), 'ni sus archivos').toBe(true);
      const filaVencida = await estado(A(), vencida);
      expect(filaVencida.estado, 'la de 15:01 se descarta').toBe('DESCARTADA');
      expect(
        filaVencida.archivos_borrados_en,
        'a los 15:01 todavía no se anota el borrado (margen del criterio 33)',
      ).toBeNull();

      await vuelta(new Date(AHORA.getTime() + 15 * MINUTO));

      const despuesDelMargen = await estado(A(), vencida);
      expect(despuesDelMargen.archivos_borrados_en, 'a los 30:01 se anota el borrado').not.toBeNull();
      expect(noExisteNinguno(vencida), 'sus dos archivos se borraron').toBe(true);
      const reciente29 = await estado(A(), reciente);
      expect(reciente29.estado, 'la de 14:59 ya cumplió 15 minutos y se descarta').toBe('DESCARTADA');
      expect(reciente29.archivos_borrados_en, 'pero con 29:59 todavía no se anota su borrado').toBeNull();
    });

    it('una SUBIENDO de hace horas (el proceso murió) también se descarta, y una VISIBLE de la misma fecha no se toca', async () => {
      const huerfana = await deA({ estado: 'SUBIENDO', creadaEn: hace(300) });
      const visible = await deA({ estado: 'VISIBLE', creadaEn: hace(300) });

      await vuelta();

      expect((await estado(A(), huerfana)).estado).toBe('DESCARTADA');
      expect(noExisteNinguno(huerfana)).toBe(true);
      expect((await estado(A(), visible)).estado).toBe('VISIBLE');
      expect(existenLosDos(visible), 'los archivos de una visible nunca se tocan').toBe(true);
    });

    it('la fila se descarta una sola vez: otra vuelta no cambia nada de lo ya descartado', async () => {
      const vencida = await deA({ estado: 'SUBIENDO', creadaEn: hace(40) });
      await vuelta();
      const despuesDeLaPrimera = await estado(A(), vencida);
      fallos.llamadas.length = 0;

      await vuelta(new Date(AHORA.getTime() + 10 * MINUTO));

      expect(await estado(A(), vencida)).toEqual(despuesDeLaPrimera);
      expect(
        fallos.llamadas.filter((llamada) => llamada.operacion === 'borrar'),
        'ya no hay nada que borrar',
      ).toEqual([]);
    });
  });

  describe('los archivos pendientes de borrar', () => {
    it('las ELIMINADA y DESCARTADA con archivos_borrados_en nulo se borran (los dos archivos) y quedan anotadas; las que ya estaban anotadas no se tocan', async () => {
      const eliminada = await deA({ estado: 'ELIMINADA' });
      const descartada = await deA({ estado: 'DESCARTADA' });
      const yaBorrada = await deA({ estado: 'ELIMINADA', archivosBorrados: true });
      fallos.llamadas.length = 0;

      await vuelta();

      for (const foto of [eliminada, descartada]) {
        expect(noExisteNinguno(foto), `los archivos de ${foto.estado} se borran`).toBe(true);
        expect((await estado(A(), foto)).archivos_borrados_en, 'se anotó el borrado').not.toBeNull();
      }
      const borrados = fallos.llamadas
        .filter((llamada) => llamada.operacion === 'borrar')
        .map((llamada) => llamada.clave);
      expect(borrados.sort()).toEqual(
        [eliminada.archivoClave, eliminada.miniaturaClave, descartada.archivoClave, descartada.miniaturaClave].sort(),
      );
      expect(borrados, 'lo ya anotado no vuelve al almacén').not.toContain(yaBorrada.archivoClave);
    });

    it('borrar es idempotente: si ya faltaba un archivo o los dos (un borrado a medias), la vuelta termina bien y anota el borrado', async () => {
      const aMedias = await deA({ estado: 'ELIMINADA' });
      const sinNada = await deA({ estado: 'ELIMINADA', conArchivos: false });
      // Quita la foto de la primera, como si el borrado anterior hubiera hecho solo la mitad.
      borrarClave(ctx.raiz, aMedias.archivoClave);

      await vuelta();

      for (const foto of [aMedias, sinNada]) {
        expect(noExisteNinguno(foto)).toBe(true);
        expect((await estado(A(), foto)).archivos_borrados_en).not.toBeNull();
      }
      expect(
        lineasJson(lineas).filter((l) => typeof l['level'] === 'number' && l['level'] >= 50),
        'ningún error',
      ).toEqual([]);
    });

    it('si el almacén falla, la fila queda con archivos_borrados_en nulo y un warn solo con la academia y el tipo del error; la vuelta siguiente (con el almacén sano) borra los archivos', async () => {
      const eliminada = await deA({ estado: 'ELIMINADA' });
      const descartada = await deA({ estado: 'SUBIENDO', creadaEn: hace(40) });
      fallos.fallarBorrar = true;

      await vuelta();

      expect((await estado(A(), eliminada)).archivos_borrados_en, 'queda para la siguiente vuelta').toBeNull();
      expect((await estado(A(), descartada)).estado, 'la SUBIENDO vencida se descartó aunque el borrado falló').toBe(
        'DESCARTADA',
      );
      expect((await estado(A(), descartada)).archivos_borrados_en).toBeNull();
      expect(existenLosDos(eliminada)).toBe(true);
      const avisos = lineasJson(lineas).filter((linea) => linea['level'] === 40);
      expect(avisos.length, 'un warn por el fallo del almacén').toBeGreaterThanOrEqual(1);
      const delFallo = avisos.find((aviso) => aviso['academiaId'] === A());
      expect(delFallo, 'un warn con la academia').toBeDefined();
      expect(Object.keys((delFallo?.['error'] as Record<string, unknown>) ?? {}), 'solo el tipo del error').toEqual([
        'tipo',
      ]);
      const registro = lineas.join('\n');
      for (const prohibido of [
        TEXTO_DE_RUTA_EN_EL_ERROR,
        eliminada.archivoClave,
        eliminada.miniaturaClave,
        'academias/',
        'LimpiezaZq',
      ]) {
        expect(registro, `el registro lleva «${prohibido}»`).not.toContain(prohibido);
      }

      fallos.fallarBorrar = false;
      await vuelta(new Date(AHORA.getTime() + 15 * MINUTO));

      for (const foto of [eliminada, descartada]) {
        expect(noExisteNinguno(foto), 'se borró en la vuelta siguiente').toBe(true);
        expect((await estado(A(), foto)).archivos_borrados_en).not.toBeNull();
      }
    });

    it('nunca borra los archivos de una foto VISIBLE ni de una SUBIENDO reciente, aunque falle y se repita', async () => {
      const visible = await deA({ estado: 'VISIBLE' });
      const reciente = await deA({ estado: 'SUBIENDO', creadaEn: hace(1) });
      await deA({ estado: 'ELIMINADA' });

      await vuelta();
      await vuelta();

      expect(existenLosDos(visible)).toBe(true);
      expect(existenLosDos(reciente)).toBe(true);
    });
  });

  describe('041b, criterios 42 y 47: las RECHAZADA se limpian y las PENDIENTE no se tocan', () => {
    beforeEach(exigirModeloDe041b);

    it('una RECHAZADA con archivos_borrados_en nulo, aunque se haya subido hace un minuto, pierde sus dos archivos y queda anotada, con su motivo y su estado; la ya anotada no vuelve al almacén', async () => {
      const rechazada = await deA({ estado: 'RECHAZADA', creadaEn: hace(1), resueltaEn: hace(0, 30) });
      const yaBorrada = await deA({ estado: 'RECHAZADA', archivosBorrados: true });
      fallos.llamadas.length = 0;

      await vuelta();

      expect(noExisteNinguno(rechazada)).toBe(true);
      const fila = await estado(A(), rechazada);
      expect(fila.archivos_borrados_en).not.toBeNull();
      expect(fila).toMatchObject({ estado: 'RECHAZADA', motivo_rechazo: rechazada.motivoRechazo });
      const borrados = fallos.llamadas.filter((l) => l.operacion === 'borrar').map((l) => l.clave);
      expect(borrados.sort()).toEqual([rechazada.archivoClave, rechazada.miniaturaClave].sort());
      expect(borrados).not.toContain(yaBorrada.archivoClave);
    });

    it('si el almacén falla, la RECHAZADA queda sin anotar y la vuelta siguiente lo reintenta', async () => {
      const rechazada = await deA({ estado: 'RECHAZADA' });
      fallos.fallarBorrar = true;

      await vuelta();

      expect((await estado(A(), rechazada)).archivos_borrados_en).toBeNull();
      expect(existenLosDos(rechazada)).toBe(true);
      fallos.fallarBorrar = false;
      await vuelta(new Date(AHORA.getTime() + 15 * MINUTO));
      expect(noExisteNinguno(rechazada)).toBe(true);
      expect((await estado(A(), rechazada)).archivos_borrados_en).not.toBeNull();
    });

    it('una PENDIENTE nunca se toca, por vieja que sea: ni su estado, ni sus archivos, ni archivos_borrados_en, en A y en B', async () => {
      const vieja = new Date(AHORA.getTime() - 400 * 24 * 60 * MINUTO);
      const pendientes = [
        await deA({ estado: 'PENDIENTE', creadaEn: vieja }),
        await deA({ estado: 'PENDIENTE', creadaEn: hace(31) }),
        await deB({ estado: 'PENDIENTE', creadaEn: vieja }),
      ];
      const antes = await Promise.all(pendientes.map((foto) => estado(foto.academiaId, foto)));
      fallos.llamadas.length = 0;

      await vuelta();
      await vuelta(new Date(AHORA.getTime() + 24 * 60 * MINUTO));

      expect(await Promise.all(pendientes.map((foto) => estado(foto.academiaId, foto)))).toEqual(antes);
      for (const foto of pendientes) expect(existenLosDos(foto)).toBe(true);
      expect(fallos.llamadas.filter((l) => l.operacion === 'borrar')).toEqual([]);
    });
  });

  describe('dos vueltas a la vez', () => {
    it('no se pisan: sin errores, cada vencida termina DESCARTADA, cada pendiente termina borrada y anotada, y lo demás no cambia', async () => {
      const vencidas = [
        await deA({ estado: 'SUBIENDO', creadaEn: hace(31) }),
        await deB({ estado: 'SUBIENDO', creadaEn: hace(31) }),
      ];
      const pendientes = [
        await deA({ estado: 'ELIMINADA' }),
        await deA({ estado: 'DESCARTADA' }),
        await deB({ estado: 'ELIMINADA' }),
      ];
      const visibles = [await deA({ estado: 'VISIBLE' }), await deB({ estado: 'VISIBLE' })];
      const recientes = [await deA({ estado: 'SUBIENDO', creadaEn: hace(2) })];

      await Promise.all([vuelta(), vuelta()]);

      for (const foto of vencidas) {
        const academia = foto.academiaId;
        expect((await estado(academia, foto)).estado).toBe('DESCARTADA');
      }
      for (const foto of [...vencidas, ...pendientes]) {
        expect(noExisteNinguno(foto), `${foto.estado}: sus archivos se borraron`).toBe(true);
        expect((await estado(foto.academiaId, foto)).archivos_borrados_en).not.toBeNull();
      }
      for (const foto of [...visibles, ...recientes]) expect(existenLosDos(foto)).toBe(true);
      expect((await estado(A(), recientes[0]!)).estado).toBe('SUBIENDO');
      expect(
        lineasJson(lineas).filter((l) => typeof l['level'] === 'number' && l['level'] >= 50),
        'ningún error',
      ).toEqual([]);
      expect(lineas.join('\n')).not.toMatch(/40P01|deadlock|interbloqueo/i);
    });
  });

  describe('A y B: cada vuelta solo toca filas y archivos de su academia', () => {
    it('con pendientes en las dos academias, toda llamada al almacén lleva una clave de la academia de la fila, y las dos quedan limpias', async () => {
      const pendientesA = [await deA({ estado: 'ELIMINADA' }), await deA({ estado: 'SUBIENDO', creadaEn: hace(45) })];
      const pendientesB = [await deB({ estado: 'DESCARTADA' }), await deB({ estado: 'ELIMINADA' })];
      fallos.llamadas.length = 0;

      await vuelta();

      const borrados = fallos.llamadas.filter((llamada) => llamada.operacion === 'borrar');
      expect(borrados).toHaveLength(8);
      for (const llamada of borrados) {
        expect(
          llamada.clave.startsWith(`academias/${llamada.academiaId}/`),
          `${llamada.academiaId} borró ${llamada.clave}`,
        ).toBe(true);
      }
      for (const foto of [...pendientesA, ...pendientesB]) expect(noExisteNinguno(foto)).toBe(true);
    });

    it('si el borrado falla solo en una academia, la otra se limpia igual (el fallo de una no detiene a las demás)', async () => {
      const pendienteA = await deA({ estado: 'ELIMINADA' });
      const pendienteB = await deB({ estado: 'ELIMINADA' });
      fallos.alBorrar = (academiaId) => {
        if (academiaId === A()) return Promise.reject(new Error('el almacén de A no responde'));
        return Promise.resolve();
      };

      await vuelta();

      expect(existenLosDos(pendienteA), 'A quedó pendiente').toBe(true);
      expect((await estado(A(), pendienteA)).archivos_borrados_en).toBeNull();
      expect(noExisteNinguno(pendienteB), 'B se limpió').toBe(true);
      expect((await estado(B(), pendienteB)).archivos_borrados_en).not.toBeNull();
    });

    it('una academia suspendida no se procesa (sus pendientes siguen) y se limpia cuando se reactiva; la activa se limpia igual', async () => {
      const pendienteA = await deA({ estado: 'ELIMINADA' });
      const pendienteB = await deB({ estado: 'ELIMINADA' });
      const vencidaB = await deB({ estado: 'SUBIENDO', creadaEn: hace(60) });
      await fijarEstadoDeAcademia(B(), 'SUSPENDIDA');

      await vuelta();

      expect(noExisteNinguno(pendienteA), 'A se limpió').toBe(true);
      expect(existenLosDos(pendienteB), 'B suspendida: sus archivos siguen').toBe(true);
      expect((await estado(B(), pendienteB)).archivos_borrados_en).toBeNull();
      expect((await estado(B(), vencidaB)).estado, 'B suspendida: su SUBIENDO no se descarta').toBe('SUBIENDO');

      await fijarEstadoDeAcademia(B(), 'ACTIVA');
      await vuelta();

      expect(noExisteNinguno(pendienteB), 'B reactivada: se limpia').toBe(true);
      expect((await estado(B(), vencidaB)).estado).toBe('DESCARTADA');
      expect(noExisteNinguno(vencidaB)).toBe(true);
    });
  });

  describe('no escribe auditoría ni toca otras tablas', () => {
    it('la auditoría de las dos academias y todas las tablas menos multimedia quedan iguales después de varias vueltas con trabajo', async () => {
      await deA({ estado: 'ELIMINADA' });
      await deB({ estado: 'SUBIENDO', creadaEn: hace(45) });
      const auditoriaA = await leerAuditoriaDeAcademia(A());
      const auditoriaB = await leerAuditoriaDeAcademia(B());
      const antes = sinTablas(await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]), ['multimedia']);

      await vuelta();
      await vuelta();

      expect(await leerAuditoriaDeAcademia(A())).toEqual(auditoriaA);
      expect(await leerAuditoriaDeAcademia(B())).toEqual(auditoriaB);
      expect(sinTablas(await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]), ['multimedia'])).toEqual(antes);
    });
  });
});

describe('la tarea de limpieza se programa solo con TAREAS_PROGRAMADAS=activas (criterio 25)', () => {
  let app: NestExpressApplication | undefined;
  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  function trabajos(aplicacion: NestExpressApplication): Map<string, unknown> {
    try {
      return aplicacion.get(SchedulerRegistry).getCronJobs();
    } catch {
      // Sin `ScheduleModule` no hay registro de tareas: ninguna tarea programada.
      return new Map();
    }
  }

  it('con inactivas no hay ninguna tarea programada ni se llama a la limpieza al arrancar', async () => {
    const limpiar = vi.fn().mockResolvedValue(undefined);
    const Limpieza = await claseDelServicioDeLimpieza();
    app = await crearAppDePruebas({
      ajustar: (constructor) => constructor.overrideProvider(Limpieza).useValue({ limpiar }),
    });
    await app.init();

    expect(trabajos(app).size).toBe(0);
    expect(limpiar).not.toHaveBeenCalled();
  });

  it(`con activas existe la tarea ${NOMBRE_DE_LA_TAREA_DE_LIMPIEZA}, corre cada 15 minutos y una vez al arrancar (las otras tareas se reemplazan por dobles)`, async () => {
    const limpiar = vi.fn().mockResolvedValue(undefined);
    const registrarFaltas = vi.fn().mockResolvedValue(new Map());
    const cerrar = vi.fn().mockResolvedValue(new Map());
    const Limpieza = await claseDelServicioDeLimpieza();
    const CierreDeMesService = await cargarClaseDeCierre();
    app = await crearAppDePruebas({
      variables: { TAREAS_PROGRAMADAS: 'activas' },
      ajustar: (constructor) =>
        constructor
          .overrideProvider(Limpieza)
          .useValue({ limpiar })
          .overrideProvider(FaltasService)
          .useValue({ registrarFaltas })
          .overrideProvider(CierreDeMesService)
          .useValue({ cerrar }),
    });
    await app.init();

    const programadas = trabajos(app);
    expect([...programadas.keys()]).toContain(NOMBRE_DE_LA_TAREA_DE_LIMPIEZA);
    await vi.waitFor(() => expect(limpiar).toHaveBeenCalledTimes(1));
    const trabajo = app.get(SchedulerRegistry).getCronJob(NOMBRE_DE_LA_TAREA_DE_LIMPIEZA);
    const proximas = trabajo.nextDates(3).map((fecha) => fecha.toMillis());
    expect(proximas[1]! - proximas[0]!, 'cada 15 minutos').toBe(15 * MINUTO);
    expect(proximas[2]! - proximas[1]!, 'cada 15 minutos').toBe(15 * MINUTO);
    expect(new Date(proximas[0]!).getUTCSeconds(), 'en el segundo 0').toBe(0);
  });
});
