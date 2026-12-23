// spec: 015-codigos-descuento (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 23; D-43 punto 9, aprobada por Bryan el 22/12/2026): el cuerpo de la cotización manda `horario` (antes `claseIds`).
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { horarioDeClases } from '../../utilidades/cupos-por-hora';
import { conFilaRetenida } from '../../utilidades/carreras';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { en } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  AHORA_015,
  aplicarEnRecepcion,
  cotizarConCodigo,
  crearDescuentoApi,
  cuerpoDeEnvioConCodigo,
  cuerpoDescuento,
  descuentoDe,
  type Escenario015,
  editarDescuento,
  enviarInscripcion,
  leerDescuento,
  leerDescuentos,
  listarDescuentos,
  matriculasConDescuento,
  prepararEscenarioDe015,
  quitarEnRecepcion,
  resumen,
  resumenDeMotivo,
  rutaDescuento,
  rutaDescuentoDeSolicitud,
  sembrarDescuento,
  usosDelCodigo,
  camposConError,
  cambiarDescuento,
  comprobarDescuentoAplicado,
  sembrarUsoDelCodigo,
  type CodigoSembrado,
} from '../../utilidades/escenario-descuentos';
import { sembrarCobrable } from '../../utilidades/escenario-pagos';
import { instantaneaDeTodasLasTablas } from '../../utilidades/escenario-panel';
import { sembrarSolicitud } from '../../utilidades/inscripciones';
import {
  abrirCajaPara,
  crearAlumnoDeNoviembre,
  INSTANTES,
  registrarRenovacion,
  renovacionDe,
} from '../../utilidades/escenario-renovacion';
import { cookieDeUsuario, crearUsuarioDePrueba, leerUsuario } from '../../utilidades/usuarios';

// Criterio 4 (crítico, D-23, D-27): con las academias A y B, cada una con su `VERANO10` de distinto valor, y `SOLO10` solo en B: en el formulario, la cotización, el envío, la renovación y recepción de A, `VERANO10` aplica el de A y `SOLO10` responde
// `NO_EXISTE`, sin leer ni escribir nada de B; los usos de A no cuentan en B; `GET /api/descuentos` de A no lista los de B; `PATCH` o `PUT …/descuento` con un id de B responde 404 `NO_ENCONTRADO`; `?academiaId=`, un `academiaId` en el cuerpo (400,
// campo de más) o en una cabecera no cambian nada.
// Criterio 5 (crítico, DT-5 de 002, AT-2 de 004): en las rutas con `{id}`, un id que no es UUID, que no existe o de otra academia responde el mismo 404 `NO_ENCONTRADO`, con el mismo cuerpo, sin escribir. Toda escritura llama a `bloquearActorVigente`
// como primera sentencia de su transacción: un actor desactivado o con la versión de token cambiada responde 401 antes que cualquier 404 o 409, sin escribir.
// Lecturas estrictas elegidas: (1) «sin leer ni escribir nada de B» se comprueba con la instantánea de todas las filas de B antes y después (los usos de A no escriben en B); (2) el 401 del actor se prueba con la carrera determinista de `carreras.ts`:
// la prueba desactiva al actor (o le sube la versión) en una transacción sin confirmar, la petición pasa el middleware y queda esperando el bloqueo, y al confirmar responde 401; las peticiones elegidas serían 404 o 409 si el actor siguiera vigente.

describe('aislamiento entre academias de los códigos de descuento (criterio 4)', () => {
  let ctx: AppCarnet;
  let esc: Escenario015;
  let verano10A: CodigoSembrado;
  let verano10B: CodigoSembrado;
  let solo10B: CodigoSembrado;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe015(ctx);
    verano10A = await sembrarDescuento(esc.e.A.id, esc.e.adminA.id, {
      codigo: 'VERANO10',
      tipo: 'PORCENTAJE',
      valor: '10',
    });
    verano10B = await sembrarDescuento(esc.e.B.id, esc.e.adminB.id, {
      codigo: 'VERANO10',
      tipo: 'PORCENTAJE',
      valor: '20',
    });
    solo10B = await sembrarDescuento(esc.e.B.id, esc.e.adminB.id, {
      codigo: 'SOLO10',
      tipo: 'MONTO_FIJO',
      valor: '15.00',
    });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const B = () => esc.e.B.id;
  const clasesDeB = () => [esc.e.lunesB, esc.e.miercolesB, esc.e.viernesB];
  const deB = () => instantaneaDeTodasLasTablas([esc.e.B]);

  describe('el formulario público y la cotización', () => {
    it('la cotización de A con VERANO10 aplica el de A (10 %) y con SOLO10 responde NO_EXISTE; la de B aplica el suyo (20 %) y SOLO10 sí existe', async () => {
      const deA = await cotizarConCodigo(ctx, esc, 'VERANO10');
      const soloEnA = await cotizarConCodigo(ctx, esc, 'SOLO10');
      const enB = await cotizarConCodigo(ctx, esc, 'VERANO10', {
        nombreCorto: 'academia-b',
        planId: esc.e.planB.id,
        claseIds: clasesDeB().map((c) => c.id),
      });
      const soloEnBPropio = await cotizarConCodigo(ctx, esc, 'SOLO10', {
        nombreCorto: 'academia-b',
        planId: esc.e.planB.id,
        claseIds: clasesDeB().map((c) => c.id),
      });

      expect(deA.status, deA.texto).toBe(200);
      comprobarDescuentoAplicado(descuentoDe(deA.body), {
        codigo: 'VERANO10',
        tipo: 'PORCENTAJE',
        valor: '10',
        totalSinDescuento: '90.00',
        montoDescontado: '9.00',
        total: '81.00',
      });
      expect(resumenDeMotivo(soloEnA)).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'NO_EXISTE']);
      expect(enB.status, enB.texto).toBe(200);
      comprobarDescuentoAplicado(descuentoDe(enB.body), {
        codigo: 'VERANO10',
        tipo: 'PORCENTAJE',
        valor: '20',
        totalSinDescuento: '90.00',
        montoDescontado: '18.00',
        total: '72.00',
      });
      expect(soloEnBPropio.status, soloEnBPropio.texto).toBe(200);
      expect(descuentoDe(soloEnBPropio.body)?.tipo).toBe('MONTO_FIJO');
    });

    it('un identificador de academia en la consulta, en una cabecera o en el cuerpo no cambia a qué academia pertenece el código', async () => {
      const conConsulta = await ctx.http.post(
        `/api/a/academia-a/inscripcion/cotizacion?academiaId=${B()}`,
        {
          planId: esc.e.plan.id,
          nivel: 'BASICO',
          horario: horarioDeClases([esc.e.lunes.id, esc.e.miercoles.id, esc.e.viernes.id]),
          codigoDescuento: 'VERANO10',
        },
        { headers: { 'x-academia-id': B() } },
      );
      const soloConConsulta = await ctx.http.post(
        `/api/a/academia-a/inscripcion/cotizacion?academiaId=${B()}`,
        {
          planId: esc.e.plan.id,
          nivel: 'BASICO',
          horario: horarioDeClases([esc.e.lunes.id, esc.e.miercoles.id, esc.e.viernes.id]),
          codigoDescuento: 'SOLO10',
        },
        { headers: { 'x-academia-id': B() } },
      );
      const conCuerpo = await ctx.http.post('/api/a/academia-a/inscripcion/cotizacion', {
        planId: esc.e.plan.id,
        nivel: 'BASICO',
        horario: horarioDeClases([esc.e.lunes.id, esc.e.miercoles.id, esc.e.viernes.id]),
        codigoDescuento: 'VERANO10',
        academiaId: B(),
      });

      expect(conConsulta.status, conConsulta.texto).toBe(200);
      expect(descuentoDe(conConsulta.body)?.total, 'sigue siendo el 10 % de A').toBe('81.00');
      expect(resumenDeMotivo(soloConConsulta)).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'NO_EXISTE']);
      expect([conCuerpo.status, conCuerpo.body?.['codigo']], conCuerpo.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
    });
  });

  describe('el envío', () => {
    it('el envío a A con VERANO10 guarda el de A (10 %) y con SOLO10 responde NO_EXISTE sin escribir nada, ni en A ni en B', async () => {
      const antesDeB = await deB();
      const antesDeA = await instantaneaDeTodasLasTablas([esc.e.A]);

      const rechazado = await enviarInscripcion(
        ctx,
        await cuerpoDeEnvioConCodigo(esc, { codigo: 'SOLO10', montoMostrado: '90.00' }),
      );
      const aceptado = await enviarInscripcion(
        ctx,
        await cuerpoDeEnvioConCodigo(esc, { codigo: 'VERANO10', descuento: { tipo: 'PORCENTAJE', valor: '10' } }),
      );

      expect(resumenDeMotivo(rechazado)).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'NO_EXISTE']);
      expect(aceptado.status, aceptado.texto).toBe(201);
      const aplicadas = await matriculasConDescuento(A());
      expect(aplicadas).toHaveLength(1);
      expect(aplicadas[0]).toMatchObject({
        descuento_id: verano10A.id,
        descuento_tipo: 'PORCENTAJE',
        descuento_valor: '10.00',
      });
      expect(await matriculasConDescuento(B())).toEqual([]);
      expect(await deB(), 'nada de B cambia').toEqual(antesDeB);
      expect(await instantaneaDeTodasLasTablas([esc.e.A])).not.toEqual(antesDeA);
    });

    it('el envío a B con el VERANO10 de B (20 %) usa el valor de B', async () => {
      const respuesta = await enviarInscripcion(
        ctx,
        await cuerpoDeEnvioConCodigo(esc, {
          codigo: 'verano-10',
          plan: esc.e.planB,
          clases: clasesDeB(),
          descuento: { tipo: 'PORCENTAJE', valor: '20' },
        }),
        { nombreCorto: 'academia-b' },
      );

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(await matriculasConDescuento(B())).toMatchObject([
        { descuento_id: verano10B.id, descuento_tipo: 'PORCENTAJE', descuento_valor: '20.00' },
      ]);
      expect(await matriculasConDescuento(A())).toEqual([]);
    });
  });

  describe('los usos', () => {
    it('los usos de A no cuentan en B: con un solo uso en cada VERANO10, agotar el de A deja el de B disponible', async () => {
      await cambiarDescuento(A(), verano10A.id, { usos_maximos: 1 });
      await cambiarDescuento(B(), verano10B.id, { usos_maximos: 1 });
      const primero = await enviarInscripcion(
        ctx,
        await cuerpoDeEnvioConCodigo(esc, { codigo: 'VERANO10', descuento: { tipo: 'PORCENTAJE', valor: '10' } }),
      );
      const segundoEnA = await enviarInscripcion(
        ctx,
        await cuerpoDeEnvioConCodigo(esc, { codigo: 'VERANO10', descuento: { tipo: 'PORCENTAJE', valor: '10' } }),
      );
      const enB = await enviarInscripcion(
        ctx,
        await cuerpoDeEnvioConCodigo(esc, {
          codigo: 'VERANO10',
          plan: esc.e.planB,
          clases: clasesDeB(),
          descuento: { tipo: 'PORCENTAJE', valor: '20' },
        }),
        { nombreCorto: 'academia-b' },
      );

      expect(primero.status, primero.texto).toBe(201);
      expect(resumenDeMotivo(segundoEnA)).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'AGOTADO']);
      expect(enB.status, enB.texto).toBe(201);
      expect(await usosDelCodigo(A(), verano10A.id, AHORA_015)).toBe(1);
      expect(await usosDelCodigo(B(), verano10B.id, AHORA_015)).toBe(1);
    });
  });

  describe('recepción y renovación', () => {
    it('en recepción de A, PUT …/descuento con VERANO10 aplica el de A y con SOLO10 responde NO_EXISTE', async () => {
      const solicitud = await sembrarCobrable(esc.e);

      const soloB = await aplicarEnRecepcion(ctx, esc.cookies.secretaria, solicitud.solicitudId, 'SOLO10');
      const propio = await aplicarEnRecepcion(ctx, esc.cookies.secretaria, solicitud.solicitudId, 'verano 10');

      expect(resumenDeMotivo(soloB)).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'NO_EXISTE']);
      expect(propio.status, propio.texto).toBe(200);
      expect(await matriculasConDescuento(A())).toMatchObject([
        { descuento_id: verano10A.id, descuento_valor: '10.00' },
      ]);
    });

    it('en la renovación de A, VERANO10 aplica el de A (S/ 120 → S/ 108) y SOLO10 responde NO_EXISTE sin escribir', async () => {
      const alumno = await crearAlumnoDeNoviembre(ctx, esc);
      await abrirCajaPara(esc, INSTANTES.viernes27);
      const cookies = en(ctx, esc, INSTANTES.viernes27);
      const antesDeB = await deB();

      const rechazada = await registrarRenovacion(ctx, esc, 'EFECTIVO', cookies.secretaria, alumno.alumnoId, {
        total: '120.00',
        sobre: { codigoDescuento: 'SOLO10' },
      });
      const aceptada = await registrarRenovacion(ctx, esc, 'EFECTIVO', cookies.secretaria, alumno.alumnoId, {
        total: '108.00',
        sobre: { codigoDescuento: 'VERANO10' },
      });

      expect(resumenDeMotivo(rechazada.respuesta)).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'NO_EXISTE']);
      renovacionDe(aceptada.respuesta, 201);
      expect(await matriculasConDescuento(A())).toMatchObject([
        { descuento_id: verano10A.id, descuento_valor: '10.00' },
      ]);
      expect(await deB(), 'nada de B cambia').toEqual(antesDeB);
    });
  });

  describe('la gestión', () => {
    it('GET /api/descuentos de A lista solo los códigos de A, y el de B no cambia', async () => {
      const otroDeA = await sembrarDescuento(A(), esc.e.adminA.id, { codigo: 'SOLODEA10' });

      const respuesta = await listarDescuentos(ctx, esc.cookies.admin);

      expect(respuesta.status, respuesta.texto).toBe(200);
      const lista = (respuesta.body?.['descuentos'] ?? []) as { id: string; codigo: string }[];
      expect(lista.map((d) => d.id).sort()).toEqual([verano10A.id, otroDeA.id].sort());
      expect(respuesta.texto).not.toContain(verano10B.id);
      expect(respuesta.texto).not.toContain(solo10B.id);
      expect(respuesta.texto).not.toContain('SOLO10"');
    });

    it('GET /api/descuentos con ?academiaId=B o una cabecera no cambia la lista', async () => {
      const normal = await listarDescuentos(ctx, esc.cookies.admin);

      const conConsulta = await ctx.http.get(`/api/descuentos?academiaId=${B()}`, {
        cookie: esc.cookies.admin,
        headers: { 'x-academia-id': B() },
      });

      expect(conConsulta.status, conConsulta.texto).toBe(200);
      expect(conConsulta.body).toEqual(normal.body);
    });

    it('POST /api/descuentos con academiaId en el cuerpo responde 400 por campo de más, y con ?academiaId=B crea el código en A', async () => {
      const antesDeB = await deB();

      const conCuerpo = await crearDescuentoApi(ctx, esc.cookies.admin, cuerpoDescuento({ academiaId: B() }));
      const conConsulta = await ctx.http.post(
        `/api/descuentos?academiaId=${B()}`,
        cuerpoDescuento({ codigo: 'CREADOENA' }),
        { cookie: esc.cookies.admin, headers: { 'x-academia-id': B() } },
      );

      expect([conCuerpo.status, conCuerpo.body?.['codigo']], conCuerpo.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(camposConError(conCuerpo)).toContain('academiaId');
      expect(conConsulta.status, conConsulta.texto).toBe(201);
      expect((await leerDescuentos(A())).map((d) => d.codigo)).toContain('CREADOENA');
      expect(await deB(), 'nada de B cambia').toEqual(antesDeB);
    });

    it('PATCH con el id de un código de B responde 404 NO_ENCONTRADO y el código de B no cambia', async () => {
      const antes = await leerDescuento(B(), verano10B.id);
      const antesDeB = await deB();

      const respuesta = await editarDescuento(ctx, esc.cookies.admin, verano10B.id, { valor: '50', activo: false });

      expect(resumen(respuesta), respuesta.texto).toEqual([404, 'NO_ENCONTRADO']);
      expect(await leerDescuento(B(), verano10B.id)).toEqual(antes);
      expect(await deB()).toEqual(antesDeB);
    });

    it('PUT y DELETE …/descuento con la solicitud de B responden 404 NO_ENCONTRADO, y la matrícula de B no cambia', async () => {
      const cliente = await sembrarSolicitud(B(), {
        planId: esc.e.planB.id,
        claseIds: [esc.e.lunesB.id],
        clasesTotales: 5,
        clasesPorMesPlan: 12,
        precioPlan: '100.00',
        monto: '42.00',
      });
      const antesDeB = await deB();

      const aplicar = await aplicarEnRecepcion(ctx, esc.cookies.admin, cliente.solicitudId, 'VERANO10');
      const aplicarElDeB = await aplicarEnRecepcion(ctx, esc.cookies.admin, cliente.solicitudId, 'SOLO10');
      const quitar = await quitarEnRecepcion(ctx, esc.cookies.admin, cliente.solicitudId);

      expect(resumen(aplicar)).toEqual([404, 'NO_ENCONTRADO']);
      expect(resumen(aplicarElDeB)).toEqual([404, 'NO_ENCONTRADO']);
      expect(resumen(quitar)).toEqual([404, 'NO_ENCONTRADO']);
      expect(await deB()).toEqual(antesDeB);
    });

    it('la administradora de B gestiona los suyos y no ve ni cambia los de A', async () => {
      const lista = await listarDescuentos(ctx, esc.cookies.adminB);
      const cambiarElDeA = await editarDescuento(ctx, esc.cookies.adminB, verano10A.id, { activo: false });

      const codigos = ((lista.body?.['descuentos'] ?? []) as { id: string }[]).map((d) => d.id).sort();
      expect(codigos).toEqual([verano10B.id, solo10B.id].sort());
      expect(resumen(cambiarElDeA)).toEqual([404, 'NO_ENCONTRADO']);
      expect((await leerDescuento(A(), verano10A.id))?.activo).toBe(true);
    });
  });
});

describe('ids y actor vigente de las escrituras (criterio 5)', () => {
  let ctx: AppCarnet;
  let esc: Escenario015;
  let verano10B: CodigoSembrado;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe015(ctx);
    await sembrarDescuento(esc.e.A.id, esc.e.adminA.id, { codigo: 'VERANO10' });
    verano10B = await sembrarDescuento(esc.e.B.id, esc.e.adminB.id, { codigo: 'VERANO10' });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  /**
   * Foto de todas las tablas de A y B más la auditoría de A. Con `actorId`, se omite solo la fila de ese usuario en
   * `usuarios` (el cambio previsto del actor, que la propia prueba hace); todo lo demás se sigue comparando.
   */
  const instantanea = async (actorId?: string) => {
    const tablas = await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);
    if (actorId) {
      tablas['usuarios'] = (tablas['usuarios'] ?? []).filter(
        (fila) => (JSON.parse(fila) as { id?: string }).id !== actorId,
      );
    }
    return { tablas, auditoria: JSON.stringify(await leerAuditoriaDeAcademia(A())) };
  };

  describe('un id que no es UUID, que no existe o de otra academia responde el mismo 404, con el mismo cuerpo, sin escribir', () => {
    it('PATCH /api/descuentos/{id}', async () => {
      const antes = await instantanea();

      const respuestas = [
        await editarDescuento(ctx, esc.cookies.admin, 'no-es-un-uuid', { descripcion: 'x' }),
        await editarDescuento(ctx, esc.cookies.admin, randomUUID(), { descripcion: 'x' }),
        await editarDescuento(ctx, esc.cookies.admin, verano10B.id, { descripcion: 'x' }),
      ];

      for (const respuesta of respuestas) expect(resumen(respuesta), respuesta.texto).toEqual([404, 'NO_ENCONTRADO']);
      expect(respuestas[1]?.texto).toBe(respuestas[0]?.texto);
      expect(respuestas[2]?.texto).toBe(respuestas[0]?.texto);
      expect(await instantanea()).toEqual(antes);
    });

    it.each([
      ['PUT', async (ctx: AppCarnet, cookie: string, id: string) => aplicarEnRecepcion(ctx, cookie, id, 'VERANO10')],
      ['DELETE', async (ctx: AppCarnet, cookie: string, id: string) => quitarEnRecepcion(ctx, cookie, id)],
    ] as const)('%s /api/solicitudes/{id}/descuento', async (_metodo, enviar) => {
      const deB = await sembrarSolicitud(esc.e.B.id, {
        planId: esc.e.planB.id,
        claseIds: [esc.e.lunesB.id],
      });
      const antes = await instantanea();

      const respuestas = [
        await enviar(ctx, esc.cookies.admin, 'no-es-un-uuid'),
        await enviar(ctx, esc.cookies.admin, randomUUID()),
        await enviar(ctx, esc.cookies.admin, deB.solicitudId),
      ];

      for (const respuesta of respuestas) expect(resumen(respuesta), respuesta.texto).toEqual([404, 'NO_ENCONTRADO']);
      expect(respuestas[1]?.texto).toBe(respuestas[0]?.texto);
      expect(respuestas[2]?.texto).toBe(respuestas[0]?.texto);
      expect(rutaDescuento('x')).toContain('/api/descuentos/');
      expect(rutaDescuentoDeSolicitud('x')).toContain('/descuento');
      expect(await instantanea()).toEqual(antes);
    });
  });

  describe('el actor deja de ser vigente mientras la petición espera: 401 NO_AUTENTICADO antes que cualquier 404 o 409, sin escribir', () => {
    interface Peticion {
      nombre: string;
      /** El rol del actor X. */
      rol: 'ADMIN' | 'SECRETARIA';
      /** Prepara lo que la petición necesita y devuelve cómo enviarla; la petición responde 404 o 409 si el actor siguiera vigente. */
      preparar: () => Promise<
        (cookie: string) => Promise<{ status: number; body: Record<string, unknown> | null; texto: string }>
      >;
      /** Qué responde si X sigue vigente (el caso de control). */
      sigueVigente: [number, string];
    }

    const PETICIONES: Peticion[] = [
      {
        nombre: 'POST /api/descuentos con un texto que ya existe (409 CODIGO_DESCUENTO_DUPLICADO)',
        rol: 'ADMIN',
        preparar: () =>
          Promise.resolve((cookie) => crearDescuentoApi(ctx, cookie, cuerpoDescuento({ codigo: 'VERANO10' }))),
        sigueVigente: [409, 'CODIGO_DESCUENTO_DUPLICADO'],
      },
      {
        nombre: 'PATCH /api/descuentos/{id} de un código que no existe (404 NO_ENCONTRADO)',
        rol: 'ADMIN',
        preparar: () => Promise.resolve((cookie) => editarDescuento(ctx, cookie, randomUUID(), { descripcion: 'x' })),
        sigueVigente: [404, 'NO_ENCONTRADO'],
      },
      {
        nombre: 'PATCH /api/descuentos/{id} con usosMaximos menor que los usados (409 USOS_MENORES_QUE_LOS_USADOS)',
        rol: 'ADMIN',
        preparar: async () => {
          const usado = await sembrarDescuento(A(), esc.e.adminA.id, { codigo: 'USADO10', usosMaximos: 5 });
          for (let i = 0; i < 2; i++) {
            const cliente = await sembrarCobrable(esc.e);
            await sembrarUsoDelCodigo(A(), cliente.matriculaId, usado);
          }
          return (cookie) => editarDescuento(ctx, cookie, usado.id, { usosMaximos: 1 });
        },
        sigueVigente: [409, 'USOS_MENORES_QUE_LOS_USADOS'],
      },
      {
        nombre: 'PUT /api/solicitudes/{id}/descuento de una solicitud que no existe (404 NO_ENCONTRADO)',
        rol: 'SECRETARIA',
        preparar: () => Promise.resolve((cookie) => aplicarEnRecepcion(ctx, cookie, randomUUID(), 'VERANO10')),
        sigueVigente: [404, 'NO_ENCONTRADO'],
      },
      {
        nombre: 'PUT /api/solicitudes/{id}/descuento con un código que no existe (409 DESCUENTO_NO_APLICABLE)',
        rol: 'SECRETARIA',
        preparar: async () => {
          const solicitud = await sembrarCobrable(esc.e);
          return (cookie) => aplicarEnRecepcion(ctx, cookie, solicitud.solicitudId, 'NOEXISTE99');
        },
        sigueVigente: [409, 'DESCUENTO_NO_APLICABLE'],
      },
      {
        nombre: 'DELETE /api/solicitudes/{id}/descuento de una solicitud que no existe (404 NO_ENCONTRADO)',
        rol: 'SECRETARIA',
        preparar: () => Promise.resolve((cookie) => quitarEnRecepcion(ctx, cookie, randomUUID())),
        sigueVigente: [404, 'NO_ENCONTRADO'],
      },
    ];

    it.each(
      PETICIONES.flatMap((peticion, indice) =>
        [
          { cambio: 'desactivar' as const, estado: 'INACTIVO' },
          { cambio: 'solo-version' as const, estado: 'ACTIVO' },
        ].map((cambio) => ({ indice, nombre: peticion.nombre, ...cambio })),
      ),
    )('$nombre, con el actor: $cambio', async ({ indice, cambio, estado }) => {
      const peticion = PETICIONES[indice] as Peticion;
      const x = await crearUsuarioDePrueba({ academiaId: A(), rol: peticion.rol });
      const cookieX = cookieDeUsuario(x, AHORA_015);
      const enviar = await peticion.preparar();
      const antes = await instantanea(x.id);
      const versionAntes = (await leerUsuario(A(), x.id))?.version_token ?? 0;

      const { resultado, esperoElBloqueo } = await conFilaRetenida({
        academiaId: A(),
        actorId: x.id,
        cambio,
        liberar: 'COMMIT',
        enviar: () => enviar(cookieX),
      });

      expect
        .soft(
          esperoElBloqueo,
          `${peticion.nombre}: debía esperar el bloqueo de la fila del actor (bloquearActorVigente)`,
        )
        .toBe(true);
      expect.soft([resultado.status, resultado.body?.['codigo']], resultado.texto).toEqual([401, 'NO_AUTENTICADO']);
      const fila = await leerUsuario(A(), x.id);
      expect(fila?.estado).toBe(estado);
      expect(fila?.version_token).toBe(versionAntes + 1);
      expect(await instantanea(x.id), 'no se escribe ni se audita nada').toEqual(antes);
    });

    it.each(PETICIONES.map((peticion, indice) => ({ indice, nombre: peticion.nombre })))(
      'control: $nombre con el actor vigente responde lo que dice su nombre',
      async ({ indice }) => {
        const peticion = PETICIONES[indice] as Peticion;
        const x = await crearUsuarioDePrueba({ academiaId: A(), rol: peticion.rol });
        const enviar = await peticion.preparar();

        const respuesta = await enviar(cookieDeUsuario(x, AHORA_015));

        expect([respuesta.status, respuesta.body?.['codigo']], respuesta.texto).toEqual(peticion.sigueVigente);
      },
    );

    it('el 401 también gana a un alta válida: el actor desactivado no crea el código', async () => {
      const x = await crearUsuarioDePrueba({ academiaId: A(), rol: 'ADMIN' });
      const cookieX = cookieDeUsuario(x, AHORA_015);
      const antes = await instantanea(x.id);

      const { resultado, esperoElBloqueo } = await conFilaRetenida({
        academiaId: A(),
        actorId: x.id,
        cambio: 'desactivar',
        liberar: 'COMMIT',
        enviar: () => crearDescuentoApi(ctx, cookieX, cuerpoDescuento({ codigo: 'ALTAVALIDA' })),
      });

      expect(esperoElBloqueo).toBe(true);
      expect([resultado.status, resultado.body?.['codigo']]).toEqual([401, 'NO_AUTENTICADO']);
      expect((await leerUsuario(A(), x.id))?.estado).toBe('INACTIVO');
      expect(await instantanea(x.id)).toEqual(antes);
      expect((await leerDescuentos(A())).map((d) => d.codigo)).not.toContain('ALTAVALIDA');
    });
  });
});
