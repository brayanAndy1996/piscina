// spec: 016-clases-particulares (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { urlAppPruebas } from '../../utilidades/base-datos';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  ACCION_PAGO_COMPROBANTE_REGISTRADO,
  cancelarClaseApi,
  claseDe,
  codigoDe,
  comprobarInvariantesDeClases,
  cuerpoCancelacion,
  datosDeComprobanteDeClase,
  type Escenario016,
  leerClasePorId,
  leerPagosDeClases,
  prepararEscenarioDe016,
  sembrarClase,
  subirComprobanteDeClase,
} from '../../utilidades/escenario-clases-particulares';
import { AlmacenDeFallosDePrueba, archivosBajo, existeArchivoDeClave } from '../../utilidades/inscripciones-005b';
import { conUrlDeAppEnElProxy, INSERTA_PAGO, type ModoDeCorte, ProxyPostgres } from '../../utilidades/proxy-postgres';

// Criterio 21, parte de la confirmación incierta (crítico, HU-24, RN-28; criterios 61 y 64 de 005, criterio 40 de 007, criterio 7 de 010): la transacción de escritura del comprobante de una clase particular puede fallar con el `COMMIT` ya aplicado en la base (la conexión se corta después de que PostgreSQL confirma y antes de que la respuesta llegue a la API). El servicio no borra el archivo nuevo
// sin mirar: relee `comprobante_clave` del pago con `FOR SHARE` y decide con lo que ve. Invariante: después de cualquier registro, toda `comprobante_clave` apunta a un archivo que existe y todo archivo del almacén es de un pago.
// Pruebas deterministas con el proxy TCP de `proxy-postgres.ts`, que corta la conexión en un punto exacto del protocolo (la sentencia que marca la transacción es el `INSERT` en `pagos`):
//   a) cortarTrasCommit: la base confirmó y la API no se entera: 201, el pago pendiente y la auditoría `PAGO_COMPROBANTE_REGISTRADO` existen y el archivo se conserva; la clase sigue `AUTORIZADA`;
//   b) cortarAntesDelCommit: la base revierte: 500 `ERROR_INTERNO`, no queda pago ni auditoría y el archivo nuevo se borra;
//   c) un reintento con la misma clave después de a) responde 200 con el mismo pago, sin otro pago, otra auditoría ni otro archivo.
// Lectura estricta elegida: las respuestas de a) y b) son las de la 007b y la 010 (201 y 500 `ERROR_INTERNO`), porque la spec manda seguir «las reglas del criterio 7 de 010».

describe('la confirmación incierta del comprobante de una clase particular (criterio 21)', () => {
  let proxy: ProxyPostgres | undefined;
  let ctx: AppCarnet | undefined;
  let fallos: AlmacenDeFallosDePrueba | undefined;
  let esc: Escenario016;

  const banco = () => {
    if (!proxy || !ctx || !fallos) throw new Error('La aplicación de la prueba no se levantó.');
    return { proxy, ctx, fallos };
  };

  beforeAll(async () => {
    proxy = await ProxyPostgres.iniciar(urlAppPruebas(), { marca: INSERTA_PAGO });
    try {
      ctx = await conUrlDeAppEnElProxy(proxy, () =>
        crearAppCarnet({
          envolverAlmacen: (real) => {
            fallos = new AlmacenDeFallosDePrueba(real);
            return fallos;
          },
        }),
      );
      if (!fallos) throw new Error('No se pudo envolver el almacén de la prueba.');
    } catch (error) {
      await ctx?.cerrarTodo().catch(() => undefined);
      await proxy.cerrar();
      throw error;
    }
  });
  beforeEach(async () => {
    const b = banco();
    b.proxy.restablecer();
    b.proxy.reiniciarContador();
    b.fallos.alGuardar = undefined;
    esc = await prepararEscenarioDe016(b.ctx);
    b.fallos.llamadas.length = 0;
  });
  afterAll(async () => {
    try {
      await ctx?.cerrarTodo();
    } finally {
      await proxy?.cerrar();
    }
  });

  /** Arma el proxy desde `guardar` del almacén: después de las comprobaciones previas y antes de la transacción de escritura. */
  const armarAlGuardar = (modo: ModoDeCorte) => {
    banco().fallos.alGuardar = () => {
      banco().proxy.armar(modo);
      return Promise.resolve();
    };
  };

  async function comprobarInvariante(): Promise<void> {
    const claves = (await leerPagosDeClases(esc.e.A.id))
      .map((p) => p.comprobante_clave)
      .filter((c): c is string => c !== null);
    for (const clave of claves) {
      expect(existeArchivoDeClave(banco().ctx.raiz, clave), `comprobante_clave sin archivo: ${clave}`).toBe(true);
    }
    expect(archivosBajo(banco().ctx.raiz), 'hay archivos huérfanos o faltan archivos').toEqual([...claves].sort());
  }

  const registrar = (claseId: string, datos = datosDeComprobanteDeClase()) =>
    subirComprobanteDeClase(banco().ctx, claseId, { cookie: esc.cookies.secretaria, datos, plazoMs: 25_000 });

  it('cortarTrasCommit: la base confirmó y la API no se entera: responde 201, el pago pendiente y la auditoría existen, el archivo se conserva y la clase sigue AUTORIZADA', async () => {
    const clase = await sembrarClase(esc, { estado: 'AUTORIZADA' });
    armarAlGuardar('cortarTrasCommit');

    const respuesta = await registrar(clase.id);
    banco().proxy.desarmar();

    expect(banco().proxy.cortes, 'el proxy debía cortar una vez en el COMMIT').toBe(1);
    expect(respuesta.status, respuesta.texto).toBe(201);
    expect(claseDe(respuesta)).toMatchObject({
      id: clase.id,
      estado: 'AUTORIZADA',
      ultimoPago: { estado: 'PENDIENTE_VERIFICACION' },
    });
    expect((await leerPagosDeClases(esc.e.A.id)).filter((p) => p.estado === 'PENDIENTE_VERIFICACION')).toHaveLength(1);
    expect(await leerAuditoriaDeAcademia(esc.e.A.id, ACCION_PAGO_COMPROBANTE_REGISTRADO)).toHaveLength(1);
    expect((await leerClasePorId(esc.e.A.id, clase.id)).estado).toBe('AUTORIZADA');
    await comprobarInvariante();
    await comprobarInvariantesDeClases(esc.e.A.id);
  });

  it('cortarAntesDelCommit: la base revierte: 500 ERROR_INTERNO, no queda pago ni auditoría y el archivo nuevo se borra', async () => {
    const clase = await sembrarClase(esc, { estado: 'AUTORIZADA' });
    armarAlGuardar('cortarAntesDelCommit');

    const respuesta = await registrar(clase.id);
    banco().proxy.desarmar();

    expect(banco().proxy.cortes, 'el proxy debía cortar una vez antes del COMMIT').toBe(1);
    expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([500, 'ERROR_INTERNO']);
    expect(await leerPagosDeClases(esc.e.A.id)).toEqual([]);
    expect(await leerAuditoriaDeAcademia(esc.e.A.id, ACCION_PAGO_COMPROBANTE_REGISTRADO)).toEqual([]);
    expect((await leerClasePorId(esc.e.A.id, clase.id)).estado).toBe('AUTORIZADA');
    await comprobarInvariante();
  });

  it('después de una confirmación incierta, el reintento con la misma clave responde 200 con el mismo pago, sin otro pago, otra auditoría ni otro archivo', async () => {
    const clase = await sembrarClase(esc, { estado: 'AUTORIZADA' });
    const datos = datosDeComprobanteDeClase();
    armarAlGuardar('cortarTrasCommit');
    const primero = await registrar(clase.id, datos);
    banco().proxy.desarmar();
    expect(primero.status, primero.texto).toBe(201);
    const pagosAntes = await leerPagosDeClases(esc.e.A.id);

    const reintento = await registrar(clase.id, datos);

    expect(reintento.status, reintento.texto).toBe(200);
    expect(reintento.body).toEqual(primero.body);
    expect(await leerPagosDeClases(esc.e.A.id)).toEqual(pagosAntes);
    expect(await leerAuditoriaDeAcademia(esc.e.A.id, ACCION_PAGO_COMPROBANTE_REGISTRADO)).toHaveLength(1);
    await comprobarInvariante();
  });

  it('un rechazo de la transacción por una restricción (la clase se cancela entre la lectura y la escritura) no deja archivos ni pagos', async () => {
    const clase = await sembrarClase(esc, { estado: 'AUTORIZADA' });
    banco().fallos.alGuardar = async () => {
      // Entre guardar el archivo y abrir la transacción de escritura, otra operación cancela la clase.
      await cancelarClaseApi(banco().ctx, esc.cookies.admin, clase.id, cuerpoCancelacion());
    };

    const respuesta = await registrar(clase.id);

    expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'CLASE_PARTICULAR_NO_COBRABLE']);
    expect(await leerPagosDeClases(esc.e.A.id)).toEqual([]);
    expect(await leerAuditoriaDeAcademia(esc.e.A.id, ACCION_PAGO_COMPROBANTE_REGISTRADO)).toEqual([]);
    await comprobarInvariante();
  });
});
