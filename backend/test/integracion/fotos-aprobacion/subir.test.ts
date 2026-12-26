// spec: 041-entrenador-aprobaciones (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { actualizarUsuario } from '../../utilidades/usuarios';
import { type AppCarnet, cambiarAlumno, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { AHORA_012, crearAlumnoDe012 } from '../../utilidades/escenario-entrenador';
import {
  archivosDeMultimedia,
  crearAlumnoDe014,
  exigirModeloDe041b,
  galeriaDe,
  idsDe,
  listaDe,
  multimediaDe,
  RUTA_MI_GALERIA,
  rutaArchivo,
  rutaLista,
  rutaMiArchivo,
  sembrarConsentimientoImagen,
  subirMultimedia,
  subirYAceptar,
} from '../../utilidades/escenario-multimedia';
import { cambiarHorario } from '../../utilidades/escenario-horario';
import { codigoDe, instantaneaDeTodasLasTablas } from '../../utilidades/escenario-panel';
import { AlmacenDeFallosDePrueba } from '../../utilidades/inscripciones-005b';
import { type Escenario041b, escenario041b, fotoDeE1 } from '../../utilidades/fotos-041b';

// Criterio 39 de la 041b (crítico, HU-22): un entrenador sube fotos de cualquier alumno visible y quedan `PENDIENTE`; las del administrador quedan `VISIBLE` al instante, con él como quien resolvió. Lo demás de los criterios 9 a 16 de la 014 no cambia: consentimiento antes y después de guardar, dos pasos, y reintento con la misma clave
// (200 con la suya pendiente o aprobada; 409 `CLAVE_YA_USADA` si se rechazó). La confirmación incierta (`PENDIENTE` cuenta como confirmada) está en `multimedia/subida-en-dos-pasos`, y la recodificación sin metadatos, en `multimedia/subida-recodificacion` (las ajusta la 041b).
// Lecturas elegidas: la respuesta de la subida no se compara por claves (la spec solo suma `estado` a la lista); en el reintento de una ya aprobada o pendiente, el 200 trae el mismo id; entre los dos pasos, si el alumno deja de ser visible para el entrenador (`INACTIVO`) la subida es 404 y queda `DESCARTADA`; si solo cambia de clase, se confirma `PENDIENTE` (ya no depende de la clase).

describe('subir una foto con aprobación (criterio 39 de la 041b)', () => {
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
    fallos.alGuardar = undefined;
    fallos.alBorrar = undefined;
    fallos.fallarGuardar = false;
    fallos.fallarBorrar = false;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => e.esc.e.A.id;
  const filas = () => multimediaDe(A(), e.x.alumnoId);
  const subir = (cookie: string = e.sesiones.e1, opciones: { clave?: string; alumnoId?: string } = {}) =>
    subirMultimedia(ctx, opciones.alumnoId ?? e.x.alumnoId, { cookie, clave: opciones.clave, plazoMs: 25_000 });
  const estadoDelFilas = async () => (await filas()).map((fila) => fila.estado);

  describe('quién queda pendiente y quién visible', () => {
    it('un entrenador sube de un alumno que no es de sus clases: 201, PENDIENTE y sin resolver', async () => {
      const respuesta = await subir();

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      const [fila] = await filas();
      expect(fila).toMatchObject({
        estado: 'PENDIENTE',
        subido_por: e.esc.E1.id,
        anio: 2026,
        mes: 11,
        resuelta_por: null,
        resuelta_en: null,
        motivo_rechazo: null,
      });
      expect(await filas()).toHaveLength(1);
    });

    it('de un alumno de sus clases también queda PENDIENTE', async () => {
      const respuesta = await subir(e.sesiones.e1, { alumnoId: e.otro.alumnoId });

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      expect((await multimediaDe(A(), e.otro.alumnoId)).map((f) => f.estado)).toEqual(['PENDIENTE']);
    });

    it('la familia no la ve: ni en la galería ni por el id; el autor y recepción sí', async () => {
      const foto = await subirYAceptar(ctx, e.x.alumnoId, e.sesiones.e1);

      expect(idsDe(galeriaDe(await ctx.http.get(RUTA_MI_GALERIA, { cookie: e.x.cookie })))).toEqual([]);
      const delAlumno = await ctx.http.get(rutaMiArchivo(foto.id), { cookie: e.x.cookie });
      expect([delAlumno.status, codigoDe(delAlumno)]).toEqual([404, 'NO_ENCONTRADO']);
      for (const cookie of [e.sesiones.e1, e.sesiones.secretaria, e.sesiones.admin]) {
        const lista = listaDe(await ctx.http.get(rutaLista(e.x.alumnoId), { cookie }));
        expect(idsDe(lista)).toEqual([foto.id]);
        expect((await ctx.http.get(rutaArchivo(foto.id), { cookie })).status).toBe(200);
      }
    });

    it('la del administrador queda VISIBLE al instante, resuelta por él ahora, y la familia la ve', async () => {
      const foto = await subirYAceptar(ctx, e.x.alumnoId, e.sesiones.admin);

      const [fila] = await filas();
      expect(fila).toMatchObject({ estado: 'VISIBLE', resuelta_por: e.esc.e.adminA.id, motivo_rechazo: null });
      expect(fila!.resuelta_en?.toISOString()).toBe(AHORA_012.toISOString());
      expect(idsDe(galeriaDe(await ctx.http.get(RUTA_MI_GALERIA, { cookie: e.x.cookie })))).toEqual([foto.id]);
    });

    it('sube de un alumno con la mensualidad vencida: 201 PENDIENTE', async () => {
      const vencido = await crearAlumnoDe014(e.esc, {
        claseIds: [e.esc.c2.id],
        mes: { anio: 2026, mes: 10 },
        matricula: 'FINALIZADA',
        estadoDelAlumno: 'ALUMNO_VENCIDO',
        nombres: 'Vera',
        apellidos: 'VencidaZq',
      });
      ctx.reloj.fijar(AHORA_012);

      const respuesta = await subir(e.sesiones.e1, { alumnoId: vencido.alumnoId });

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      expect((await multimediaDe(A(), vencido.alumnoId)).map((f) => f.estado)).toEqual(['PENDIENTE']);
    });
  });

  describe('a quién no puede subir', () => {
    it('INACTIVO, CLIENTE, de otra academia e id inexistente son 404 sin escribir ni dejar archivos; el administrador de un INACTIVO sigue en 409', async () => {
      const cliente = await crearAlumnoDe012(e.esc, { claseIds: [e.esc.c1.id], estadoDelAlumno: 'CLIENTE' });
      const inactivo = await crearAlumnoDe012(e.esc, { claseIds: [e.esc.c1.id], estadoDelAlumno: 'INACTIVO' });
      const control = await subir();
      expect(control.status, 'control: a un alumno visible sí se sube').toBe(201);
      const antes = {
        tablas: await instantaneaDeTodasLasTablas([e.esc.e.A, e.esc.e.B]),
        archivos: archivosDeMultimedia(ctx.raiz, A()),
      };

      for (const alumnoId of [cliente.alumnoId, inactivo.alumnoId, e.xB.alumnoId, randomUUID()]) {
        const respuesta = await subir(e.sesiones.e1, { alumnoId });
        expect([respuesta.status, codigoDe(respuesta)], `${alumnoId}: ${respuesta.texto.slice(0, 160)}`).toEqual([
          404,
          'NO_ENCONTRADO',
        ]);
      }
      const delAdmin = await subir(e.sesiones.admin, { alumnoId: inactivo.alumnoId });
      expect([delAdmin.status, codigoDe(delAdmin)]).toEqual([409, 'ALUMNO_INACTIVO']);

      expect(await instantaneaDeTodasLasTablas([e.esc.e.A, e.esc.e.B])).toEqual(antes.tablas);
      expect(archivosDeMultimedia(ctx.raiz, A())).toEqual(antes.archivos);
    });

    it('sin consentimiento de imagen, un entrenador que no tiene al alumno en clase recibe 409 sin escribir', async () => {
      await sembrarConsentimientoImagen(e.x, {
        origen: 'RECEPCION',
        registradoPor: e.esc.e.secretariaA.id,
        aceptado: false,
        aceptadoEn: AHORA_012,
      });

      const respuesta = await subir();

      expect([respuesta.status, codigoDe(respuesta)]).toEqual([409, 'SIN_CONSENTIMIENTO_DE_IMAGEN']);
      expect(await filas()).toEqual([]);
      expect(archivosDeMultimedia(ctx.raiz, A())).toEqual([]);
    });
  });

  describe('entre la reserva y la confirmación', () => {
    const entremedio = (cambiar: () => Promise<unknown>) => {
      let llamadas = 0;
      fallos.alGuardar = async () => {
        llamadas += 1;
        if (llamadas === 2) await cambiar();
      };
    };
    const sinArchivos = () =>
      vi.waitFor(() => expect(archivosDeMultimedia(ctx.raiz, A())).toEqual([]), { timeout: 3000, interval: 25 });

    it('si la clase del alumno cambia, se confirma igual como PENDIENTE (ya no depende de la clase)', async () => {
      // Con el plan de una clase: el cambio a [c2] es válido.
      const alumno = await crearAlumnoDe014(e.esc, { claseIds: [e.esc.c1.id], plan: e.esc.planUno });
      entremedio(async () => {
        const cambio = await cambiarHorario(ctx, e.sesiones.secretaria, alumno.matriculaId, [e.esc.c2.id], {
          motivo: 'El alumno pidió otro horario',
        });
        expect(cambio.status, cambio.texto.slice(0, 300)).toBe(200);
      });

      const respuesta = await subir(e.sesiones.e1, { alumnoId: alumno.alumnoId });

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      expect((await multimediaDe(A(), alumno.alumnoId)).map((f) => f.estado)).toEqual(['PENDIENTE']);
    });

    it('si el alumno pasa a INACTIVO, el entrenador recibe 404, la fila queda DESCARTADA y sin archivos', async () => {
      entremedio(() => cambiarAlumno(A(), e.x.alumnoId, { estado: 'INACTIVO' }));

      const respuesta = await subir();

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([404, 'NO_ENCONTRADO']);
      expect(await estadoDelFilas()).toEqual(['DESCARTADA']);
      await sinArchivos();
    });

    it('si se desactiva la cuenta del entrenador, 401, DESCARTADA y sin archivos', async () => {
      entremedio(() => actualizarUsuario(A(), e.esc.E1.id, { estado: 'INACTIVO' }));

      const respuesta = await subir();

      expect([respuesta.status, codigoDe(respuesta)]).toEqual([401, 'NO_AUTENTICADO']);
      expect(await estadoDelFilas()).toEqual(['DESCARTADA']);
      await sinArchivos();
    });
  });

  describe('el reintento con la misma clave', () => {
    const segundoIntento = async (clave: string, alumnoId = e.x.alumnoId, cookie = e.sesiones.e1) =>
      subir(cookie, { clave, alumnoId });

    it.each(['PENDIENTE', 'VISIBLE'] as const)(
      'con la suya %s: 200 con la misma foto, sin escribir',
      async (estado) => {
        const clave = randomUUID();
        const foto = await fotoDeE1(ctx, e, estado, { claveIdempotencia: clave });
        const antes = await instantaneaDeTodasLasTablas([e.esc.e.A]);

        const respuesta = await segundoIntento(clave);

        expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
        expect((respuesta.body as { multimedia: { id: string } }).multimedia.id).toBe(foto.id);
        expect(await instantaneaDeTodasLasTablas([e.esc.e.A])).toEqual(antes);
      },
    );

    it.each(['RECHAZADA', 'ELIMINADA'] as const)(
      'con la suya %s: 409 CLAVE_YA_USADA, sin fila nueva ni archivos',
      async (estado) => {
        const clave = randomUUID();
        await fotoDeE1(ctx, e, estado, { claveIdempotencia: clave, conArchivos: false });
        const antes = await instantaneaDeTodasLasTablas([e.esc.e.A]);

        const respuesta = await segundoIntento(clave);

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([409, 'CLAVE_YA_USADA']);
        expect(await instantaneaDeTodasLasTablas([e.esc.e.A])).toEqual(antes);
        expect(archivosDeMultimedia(ctx.raiz, A())).toEqual([]);
      },
    );

    it('dos veces seguidas: 201 y 200 con la misma foto y una sola fila PENDIENTE', async () => {
      const clave = randomUUID();

      const primera = await segundoIntento(clave);
      const segunda = await segundoIntento(clave);

      expect([primera.status, segunda.status], segunda.texto.slice(0, 300)).toEqual([201, 200]);
      expect((segunda.body as { multimedia: { id: string } }).multimedia.id).toBe(
        (primera.body as { multimedia: { id: string } }).multimedia.id,
      );
      expect(await estadoDelFilas()).toEqual(['PENDIENTE']);
    });

    it('la misma clave para otro alumno es 409 CLAVE_YA_USADA', async () => {
      const clave = randomUUID();
      await fotoDeE1(ctx, e, 'PENDIENTE', { claveIdempotencia: clave });

      const respuesta = await segundoIntento(clave, e.otro.alumnoId);

      expect([respuesta.status, codigoDe(respuesta)]).toEqual([409, 'CLAVE_YA_USADA']);
    });
  });
});
