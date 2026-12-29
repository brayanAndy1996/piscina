// spec: 024-clase-varios-dias (pruebas protegidas)
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 14; D-43 punto 9 y P3, aprobada por Bryan el 22/12/2026): el lote lleva de 1 a 6 días (sin domingo): los casos de siete días pasan a seis. No se quitó ninguna comprobación.
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conFilasRetenidas } from '../../utilidades/carreras';
import {
  ACCION_CLASE_ACTUALIZADA,
  ACCION_CLASE_CREADA,
  clasesDeLote,
  cuerpoDeLote,
  cuerpoLote,
  exigirRutaDelLote,
} from '../../utilidades/clases-lote';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  abrirRetenedor,
  BLOQUES,
  type ClaseDePrueba,
  type ClientePC,
  conLimite,
  crearClaseDePrueba,
  crearEntrenadorDePrueba,
  cuerpoClase,
  escucharParaPlanesClases,
  esperarEspera,
  leerClase,
  leerClases,
  observar,
  type RespuestaPC,
  type Retenedor,
} from '../../utilidades/planes-clases';
import {
  AHORA_PRUEBAS,
  CLAVE_COMUN,
  cookieDeUsuario,
  crearAppConReloj,
  crearEscenario,
  crearUsuarioDePrueba,
  type Escenario,
  type UsuarioDePrueba,
} from '../../utilidades/usuarios';

// Criterio 12 (crítico, P15; RN-10; criterio 20 f de 004): dos escrituras simultáneas que comparten al menos un día y chocan en él
// (mismo nivel, o mismo entrenador, a la misma hora): exactamente una termina con éxito y la otra responde 409 con el código del
// choque y `detalles.diaSemana` igual a un día compartido; la que pierde no deja ninguna clase ni auditoría; nadie responde 500; al
// final hay tantas filas y tantas CLASE_CREADA como clases creó la que ganó. Casos: a) el mismo lote enviado dos veces; b) dos lotes
// con el mismo nivel, [1, 3] y [3, 5]; c) un lote y un POST /api/clases de un solo día; d) un lote y un PATCH /api/clases/{id} que
// reactiva una clase o le asigna el entrenador del lote. Las peticiones se alinean sin esperas fijas: la prueba retiene las filas de
// los administradores, las peticiones pasan el middleware y quedan esperando, y se liberan a la vez.
// Criterio 13 (crítico, criterio 32 de 004): la clase que chocó cambia entre medio (se desactiva en otra transacción confirmada) y la
// respuesta es 201 o el 409 de ese día, nunca 500. Carreras deterministas, sin tiempos: ver `conLaClaseQueSeDesactiva` y
// `conChoqueQueDesaparece`. Los valores esperados están escritos a mano.

describe('criterios 12 y 13: carreras del lote sobre el mismo bloque', () => {
  let app: NestExpressApplication;
  let http: ClientePC;
  let e: Escenario;
  let e1: UsuarioDePrueba; // el entrenador del lote
  let e2: UsuarioDePrueba;
  let x: UsuarioDePrueba; // ADMIN de A
  let y: UsuarioDePrueba; // otro ADMIN de A
  let cookieX: string;
  let cookieY: string;

  beforeAll(async () => {
    ({ app } = await crearAppConReloj());
    http = await escucharParaPlanesClases(app);
  });
  beforeEach(async () => {
    exigirRutaDelLote(app);
    e = await crearEscenario();
    e1 = e.entrenadorA;
    e2 = await crearEntrenadorDePrueba(e.A.id, { nombres: 'Segundo', apellidos: 'Entrenador' });
    x = e.adminA;
    y = await crearUsuarioDePrueba({ academiaId: e.A.id, rol: 'ADMIN', clave: CLAVE_COMUN });
    cookieX = cookieDeUsuario(x, AHORA_PRUEBAS);
    cookieY = cookieDeUsuario(y, AHORA_PRUEBAS);
    // Una clase previa que no choca con nada (sábado a las 17:00).
    await crearClaseDePrueba(e.A.id, e1.id, { dia_semana: 6, hora_inicio: '17:00' });
  });
  afterAll(async () => {
    await http?.cerrar();
  });

  const lote = (cookie: string, cuerpo: Record<string, unknown>) => () => http.post('/api/clases/lote', cookie, cuerpo);
  const hora = (ronda: number): string => BLOQUES[ronda + 2] ?? '08:00';

  /** Retiene las filas de los administradores, envía las peticiones sin esperarlas y las libera a la vez. */
  async function alineadas(ids: string[], enviar: (() => Promise<RespuestaPC>)[]): Promise<RespuestaPC[]> {
    const { resultados, todasEsperaron } = await conFilasRetenidas({ academiaId: e.A.id, ids, enviar });
    expect.soft(todasEsperaron, 'las peticiones debían quedar esperando el bloqueo de la fila del actor').toBe(true);
    return resultados;
  }

  function exigirUnGanador(
    respuestas: RespuestaPC[],
    exito: 200 | 201,
    ronda: string,
  ): { ganadora: RespuestaPC; perdedora: RespuestaPC } {
    const detalle = JSON.stringify(respuestas.map((r) => [r.status, r.body]));
    for (const respuesta of respuestas) {
      expect(respuesta.status, `${ronda}: nadie responde 500 (${detalle})`).not.toBe(500);
    }
    expect(respuestas.map((r) => r.status).sort(), `${ronda}: ${detalle}`).toEqual([exito, 409]);
    return {
      ganadora: respuestas.find((r) => r.status === exito) as RespuestaPC,
      perdedora: respuestas.find((r) => r.status === 409) as RespuestaPC,
    };
  }

  async function contar() {
    return {
      filas: (await leerClases(e.A.id)).length,
      creadas: (await leerAuditoriaDeAcademia(e.A.id, ACCION_CLASE_CREADA)).length,
      actualizadas: (await leerAuditoriaDeAcademia(e.A.id, ACCION_CLASE_ACTUALIZADA)).length,
    };
  }

  async function exigirSinChoquesActivos(): Promise<void> {
    const activas = (await leerClases(e.A.id)).filter((fila) => fila.activo);
    const porNivel = new Set(activas.map((fila) => `${fila.nivel}|${fila.dia_semana}|${fila.hora_inicio}`));
    const porEntrenador = new Set(
      activas.map((fila) => `${fila.entrenador_id}|${fila.dia_semana}|${fila.hora_inicio}`),
    );
    expect(porNivel.size, 'dos clases activas del mismo nivel en el bloque').toBe(activas.length);
    expect(porEntrenador.size, 'dos clases activas del mismo entrenador en el bloque').toBe(activas.length);
  }

  // --- Criterio 12 a: doble envío -----------------------------------------------------------------------------------------

  describe('criterio 12 a: el mismo lote enviado dos veces a la vez', () => {
    it('criterio 12 a: una responde 201 con las tres clases y la otra 409 CLASE_DUPLICADA con el primer día; nunca 500 y no se duplica nada', async () => {
      let filas = 1;
      for (let ronda = 0; ronda < 3; ronda++) {
        const cuerpo = cuerpoLote(e1.id, { diasSemana: [1, 3, 5], horaInicio: hora(ronda) });

        const respuestas = await alineadas([x.id], [lote(cookieX, cuerpo), lote(cookieX, cuerpo)]);

        const { ganadora, perdedora } = exigirUnGanador(respuestas, 201, `ronda ${ronda}`);
        expect(clasesDeLote(ganadora)).toHaveLength(3);
        expect(cuerpoDeLote(perdedora)?.codigo).toBe('CLASE_DUPLICADA');
        expect(cuerpoDeLote(perdedora)?.detalles).toEqual({ diaSemana: 1 });
        filas += 3;
        expect(await contar(), `ronda ${ronda}`).toEqual({ filas, creadas: filas - 1, actualizadas: 0 });
      }
      await exigirSinChoquesActivos();
    });

    it('criterio 12 a: con los seis días enviados dos veces a la vez, queda un solo lote de seis clases y seis CLASE_CREADA', async () => {
      const cuerpo = cuerpoLote(e1.id, { diasSemana: [6, 5, 4, 3, 2, 1], horaInicio: '12:00' });

      const respuestas = await alineadas([x.id], [lote(cookieX, cuerpo), lote(cookieX, cuerpo)]);

      const { ganadora, perdedora } = exigirUnGanador(respuestas, 201, 'seis días');
      expect(clasesDeLote(ganadora).map((clase) => clase.diaSemana)).toEqual([1, 2, 3, 4, 5, 6]);
      expect(cuerpoDeLote(perdedora)?.detalles).toEqual({ diaSemana: 1 });
      // Seis del lote más la clase previa del sábado a las 17:00 (otro bloque).
      expect(await contar()).toEqual({ filas: 7, creadas: 6, actualizadas: 0 });
    });
  });

  // --- Criterio 12 b: dos lotes que comparten un día ----------------------------------------------------------------------

  describe('criterio 12 b: dos lotes que comparten un día', () => {
    it.each([
      ['el mismo nivel y entrenadores distintos (CLASE_DUPLICADA)', 'nivel', 'CLASE_DUPLICADA'],
      ['el mismo entrenador y niveles distintos (ENTRENADOR_OCUPADO)', 'entrenador', 'ENTRENADOR_OCUPADO'],
    ] as const)(
      'criterio 12 b: [1, 3] y [3, 5] con %s: gana uno, el otro nombra el 3 y no deja ninguna clase ni auditoría',
      async (_nombre, tipo, codigo) => {
        let filas = 1;
        for (let ronda = 0; ronda < 3; ronda++) {
          const deX = cuerpoLote(e1.id, { nivel: 'BASICO', diasSemana: [1, 3], horaInicio: hora(ronda) });
          const deY =
            tipo === 'nivel'
              ? cuerpoLote(e2.id, { nivel: 'BASICO', diasSemana: [3, 5], horaInicio: hora(ronda) })
              : cuerpoLote(e1.id, { nivel: 'INTERMEDIO', diasSemana: [3, 5], horaInicio: hora(ronda) });

          const respuestas = await alineadas([x.id, y.id], [lote(cookieX, deX), lote(cookieY, deY)]);

          const { ganadora, perdedora } = exigirUnGanador(respuestas, 201, `ronda ${ronda}`);
          expect(cuerpoDeLote(perdedora)?.codigo).toBe(codigo);
          expect(cuerpoDeLote(perdedora)?.detalles).toEqual({ diaSemana: 3 });
          expect(clasesDeLote(ganadora)).toHaveLength(2);
          filas += 2;
          expect(await contar(), `ronda ${ronda}`).toEqual({ filas, creadas: filas - 1, actualizadas: 0 });
          const delBloque = (await leerClases(e.A.id)).filter((fila) => fila.hora_inicio === hora(ronda));
          expect(delBloque.map((fila) => fila.dia_semana).sort(), 'solo los días del lote que ganó').toEqual(
            clasesDeLote(ganadora)
              .map((clase) => clase.diaSemana)
              .sort(),
          );
        }
        await exigirSinChoquesActivos();
      },
    );
  });

  // --- Criterio 12 c: un lote y un POST de un solo día --------------------------------------------------------------------

  describe('criterio 12 c: un lote y un POST /api/clases de un solo día', () => {
    it.each([
      ['el mismo nivel (CLASE_DUPLICADA)', 'nivel', 'CLASE_DUPLICADA'],
      ['el mismo entrenador (ENTRENADOR_OCUPADO)', 'entrenador', 'ENTRENADOR_OCUPADO'],
    ] as const)(
      'criterio 12 c: el POST coincide en el día 3 con %s: gana uno y el otro responde 409; las filas y CLASE_CREADA son las de quien ganó',
      async (_nombre, tipo, codigo) => {
        let filas = 1;
        let creadas = 0;
        for (let ronda = 0; ronda < 3; ronda++) {
          const deLote = cuerpoLote(e1.id, { nivel: 'BASICO', diasSemana: [1, 3], horaInicio: hora(ronda) });
          const deClase =
            tipo === 'nivel'
              ? cuerpoClase(e2.id, { nivel: 'BASICO', diaSemana: 3, horaInicio: hora(ronda) })
              : cuerpoClase(e1.id, { nivel: 'INTERMEDIO', diaSemana: 3, horaInicio: hora(ronda) });

          const respuestas = await alineadas(
            [x.id, y.id],
            [lote(cookieX, deLote), () => http.post('/api/clases', cookieY, deClase)],
          );

          const detalle = JSON.stringify(respuestas.map((r) => [r.status, r.body]));
          expect(respuestas[0]?.status, detalle).not.toBe(500);
          expect(respuestas[1]?.status, detalle).not.toBe(500);
          expect(respuestas.map((r) => r.status).sort(), detalle).toEqual([201, 409]);
          const ganoElLote = respuestas[0]?.status === 201;
          const perdedora = (ganoElLote ? respuestas[1] : respuestas[0]) as RespuestaPC;
          expect(cuerpoDeLote(perdedora)?.codigo, detalle).toBe(codigo);
          if (ganoElLote) {
            expect(clasesDeLote(respuestas[0] as RespuestaPC)).toHaveLength(2);
            expect(cuerpoDeLote(perdedora)?.detalles, 'el 409 de POST /api/clases sigue sin detalles').toBeUndefined();
          } else {
            expect(cuerpoDeLote(perdedora)?.detalles, detalle).toEqual({ diaSemana: 3 });
          }
          const nuevas = ganoElLote ? 2 : 1;
          filas += nuevas;
          creadas += nuevas;
          expect(await contar(), `ronda ${ronda} (${ganoElLote ? 'ganó el lote' : 'ganó el POST'})`).toEqual({
            filas,
            creadas,
            actualizadas: 0,
          });
        }
        await exigirSinChoquesActivos();
      },
    );
  });

  // --- Criterio 12 d: un lote y un PATCH ----------------------------------------------------------------------------------

  describe('criterio 12 d: un lote y un PATCH /api/clases/{id}', () => {
    it('criterio 12 d: el PATCH reactiva una clase del mismo nivel y bloque del día 3: gana uno; si gana el PATCH el lote nombra el 3, si gana el lote el PATCH responde su 409', async () => {
      let filas = 1;
      let creadas = 0;
      let actualizadas = 0;
      for (let ronda = 0; ronda < 3; ronda++) {
        const inactiva = await crearClaseDePrueba(e.A.id, e2.id, {
          nivel: 'BASICO',
          dia_semana: 3,
          hora_inicio: hora(ronda),
          activo: false,
        });
        filas += 1;
        const deLote = cuerpoLote(e1.id, { nivel: 'BASICO', diasSemana: [1, 3, 5], horaInicio: hora(ronda) });

        const respuestas = await alineadas(
          [x.id, y.id],
          [lote(cookieX, deLote), () => http.patch(`/api/clases/${inactiva.id}`, cookieY, { activo: true })],
        );

        const detalle = JSON.stringify(respuestas.map((r) => [r.status, r.body]));
        const [rLote, rPatch] = respuestas as [RespuestaPC, RespuestaPC];
        expect(rLote.status, detalle).not.toBe(500);
        expect(rPatch.status, detalle).not.toBe(500);
        const ganoElLote = rLote.status === 201;
        expect([rLote.status, rPatch.status].sort(), detalle).toEqual(ganoElLote ? [201, 409] : [200, 409]);
        if (ganoElLote) {
          expect(cuerpoDeLote(rPatch)?.codigo, detalle).toBe('CLASE_DUPLICADA');
          expect(clasesDeLote(rLote)).toHaveLength(3);
          expect((await leerClase(e.A.id, inactiva.id))?.activo).toBe(false);
          filas += 3;
          creadas += 3;
        } else {
          expect(cuerpoDeLote(rLote)?.codigo, detalle).toBe('CLASE_DUPLICADA');
          expect(cuerpoDeLote(rLote)?.detalles, detalle).toEqual({ diaSemana: 3 });
          expect((await leerClase(e.A.id, inactiva.id))?.activo).toBe(true);
          actualizadas += 1;
        }
        expect(await contar(), `ronda ${ronda} (${ganoElLote ? 'ganó el lote' : 'ganó el PATCH'})`).toEqual({
          filas,
          creadas,
          actualizadas,
        });
      }
      await exigirSinChoquesActivos();
    });

    it('criterio 12 d: el PATCH asigna al entrenador del lote una clase del día 5 en el mismo bloque: gana uno; si gana el PATCH el lote nombra el 5, si gana el lote el PATCH responde ENTRENADOR_OCUPADO', async () => {
      let filas = 1;
      let creadas = 0;
      let actualizadas = 0;
      for (let ronda = 0; ronda < 3; ronda++) {
        const ajena: ClaseDePrueba = await crearClaseDePrueba(e.A.id, e2.id, {
          nivel: 'INTERMEDIO',
          dia_semana: 5,
          hora_inicio: hora(ronda),
        });
        filas += 1;
        const deLote = cuerpoLote(e1.id, { nivel: 'BASICO', diasSemana: [1, 3, 5], horaInicio: hora(ronda) });

        const respuestas = await alineadas(
          [x.id, y.id],
          [lote(cookieX, deLote), () => http.patch(`/api/clases/${ajena.id}`, cookieY, { entrenadorId: e1.id })],
        );

        const detalle = JSON.stringify(respuestas.map((r) => [r.status, r.body]));
        const [rLote, rPatch] = respuestas as [RespuestaPC, RespuestaPC];
        expect(rLote.status, detalle).not.toBe(500);
        expect(rPatch.status, detalle).not.toBe(500);
        const ganoElLote = rLote.status === 201;
        expect([rLote.status, rPatch.status].sort(), detalle).toEqual(ganoElLote ? [201, 409] : [200, 409]);
        if (ganoElLote) {
          expect(cuerpoDeLote(rPatch)?.codigo, detalle).toBe('ENTRENADOR_OCUPADO');
          expect((await leerClase(e.A.id, ajena.id))?.entrenador_id).toBe(e2.id);
          filas += 3;
          creadas += 3;
        } else {
          expect(cuerpoDeLote(rLote)?.codigo, detalle).toBe('ENTRENADOR_OCUPADO');
          expect(cuerpoDeLote(rLote)?.detalles, detalle).toEqual({ diaSemana: 5 });
          expect((await leerClase(e.A.id, ajena.id))?.entrenador_id).toBe(e1.id);
          actualizadas += 1;
        }
        expect(await contar(), `ronda ${ronda} (${ganoElLote ? 'ganó el lote' : 'ganó el PATCH'})`).toEqual({
          filas,
          creadas,
          actualizadas,
        });
      }
      await exigirSinChoquesActivos();
    });
  });

  // --- Criterio 13: la clase que chocó cambia entre medio -----------------------------------------------------------------

  describe('criterio 13: la clase que chocó cambia entre medio, nunca 500', () => {
    const DIA = 3;
    const HORA = '11:00';

    /** Lo que la respuesta puede ser: el 201 (si el choque ya no existe) o el 409 de ese día con el código del choque. */
    function exigirCreadoOChoque(respuesta: RespuestaPC, codigoDelChoque: string): 'creado' | 'choque' {
      const detalle = JSON.stringify(respuesta.body);
      expect(respuesta.status, detalle).not.toBe(500);
      expect([201, 409], detalle).toContain(respuesta.status);
      if (respuesta.status === 201) {
        expect(clasesDeLote(respuesta), detalle).toHaveLength(3);
        return 'creado';
      }
      expect(cuerpoDeLote(respuesta)?.codigo, detalle).toBe(codigoDelChoque);
      expect(cuerpoDeLote(respuesta)?.detalles, detalle).toEqual({ diaSemana: DIA });
      return 'choque';
    }

    async function exigirTodoONada(resultado: 'creado' | 'choque', filasPrevias: number): Promise<void> {
      const cuenta = await contar();
      if (resultado === 'creado') {
        expect(cuenta, 'el lote completo y sus tres CLASE_CREADA').toEqual({
          filas: filasPrevias + 3,
          creadas: 3,
          actualizadas: 0,
        });
      } else {
        expect(cuenta, 'ninguna clase del lote ni auditoría').toEqual({
          filas: filasPrevias,
          creadas: 0,
          actualizadas: 0,
        });
      }
      await exigirSinChoquesActivos();
    }

    type Escenarios = 'duplicada' | 'entrenador';
    const ESCENARIOS: [string, Escenarios, string][] = [
      ['mismo nivel y bloque con otro entrenador (CLASE_DUPLICADA)', 'duplicada', 'CLASE_DUPLICADA'],
      ['mismo entrenador y bloque con otro nivel (ENTRENADOR_OCUPADO)', 'entrenador', 'ENTRENADOR_OCUPADO'],
    ];

    /** La clase que choca con el miércoles del lote de BASICO y `e1`, según el escenario. */
    const claseQueChoca = (escenario: Escenarios, activo: boolean) =>
      crearClaseDePrueba(
        e.A.id,
        escenario === 'duplicada' ? e2.id : e1.id,
        escenario === 'duplicada'
          ? { nivel: 'BASICO', dia_semana: DIA, hora_inicio: HORA, activo }
          : { nivel: 'INTERMEDIO', dia_semana: DIA, hora_inicio: HORA, activo },
      );

    const enviarLote = () =>
      http.post('/api/clases/lote', cookieX, cuerpoLote(e1.id, { diasSemana: [1, 3, 5], horaInicio: HORA }));

    it.each(ESCENARIOS)(
      'criterio 13: %s: la clase que choca se desactiva (confirmado) mientras el lote espera: 201 o 409 del miércoles, nunca 500',
      async (_nombre, escenario, codigo) => {
        const choca = await claseQueChoca(escenario, true);
        const filasPrevias = (await leerClases(e.A.id)).length;

        const retenedor: Retenedor = await abrirRetenedor(e.A.id);
        let respuesta: RespuestaPC;
        try {
          await retenedor.consultar(
            'UPDATE clases SET activo = false, actualizado_en = $3::timestamptz WHERE academia_id = $1::uuid AND id = $2::uuid',
            [e.A.id, choca.id, '2026-01-01T00:00:00.000Z'],
          );
          const peticion = observar(enviarLote());
          let espero = false;
          try {
            espero = await esperarEspera(
              async () => (await retenedor.sesionesEsperando()) >= 1,
              [peticion],
              'el lote ni respondió ni quedó esperando la fila que choca.',
            );
          } finally {
            await retenedor.liberar(espero ? 'COMMIT' : 'ROLLBACK');
          }
          respuesta = await conLimite(
            peticion.resultado,
            'Límite de seguridad: el lote no respondió tras liberar la fila.',
          );
        } finally {
          await retenedor.liberar('ROLLBACK');
        }

        const resultado = exigirCreadoOChoque(respuesta, codigo);
        await exigirTodoONada(resultado, filasPrevias);
      },
    );

    /**
     * Reactiva `choca` (inactiva) con T sin confirmar, envía el lote, hace que W espere detrás de la API, confirma T (la API recibe el
     * choque) y, si la API vuelve a leer `clases` desde otra transacción, vuelve a desactivar `choca` con W antes de que lo lea.
     */
    async function conChoqueQueDesaparece(choca: ClaseDePrueba): Promise<RespuestaPC> {
      const retenedorT = await abrirRetenedor(e.A.id);
      let retenedorW: Retenedor | undefined;
      try {
        await retenedorT.consultar('UPDATE clases SET activo = true WHERE academia_id = $1::uuid AND id = $2::uuid', [
          e.A.id,
          choca.id,
        ]);
        const peticion = observar(enviarLote());
        const esperaAT = await esperarEspera(
          async () => (await retenedorT.sesionesEsperando()) >= 1,
          [peticion],
          'el lote ni respondió ni quedó esperando la fila que choca.',
        );
        if (!esperaAT) {
          // La API no necesitó esperar a T (por ejemplo, detectó el choque antes de escribir): no hay ventana que forzar.
          await retenedorT.liberar('ROLLBACK');
          return await conLimite(peticion.resultado, 'Límite de seguridad: el lote no respondió.');
        }

        retenedorW = await abrirRetenedor(e.A.id);
        const bloqueo = observar(retenedorW.consultar('LOCK TABLE public.clases IN ACCESS EXCLUSIVE MODE'));
        await esperarEspera(
          async () => (await retenedorT.sesionesEsperando()) >= 2,
          [peticion, bloqueo],
          'el bloqueo de la tabla no quedó esperando detrás de la API y de la prueba.',
        );
        await retenedorT.liberar('COMMIT');

        // La API recibe el choque y revierte; entonces W obtiene el bloqueo (o la API terminó antes de pedir otra cosa).
        await conLimite(bloqueo.resultado, 'Límite de seguridad: el bloqueo de la tabla no se obtuvo.');
        const relecturaEsperando = await esperarEspera(
          async () => ((await retenedorW?.sesionesEsperando()) ?? 0) >= 1,
          [peticion],
          'la API ni respondió ni quedó esperando leer las clases.',
        );
        if (relecturaEsperando) {
          await retenedorW.consultar(
            'UPDATE clases SET activo = false, actualizado_en = $3::timestamptz WHERE academia_id = $1::uuid AND id = $2::uuid',
            [e.A.id, choca.id, '2026-01-01T00:00:00.000Z'],
          );
        }
        await retenedorW.liberar(relecturaEsperando ? 'COMMIT' : 'ROLLBACK');
        return await conLimite(
          peticion.resultado,
          'Límite de seguridad: el lote no respondió tras liberar el bloqueo.',
        );
      } finally {
        await retenedorT.liberar('ROLLBACK');
        await retenedorW?.liberar('ROLLBACK');
      }
    }

    it.each(ESCENARIOS)(
      'criterio 13: %s: la clase que choca se reactiva y se vuelve a desactivar entre el error y la relectura: 201 o 409 del miércoles, nunca 500',
      async (_nombre, escenario, codigo) => {
        const choca = await claseQueChoca(escenario, false);
        const filasPrevias = (await leerClases(e.A.id)).length;

        const respuesta = await conChoqueQueDesaparece(choca);

        const resultado = exigirCreadoOChoque(respuesta, codigo);
        await exigirTodoONada(resultado, filasPrevias);
      },
    );
  });
});
