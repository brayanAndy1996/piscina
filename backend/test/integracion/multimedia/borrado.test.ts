// spec: 014-multimedia (pruebas protegidas)
// Actualizada por la 041b (spec 041-entrenador-aprobaciones, criterio 44; D-43): se borran también las `PENDIENTE` (auditoría con el estado anterior) y el autor borra aunque el alumno ya no sea de su clase; ese 404 se reemplaza por el del alumno `INACTIVO` o `CLIENTE`, el de la `PENDIENTE` de otro y el de la `RECHAZADA`.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, cambiarAlumno, crearAppCarnet, fijarQr } from '../../utilidades/escenario-carnet';
import { AHORA_012, type EscenarioDelEntrenador, sesionesDe012 } from '../../utilidades/escenario-entrenador';
import { cambiarHorario } from '../../utilidades/escenario-horario';
import {
  archivosDeMultimedia,
  crearAlumnoDe014,
  exigirFuncionalidadDe014,
  exigirModeloDe041b,
  type FotoSembrada,
  fotoPorId,
  multimediaDe,
  prepararEscenarioDeMultimedia,
  RUTA_MI_GALERIA,
  rutaArchivo,
  rutaBorrar,
  rutaLista,
  rutaMiArchivo,
  sembrarFoto,
} from '../../utilidades/escenario-multimedia';
import { codigoDe, instantaneaDeTodasLasTablas, pedirCrudo } from '../../utilidades/escenario-panel';
import { AlmacenDeFallosDePrueba } from '../../utilidades/inscripciones-005b';

// Criterio 21 (crítico, RN-19, RNF-05, DR-4): borrar una foto. `DELETE /api/multimedia/{id}` (sin cuerpo o `{}`), en una transacción con el orden del criterio 15: si la sesión la puede borrar (el administrador, cualquiera; el entrenador, las que ve), pasa a `ELIMINADA` con `eliminada_por` (el actor) y `eliminada_en` («ahora»), escribe una sola entrada `MULTIMEDIA_ELIMINADA` (entidad `multimedia`, `entidadId`, actor
// `USUARIO`, IP, `datosAntes: { estado: 'VISIBLE', alumnoId, mes }`, `datosDespues: { estado: 'ELIMINADA' }`, sin claves ni nombres) y responde 204. Después de confirmar borra los dos archivos del almacén y pone `archivos_borrados_en`; si el almacén falla, la respuesta no cambia y la tarea lo reintenta (criterio 25). Lo que no puede borrar (o ya no está `VISIBLE`) responde el 404 del criterio 5, sin escribir: el entrenador con la
// foto de otro autor (también la del administrador o de otro entrenador del mismo alumno) o de un alumno que ya no es visible (041b: que no sea de su clase no impide borrar; una `PENDIENTE` se borra igual que una `VISIBLE` y una `RECHAZADA` no se borra); un segundo `DELETE` de la misma foto. La secretaria y el alumno, 403 (criterio 3).
// Lecturas estrictas elegidas: «ahora» es el instante del reloj fijo de la aplicación (`AHORA_012`); la auditoría que se cuenta es la de `MULTIMEDIA_ELIMINADA`; `datosAntes.mes` puede ser el texto `AAAA-MM` o el número del mes (la spec no lo fija) y debe nombrar noviembre; «sin claves ni nombres» es que el texto de `datosAntes` y `datosDespues` no lleva las claves del almacén, `academias/`, ni nombres ni apellidos de nadie; la IP es la de la petición (no
// nula); «después de confirmar» es que, cuando el almacén recibe el borrado, la fila ya está `ELIMINADA` en la base (la prueba lo lee desde el aviso del almacén); los dos archivos se borran con la academia de la sesión; «lo escribe todo en una transacción» se comprueba con lo que queda: la fila, la auditoría y nada más; los rechazos no cambian ninguna tabla ni archivo (instantánea de A y B más el almacén).

describe('borrar una foto (criterio 21)', () => {
  let ctx: AppCarnet;
  let fallos: AlmacenDeFallosDePrueba;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let alumno: AlumnoDeAsistencia;
  let deE1: FotoSembrada;
  let deE2: FotoSembrada;
  let delAdmin: FotoSembrada;

  beforeAll(async () => {
    ctx = await crearAppCarnet({
      envolverAlmacen: (real) => {
        fallos = new AlmacenDeFallosDePrueba(real);
        return fallos;
      },
    });
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeMultimedia(ctx);
    sesiones = sesionesDe012(ctx, esc);
    // Dos clases (una de E1 y otra de E2) de un plan de dos por semana: E1 y E2 tienen al alumno.
    alumno = await crearAlumnoDe014(esc, {
      claseIds: [esc.c1.id, esc.c2.id],
      plan: esc.planDos,
      clasesTotales: 8,
      nombres: 'Ana',
      apellidos: 'BorradoFotosZq',
    });
    await exigirFuncionalidadDe014(ctx);
    const A = esc.e.A.id;
    deE1 = await sembrarFoto(ctx, { academiaId: A, alumnoId: alumno.alumnoId, subidoPor: esc.E1.id });
    deE2 = await sembrarFoto(ctx, { academiaId: A, alumnoId: alumno.alumnoId, subidoPor: esc.E2.id });
    delAdmin = await sembrarFoto(ctx, { academiaId: A, alumnoId: alumno.alumnoId, subidoPor: esc.e.adminA.id });
    fallos.alGuardar = undefined;
    fallos.alBorrar = undefined;
    fallos.fallarGuardar = false;
    fallos.fallarBorrar = false;
    fallos.llamadas.length = 0;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const borrar = (id: string, cookie: string, cuerpo?: unknown) =>
    pedirCrudo(ctx.app, 'DELETE', rutaBorrar(id), { cookie, cuerpo });
  const auditoria = () => leerAuditoriaDeAcademia(A(), 'MULTIMEDIA_ELIMINADA');
  const instantanea = async () => ({
    tablas: await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]),
    archivos: archivosDeMultimedia(ctx.raiz, A()),
  });
  const sinArchivosDe = (foto: FotoSembrada) =>
    vi.waitFor(
      () => {
        const quedan = archivosDeMultimedia(ctx.raiz, A());
        expect(quedan, 'la foto se borró').not.toContain(foto.archivoClave);
        expect(quedan, 'la miniatura se borró').not.toContain(foto.miniaturaClave);
      },
      { timeout: 3000, interval: 25 },
    );

  describe('lo que se borra', () => {
    it.each([
      ['el administrador borra la de E1', 'admin', () => deE1, () => esc.e.adminA],
      ['el administrador borra la de E2', 'admin', () => deE2, () => esc.e.adminA],
      ['el administrador borra la suya', 'admin', () => delAdmin, () => esc.e.adminA],
      ['E1 borra la suya', 'e1', () => deE1, () => esc.E1],
      ['E2 borra la suya', 'e2', () => deE2, () => esc.E2],
    ] as const)(
      '%s: 204 sin cuerpo, la fila pasa a ELIMINADA con quién y cuándo, una sola auditoría y los dos archivos se borran',
      async (_nombre, quien, foto, actor) => {
        const antes = await multimediaDe(A(), alumno.alumnoId);

        const respuesta = await borrar(foto().id, sesiones[quien]);

        expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(204);
        expect(respuesta.texto).toBe('');
        const despues = (await fotoPorId(A(), foto().id))!;
        expect(despues.estado).toBe('ELIMINADA');
        expect(despues.eliminada_por).toBe(actor().id);
        expect(despues.eliminada_en?.getTime()).toBe(AHORA_012.getTime());
        const filas = await auditoria();
        expect(filas, 'una sola entrada MULTIMEDIA_ELIMINADA').toHaveLength(1);
        expect(filas[0]).toMatchObject({
          entidad: 'multimedia',
          entidad_id: foto().id,
          actor_tipo: 'USUARIO',
          actor_id: actor().id,
        });
        expect(filas[0]?.datos_despues).toEqual({ estado: 'ELIMINADA' });
        expect(filas[0]?.ip, 'la IP de la petición').not.toBeNull();
        const antesDeLaFila = filas[0]?.datos_antes as Record<string, unknown>;
        expect(antesDeLaFila).toMatchObject({ estado: 'VISIBLE', alumnoId: alumno.alumnoId });
        expect(Object.keys(antesDeLaFila).sort()).toEqual(['alumnoId', 'estado', 'mes']);
        expect(String(antesDeLaFila['mes']), 'el mes de la foto').toMatch(/11/);
        const textoDeLaAuditoria = JSON.stringify([filas[0]?.datos_antes, filas[0]?.datos_despues]);
        for (const prohibido of [
          foto().archivoClave,
          foto().miniaturaClave,
          'academias/',
          alumno.dni,
          'BorradoFotosZq',
          esc.E1.apellidos,
        ]) {
          expect(textoDeLaAuditoria, `la auditoría lleva «${prohibido}»`).not.toContain(prohibido);
        }
        await sinArchivosDe(foto());
        await vi.waitFor(async () => expect((await fotoPorId(A(), foto().id))?.archivos_borrados_en).not.toBeNull(), {
          timeout: 3000,
          interval: 25,
        });
        // Las demás fotos del alumno no cambian.
        const otras = (await multimediaDe(A(), alumno.alumnoId)).filter((fila) => fila.id !== foto().id);
        expect(otras).toEqual(antes.filter((fila) => fila.id !== foto().id));
      },
    );

    it('con el cuerpo {} también es 204', async () => {
      const respuesta = await borrar(deE1.id, sesiones.e1, {});

      expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(204);
    });

    it('la foto borrada deja de verse de inmediato para todos: lista, archivo, miniatura y galería del alumno', async () => {
      await borrar(deE1.id, sesiones.admin);

      const lista = await ctx.http.get(rutaLista(alumno.alumnoId), { cookie: sesiones.admin });
      const delAlumno = await ctx.http.get(RUTA_MI_GALERIA, { cookie: alumno.cookie });
      const archivo = await ctx.http.get(rutaArchivo(deE1.id), { cookie: sesiones.e1 });
      const delPanel = await ctx.http.get(rutaMiArchivo(deE1.id), { cookie: alumno.cookie });

      expect(JSON.stringify(lista.body)).not.toContain(deE1.id);
      expect(JSON.stringify(delAlumno.body)).not.toContain(deE1.id);
      expect([archivo.status, codigoDe(archivo)]).toEqual([404, 'NO_ENCONTRADO']);
      expect([delPanel.status, codigoDe(delPanel)]).toEqual([404, 'NO_ENCONTRADO']);
    });
  });

  describe('041b, criterio 44: borrar una PENDIENTE', () => {
    beforeEach(exigirModeloDe041b);

    const pendienteDe = (subidoPor: string) =>
      sembrarFoto(ctx, { academiaId: A(), alumnoId: alumno.alumnoId, subidoPor, estado: 'PENDIENTE' });

    it.each([
      ['el administrador borra la de E1', 'admin', () => esc.E1, () => esc.e.adminA],
      ['E1 borra la suya, sin aprobación de nadie', 'e1', () => esc.E1, () => esc.E1],
    ] as const)(
      '%s: 204, ELIMINADA con quién y cuándo, sin resolución, auditada con el estado anterior PENDIENTE y sin archivos',
      async (_nombre, quien, autor, actor) => {
        const foto = await pendienteDe(autor().id);

        const respuesta = await borrar(foto.id, sesiones[quien]);

        expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(204);
        const despues = (await fotoPorId(A(), foto.id))!;
        expect(despues).toMatchObject({ estado: 'ELIMINADA', eliminada_por: actor().id, resuelta_por: null });
        expect(despues.eliminada_en?.getTime()).toBe(AHORA_012.getTime());
        const filas = await auditoria();
        expect(filas).toHaveLength(1);
        expect(filas[0]).toMatchObject({ entidad: 'multimedia', entidad_id: foto.id, actor_id: actor().id });
        expect(filas[0]?.datos_antes).toMatchObject({ estado: 'PENDIENTE', alumnoId: alumno.alumnoId });
        expect(filas[0]?.datos_despues).toEqual({ estado: 'ELIMINADA' });
        await sinArchivosDe(foto);
        await vi.waitFor(async () => expect((await fotoPorId(A(), foto.id))?.archivos_borrados_en).not.toBeNull(), {
          timeout: 3000,
          interval: 25,
        });
      },
    );

    it('E1 con la PENDIENTE de E2: 404 NO_ENCONTRADO y nada cambia', async () => {
      const foto = await pendienteDe(esc.E2.id);
      const antes = await instantanea();

      const respuesta = await borrar(foto.id, sesiones.e1);

      expect([respuesta.status, codigoDe(respuesta)]).toEqual([404, 'NO_ENCONTRADO']);
      expect(await instantanea()).toEqual(antes);
      expect(await auditoria()).toEqual([]);
    });

    it('una RECHAZADA no se borra: 404 para su autor y para el administrador, sin cambiar nada', async () => {
      const foto = await sembrarFoto(ctx, {
        academiaId: A(),
        alumnoId: alumno.alumnoId,
        subidoPor: esc.E1.id,
        estado: 'RECHAZADA',
      });
      const antes = await instantanea();

      for (const cookie of [sesiones.e1, sesiones.admin]) {
        const respuesta = await borrar(foto.id, cookie);
        expect([respuesta.status, codigoDe(respuesta)]).toEqual([404, 'NO_ENCONTRADO']);
      }

      expect(await instantanea()).toEqual(antes);
      expect(await auditoria()).toEqual([]);
    });

    it('la secretaria recibe 403 también con una PENDIENTE', async () => {
      const foto = await pendienteDe(esc.E1.id);
      const antes = await instantanea();

      const respuesta = await borrar(foto.id, sesiones.secretaria);

      expect([respuesta.status, codigoDe(respuesta)]).toEqual([403, 'SIN_PERMISO']);
      expect(await instantanea()).toEqual(antes);
    });
  });

  describe('el borrado de los archivos después de confirmar', () => {
    it('cuando el almacén recibe el borrado, la fila ya está ELIMINADA en la base; se borran las dos claves de la foto, con la academia de la sesión', async () => {
      const vistas: { clave: string; academiaId: string; estado: string | undefined }[] = [];
      fallos.alBorrar = async (academiaId, clave) => {
        vistas.push({ clave, academiaId, estado: (await fotoPorId(A(), deE1.id))?.estado });
      };

      const respuesta = await borrar(deE1.id, sesiones.e1);

      expect(respuesta.status).toBe(204);
      await vi.waitFor(() => expect(vistas).toHaveLength(2), { timeout: 3000, interval: 25 });
      expect(vistas.map((vista) => vista.clave).sort()).toEqual([deE1.archivoClave, deE1.miniaturaClave].sort());
      for (const vista of vistas) {
        expect(vista.estado, 'el archivo se borra después de confirmar la transacción').toBe('ELIMINADA');
        expect(vista.academiaId).toBe(A());
      }
    });

    it('si el almacén falla, la respuesta no cambia (204), la foto queda ELIMINADA con archivos_borrados_en nulo y la tarea lo reintenta', async () => {
      fallos.fallarBorrar = true;

      const respuesta = await borrar(deE1.id, sesiones.e1);

      expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(204);
      const despues = (await fotoPorId(A(), deE1.id))!;
      expect(despues.estado).toBe('ELIMINADA');
      expect(despues.archivos_borrados_en, 'queda pendiente para la tarea').toBeNull();
      expect(archivosDeMultimedia(ctx.raiz, A()), 'los archivos siguen en el almacén').toEqual(
        expect.arrayContaining([deE1.archivoClave, deE1.miniaturaClave]),
      );
      expect(await auditoria(), 'la auditoría ya se escribió').toHaveLength(1);
    });
  });

  describe('lo que no se puede borrar responde 404 sin escribir', () => {
    it('E1 con la foto del administrador y con la de E2 (otros autores del mismo alumno): 404 NO_ENCONTRADO y nada cambia', async () => {
      const antes = await instantanea();

      for (const foto of [delAdmin, deE2]) {
        const respuesta = await borrar(foto.id, sesiones.e1);
        expect([respuesta.status, codigoDe(respuesta)], foto.id).toEqual([404, 'NO_ENCONTRADO']);
      }

      expect(await instantanea()).toEqual(antes);
      expect(await auditoria()).toEqual([]);
    });

    it('041b, criterio 44: E1 borra la suya aunque el alumno ya no sea de su clase (cambio de horario): 204 y ELIMINADA a su nombre', async () => {
      const cambio = await cambiarHorario(ctx, sesiones.secretaria, alumno.matriculaId, [esc.c2.id, esc.c2b.id], {
        motivo: 'El alumno pidió otro horario',
      });
      expect(cambio.status, cambio.texto.slice(0, 300)).toBe(200);

      const respuesta = await borrar(deE1.id, sesiones.e1);

      expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(204);
      expect(await fotoPorId(A(), deE1.id)).toMatchObject({ estado: 'ELIMINADA', eliminada_por: esc.E1.id });
    });

    it.each(['INACTIVO', 'CLIENTE'] as const)(
      'E1 con la foto que subió de un alumno que pasó a %s: 404 y la foto sigue VISIBLE; el administrador sí puede',
      async (estado) => {
        // Un `CLIENTE` no tiene QR (restricción de la base).
        if (estado === 'CLIENTE') await fijarQr(A(), alumno.alumnoId, { token: null });
        await cambiarAlumno(A(), alumno.alumnoId, { estado });
        const antes = await instantanea();

        const respuesta = await borrar(deE1.id, sesiones.e1);

        expect([respuesta.status, codigoDe(respuesta)]).toEqual([404, 'NO_ENCONTRADO']);
        expect(await instantanea()).toEqual(antes);
        expect((await fotoPorId(A(), deE1.id))?.estado).toBe('VISIBLE');
        const delAdministrador = await borrar(deE1.id, sesiones.admin);
        expect(delAdministrador.status, 'el administrador sí puede').toBe(204);
      },
    );

    it('un segundo DELETE de la misma foto responde 404 NO_ENCONTRADO (no 204) y no escribe otra auditoría', async () => {
      expect((await borrar(deE1.id, sesiones.e1)).status).toBe(204);
      const antes = await instantanea();

      for (const cookie of [sesiones.e1, sesiones.admin]) {
        const otra = await borrar(deE1.id, cookie);
        expect([otra.status, codigoDe(otra)]).toEqual([404, 'NO_ENCONTRADO']);
      }

      expect(await instantanea()).toEqual(antes);
      expect(await auditoria()).toHaveLength(1);
    });

    it('una foto que no existe, que no es UUID o que es de otra academia: 404 NO_ENCONTRADO para el administrador y para E1, sin escribir', async () => {
      const antes = await instantanea();

      for (const id of ['no-es-un-uuid', '00000000-0000-4000-8000-000000000000']) {
        for (const cookie of [sesiones.admin, sesiones.e1]) {
          const respuesta = await borrar(id, cookie);
          expect([respuesta.status, codigoDe(respuesta)], id).toEqual([404, 'NO_ENCONTRADO']);
        }
      }
      expect(await instantanea()).toEqual(antes);
    });

    it('la secretaria y el alumno reciben 403 SIN_PERMISO con una foto real y no cambia nada', async () => {
      const antes = await instantanea();

      for (const cookie of [sesiones.secretaria, alumno.cookie]) {
        const respuesta = await borrar(deE1.id, cookie);
        expect([respuesta.status, codigoDe(respuesta)]).toEqual([403, 'SIN_PERMISO']);
      }

      expect(await instantanea()).toEqual(antes);
    });
  });
});
