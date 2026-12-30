// spec: 048-apariencia-academia (pruebas protegidas)
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { type FilaAuditoria, leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  ACCION_COLORES,
  type AppApariencia,
  cambiosDe,
  colores,
  conBloqueo,
  consultar,
  crearApp048,
  ENTIDAD_APARIENCIA,
  type Escenario048,
  exigir200,
  exigirRutas048a,
  guardar,
  instantanea,
  leerFila,
  borrarFila,
  prepararEscenario048,
  sembrarColores,
  SIN_COLORES,
  sinFondos,
  SQL_INSERTAR_FILA,
  type Colores,
} from '../../utilidades/escenario-apariencia';
import { IP_RE } from '../../utilidades/inscripciones';

// Criterio 7 (crítico, RN-22, RNF-06): cada cambio deja una fila en la auditoría de esa academia, en la misma transacción: acción `COLORES_DE_ACADEMIA_CAMBIADOS`, entidad `apariencia_academia` con el id de la academia, actor `SUPERADMIN` con su id,
// IP y los dos colores antes y después (`datos_antes` y `datos_despues` con `colorBotones` y `colorEncabezados`, `null` si no hay elegido). Los mismos valores responden 200 sin escribir ni auditar. Con dos cambios a la vez, el «antes» del segundo
// es el «después» del primero. Si la auditoría falla, los colores no cambian.

const quitarFallo = async () => {
  await ejecutarComo('propietario', 'DROP FUNCTION IF EXISTS public.zz_fallo_048() CASCADE');
};

async function provocarFalloDeAuditoria(): Promise<void> {
  await ejecutarComo(
    'propietario',
    `CREATE OR REPLACE FUNCTION public.zz_fallo_048() RETURNS trigger LANGUAGE plpgsql AS
       $$ BEGIN RAISE EXCEPTION 'falla de auditoría provocada por la prueba'; END $$`,
  );
  await ejecutarComo(
    'propietario',
    `CREATE TRIGGER zz_fallo_048 BEFORE INSERT ON public.auditoria FOR EACH ROW
       WHEN (NEW.accion = '${ACCION_COLORES}') EXECUTE FUNCTION public.zz_fallo_048()`,
  );
}

const datosDe = (fila: FilaAuditoria) => ({
  antes: fila.datos_antes as Colores,
  despues: fila.datos_despues as Colores,
});

describe('criterio 7: la auditoría de los colores', () => {
  let ctx: AppApariencia;
  let esc: Escenario048;

  beforeAll(async () => {
    ctx = await crearApp048();
  });
  beforeEach(async () => {
    await quitarFallo();
    esc = await prepararEscenario048(ctx);
    exigirRutas048a(ctx.app);
  });
  afterEach(async () => {
    await quitarFallo();
  });
  afterAll(async () => {
    await ctx?.app.close();
  });

  const poner = (cuerpo: Colores, academiaId = esc.e.A.id) => guardar(ctx, academiaId, cuerpo, esc.cookies.superadmin);
  const ver = async () => sinFondos(exigir200(await consultar(ctx, esc.e.A.id, esc.cookies.superadmin)).body);

  it('el primer cambio audita una fila en la academia, con el Superadmin, la IP y los colores antes y después', async () => {
    exigir200(await poner(colores('#111111', '#222222')));

    const filas = await cambiosDe(esc.e.A.id);
    expect(filas).toHaveLength(1);
    const fila = filas[0] as FilaAuditoria;
    expect(fila).toMatchObject({
      actor_tipo: 'SUPERADMIN',
      actor_id: esc.e.superadmin.id,
      accion: ACCION_COLORES,
      entidad: ENTIDAD_APARIENCIA,
      entidad_id: esc.e.A.id,
      motivo: null,
    });
    expect(fila.ip).toMatch(IP_RE);
    expect(fila.datos_antes).toEqual(SIN_COLORES);
    expect(fila.datos_despues).toEqual(colores('#111111', '#222222'));
    expect(await leerAuditoriaDeAcademia(esc.e.B.id)).toEqual([]);
  });

  it('cambiar un solo color y restablecer auditan cada uno con los dos antes y los dos después', async () => {
    await sembrarColores(esc.e.A.id, '#111111', '#222222');

    exigir200(await poner(colores('#111111', '#333333')));
    exigir200(await poner(SIN_COLORES));

    const datos = (await cambiosDe(esc.e.A.id)).map(datosDe);
    expect(datos).toHaveLength(2);
    expect(datos).toContainEqual({ antes: colores('#111111', '#222222'), despues: colores('#111111', '#333333') });
    expect(datos).toContainEqual({ antes: colores('#111111', '#333333'), despues: SIN_COLORES });
  });

  describe('los mismos valores: 200, sin escribir ni auditar', () => {
    it('con los colores ya guardados, también escritos en mayúsculas', async () => {
      await sembrarColores(esc.e.A.id, '#0b7a7e', '#dc2626');
      const antes = await leerFila(esc.e.A.id);

      for (const cuerpo of [colores('#0b7a7e', '#dc2626'), colores('#0B7A7E', '#DC2626')]) {
        const respuesta = exigir200(await poner(cuerpo));
        expect(sinFondos(respuesta.body)).toEqual(colores('#0b7a7e', '#dc2626'));
      }

      expect(await leerFila(esc.e.A.id)).toEqual(antes);
      expect(await cambiosDe(esc.e.A.id)).toEqual([]);
    });

    it('los dos en null en una academia sin nada elegido', async () => {
      const respuesta = exigir200(await poner(SIN_COLORES));

      expect(sinFondos(respuesta.body)).toEqual(SIN_COLORES);
      expect(await cambiosDe(esc.e.A.id)).toEqual([]);
    });
  });

  describe('dos cambios a la vez', () => {
    const P1 = colores('#111111', '#222222');
    const P2 = colores('#333333', '#444444');

    /** Las dos auditorías forman una cadena desde `inicial`: el «antes» de la segunda es el «después» de la primera, y la fila queda como la segunda. */
    async function exigirCadena(inicial: Colores, filas: FilaAuditoria[]): Promise<void> {
      expect(filas).toHaveLength(2);
      const datos = filas.map(datosDe);
      const primero = datos.find((d) => JSON.stringify(d.antes) === JSON.stringify(inicial));
      expect(primero, `ninguna parte de ${JSON.stringify(inicial)}: ${JSON.stringify(datos)}`).toBeDefined();
      const segundo = datos.find((d) => d !== primero);
      expect(segundo?.antes).toEqual(primero?.despues);
      expect([P1, P2]).toContainEqual(primero?.despues);
      expect([P1, P2]).toContainEqual(segundo?.despues);
      expect(segundo?.despues).not.toEqual(primero?.despues);
      expect(await ver()).toEqual(segundo?.despues);
    }

    it('con la fila retenida por otra transacción: el «antes» del segundo es el «después» del primero', async () => {
      const inicial = colores('#000000', '#000000');
      await sembrarColores(esc.e.A.id, inicial.colorBotones, inicial.colorEncabezados);

      const { resultados, todasEsperaron } = await conBloqueo({
        academiaId: esc.e.A.id,
        preparar: (cliente) =>
          cliente.query('SELECT 1 FROM apariencias_academia WHERE academia_id = $1::uuid FOR UPDATE', [esc.e.A.id]),
        enviar: [() => poner(P1), () => poner(P2)],
      });

      expect(todasEsperaron, 'las dos peticiones debían esperar el bloqueo de la fila').toBe(true);
      expect(resultados.map((r) => r.status)).toEqual([200, 200]);
      await exigirCadena(inicial, await cambiosDe(esc.e.A.id));
    });

    it('los dos primeros cambios de una academia sin fila: responden 200 los dos y la cadena parte de «sin colores»', async () => {
      await borrarFila(esc.e.A.id);

      const { resultados, todasEsperaron } = await conBloqueo({
        academiaId: esc.e.A.id,
        preparar: (cliente) => cliente.query(SQL_INSERTAR_FILA, [esc.e.A.id, null, null]),
        enviar: [() => poner(P1), () => poner(P2)],
      });

      expect(todasEsperaron, 'las dos peticiones debían esperar el bloqueo').toBe(true);
      expect(resultados.map((r) => r.status)).toEqual([200, 200]);
      await exigirCadena(SIN_COLORES, await cambiosDe(esc.e.A.id));
    });

    it('dos envíos iguales a la vez (doble clic): los dos 200 y un solo cambio auditado', async () => {
      await sembrarColores(esc.e.A.id, '#000000', '#000000');

      const { resultados } = await conBloqueo({
        academiaId: esc.e.A.id,
        preparar: (cliente) =>
          cliente.query('SELECT 1 FROM apariencias_academia WHERE academia_id = $1::uuid FOR UPDATE', [esc.e.A.id]),
        enviar: [() => poner(P1), () => poner(P1)],
      });

      expect(resultados.map((r) => r.status)).toEqual([200, 200]);
      expect((await cambiosDe(esc.e.A.id)).map(datosDe)).toEqual([
        { antes: colores('#000000', '#000000'), despues: P1 },
      ]);
    });
  });

  describe('si la auditoría falla, los colores no cambian', () => {
    it('con colores ya guardados: 500 y la fila sigue igual', async () => {
      await sembrarColores(esc.e.A.id, '#111111', '#222222');
      const antes = await instantanea(esc.e);
      await provocarFalloDeAuditoria();

      const respuesta = await poner(colores('#333333', '#444444'));

      expect(respuesta.status, respuesta.texto).toBe(500);
      expect(respuesta.body['codigo']).toBe('ERROR_INTERNO');
      expect(respuesta.texto).not.toContain('provocada por la prueba');
      expect(await instantanea(esc.e)).toBe(antes);
    });

    it('en una academia sin fila: 500 y sigue sin colores', async () => {
      await provocarFalloDeAuditoria();

      const respuesta = await poner(colores('#333333', '#444444'));

      expect(respuesta.status, respuesta.texto).toBe(500);
      expect(await ver()).toEqual(SIN_COLORES);
      expect(await cambiosDe(esc.e.A.id)).toEqual([]);
    });
  });
});
