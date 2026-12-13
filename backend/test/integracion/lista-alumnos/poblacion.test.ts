// spec: 025-lista-alumnos (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sembrarAlumno } from '../../utilidades/escenario-cierre';
import { type EscenarioDeAsistencia, prepararEscenarioDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { cuerpoCobro, rutaCobro, sembrarCobrable } from '../../utilidades/escenario-pagos';
import { rutaAprobacion, sembrarEnVerificacion, sembrarRechazada } from '../../utilidades/escenario-pagos-007b';
import { camposConError, codigoDe } from '../../utilidades/escenario-panel';
import { crearAlumnoDeNoviembre } from '../../utilidades/escenario-renovacion';
import { sembrarSolicitud, type SolicitudSembrada } from '../../utilidades/inscripciones';
import {
  exigirRutaDeLaLista,
  idsOrdenados,
  listaDe,
  ordenados,
  pedirLista,
  textoCompleto,
} from '../../utilidades/lista-alumnos';

// Criterio 6 (crítico, RN-01, RN-05): sin filtros, la lista son todos los alumnos de la academia con `estado` `ALUMNO_ACTIVO`, `ALUMNO_VENCIDO` o `INACTIVO`, tengan o no mensualidad. Un `CLIENTE` (solicitud pendiente, con el pago en verificación, rechazado o cancelado)
// nunca sale ni cuenta en `total`, aunque se busque por su DNI o su nombre exacto; cuando su primer pago se confirma (RN-01), sale en la siguiente petición.
// Lecturas estrictas elegidas: los clientes se siembran de las cinco formas que tiene el sistema (solicitud pendiente con la reserva vigente, Yape en verificación, Yape rechazado, solicitud cancelada y solicitud vencida) y se buscan por su DNI, por su nombre y apellido exactos, por
// el apellido solo, por una parte del nombre y con cada filtro de mensualidad (ninguno de los cinco valores del filtro puede traerlos); los alumnos son uno activo con mensualidad, uno vencido, uno inactivo con una matrícula y uno activo sin ninguna matrícula; «se confirma el pago» es
// la confirmación por la API (cobro en efectivo y aprobación de un Yape, con la caja de hoy abierta) y no un cambio directo de la base; el reloj está en el 11/11/2026 a las 10:00 de Lima.

describe('criterio 6: quiénes salen en la lista de alumnos (nunca un CLIENTE)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;
  let activo: { alumnoId: string; dni: string };
  let vencido: { alumnoId: string; dni: string };
  let inactivo: { alumnoId: string; dni: string };
  let sinMatricula: { alumnoId: string; dni: string };
  let pendiente: SolicitudSembrada;
  let enVerificacion: SolicitudSembrada & { pagoId: string };
  let rechazado: SolicitudSembrada;
  let cancelado: SolicitudSembrada;
  let vencida: SolicitudSembrada;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    exigirRutaDeLaLista(ctx.app);
    esc = await prepararEscenarioDeAsistencia(ctx);
    activo = await crearAlumnoDeNoviembre(undefined, esc, {
      dni: '38000001',
      nombres: 'Alicia',
      apellidos: 'PoblacionActivaZq',
    });
    vencido = await crearAlumnoDeNoviembre(undefined, esc, {
      dni: '38000002',
      nombres: 'Vera',
      apellidos: 'PoblacionVencidaZq',
      mes: { anio: 2026, mes: 10 },
      estadoDelAlumno: 'ALUMNO_VENCIDO',
    });
    inactivo = await crearAlumnoDeNoviembre(undefined, esc, {
      dni: '38000003',
      nombres: 'Ines',
      apellidos: 'PoblacionInactivaZq',
      estadoDelAlumno: 'INACTIVO',
    });
    sinMatricula = await sembrarAlumno(esc, {
      estado: 'ALUMNO_ACTIVO',
      matriculas: [],
      dni: '38000004',
      nombres: 'Sara',
      apellidos: 'PoblacionSinMatriculaZq',
    });
    pendiente = await sembrarCobrable(esc.e, { dni: '38100001', nombres: 'Clara', apellidos: 'ClientePendienteZq' });
    enVerificacion = await sembrarEnVerificacion(esc.e, {
      dni: '38100002',
      nombres: 'Camila',
      apellidos: 'ClienteEnVerificacionZq',
    });
    rechazado = await sembrarRechazada(esc.e, { dni: '38100003', nombres: 'Carla', apellidos: 'ClienteRechazadoZq' });
    cancelado = await sembrarSolicitud(esc.e.A.id, {
      planId: esc.e.plan.id,
      claseIds: [esc.e.lunes.id],
      estado: 'CANCELADA',
      dni: '38100004',
      nombres: 'Celia',
      apellidos: 'ClienteCanceladoZq',
    });
    vencida = await sembrarSolicitud(esc.e.A.id, {
      planId: esc.e.plan.id,
      claseIds: [esc.e.lunes.id],
      estado: 'VENCIDA',
      dni: '38100005',
      nombres: 'Cintia',
      apellidos: 'ClienteVencidoZq',
    });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const pedir = (cuerpo?: unknown, cookie: string = esc.cookies.secretaria) => pedirLista(ctx.app, cookie, cuerpo);
  const ALUMNOS = () => [activo, vencido, inactivo, sinMatricula];
  const CLIENTES = (): [string, SolicitudSembrada, string, string][] => [
    ['con la solicitud pendiente de pago', pendiente, 'Clara', 'ClientePendienteZq'],
    ['con el Yape en verificación', enVerificacion, 'Camila', 'ClienteEnVerificacionZq'],
    ['con el Yape rechazado', rechazado, 'Carla', 'ClienteRechazadoZq'],
    ['con la solicitud cancelada', cancelado, 'Celia', 'ClienteCanceladoZq'],
    ['con la solicitud vencida', vencida, 'Cintia', 'ClienteVencidoZq'],
  ];
  const DE_LOS_CLIENTES = () =>
    CLIENTES().flatMap(([, cliente, nombres, apellidos]) => [cliente.alumnoId, cliente.dni, nombres, apellidos]);

  it('criterio 6: sin filtros salen los cuatro alumnos (activo, vencido, inactivo y activo sin matrícula, con o sin mensualidad) y ningún cliente; total cuenta solo a los alumnos', async () => {
    const respuesta = await pedir({});

    const lista = listaDe(respuesta);
    expect(idsOrdenados(respuesta)).toEqual(ordenados(ALUMNOS().map((alumno) => alumno.alumnoId)));
    expect(lista.total).toBe(4);
    const estados = Object.fromEntries(lista.alumnos.map((fila) => [fila.id, fila.estado]));
    expect(estados).toEqual({
      [activo.alumnoId]: 'ALUMNO_ACTIVO',
      [vencido.alumnoId]: 'ALUMNO_VENCIDO',
      [inactivo.alumnoId]: 'INACTIVO',
      [sinMatricula.alumnoId]: 'ALUMNO_ACTIVO',
    });
    expect(lista.alumnos.every((fila) => fila.estado !== 'CLIENTE')).toBe(true);
    const texto = textoCompleto(respuesta);
    for (const valor of DE_LOS_CLIENTES()) expect(texto, `no puede aparecer «${valor}»`).not.toContain(valor);
  });

  it('criterio 6: ni sin cuerpo ni con {} ni con cada filtro (estado, nivel, mensualidad, foto, página) sale un cliente ni cuenta en total', async () => {
    const cuerpos: [string, unknown][] = [
      ['sin cuerpo', undefined],
      ['estado ALUMNO_ACTIVO', { estado: 'ALUMNO_ACTIVO' }],
      ['estado ALUMNO_VENCIDO', { estado: 'ALUMNO_VENCIDO' }],
      ['estado INACTIVO', { estado: 'INACTIVO' }],
      ['nivel BASICO', { nivel: 'BASICO' }],
      ['conFoto false', { conFoto: false }],
      ['mensualidad AL_DIA', { mensualidad: 'AL_DIA' }],
      ['mensualidad POR_VENCER', { mensualidad: 'POR_VENCER' }],
      ['mensualidad VENCIDO', { mensualidad: 'VENCIDO' }],
      ['mensualidad PENDIENTE_VERIFICACION', { mensualidad: 'PENDIENTE_VERIFICACION' }],
      ['mensualidad SIN_MENSUALIDAD', { mensualidad: 'SIN_MENSUALIDAD' }],
      ['página 1', { pagina: 1 }],
      ['texto Zq (en todos los apellidos)', { texto: 'Zq' }],
    ];

    for (const [nombre, cuerpo] of cuerpos) {
      const respuesta = await pedir(cuerpo);

      const lista = listaDe(respuesta);
      const texto = textoCompleto(respuesta);
      for (const valor of DE_LOS_CLIENTES())
        expect(texto, `${nombre}: no puede aparecer «${valor}»`).not.toContain(valor);
      expect(
        lista.alumnos.every((fila) => fila.estado !== 'CLIENTE'),
        nombre,
      ).toBe(true);
      expect(lista.total, nombre).toBe(lista.alumnos.length);
    }
  });

  it.each([
    ['con la solicitud pendiente de pago', 'pendiente'],
    ['con el Yape en verificación', 'enVerificacion'],
    ['con el Yape rechazado', 'rechazado'],
    ['con la solicitud cancelada', 'cancelado'],
    ['con la solicitud vencida', 'vencida'],
  ] as const)(
    'criterio 6: un cliente %s no sale aunque se busque por su DNI, por su nombre y apellido exactos, por el apellido o por una parte del nombre: total 0',
    async (_nombre, clave) => {
      const cliente = { pendiente, enVerificacion, rechazado, cancelado, vencida }[clave];
      const [, , nombres, apellidos] = CLIENTES().find(([, uno]) => uno.alumnoId === cliente.alumnoId) as [
        string,
        SolicitudSembrada,
        string,
        string,
      ];

      for (const texto of [
        cliente.dni,
        `${nombres} ${apellidos}`,
        `${apellidos} ${nombres}`,
        apellidos,
        nombres,
        apellidos.slice(0, 8),
        apellidos.toLowerCase(),
        'Cliente',
      ]) {
        for (const filtros of [{}, { nivel: 'BASICO' }, { mensualidad: 'SIN_MENSUALIDAD' }, { conFoto: false }]) {
          const respuesta = await pedir({ texto, ...filtros });

          const lista = listaDe(respuesta);
          expect([lista.total, lista.alumnos], `buscar «${texto}» con ${JSON.stringify(filtros)}`).toEqual([0, []]);
        }
      }
    },
  );

  it('criterio 6: un cliente no es un alumno: filtrar por estado CLIENTE es un 400 con el campo estado (no devuelve ni lista vacía)', async () => {
    const respuesta = await pedir({ estado: 'CLIENTE' });

    expect([respuesta.status, codigoDe(respuesta)]).toEqual([400, 'SOLICITUD_INVALIDA']);
    expect(camposConError(respuesta)).toContain('estado');
    expect(respuesta.body?.['alumnos']).toBeUndefined();
  });

  it('criterio 6: cada filtro de estado deja solo a los alumnos de ese estado (los clientes no se cuelan en ninguno)', async () => {
    const porEstado = async (estado: string) => idsOrdenados(await pedir({ estado }));

    expect(await porEstado('ALUMNO_ACTIVO')).toEqual(ordenados([activo.alumnoId, sinMatricula.alumnoId]));
    expect(await porEstado('ALUMNO_VENCIDO')).toEqual([vencido.alumnoId]);
    expect(await porEstado('INACTIVO')).toEqual([inactivo.alumnoId]);
  });

  it('criterio 6: «Sin mensualidad» trae al inactivo y al alumno sin ninguna matrícula, no a los clientes (que tampoco tienen mensualidad); «Pendiente de verificación» no trae al cliente cuyo Yape está en verificación', async () => {
    const sinMensualidad = await pedir({ mensualidad: 'SIN_MENSUALIDAD' });
    const enRevision = await pedir({ mensualidad: 'PENDIENTE_VERIFICACION' });

    expect(idsOrdenados(sinMensualidad)).toEqual(ordenados([inactivo.alumnoId, sinMatricula.alumnoId]));
    expect(listaDe(sinMensualidad).total).toBe(2);
    expect([listaDe(enRevision).total, listaDe(enRevision).alumnos]).toEqual([0, []]);
    expect(idsOrdenados(await pedir({ mensualidad: 'AL_DIA' }))).toEqual([activo.alumnoId]);
    expect(idsOrdenados(await pedir({ mensualidad: 'VENCIDO' }))).toEqual([vencido.alumnoId]);
  });

  describe('cuando su primer pago se confirma (RN-01), el cliente sale en la siguiente petición', () => {
    it('criterio 6: tras cobrar en efectivo la solicitud pendiente, esa persona sale (y su DNI y su nombre la encuentran); los demás clientes siguen sin salir', async () => {
      const antes = await pedir({});
      const buscarAntes = await pedir({ texto: pendiente.dni });
      expect(listaDe(antes).total).toBe(4);
      expect(listaDe(buscarAntes).total).toBe(0);

      const cobro = await ctx.http.post(rutaCobro(pendiente.solicitudId), cuerpoCobro('42.00'), {
        cookie: esc.cookies.secretaria,
      });
      expect(cobro.status, `cobrar en efectivo: ${cobro.texto.slice(0, 300)}`).toBe(201);

      const despues = await pedir({});
      const lista = listaDe(despues);
      expect(lista.total).toBe(5);
      expect(idsOrdenados(despues)).toEqual(
        ordenados([...ALUMNOS().map((alumno) => alumno.alumnoId), pendiente.alumnoId]),
      );
      const fila = lista.alumnos.find((una) => una.id === pendiente.alumnoId);
      expect(fila).toMatchObject({ nombres: 'Clara', apellidos: 'ClientePendienteZq', estado: 'ALUMNO_ACTIVO' });
      const porDni = await pedir({ texto: pendiente.dni });
      expect(idsOrdenados(porDni)).toEqual([pendiente.alumnoId]);
      expect(textoCompleto(porDni)).not.toContain(pendiente.dni);
      expect(idsOrdenados(await pedir({ texto: 'Clara ClientePendienteZq' }))).toEqual([pendiente.alumnoId]);
      for (const otro of [enVerificacion, rechazado, cancelado, vencida]) {
        expect(idsOrdenados(despues), 'los demás clientes siguen sin salir').not.toContain(otro.alumnoId);
      }
    });

    it('criterio 6: tras aprobar el Yape en verificación, esa persona sale en la siguiente petición; mientras esté en verificación no sale', async () => {
      const mientras = await pedir({ texto: enVerificacion.dni });
      expect(listaDe(mientras).total).toBe(0);

      const aprobacion = await ctx.http.post(
        rutaAprobacion(enVerificacion.pagoId),
        {},
        { cookie: esc.cookies.secretaria },
      );
      expect(aprobacion.status, `aprobar el Yape: ${aprobacion.texto.slice(0, 300)}`).toBe(200);

      const despues = await pedir({});
      const lista = listaDe(despues);
      expect(lista.total).toBe(5);
      const fila = lista.alumnos.find((una) => una.id === enVerificacion.alumnoId);
      expect(fila).toMatchObject({ nombres: 'Camila', apellidos: 'ClienteEnVerificacionZq', estado: 'ALUMNO_ACTIVO' });
      expect(idsOrdenados(await pedir({ texto: enVerificacion.dni }))).toEqual([enVerificacion.alumnoId]);
    });
  });
});
