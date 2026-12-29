// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 14; D-43 punto 9 y P3): no hay particulares en domingo (el 20/12 pasa al 19/12). No cambia ninguna comprobación.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  camposConError,
  CLAVES_DE_LA_CLASE,
  type ClaseApi,
  codigoDe,
  type Escenario016,
  HOY_016,
  instantaneaCompleta,
  listarClasesApi,
  prepararEscenarioDe016,
  resumen,
  sembrarClase,
  sembrarClasesEnMasa,
} from '../../utilidades/escenario-clases-particulares';
import { enLima } from '../../utilidades/caja';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { cookiesDePagos } from '../../utilidades/escenario-pagos';

// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 14; D-43 punto 9 y P3): no hay particulares en domingo; los bordes de los rangos se mueven a días con clases. No cambia lo que se comprueba.
// Spec 016, criterio 16 (prueba obligatoria, no protegida): `GET /api/clases-particulares?desde=&hasta=&estado=` y DT-43: el rango por omisión (hoy − 31 a hoy + 92), un solo extremo (el otro se calcula con 123 días de ancho),
// `desde ≤ hasta` y como mucho 366 días de diferencia contados en días y no como texto (F-1: años de cuatro cifras como 9999), el filtro por estado, el orden, los parámetros repetidos, con corchetes o desconocidos (400) y que
// no escribe ni audita. Con el reloj en `AHORA_007` (11/11/2026), el rango por omisión es 2026-10-11 a 2027-02-11.

interface ListaApi {
  desde: string;
  hasta: string;
  clasesParticulares: ClaseApi[];
  hayMas: boolean;
}

describe('la lista de clases particulares del administrador (criterio 16, DT-43)', () => {
  let ctx: AppCarnet;
  let esc: Escenario016;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe016(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const lista = async (consulta = ''): Promise<ListaApi> => {
    const respuesta = await listarClasesApi(ctx, esc.cookies.admin, consulta);
    expect(respuesta.status, `${consulta}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
    expect(Object.keys(respuesta.body ?? {}).sort()).toEqual(['clasesParticulares', 'desde', 'hasta', 'hayMas']);
    return respuesta.body as unknown as ListaApi;
  };
  const ids = (resultado: ListaApi) => resultado.clasesParticulares.map((c) => c.id);

  it('el reloj del escenario es el 11/11/2026 en Lima', () => {
    expect(HOY_016).toBe('2026-11-11');
  });

  describe('el rango por omisión', () => {
    it('es de hoy − 31 días a hoy + 92 días, con los dos extremos incluidos', async () => {
      // 038a: no hay particulares en domingo; desde el jueves 12/11 los dos extremos (12/10 y 12/02) caen en días con clases.
      const ahora = enLima('2026-11-12', '10:00');
      ctx.reloj.fijar(ahora);
      esc.cookies.admin = cookiesDePagos(esc.e, ahora).admin;
      const antes = await sembrarClase(esc, { fecha: '2026-10-10' });
      const primera = await sembrarClase(esc, { fecha: '2026-10-12' });
      const ultima = await sembrarClase(esc, { fecha: '2027-02-12' });
      const despues = await sembrarClase(esc, { fecha: '2027-02-13' });

      const resultado = await lista();

      expect([resultado.desde, resultado.hasta]).toEqual(['2026-10-12', '2027-02-12']);
      expect(ids(resultado)).toEqual([primera.id, ultima.id]);
      expect(ids(resultado)).not.toContain(antes.id);
      expect(ids(resultado)).not.toContain(despues.id);
      expect(resultado.hayMas).toBe(false);
    });

    it('trae las clases en cualquier estado, también las canceladas y las pasadas, y cada elemento es claseParticularSchema', async () => {
      const creada = await sembrarClase(esc, { estado: 'CREADA', fecha: '2026-11-20' });
      const cancelada = await sembrarClase(esc, { estado: 'CANCELADA', fecha: '2026-11-21' });
      const pasada = await sembrarClase(esc, { estado: 'REALIZADA', fecha: '2026-11-05' });

      const resultado = await lista();

      expect(ids(resultado)).toEqual([pasada.id, creada.id, cancelada.id]);
      for (const clase of resultado.clasesParticulares) {
        expect(Object.keys(clase).sort()).toEqual(CLAVES_DE_LA_CLASE);
      }
    });
  });

  describe('un solo extremo (DT-43)', () => {
    it('solo `desde`: el `hasta` es desde + 123 días', async () => {
      // 038a: con `desde` el lunes 30/11, el `hasta` es el viernes 02/04 y ningún borde cae en domingo.
      const dentro = await sembrarClase(esc, { fecha: '2027-04-02' });
      const fuera = await sembrarClase(esc, { fecha: '2027-04-03' });
      const antes = await sembrarClase(esc, { fecha: '2026-11-28' });

      const resultado = await lista('?desde=2026-11-30');

      expect([resultado.desde, resultado.hasta]).toEqual(['2026-11-30', '2027-04-02']);
      expect(ids(resultado)).toEqual([dentro.id]);
      expect(ids(resultado)).not.toContain(fuera.id);
      expect(ids(resultado)).not.toContain(antes.id);
    });

    it('solo `hasta`: el `desde` es hasta − 123 días', async () => {
      const dentro = await sembrarClase(esc, { fecha: '2026-07-31' });
      const fuera = await sembrarClase(esc, { fecha: '2026-07-30' });
      const despues = await sembrarClase(esc, { fecha: '2026-12-02' });

      const resultado = await lista('?hasta=2026-12-01');

      expect([resultado.desde, resultado.hasta]).toEqual(['2026-07-31', '2026-12-01']);
      expect(ids(resultado)).toEqual([dentro.id]);
      expect(ids(resultado)).not.toContain(fuera.id);
      expect(ids(resultado)).not.toContain(despues.id);
    });

    it('un `desde` lejano en el futuro o un `hasta` lejano en el pasado no dan un rango invertido ni de más de 366 días', async () => {
      const futuro = await lista('?desde=2099-06-01');
      const pasado = await lista('?hasta=2001-06-01');

      expect([futuro.desde, futuro.hasta]).toEqual(['2099-06-01', '2099-10-02']);
      expect([pasado.desde, pasado.hasta]).toEqual(['2001-01-29', '2001-06-01']);
    });

    it('en el borde del calendario (años 0001 y 9999) el extremo calculado no se sale del calendario', async () => {
      const final = await lista('?desde=9999-12-31');
      const cercano = await lista('?desde=9999-10-01');
      const inicial = await lista('?hasta=0001-01-01');

      expect([final.desde, final.hasta]).toEqual(['9999-12-31', '9999-12-31']);
      expect([cercano.desde, cercano.hasta]).toEqual(['9999-10-01', '9999-12-31']);
      expect([inicial.desde, inicial.hasta]).toEqual(['0001-01-01', '0001-01-01']);
    });
  });

  describe('desde ≤ hasta y como mucho 366 días (F-1)', () => {
    it('el mismo día es un rango válido; un `hasta` anterior al `desde` es 400 en `hasta`', async () => {
      const dia = await lista('?desde=2026-12-15&hasta=2026-12-15');
      const invertido = await listarClasesApi(ctx, esc.cookies.admin, '?desde=2026-12-15&hasta=2026-12-14');

      expect([dia.desde, dia.hasta]).toEqual(['2026-12-15', '2026-12-15']);
      expect(resumen(invertido)).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(camposConError(invertido)).toEqual(['hasta']);
    });

    it('con 366 días de diferencia se acepta y con 367 es 400 en `hasta`', async () => {
      const permitido = await lista('?desde=2026-01-01&hasta=2027-01-02');
      const demasiado = await listarClasesApi(ctx, esc.cookies.admin, '?desde=2026-01-01&hasta=2027-01-03');

      expect([permitido.desde, permitido.hasta]).toEqual(['2026-01-01', '2027-01-02']);
      expect(resumen(demasiado)).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(camposConError(demasiado)).toEqual(['hasta']);
    });

    it('cuenta los días del calendario también con un año bisiesto de por medio', async () => {
      // 2027-03-01 a 2028-03-01 son 366 días (febrero de 2028 tiene 29); a 2028-03-02, 367.
      const permitido = await lista('?desde=2027-03-01&hasta=2028-03-01');
      const demasiado = await listarClasesApi(ctx, esc.cookies.admin, '?desde=2027-03-01&hasta=2028-03-02');

      expect([permitido.desde, permitido.hasta]).toEqual(['2027-03-01', '2028-03-01']);
      expect(resumen(demasiado)).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(camposConError(demasiado)).toEqual(['hasta']);
    });

    it('con el año 9999 (cuatro cifras en el límite) se mide en días y no como texto: un rango válido se acepta y uno de más de 366 días, no', async () => {
      const anioCompleto = await lista('?desde=9999-01-01&hasta=9999-12-31');
      const justo = await lista('?desde=9998-12-30&hasta=9999-12-31');
      const demasiado = await listarClasesApi(ctx, esc.cookies.admin, '?desde=9998-12-29&hasta=9999-12-31');
      const invertido = await listarClasesApi(ctx, esc.cookies.admin, '?desde=9999-12-31&hasta=9999-01-01');
      const muyLejos = await listarClasesApi(ctx, esc.cookies.admin, '?desde=2026-01-01&hasta=9999-12-31');

      expect([anioCompleto.desde, anioCompleto.hasta]).toEqual(['9999-01-01', '9999-12-31']);
      expect([justo.desde, justo.hasta]).toEqual(['9998-12-30', '9999-12-31']);
      expect(resumen(demasiado)).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(camposConError(demasiado)).toEqual(['hasta']);
      expect(resumen(invertido)).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(camposConError(invertido)).toEqual(['hasta']);
      expect(resumen(muyLejos)).toEqual([400, 'SOLICITUD_INVALIDA']);
    });
  });

  describe('el filtro por estado y el orden', () => {
    it('`estado=` deja solo las clases de ese estado, y cada estado vale', async () => {
      const porEstado = {
        CREADA: await sembrarClase(esc, { estado: 'CREADA', horaInicio: '08:00' }),
        AUTORIZADA: await sembrarClase(esc, { estado: 'AUTORIZADA', horaInicio: '09:00' }),
        PAGADA: await sembrarClase(esc, { estado: 'PAGADA', horaInicio: '10:00' }),
        REALIZADA: await sembrarClase(esc, { estado: 'REALIZADA', fecha: '2026-11-05', horaInicio: '11:00' }),
        CANCELADA: await sembrarClase(esc, { estado: 'CANCELADA', horaInicio: '12:00' }),
      };

      for (const [estado, clase] of Object.entries(porEstado)) {
        expect(ids(await lista(`?estado=${estado}`)), estado).toEqual([clase.id]);
      }
      expect((await lista()).clasesParticulares).toHaveLength(5);
    });

    it('el filtro por estado respeta el rango', async () => {
      const dentro = await sembrarClase(esc, { estado: 'AUTORIZADA', fecha: '2026-12-15' });
      await sembrarClase(esc, { estado: 'AUTORIZADA', fecha: '2027-06-15' });

      const resultado = await lista('?estado=AUTORIZADA');

      expect(ids(resultado)).toEqual([dentro.id]);
    });

    it('ordena por fecha, hora de inicio y, a igual horario, por id', async () => {
      const tarde = await sembrarClase(esc, { fecha: '2026-12-15', horaInicio: '15:00' });
      const temprano = await sembrarClase(esc, { fecha: '2026-12-15', horaInicio: '09:00' });
      const otroDia = await sembrarClase(esc, { fecha: '2026-12-10', horaInicio: '19:00' });
      const mismoHorarioA = await sembrarClase(esc, { fecha: '2026-12-16', horaInicio: '10:00' });
      const mismoHorarioB = await sembrarClase(esc, {
        fecha: '2026-12-16',
        horaInicio: '10:00',
        entrenadorId: esc.entrenadorA2.id,
      });
      const empatadas = [mismoHorarioA.id, mismoHorarioB.id].sort();

      const resultado = await lista();

      expect(ids(resultado)).toEqual([otroDia.id, temprano.id, tarde.id, ...empatadas]);
    });

    it('como mucho 500: con más trae 500 y `hayMas`, y con 365 no', async () => {
      await sembrarClasesEnMasa(esc, 366, 'AUTORIZADA');
      await sembrarClasesEnMasa(esc, 366, 'CREADA');

      const mucho = await lista('?desde=2027-01-01&hasta=2027-12-31');

      expect(mucho.clasesParticulares).toHaveLength(500);
      expect(mucho.hayMas).toBe(true);
      expect(mucho.clasesParticulares.map((c) => c.fecha)).toEqual(
        [...mucho.clasesParticulares.map((c) => c.fecha)].sort(),
      );

      const poco = await lista('?desde=2027-01-01&hasta=2027-12-31&estado=CREADA');
      expect(poco.clasesParticulares).toHaveLength(365);
      expect(poco.hayMas).toBe(false);
    });
  });

  describe('los parámetros', () => {
    it.each([
      ['`desde` repetido', '?desde=2026-12-01&desde=2026-12-02', 'desde'],
      ['`hasta` repetido', '?hasta=2026-12-01&hasta=2026-12-02', 'hasta'],
      ['`estado` repetido', '?estado=CREADA&estado=AUTORIZADA', 'estado'],
      ['`desde` con corchetes', '?desde[]=2026-12-01', 'desde'],
      ['`estado` con corchetes', '?estado[]=CREADA', 'estado'],
      ['`hasta` con objeto', '?hasta[x]=2026-12-01', 'hasta'],
    ])('%s es 400 en ese campo', async (_nombre, consulta, campo) => {
      const respuesta = await listarClasesApi(ctx, esc.cookies.admin, consulta);

      expect(resumen(respuesta)).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(camposConError(respuesta)).toContain(campo);
    });

    it.each([
      ['un estado que no existe', '?estado=BORRADA'],
      ['un estado en minúsculas', '?estado=creada'],
      ['un estado vacío', '?estado='],
      ['una fecha que no existe', '?desde=2026-02-30'],
      ['una fecha con otra forma', '?desde=15/12/2026'],
      ['una fecha vacía', '?hasta='],
      ['un parámetro que la API no define', '?foo=1'],
      ['una academia en la dirección', '?academiaId=00000000-0000-4000-8000-000000000001'],
      ['`__proto__` como parámetro', '?__proto__=1'],
      ['`constructor` como parámetro', '?constructor=1'],
    ])('%s es 400', async (_nombre, consulta) => {
      const respuesta = await listarClasesApi(ctx, esc.cookies.admin, consulta);

      expect(resumen(respuesta)).toEqual([400, 'SOLICITUD_INVALIDA']);
    });

    it('un 400 no trae clases ni escribe nada', async () => {
      await sembrarClase(esc);

      const respuesta = await listarClasesApi(ctx, esc.cookies.admin, '?desde=2026-12-01&desde=2026-12-02');

      expect(respuesta.body?.['clasesParticulares']).toBeUndefined();
      expect(codigoDe(respuesta)).toBe('SOLICITUD_INVALIDA');
    });
  });

  describe('es una lectura', () => {
    it('no escribe, no cambia ninguna fila y no audita, con o sin filtros', async () => {
      await sembrarClase(esc, { estado: 'AUTORIZADA' });
      await sembrarClase(esc, { estado: 'CREADA', fecha: '2026-12-19' });
      const instantanea = await instantaneaCompleta(ctx, esc);
      const auditoriaAntes = await leerAuditoriaDeAcademia(esc.e.A.id);

      await lista();
      await lista('?estado=AUTORIZADA');
      await lista('?desde=2026-12-01');
      await listarClasesApi(ctx, esc.cookies.admin, '?desde=2026-12-15&hasta=2026-12-01');

      expect(await instantaneaCompleta(ctx, esc)).toBe(instantanea);
      expect(await leerAuditoriaDeAcademia(esc.e.A.id)).toEqual(auditoriaAntes);
    });
  });
});
