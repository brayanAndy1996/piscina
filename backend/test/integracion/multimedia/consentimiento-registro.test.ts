// spec: 014-multimedia (pruebas protegidas)
// Ajustada por el ataque de la ronda 1 (spec 014-multimedia, criterios 24 y 33 y DT-24 y DT-27, aprobada por el orquestador el 30/11/2026): la revocación borra los archivos de las fotos `SUBIENDO` que descarta pero nunca anota su `archivos_borrados_en` (solo la tarea lo hace, pasado el margen del criterio 33), y `multimediaEliminada` cuenta solo las `VISIBLE` que pasaron a `ELIMINADA` (antes se aceptaba 1 o 2). Las `ELIMINADA` sí quedan anotadas cuando el borrado funciona. No se quitó ni se debilitó nada más.
// Actualizada por la 041b (spec 041-entrenador-aprobaciones, criterios 39 y 43; D-43): revocar elimina también las `PENDIENTE` y `multimediaEliminada` suma las dos; la foto que sube un entrenador queda `PENDIENTE`. No se quitó nada.)
import { VERSION_CONSENTIMIENTOS } from '@aquagestion/contratos';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { AHORA_012, type EscenarioDelEntrenador, sesionesDe012 } from '../../utilidades/escenario-entrenador';
import { sinTablas } from '../../utilidades/escenario-evaluaciones';
import {
  archivosDeMultimedia,
  CLAVES_DEL_CONSENTIMIENTO,
  CLAVES_DEL_VIGENTE,
  type ConsentimientoApi,
  consentimientoDe,
  crearAlumnoDe014,
  cuerpoConsentimiento,
  exigirFuncionalidadDe014,
  exigirModeloDe041b,
  fotoPorId,
  leerConsentimientosDeImagen,
  multimediaDe,
  prepararEscenarioDeMultimedia,
  rutaConsentimiento,
  sembrarConsentimientoImagen,
  sembrarFoto,
  subirMultimedia,
  type VigenteApi,
} from '../../utilidades/escenario-multimedia';
import { codigoDe, instantaneaDeTodasLasTablas, pedirCrudo } from '../../utilidades/escenario-panel';

// Criterios 23 y 24 (crítico el 24; D-07, RNF-05, Ley 29733, DR-5, DR-6), registrar una autorización o una revocación: `POST /api/alumnos/{id}/consentimiento-imagen` con `{ aceptado }` (estricto), en una transacción: `bloquearActorVigente` → la fila del alumno `FOR UPDATE` → «ahora» → el vigente. Si `aceptado` es igual al vigente (o es `false` sin vigente), responde 200 con `{ vigente }` sin escribir. Si no, inserta una fila de `consentimientos`
// (`tipo = 'IMAGEN'`, `solicitud_id` nulo, `registrado_por` el actor, `version` la vigente de `VERSION_CONSENTIMIENTOS`, IP, `aceptado`, `otorgado_por` `APODERADO` si es menor y `TITULAR` si no, `aceptado_en` posterior al del vigente, DT-12), escribe una sola entrada `CONSENTIMIENTO_IMAGEN_REGISTRADO` (`datosAntes: { aceptado }` o `null`, `datosDespues: { aceptado, otorgadoPor, multimediaEliminada }`)
// y responde 201 con `{ vigente }`. Revocar (`aceptado: false` con un vigente aceptado), en la misma transacción, pasa todas las fotos `VISIBLE` del alumno a `ELIMINADA` (con el actor como `eliminada_por`) y las `SUBIENDO` a `DESCARTADA`, y `multimediaEliminada` es la cantidad; después de confirmar borra sus archivos como el criterio 21. Un alumno `INACTIVO` se acepta. 404 como el criterio 23.
// Criterio 23 (obligatoria): `GET …/consentimiento-imagen` responde `{ esMenor, vigente }` (`vigente`: `aceptado`, `otorgadoPor`, `origen` y `registradoEn`, o `null`), sin IP, versión ni quién lo registró.
// Lecturas estrictas elegidas: «hoy» es el 15/11/2026 de Lima (reloj fijo), así que la persona nacida el 15/11/2008 ya cumplió 18 (adulta, `TITULAR`) y la nacida el 16/11/2008 los cumple mañana (menor, `APODERADO`); `aceptado_en` es `max(ahora, vigente + 1 ms)` (DT-12), con lo que dos registros seguidos con el reloj fijo quedan en orden estricto; `multimediaEliminada` cuenta las fotos `VISIBLE` que pasaron a `ELIMINADA`;
// la revocación escribe solo la entrada del consentimiento (no una por foto); `registradoEn` es el `aceptado_en` de la fila vigente; los archivos se borran después de confirmar (espera de hasta 3 segundos).

describe('registrar una autorización o una revocación de uso de imagen (criterios 23 y 24)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeMultimedia(ctx);
    sesiones = sesionesDe012(ctx, esc);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const alumnoDe = async (
    opciones: Parameters<typeof crearAlumnoDe014>[1] = { claseIds: [esc.c1.id] },
  ): Promise<AlumnoDeAsistencia> => {
    const alumno = await crearAlumnoDe014(esc, { nombres: 'Ana', apellidos: 'RegistroImagenZq', ...opciones });
    await exigirFuncionalidadDe014(ctx);
    return alumno;
  };
  const registrar = (alumnoId: string, aceptado: boolean, cookie: string = sesiones.secretaria) =>
    pedirCrudo(ctx.app, 'POST', rutaConsentimiento(alumnoId), { cookie, cuerpo: cuerpoConsentimiento(aceptado) });
  const consultar = (alumnoId: string, cookie: string = sesiones.secretaria) =>
    pedirCrudo(ctx.app, 'GET', rutaConsentimiento(alumnoId), { cookie });
  const auditoria = () => leerAuditoriaDeAcademia(A(), 'CONSENTIMIENTO_IMAGEN_REGISTRADO');
  const instantaneaSin = async (tablas: readonly string[]) =>
    sinTablas(await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]), tablas);
  const vigenteDe = (respuesta: { body: unknown }): VigenteApi | null =>
    (respuesta.body as { vigente: VigenteApi | null }).vigente;

  describe('registrar una autorización', () => {
    it('sobre un alumno sin consentimiento: 201 con el vigente, una fila de recepción con todo lo que dice la spec y una sola entrada de auditoría', async () => {
      const alumno = await alumnoDe({ claseIds: [esc.c1.id], imagen: 'ninguna' });

      const respuesta = await registrar(alumno.alumnoId, true);

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      const vigente = vigenteDe(respuesta)!;
      expect(Object.keys(respuesta.body ?? {})).toEqual(['vigente']);
      expect(Object.keys(vigente).sort()).toEqual(CLAVES_DEL_VIGENTE);
      expect(vigente).toMatchObject({ aceptado: true, otorgadoPor: 'TITULAR', origen: 'RECEPCION' });
      const filas = await leerConsentimientosDeImagen(A(), alumno.alumnoId);
      expect(filas).toHaveLength(1);
      expect(filas[0]).toMatchObject({
        tipo: 'IMAGEN',
        solicitud_id: null,
        registrado_por: esc.e.secretariaA.id,
        version: VERSION_CONSENTIMIENTOS,
        aceptado: true,
        otorgado_por: 'TITULAR',
      });
      expect(filas[0]?.ip, 'la IP de la petición').not.toBeNull();
      expect(filas[0]?.aceptado_en.getTime()).toBe(AHORA_012.getTime());
      expect(new Date(vigente.registradoEn).getTime(), 'registradoEn es el aceptado_en de la fila').toBe(
        filas[0]!.aceptado_en.getTime(),
      );
      const entradas = await auditoria();
      expect(entradas).toHaveLength(1);
      expect(entradas[0]).toMatchObject({
        entidad: 'consentimientos',
        actor_tipo: 'USUARIO',
        actor_id: esc.e.secretariaA.id,
        datos_antes: null,
        datos_despues: { aceptado: true, otorgadoPor: 'TITULAR', multimediaEliminada: 0 },
      });
    });

    it.each([
      ['la secretaria', 'secretaria', () => esc.e.secretariaA],
      ['el administrador', 'admin', () => esc.e.adminA],
    ] as const)(
      '%s la registra y queda a su nombre (registrado_por y actor de la auditoría)',
      async (_nombre, quien, actor) => {
        const alumno = await alumnoDe({ claseIds: [esc.c1.id], imagen: 'rechazada' });

        const respuesta = await registrar(alumno.alumnoId, true, sesiones[quien]);

        expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
        const filas = await leerConsentimientosDeImagen(A(), alumno.alumnoId);
        expect(filas.map((fila) => fila.aceptado)).toEqual([false, true]);
        expect(filas[1]?.registrado_por).toBe(actor().id);
        expect((await auditoria())[0]).toMatchObject({
          actor_id: actor().id,
          datos_antes: { aceptado: false },
        });
      },
    );

    it('no toca ninguna otra tabla (alumnos, fichas, solicitudes, matrículas, pagos, multimedia): solo consentimientos y auditoría', async () => {
      const alumno = await alumnoDe({ claseIds: [esc.c1.id], imagen: 'ninguna' });
      await sembrarFoto(ctx, { academiaId: A(), alumnoId: alumno.alumnoId, subidoPor: esc.E1.id });
      const antes = await instantaneaSin(['consentimientos', 'auditoria']);

      const respuesta = await registrar(alumno.alumnoId, true);

      expect(respuesta.status).toBe(201);
      expect(await instantaneaSin(['consentimientos', 'auditoria'])).toEqual(antes);
    });

    it('un alumno INACTIVO se acepta', async () => {
      const alumno = await alumnoDe({ claseIds: [esc.c1.id], imagen: 'ninguna', estadoDelAlumno: 'INACTIVO' });

      const respuesta = await registrar(alumno.alumnoId, true);

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      expect(await leerConsentimientosDeImagen(A(), alumno.alumnoId)).toHaveLength(1);
    });

    it.each([
      ['un adulto', { fechaNacimiento: '1995-05-20' }, 'TITULAR', false],
      ['un menor con apoderado', { conApoderado: true, fechaNacimiento: '2014-03-10' }, 'APODERADO', true],
      ['quien cumplió 18 hoy (15/11/2008)', { conApoderado: true, fechaNacimiento: '2008-11-15' }, 'TITULAR', false],
      ['quien cumple 18 mañana (16/11/2008)', { conApoderado: true, fechaNacimiento: '2008-11-16' }, 'APODERADO', true],
    ] as const)('para %s, otorgado_por es %s', async (_nombre, datos, otorgadoPor, esMenor) => {
      const alumno = await alumnoDe({ claseIds: [esc.c1.id], imagen: 'ninguna', ...datos });

      const consulta = consentimientoDe(await consultar(alumno.alumnoId));
      const respuesta = await registrar(alumno.alumnoId, true);

      expect(consulta.esMenor).toBe(esMenor);
      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      expect(vigenteDe(respuesta)?.otorgadoPor).toBe(otorgadoPor);
      expect((await leerConsentimientosDeImagen(A(), alumno.alumnoId))[0]?.otorgado_por).toBe(otorgadoPor);
    });
  });

  describe('repetir lo vigente no escribe', () => {
    it('aceptado = true con un vigente aceptado: 200 con { vigente } sin escribir nada ni auditar', async () => {
      const alumno = await alumnoDe();
      const antes = await instantaneaSin([]);

      const respuesta = await registrar(alumno.alumnoId, true);

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
      expect(vigenteDe(respuesta)).toMatchObject({ aceptado: true, origen: 'INSCRIPCION' });
      expect(await instantaneaSin([])).toEqual(antes);
      expect(await auditoria()).toEqual([]);
    });

    it('aceptado = false sin ningún vigente: 200 con { vigente: null } sin escribir', async () => {
      const alumno = await alumnoDe({ claseIds: [esc.c1.id], imagen: 'ninguna' });
      const antes = await instantaneaSin([]);

      const respuesta = await registrar(alumno.alumnoId, false);

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
      expect(respuesta.body).toEqual({ vigente: null });
      expect(await instantaneaSin([])).toEqual(antes);
    });

    it('aceptado = false con un vigente que ya es false: 200 sin escribir; y dos clics seguidos escriben una sola fila', async () => {
      const alumno = await alumnoDe({ claseIds: [esc.c1.id], imagen: 'rechazada' });
      const antes = await instantaneaSin([]);

      const respuesta = await registrar(alumno.alumnoId, false);
      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
      expect(await instantaneaSin([])).toEqual(antes);

      const otra = await alumnoDe({ claseIds: [esc.c1.id], imagen: 'ninguna' });
      const primero = await registrar(otra.alumnoId, true);
      const segundo = await registrar(otra.alumnoId, true);
      expect([primero.status, segundo.status]).toEqual([201, 200]);
      expect(await leerConsentimientosDeImagen(A(), otra.alumnoId)).toHaveLength(1);
      expect(await auditoria()).toHaveLength(1);
    });
  });

  describe('revocar', () => {
    it('con un vigente aceptado y tres fotos visibles: 201, la fila aceptado = false, las tres pasan a ELIMINADA con el actor, multimediaEliminada = 3, una sola auditoría y los archivos se borran; las de otro alumno no se tocan', async () => {
      const alumno = await alumnoDe({ claseIds: [esc.c1.id, esc.c2.id], plan: esc.planDos, clasesTotales: 8 });
      const otro = await alumnoDe();
      const fotos = [
        await sembrarFoto(ctx, { academiaId: A(), alumnoId: alumno.alumnoId, subidoPor: esc.E1.id }),
        await sembrarFoto(ctx, { academiaId: A(), alumnoId: alumno.alumnoId, subidoPor: esc.E2.id }),
        await sembrarFoto(ctx, { academiaId: A(), alumnoId: alumno.alumnoId, subidoPor: esc.e.adminA.id }),
      ];
      const yaEliminada = await sembrarFoto(ctx, {
        academiaId: A(),
        alumnoId: alumno.alumnoId,
        subidoPor: esc.E1.id,
        estado: 'ELIMINADA',
      });
      const deOtro = await sembrarFoto(ctx, { academiaId: A(), alumnoId: otro.alumnoId, subidoPor: esc.E1.id });
      const eliminadaAntes = await fotoPorId(A(), yaEliminada.id);

      const respuesta = await registrar(alumno.alumnoId, false);

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      expect(vigenteDe(respuesta)).toMatchObject({ aceptado: false, origen: 'RECEPCION' });
      const filas = await leerConsentimientosDeImagen(A(), alumno.alumnoId);
      expect(filas.map((fila) => fila.aceptado)).toEqual([true, false]);
      expect(filas[1]).toMatchObject({
        registrado_por: esc.e.secretariaA.id,
        solicitud_id: null,
        version: VERSION_CONSENTIMIENTOS,
      });
      for (const foto of fotos) {
        const despues = (await fotoPorId(A(), foto.id))!;
        expect(despues.estado, foto.id).toBe('ELIMINADA');
        expect(despues.eliminada_por).toBe(esc.e.secretariaA.id);
        expect(despues.eliminada_en?.getTime()).toBe(AHORA_012.getTime());
      }
      expect(await fotoPorId(A(), yaEliminada.id), 'la ya eliminada no cambia').toEqual(eliminadaAntes);
      expect((await fotoPorId(A(), deOtro.id))?.estado, 'las de otro alumno no se tocan').toBe('VISIBLE');
      const entradas = await auditoria();
      expect(entradas).toHaveLength(1);
      expect(entradas[0]).toMatchObject({
        datos_antes: { aceptado: true },
        datos_despues: { aceptado: false, otorgadoPor: 'TITULAR', multimediaEliminada: 3 },
      });
      expect(
        await leerAuditoriaDeAcademia(A(), 'MULTIMEDIA_ELIMINADA'),
        'la revocación no escribe una entrada por foto',
      ).toEqual([]);
      await vi.waitFor(
        () => {
          const quedan = archivosDeMultimedia(ctx.raiz, A());
          for (const foto of fotos) {
            expect(quedan).not.toContain(foto.archivoClave);
            expect(quedan).not.toContain(foto.miniaturaClave);
          }
          expect(quedan, 'los archivos de la otra foto siguen').toEqual(
            expect.arrayContaining([deOtro.archivoClave, deOtro.miniaturaClave]),
          );
        },
        { timeout: 3000, interval: 25 },
      );
    });

    it('las fotos SUBIENDO del alumno pasan a DESCARTADA (con sus archivos borrados, pero sin anotar archivos_borrados_en: criterio 33) y ninguna queda visible ni reservada', async () => {
      const alumno = await alumnoDe();
      const visible = await sembrarFoto(ctx, { academiaId: A(), alumnoId: alumno.alumnoId, subidoPor: esc.E1.id });
      const reservada = await sembrarFoto(ctx, {
        academiaId: A(),
        alumnoId: alumno.alumnoId,
        subidoPor: esc.E1.id,
        estado: 'SUBIENDO',
      });

      const respuesta = await registrar(alumno.alumnoId, false);

      expect(respuesta.status).toBe(201);
      expect((await fotoPorId(A(), visible.id))?.estado).toBe('ELIMINADA');
      expect((await fotoPorId(A(), reservada.id))?.estado).toBe('DESCARTADA');
      const entrada = (await auditoria())[0]?.datos_despues as { multimediaEliminada: number };
      expect(
        entrada.multimediaEliminada,
        'cuentan las que pasaron a ELIMINADA (VISIBLE o PENDIENTE), no las SUBIENDO (DT-24)',
      ).toBe(1);
      await vi.waitFor(() => expect(archivosDeMultimedia(ctx.raiz, A())).toEqual([]), { timeout: 3000, interval: 25 });
      await vi.waitFor(
        async () =>
          expect((await fotoPorId(A(), visible.id))?.archivos_borrados_en, 'la ELIMINADA sí se anota').not.toBeNull(),
        { timeout: 3000, interval: 25 },
      );
      expect(
        (await fotoPorId(A(), reservada.id))?.archivos_borrados_en,
        'la revocación nunca anota el borrado de una DESCARTADA (criterio 33)',
      ).toBeNull();
    });

    it('041b, criterio 43: elimina también las PENDIENTE (multimediaEliminada suma las dos) y sus archivos; las RECHAZADA y las de otro alumno no se tocan', async () => {
      await exigirModeloDe041b();
      const alumno = await alumnoDe();
      const otro = await alumnoDe();
      const de = (alumnoId: string, subidoPor: string, estado: 'PENDIENTE' | 'RECHAZADA' | 'VISIBLE') =>
        sembrarFoto(ctx, { academiaId: A(), alumnoId, subidoPor, estado });
      const eliminadas = [
        await de(alumno.alumnoId, esc.E1.id, 'VISIBLE'),
        await de(alumno.alumnoId, esc.E1.id, 'PENDIENTE'),
        await de(alumno.alumnoId, esc.E2.id, 'PENDIENTE'),
      ];
      const rechazada = await de(alumno.alumnoId, esc.E1.id, 'RECHAZADA');
      const deOtro = await de(otro.alumnoId, esc.E1.id, 'PENDIENTE');
      const rechazadaAntes = await fotoPorId(A(), rechazada.id);

      const respuesta = await registrar(alumno.alumnoId, false);

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      for (const foto of eliminadas) {
        expect(await fotoPorId(A(), foto.id), foto.estado).toMatchObject({
          estado: 'ELIMINADA',
          eliminada_por: esc.e.secretariaA.id,
        });
      }
      expect(await fotoPorId(A(), rechazada.id), 'la rechazada no cambia').toEqual(rechazadaAntes);
      expect((await fotoPorId(A(), deOtro.id))?.estado).toBe('PENDIENTE');
      expect((await auditoria())[0]?.datos_despues).toMatchObject({ multimediaEliminada: 3 });
      await vi.waitFor(
        () => {
          const quedan = archivosDeMultimedia(ctx.raiz, A());
          for (const foto of eliminadas) expect(quedan).not.toContain(foto.archivoClave);
          expect(quedan).toContain(deOtro.archivoClave);
        },
        { timeout: 3000, interval: 25 },
      );
    });

    it('si el almacén falla al borrar, la respuesta no cambia (201) y las fotos quedan ELIMINADA con archivos_borrados_en nulo para la tarea', async () => {
      const falla = await crearAppCarnet({
        envolverAlmacen: (real) => ({
          guardar: (a, c, b, t) => real.guardar(a, c, b, t),
          leer: (a, c) => real.leer(a, c),
          borrar: () => Promise.reject(new Error('el almacén no responde')),
        }),
      });
      try {
        const e = await prepararEscenarioDeMultimedia(falla);
        const alumno = await crearAlumnoDe014(e, { claseIds: [e.c1.id], nombres: 'Ana', apellidos: 'AlmacenCaidoZq' });
        await exigirFuncionalidadDe014(falla);
        const foto = await sembrarFoto(falla, { academiaId: e.e.A.id, alumnoId: alumno.alumnoId, subidoPor: e.E1.id });
        const cookie = sesionesDe012(falla, e).secretaria;

        const respuesta = await pedirCrudo(falla.app, 'POST', rutaConsentimiento(alumno.alumnoId), {
          cookie,
          cuerpo: cuerpoConsentimiento(false),
        });

        expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
        const despues = (await multimediaDe(e.e.A.id, alumno.alumnoId)).find((fila) => fila.id === foto.id)!;
        expect(despues.estado).toBe('ELIMINADA');
        expect(despues.archivos_borrados_en).toBeNull();
      } finally {
        await falla.cerrarTodo();
      }
    });

    it('después de revocar no se puede subir (409 SIN_CONSENTIMIENTO_DE_IMAGEN); al autorizar de nuevo sí se puede, y las fotos borradas no vuelven', async () => {
      await exigirModeloDe041b();
      const alumno = await alumnoDe();
      const foto = await sembrarFoto(ctx, { academiaId: A(), alumnoId: alumno.alumnoId, subidoPor: esc.E1.id });
      await registrar(alumno.alumnoId, false);

      const rechazada = await subirMultimedia(ctx, alumno.alumnoId, { cookie: sesiones.e1 });
      const autorizada = await registrar(alumno.alumnoId, true);
      const nueva = await subirMultimedia(ctx, alumno.alumnoId, { cookie: sesiones.e1 });

      expect([rechazada.status, codigoDe(rechazada)]).toEqual([409, 'SIN_CONSENTIMIENTO_DE_IMAGEN']);
      expect(autorizada.status, autorizada.texto.slice(0, 300)).toBe(201);
      expect(nueva.status, nueva.texto.slice(0, 300)).toBe(201);
      expect((await fotoPorId(A(), foto.id))?.estado, 'la borrada no vuelve').toBe('ELIMINADA');
      expect((await multimediaDe(A(), alumno.alumnoId)).filter((fila) => fila.estado === 'PENDIENTE')).toHaveLength(1);
    });
  });

  describe('aceptado_en estricto (DT-12)', () => {
    it('con el reloj fijo, tres registros seguidos (autorizar, revocar, autorizar) quedan en orden estricto de aceptado_en y el último gana', async () => {
      const alumno = await alumnoDe({ claseIds: [esc.c1.id], imagen: 'ninguna' });

      for (const aceptado of [true, false, true]) {
        const respuesta = await registrar(alumno.alumnoId, aceptado);
        expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      }

      const filas = await leerConsentimientosDeImagen(A(), alumno.alumnoId);
      expect(filas.map((fila) => fila.aceptado)).toEqual([true, false, true]);
      const horas = filas.map((fila) => fila.aceptado_en.getTime());
      expect(horas[0]).toBe(AHORA_012.getTime());
      expect(horas[1]).toBeGreaterThan(horas[0]!);
      expect(horas[2]).toBeGreaterThan(horas[1]!);
      expect(consentimientoDe(await consultar(alumno.alumnoId)).vigente?.aceptado).toBe(true);
    });

    it('si el vigente tiene una hora posterior a «ahora» (por ejemplo, de una hora de reloj adelantada), la fila nueva queda un milisegundo después y es la vigente', async () => {
      const alumno = await alumnoDe({ claseIds: [esc.c1.id], imagen: 'ninguna' });
      const adelantada = new Date(AHORA_012.getTime() + 3_600_000);
      await sembrarConsentimientoImagen(alumno, {
        origen: 'RECEPCION',
        registradoPor: esc.e.secretariaA.id,
        aceptado: true,
        aceptadoEn: adelantada,
      });

      const respuesta = await registrar(alumno.alumnoId, false);

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      const filas = await leerConsentimientosDeImagen(A(), alumno.alumnoId);
      expect(filas).toHaveLength(2);
      expect(filas[1]?.aceptado).toBe(false);
      expect(filas[1]?.aceptado_en.getTime()).toBe(adelantada.getTime() + 1);
      expect(consentimientoDe(await consultar(alumno.alumnoId)).vigente?.aceptado, 'la revocación es la vigente').toBe(
        false,
      );
    });
  });

  describe('la consulta (criterio 23)', () => {
    it('sin consentimiento: { esMenor, vigente: null }; con el de la inscripción: origen INSCRIPCION; con el de recepción: origen RECEPCION; sin IP, versión ni quién lo registró', async () => {
      const sin = await alumnoDe({ claseIds: [esc.c1.id], imagen: 'ninguna' });
      const deInscripcion = await alumnoDe({ claseIds: [esc.c1.id] });
      const deRecepcion = await alumnoDe({ claseIds: [esc.c1.id], imagen: 'ninguna' });
      await registrar(deRecepcion.alumnoId, true);

      const consultaSin = await consultar(sin.alumnoId);
      const consultaInscripcion = await consultar(deInscripcion.alumnoId);
      const consultaRecepcion = await consultar(deRecepcion.alumnoId, sesiones.admin);

      expect(consentimientoDe(consultaSin)).toEqual({ esMenor: false, vigente: null });
      for (const respuesta of [consultaInscripcion, consultaRecepcion]) {
        const cuerpo: ConsentimientoApi = consentimientoDe(respuesta);
        expect(Object.keys(cuerpo).sort()).toEqual(CLAVES_DEL_CONSENTIMIENTO);
        expect(Object.keys(cuerpo.vigente ?? {}).sort()).toEqual(CLAVES_DEL_VIGENTE);
        expect(respuesta.texto).not.toMatch(/203\.0\.113|127\.0\.0\.1|::1|v1-prueba|2026-11-v1|registrad[oa]Por/);
        expect(respuesta.texto).not.toContain(esc.e.secretariaA.id);
      }
      expect(consentimientoDe(consultaInscripcion).vigente).toMatchObject({
        aceptado: true,
        otorgadoPor: 'TITULAR',
        origen: 'INSCRIPCION',
      });
      expect(consentimientoDe(consultaRecepcion).vigente).toMatchObject({ aceptado: true, origen: 'RECEPCION' });
    });
  });
});
