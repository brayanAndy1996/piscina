import { Test } from '@nestjs/testing';
import { describe, expect, it, vi } from 'vitest';
import { ENVIADOR_CORREO, type EnviadorCorreo } from './enviador-correo';
import { EnviadorCorreoDesactivado } from './enviador-correo-desactivado';
import { EnviadorCorreoSimulado } from './enviador-correo-simulado';
import { CorreoModule } from './correo.module';
import { correoActivo } from './estado';
import { PinoLogger } from 'nestjs-pino';
import type { Entorno } from '../entorno';

function entornoCon(proveedor: 'ninguno' | 'simulado'): Entorno {
  return { CORREO_PROVEEDOR: proveedor } as Entorno;
}

describe('EnviadorCorreoDesactivado (spec 028, criterio 4)', () => {
  it('no lee el mensaje: un Proxy que lanza con cualquier acceso no se entera', async () => {
    const mensaje = new Proxy(
      {},
      {
        get() {
          throw new Error('el enviador desactivado leyó el mensaje');
        },
        ownKeys() {
          throw new Error('el enviador desactivado leyó el mensaje');
        },
      },
    );
    await expect(new EnviadorCorreoDesactivado().enviar(mensaje as never)).resolves.toBeUndefined();
  });
});

describe('CorreoModule.registrar (spec 028, criterios 5 y 6)', () => {
  const registroEspia = {
    setContext: vi.fn(),
    info: vi.fn(),
  };

  async function enviadorCon(proveedor: 'ninguno' | 'simulado'): Promise<EnviadorCorreo> {
    const modulo = await Test.createTestingModule({ imports: [CorreoModule.registrar(entornoCon(proveedor))] })
      .useMocker((token) => (token === PinoLogger ? registroEspia : undefined))
      .compile();
    return modulo.get<EnviadorCorreo>(ENVIADOR_CORREO);
  }

  it('con ninguno inyecta el enviador desactivado y no registra nada al enviar', async () => {
    const enviador = await enviadorCon('ninguno');
    expect(enviador).toBeInstanceOf(EnviadorCorreoDesactivado);
    await enviador.enviar({ academiaId: 'a', para: 'x@ejemplo.test', plantilla: 'PAGO_CONFIRMADO', datos: {} });
    expect(registroEspia.info).not.toHaveBeenCalled();
  });

  it('con simulado inyecta el enviador simulado', async () => {
    registroEspia.info.mockClear();
    const enviador = await enviadorCon('simulado');
    expect(enviador).toBeInstanceOf(EnviadorCorreoSimulado);
    await enviador.enviar({ academiaId: 'a', para: 'x@ejemplo.test', plantilla: 'PAGO_CONFIRMADO', datos: {} });
    expect(registroEspia.info).toHaveBeenCalledTimes(1);
  });

  it('overrideProvider(ENVIADOR_CORREO) reemplaza el enviador del módulo dinámico', async () => {
    const reemplazo: EnviadorCorreo = { enviar: vi.fn().mockResolvedValue(undefined) };
    const modulo = await Test.createTestingModule({ imports: [CorreoModule.registrar(entornoCon('ninguno'))] })
      .overrideProvider(ENVIADOR_CORREO)
      .useValue(reemplazo)
      .compile();
    expect(modulo.get<EnviadorCorreo>(ENVIADOR_CORREO)).toBe(reemplazo);
  });
});

describe('correoActivo (spec 028, DT-9)', () => {
  it('ninguno es inactivo; simulado cuenta como activo', () => {
    expect(correoActivo({ CORREO_PROVEEDOR: 'ninguno' })).toBe(false);
    expect(correoActivo({ CORREO_PROVEEDOR: 'simulado' })).toBe(true);
  });
});
