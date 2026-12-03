// spec: 016-clases-particulares (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  autorizarClaseApi,
  bandejaApi,
  buscarPersonasApi,
  cancelarClaseApi,
  type ClaseSembrada,
  claseDe,
  cobrarEnEfectivoApi,
  codigoDe,
  crearClaseApi,
  cuerpoAlta,
  cuerpoCancelacion,
  cuerpoCobroDeClase,
  cuerpoReprogramacion,
  datosDeComprobanteDeClase,
  editarClaseApi,
  type Escenario016,
  instantaneaCompleta,
  instantaneaDeLaAcademia,
  leerClases,
  listarClasesApi,
  type PagoDeClaseSembrado,
  type PersonaSembrada,
  porCobrarApi,
  prepararEscenarioDe016,
  reprogramarClaseApi,
  rutaAutorizacion,
  RUTA_CLASES,
  sembrarClase,
  sembrarPagoDeClase,
  sembrarPersona,
  subirComprobanteDeClase,
  aprobarPagoApi,
  rechazarPagoApi,
} from '../../utilidades/escenario-clases-particulares';
import { dniInventado } from '../../utilidades/usuarios';
import { sinUuid, type Objeto } from '../../utilidades/inscripciones';

// Criterio 5 (crítico, D-23): con las academias A y B: la búsqueda de A no encuentra personas de B, ni por DNI ni por nombre, aunque el DNI exista en las dos (D-28); crear o editar en A con un alumno de B responde `PERSONA_NO_VALIDA`, y con un entrenador de B, `ENTRENADOR_NO_VALIDO`, igual que con ids
// inexistentes; las listas de A no traen clases de B; cualquier ruta con el id de una clase de B responde 404 `NO_ENCONTRADO`; la bandeja de A no trae pagos de clases de B, y aprobar, rechazar o pedir el ticket de uno de ellos desde A responde 404; el choque del entrenador solo mira la academia de la sesión.
// `?academiaId=`, un `academiaId` en el cuerpo (400, campo de más) o en una cabecera no cambian nada.
// Lecturas estrictas elegidas: (1) «igual que con ids inexistentes» es el mismo estado y el mismo cuerpo, sin contar los UUID; (2) «no cambian nada» se comprueba con la instantánea de todas las tablas de B (y la de A, en los rechazos) y los archivos del almacén; (3) el choque entre academias se prueba con una clase
// de B el mismo día y a la misma hora que la nueva de A (12:00, sin choque dentro de A): A la crea sin `ENTRENADOR_OCUPADO` y B también.

describe('aislamiento entre academias de las clases particulares (criterio 5)', () => {
  let ctx: AppCarnet;
  let esc: Escenario016;
  let personaA: PersonaSembrada;
  let personaB: PersonaSembrada;
  let claseA: ClaseSembrada;
  let claseB: ClaseSembrada;
  let claseBCreada: ClaseSembrada;
  let pagoB: PagoDeClaseSembrado;
  let claseBPagada: ClaseSembrada;
  let dniCompartido: string;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe016(ctx);
    dniCompartido = dniInventado();
    personaA = await sembrarPersona(esc.e.A.id, { dni: dniCompartido, nombres: 'Ana', apellidos: 'Quispe Rojas' });
    personaB = await sembrarPersona(esc.e.B.id, { dni: dniCompartido, nombres: 'Zulema', apellidos: 'Vargas Tello' });
    claseA = await sembrarClase(esc, { estado: 'AUTORIZADA', alumnoId: personaA.id });
    claseB = await sembrarClase(esc, { academia: 'B', estado: 'AUTORIZADA', alumnoId: personaB.id });
    claseBCreada = await sembrarClase(esc, { academia: 'B', estado: 'CREADA', horaInicio: '12:00' });
    pagoB = await sembrarPagoDeClase(esc, claseB);
    claseBPagada = await sembrarClase(esc, { academia: 'B', estado: 'PAGADA', horaInicio: '15:00' });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const B = () => esc.e.B.id;
  const idsDe = (respuesta: { body: Objeto | null }, clave: string): string[] =>
    ((respuesta.body?.[clave] as { id: string }[] | undefined) ?? []).map((elemento) => elemento.id);

  describe('la búsqueda de personas', () => {
    it('buscar por el DNI que existe en las dos academias devuelve solo la persona de A, y la sesión de B solo la de B', async () => {
      const deA = await buscarPersonasApi(ctx, esc.cookies.admin, dniCompartido);
      const deB = await buscarPersonasApi(ctx, esc.cookies.adminB, dniCompartido);

      expect(deA.status, deA.texto).toBe(200);
      expect(idsDe(deA, 'personas')).toEqual([personaA.id]);
      expect(idsDe(deB, 'personas')).toEqual([personaB.id]);
      expect(deA.texto).not.toContain('Zulema');
      expect(deB.texto).not.toContain('Quispe Rojas');
    });

    it('buscar por el nombre de una persona de B desde A no devuelve nada, ni por nombres, ni por apellidos, ni en el otro orden', async () => {
      for (const texto of ['Zulema', 'Vargas', 'zulema vargas', 'Vargas Tello Zulema', 'Tello']) {
        const respuesta = await buscarPersonasApi(ctx, esc.cookies.admin, texto);

        expect(respuesta.status, respuesta.texto).toBe(200);
        expect(idsDe(respuesta, 'personas'), texto).toEqual([]);
        expect(respuesta.body?.['hayMas']).toBe(false);
      }
    });

    it('un `academiaId` en la consulta, en el cuerpo (400) o en una cabecera no cambia la búsqueda: sigue siendo la academia de la sesión', async () => {
      const enConsulta = await ctx.http.enviar('POST', `/api/clases-particulares/personas?academiaId=${B()}`, {
        cookie: esc.cookies.admin,
        cuerpo: { texto: 'Zulema' },
      });
      const enCuerpo = await ctx.http.enviar('POST', '/api/clases-particulares/personas', {
        cookie: esc.cookies.admin,
        cuerpo: { texto: 'Zulema', academiaId: B() },
      });
      const enCabecera = await ctx.http.enviar('POST', '/api/clases-particulares/personas', {
        cookie: esc.cookies.admin,
        cuerpo: { texto: 'Zulema' },
        headers: { 'x-academia-id': B(), 'x-academia': 'academia-b' },
      });

      expect(idsDe(enConsulta, 'personas')).toEqual([]);
      expect([enCuerpo.status, codigoDe(enCuerpo)]).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(idsDe(enCabecera, 'personas')).toEqual([]);
    });
  });

  describe('crear y editar con una persona o un entrenador de otra academia', () => {
    it('crear con un alumno de B responde 409 PERSONA_NO_VALIDA, con el mismo cuerpo que con un alumno inexistente, y no escribe', async () => {
      const antes = await instantaneaCompleta(ctx, esc);

      const deB = await crearClaseApi(ctx, esc.cookies.admin, cuerpoAlta(personaB.id, esc.e.entrenadorA.id));
      const inexistente = await crearClaseApi(ctx, esc.cookies.admin, cuerpoAlta(randomUUID(), esc.e.entrenadorA.id));

      expect([deB.status, codigoDe(deB)]).toEqual([409, 'PERSONA_NO_VALIDA']);
      expect([inexistente.status, codigoDe(inexistente)]).toEqual([409, 'PERSONA_NO_VALIDA']);
      expect(sinUuid(deB.texto)).toBe(sinUuid(inexistente.texto));
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
    });

    it('crear con un entrenador de B (o el administrador de B) responde 409 ENTRENADOR_NO_VALIDO, con el mismo cuerpo que con un entrenador inexistente, y no escribe', async () => {
      const antes = await instantaneaCompleta(ctx, esc);

      const deB = await crearClaseApi(ctx, esc.cookies.admin, cuerpoAlta(personaA.id, esc.entrenadorB.id));
      const admin = await crearClaseApi(ctx, esc.cookies.admin, cuerpoAlta(personaA.id, esc.e.adminB.id));
      const inexistente = await crearClaseApi(ctx, esc.cookies.admin, cuerpoAlta(personaA.id, randomUUID()));

      for (const respuesta of [deB, admin, inexistente]) {
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'ENTRENADOR_NO_VALIDO']);
      }
      expect(sinUuid(deB.texto)).toBe(sinUuid(inexistente.texto));
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
    });

    it('editar una clase creada de A con un alumno de B responde 409 PERSONA_NO_VALIDA y con un entrenador de B, 409 ENTRENADOR_NO_VALIDO, y la clase no cambia', async () => {
      const creada = await sembrarClase(esc, { estado: 'CREADA', alumnoId: personaA.id, horaInicio: '16:00' });
      const antes = await leerClases(A());

      const persona = await editarClaseApi(ctx, esc.cookies.admin, creada.id, { alumnoId: personaB.id });
      const entrenador = await editarClaseApi(ctx, esc.cookies.admin, creada.id, { entrenadorId: esc.entrenadorB.id });

      expect([persona.status, codigoDe(persona)], persona.texto).toEqual([409, 'PERSONA_NO_VALIDA']);
      expect([entrenador.status, codigoDe(entrenador)], entrenador.texto).toEqual([409, 'ENTRENADOR_NO_VALIDO']);
      expect(await leerClases(A())).toEqual(antes);
    });

    it('reprogramar una clase de A con un entrenador de B responde 409 ENTRENADOR_NO_VALIDO y la clase no cambia', async () => {
      const antes = await leerClases(A());

      const respuesta = await reprogramarClaseApi(
        ctx,
        esc.cookies.admin,
        claseA.id,
        cuerpoReprogramacion(esc.entrenadorB.id),
      );

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'ENTRENADOR_NO_VALIDO']);
      expect(await leerClases(A())).toEqual(antes);
    });
  });

  describe('las listas y las rutas con el id de una clase de B', () => {
    it('la lista del administrador de A y «por cobrar» no traen ninguna clase de B (y las de B, solo las de B), con un rango que cubre las dos', async () => {
      const lista = await listarClasesApi(ctx, esc.cookies.admin, '?desde=2026-11-01&hasta=2027-01-31');
      const porCobrar = await porCobrarApi(ctx, esc.cookies.secretaria);
      const listaB = await listarClasesApi(ctx, esc.cookies.adminB, '?desde=2026-11-01&hasta=2027-01-31');

      expect(lista.status, lista.texto).toBe(200);
      const deA = idsDe(lista, 'clasesParticulares');
      expect(deA).toContain(claseA.id);
      for (const ajena of [claseB.id, claseBCreada.id, claseBPagada.id]) {
        expect(deA, `la lista de A trae ${ajena} de B`).not.toContain(ajena);
        expect(idsDe(porCobrar, 'clasesParticulares')).not.toContain(ajena);
      }
      expect(idsDe(porCobrar, 'clasesParticulares')).toEqual([claseA.id]);
      expect(idsDe(listaB, 'clasesParticulares').sort()).toEqual([claseB.id, claseBCreada.id, claseBPagada.id].sort());
      expect(lista.texto).not.toContain('Zulema');
    });

    it('editar, autorizar, reprogramar, cancelar, cobrar en efectivo y subir un comprobante con el id de una clase de B responde 404 NO_ENCONTRADO y no cambia nada de B ni de A', async () => {
      const antesB = await instantaneaDeLaAcademia(B());
      const antes = await instantaneaCompleta(ctx, esc);
      const admin = esc.cookies.admin;
      const secretaria = esc.cookies.secretaria;

      const respuestas = [
        await editarClaseApi(ctx, admin, claseBCreada.id, { precio: '60' }),
        await autorizarClaseApi(ctx, admin, claseBCreada.id),
        await reprogramarClaseApi(ctx, admin, claseB.id, cuerpoReprogramacion(esc.e.entrenadorA.id)),
        await cancelarClaseApi(ctx, admin, claseBCreada.id, cuerpoCancelacion()),
        await cobrarEnEfectivoApi(ctx, secretaria, claseB.id, cuerpoCobroDeClase('50')),
        await cobrarEnEfectivoApi(ctx, admin, claseB.id, cuerpoCobroDeClase('50')),
        await subirComprobanteDeClase(ctx, claseB.id, { cookie: secretaria, datos: datosDeComprobanteDeClase() }),
      ];

      for (const respuesta of respuestas)
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([404, 'NO_ENCONTRADO']);
      expect(await instantaneaDeLaAcademia(B())).toBe(antesB);
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
    });

    it('el 404 de una clase de B es el mismo (estado y cuerpo, sin contar los UUID) que el de una clase que no existe', async () => {
      const deB = await autorizarClaseApi(ctx, esc.cookies.admin, claseBCreada.id);
      const inexistente = await autorizarClaseApi(ctx, esc.cookies.admin, randomUUID());

      expect([deB.status, codigoDe(deB)]).toEqual([404, 'NO_ENCONTRADO']);
      expect(deB.status).toBe(inexistente.status);
      expect(sinUuid(deB.texto)).toBe(sinUuid(inexistente.texto));
    });

    it('el administrador de B sí opera sus clases: autoriza la creada y B no ve ninguna clase de A', async () => {
      const autorizada = await autorizarClaseApi(ctx, esc.cookies.adminB, claseBCreada.id);

      expect(autorizada.status, autorizada.texto).toBe(200);
      expect(claseDe(autorizada).estado).toBe('AUTORIZADA');
      const lista = await listarClasesApi(ctx, esc.cookies.adminB, '?desde=2026-11-01&hasta=2027-01-31');
      expect(idsDe(lista, 'clasesParticulares')).not.toContain(claseA.id);
    });
  });

  describe('la bandeja, la aprobación, el rechazo y el ticket de pagos de clases de B', () => {
    it('la bandeja de A no trae el pago pendiente de la clase de B, y la de B sí lo trae, con su clase', async () => {
      const deA = await bandejaApi(ctx, esc.cookies.secretaria);
      const deB = await bandejaApi(ctx, esc.cookies.secretariaB);

      expect(deA.status, deA.texto).toBe(200);
      expect(idsDe(deA, 'pagos')).not.toContain(pagoB.id);
      expect(deA.texto).not.toContain('Zulema');
      expect(idsDe(deB, 'pagos')).toContain(pagoB.id);
    });

    it('aprobar, rechazar o pedir el ticket de un pago de una clase de B desde A responde 404 NO_ENCONTRADO y no cambia nada', async () => {
      const antesB = await instantaneaDeLaAcademia(B());
      const antes = await instantaneaCompleta(ctx, esc);

      const aprobacion = await aprobarPagoApi(ctx, esc.cookies.admin, pagoB.id);
      const rechazo = await rechazarPagoApi(ctx, esc.cookies.admin, pagoB.id);
      const ticket = await ctx.http.get(`/api/pagos/${claseBPagada.pagoId}/ticket`, { cookie: esc.cookies.secretaria });

      for (const respuesta of [aprobacion, rechazo, ticket]) {
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([404, 'NO_ENCONTRADO']);
      }
      expect(await instantaneaDeLaAcademia(B())).toBe(antesB);
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
    });
  });

  describe('el choque del entrenador solo mira la academia de la sesión', () => {
    it('una clase de A a la misma fecha y hora que una de B (con otro entrenador de otra academia) se crea sin ENTRENADOR_OCUPADO, y la de B también', async () => {
      // En A ya hay una clase a las 10:00 (`claseA`), así que la nueva de A va a las 12:00: no choca dentro de A y coincide en fecha y hora
      // con la clase CREADA de B (`claseBCreada`, 12:00, con el entrenador de B). Solo el aislamiento entre academias podría hacerla chocar.
      expect(claseBCreada).toMatchObject({
        fecha: '2026-12-15',
        horaInicio: '12:00',
        entrenadorId: esc.entrenadorB.id,
      });

      const creadaA = await crearClaseApi(
        ctx,
        esc.cookies.admin,
        cuerpoAlta(personaA.id, esc.e.entrenadorA.id, { horaInicio: '12:00' }),
      );
      const creadaB = await crearClaseApi(
        ctx,
        esc.cookies.adminB,
        cuerpoAlta(personaB.id, esc.entrenadorB.id, { horaInicio: '17:00' }),
      );

      expect(creadaA.status, creadaA.texto).toBe(201);
      expect(creadaB.status, creadaB.texto).toBe(201);
    });

    it('la clase grupal de A del martes a las 18:00 hace chocar a una particular de A de ese día y hora, y no a una de B con el entrenador de B', async () => {
      // La clase grupal de A del martes 18:00 es del entrenador de A: chocar con ella es un choque de A.
      const choqueDeA = await crearClaseApi(
        ctx,
        esc.cookies.admin,
        cuerpoAlta(personaA.id, esc.e.entrenadorA.id, { fecha: '2026-12-15', horaInicio: '18:00' }),
      );
      // El mismo día y hora, en B, con el entrenador de B (que da su clase del martes a las 18:00 si la hubiera): no choca.
      const libreEnB = await crearClaseApi(
        ctx,
        esc.cookies.adminB,
        cuerpoAlta(personaB.id, esc.entrenadorB.id, { fecha: '2026-12-15', horaInicio: '18:00' }),
      );

      expect([choqueDeA.status, codigoDe(choqueDeA)], choqueDeA.texto).toEqual([409, 'ENTRENADOR_OCUPADO']);
      expect(libreEnB.status, libreEnB.texto).toBe(201);
    });
  });

  describe('un identificador de academia en la dirección, el cuerpo o una cabecera no cambia nada', () => {
    it('crear con ?academiaId= de B y con cabeceras de B crea la clase en A (la academia de la sesión), y nunca en B', async () => {
      const antesB = await instantaneaDeLaAcademia(B());

      const respuesta = await ctx.http.enviar('POST', `${RUTA_CLASES}?academiaId=${B()}`, {
        cookie: esc.cookies.admin,
        cuerpo: cuerpoAlta(personaA.id, esc.e.entrenadorA.id, { horaInicio: '09:00' }),
        headers: { 'x-academia-id': B(), 'x-academia': 'academia-b' },
      });

      expect(respuesta.status, respuesta.texto).toBe(201);
      const creada = (await leerClases(A())).find((c) => c.id === claseDe(respuesta).id);
      expect(creada?.academia_id).toBe(A());
      expect(await instantaneaDeLaAcademia(B())).toBe(antesB);
    });

    it('un `academiaId` en el cuerpo de cada escritura responde 400 SOLICITUD_INVALIDA (campo de más) y no escribe', async () => {
      const admin = esc.cookies.admin;
      const secretaria = esc.cookies.secretaria;
      const creada = await sembrarClase(esc, { estado: 'CREADA', horaInicio: '16:30' });
      const antesConCreada = await instantaneaCompleta(ctx, esc);

      const respuestas = [
        await crearClaseApi(ctx, admin, { ...cuerpoAlta(personaA.id, esc.e.entrenadorA.id), academiaId: B() }),
        await editarClaseApi(ctx, admin, creada.id, { precio: '60', academiaId: B() }),
        await ctx.http.post(rutaAutorizacion(creada.id), { academiaId: B() }, { cookie: admin }),
        await reprogramarClaseApi(ctx, admin, claseA.id, {
          ...cuerpoReprogramacion(esc.e.entrenadorA.id),
          academiaId: B(),
        }),
        await cancelarClaseApi(ctx, admin, creada.id, { ...cuerpoCancelacion(), academiaId: B() }),
        await cobrarEnEfectivoApi(ctx, secretaria, claseA.id, { ...cuerpoCobroDeClase('50'), academiaId: B() }),
        await subirComprobanteDeClase(ctx, claseA.id, {
          cookie: secretaria,
          datos: { ...datosDeComprobanteDeClase(), academiaId: B() },
        }),
      ];

      for (const respuesta of respuestas)
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(await instantaneaCompleta(ctx, esc)).toBe(antesConCreada);
    });
  });
});
