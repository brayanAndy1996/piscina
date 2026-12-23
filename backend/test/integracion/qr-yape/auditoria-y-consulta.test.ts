// spec: 037-ajustes-inscripcion-y-panel (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type FilaAuditoria, leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { cabeceraDe, imagenAjena, pngNegro, pngSolido } from '../../utilidades/escenario-logo';
import {
  ACCION_QR_ACTUALIZADO,
  ACCION_QR_QUITADO,
  type AppQr,
  crearAppQr,
  ENTIDAD_QR,
  type EscenarioQr,
  instantaneaDeQr,
  leerFilaQr,
  leerQrDeConfiguracion,
  prepararEscenarioQr,
  quitarQr,
  sha256Hex,
  subirQr,
} from '../../utilidades/escenario-qr-yape';
import { IP_RE } from '../../utilidades/inscripciones';
import { leerArchivoDeClave } from '../../utilidades/inscripciones-005b';

// Criterio 6.2 (crítico, RNF-06): cada subida confirmada escribe una sola entrada `QR_YAPE_ACTUALIZADO` (entidad `qr_yape_academia`, id de la academia, actor e IP), con `datosAntes: { tieneQr, ancho, alto, sha256 }` (nulos si no había) y `datosDespues` igual con `tieneQr: true`; el `sha256` es el del
// PNG guardado. Nunca la imagen, la clave ni la versión. Un rechazo no audita.
// Criterio 6.4 (crítico): `DELETE` idempotente que audita `QR_YAPE_QUITADO` (como el criterio 12 de 022); `GET /api/configuracion/qr-yape` responde `{ qrYape: { ancho, alto, actualizadoEn } | null }` con `no-store`, sin escribir.

describe('criterios 6.2 y 6.4: auditoría, quitar y consultar el QR', () => {
  let ctx: AppQr;
  let esc: EscenarioQr;

  beforeAll(async () => {
    ctx = await crearAppQr();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioQr(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const todas = (academiaId = esc.e.A.id) => leerAuditoriaDeAcademia(academiaId);
  /** La fila vigente y la huella del archivo que apunta. */
  async function guardado() {
    const fila = await leerFilaQr(esc.e.A.id);
    return { fila, sha256: sha256Hex(leerArchivoDeClave(ctx.raiz, fila?.clave as string)) };
  }
  const subir = (cuerpo: Buffer) => subirQr(ctx, esc.cookies.admin, cuerpo, { plazoMs: 20_000 });

  it('criterio 6.2: la primera subida audita actor, IP, entidad e id, sin QR antes y con la huella del PNG guardado después', async () => {
    const respuesta = await subir(await pngSolido(900, 600));
    expect(respuesta.status, respuesta.texto).toBe(200);
    const { fila: filaQr, sha256 } = await guardado();

    const filas = await todas();
    expect(filas).toHaveLength(1);
    const fila = filas[0] as FilaAuditoria;
    expect(fila).toMatchObject({
      actor_tipo: 'USUARIO',
      actor_id: esc.e.adminA.id,
      accion: ACCION_QR_ACTUALIZADO,
      entidad: ENTIDAD_QR,
      entidad_id: esc.e.A.id,
    });
    expect(fila.datos_antes).toEqual({ tieneQr: false, ancho: null, alto: null, sha256: null });
    expect(fila.datos_despues).toEqual({ tieneQr: true, ancho: 900, alto: 600, sha256 });
    expect(filaQr?.sha256).toBe(sha256);
    expect(fila.ip).toMatch(IP_RE);
    const texto = JSON.stringify(fila);
    for (const secreto of [filaQr?.clave as string, filaQr?.version as string, 'academias/', 'image/png']) {
      expect(texto).not.toContain(secreto);
    }
    expect(await todas(esc.e.B.id)).toEqual([]);
  });

  it('criterio 6.2: un cambio de QR deja en datosAntes la huella del anterior y en datosDespues la del nuevo', async () => {
    await subir(pngNegro(150, 120));
    const primero = await guardado();
    expect((await subir(await pngSolido(210, 190))).status).toBe(200);
    const segundo = await guardado();

    const filas = await todas();
    expect(filas).toHaveLength(2);
    const cambio = filas.find((fila) => (fila.datos_antes as { tieneQr: boolean }).tieneQr) as FilaAuditoria;
    expect(segundo.sha256).not.toBe(primero.sha256);
    expect(cambio.datos_antes).toEqual({ tieneQr: true, ancho: 150, alto: 120, sha256: primero.sha256 });
    expect(cambio.datos_despues).toEqual({ tieneQr: true, ancho: 210, alto: 190, sha256: segundo.sha256 });
  });

  it('criterio 6.2: un rechazo (formato ajeno) no audita ni escribe', async () => {
    const respuesta = await subir(await imagenAjena('gif'));

    expect(respuesta.status).toBe(400);
    expect(await todas()).toEqual([]);
    expect(await leerFilaQr(esc.e.A.id)).toBeUndefined();
  });

  it('criterio 6.4: quitar audita QR_YAPE_QUITADO con la huella del que había y deja la fila en nulo', async () => {
    await subir(pngNegro(300, 200));
    const { sha256 } = await guardado();

    expect((await quitarQr(ctx, esc.cookies.admin)).status).toBe(204);

    const filas = await leerAuditoriaDeAcademia(esc.e.A.id, ACCION_QR_QUITADO);
    expect(filas).toHaveLength(1);
    const fila = filas[0] as FilaAuditoria;
    expect(fila).toMatchObject({
      actor_id: esc.e.adminA.id,
      entidad: ENTIDAD_QR,
      entidad_id: esc.e.A.id,
    });
    expect(fila.datos_antes).toEqual({ tieneQr: true, ancho: 300, alto: 200, sha256 });
    expect(fila.datos_despues).toMatchObject({ tieneQr: false });
    for (const [campo, valor] of Object.entries(fila.datos_despues as object)) {
      if (campo !== 'tieneQr') expect(valor, campo).toBeNull();
    }
    expect(fila.ip).toMatch(IP_RE);
    expect(await leerFilaQr(esc.e.A.id)).toMatchObject({
      clave: null,
      version: null,
      ancho: null,
      alto: null,
      bytes: null,
      sha256: null,
      actualizado_por: esc.e.adminA.id,
    });
  });

  it('criterio 6.4: quitar sin QR (sin fila o con la fila en nulo) responde 204 sin escribir ni auditar', async () => {
    expect((await quitarQr(ctx, esc.cookies.admin)).status).toBe(204);
    expect(await leerFilaQr(esc.e.A.id)).toBeUndefined();
    expect(await todas()).toEqual([]);

    await subir(pngNegro(200, 200));
    await quitarQr(ctx, esc.cookies.admin);
    const antes = await instantaneaDeQr(esc.e.A.id);

    expect((await quitarQr(ctx, esc.cookies.admin)).status).toBe(204);

    expect(await instantaneaDeQr(esc.e.A.id)).toBe(antes);
    expect(await leerAuditoriaDeAcademia(esc.e.A.id, ACCION_QR_QUITADO)).toHaveLength(1);
  });

  it('criterio 6.4: GET responde null sin QR, los tres campos con QR y null después de quitar; no audita', async () => {
    const vacio = await leerQrDeConfiguracion(ctx, esc.cookies.admin);
    expect(vacio.status, vacio.texto).toBe(200);
    expect(vacio.body).toEqual({ qrYape: null });
    expect(cabeceraDe(vacio, 'cache-control')).toBe('no-store');
    expect(await leerFilaQr(esc.e.A.id)).toBeUndefined();

    const subida = await subir(pngNegro(300, 200));
    const lleno = await leerQrDeConfiguracion(ctx, esc.cookies.admin);
    expect(lleno.body).toEqual(subida.body);
    expect(lleno.body).toEqual({ qrYape: { ancho: 300, alto: 200, actualizadoEn: expect.any(String) as unknown } });
    expect((await leerQrDeConfiguracion(ctx, esc.cookies.adminB)).body).toEqual({ qrYape: null });

    await quitarQr(ctx, esc.cookies.admin);
    expect((await leerQrDeConfiguracion(ctx, esc.cookies.admin)).body).toEqual({ qrYape: null });
    expect(await todas()).toHaveLength(2);
  });
});
