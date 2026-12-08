import type { CSSProperties } from 'react';

/** Anillo y barra de progreso (spec 021, criterio 14): siempre con el valor en texto; se llenan al aparecer (500 ms). */

const COLOR_RELLENO = {
  aqua: { anillo: 'stroke-aqua', barra: 'bg-aqua' },
  exito: { anillo: 'stroke-exito', barra: 'bg-exito' },
  atencion: { anillo: 'stroke-atencion', barra: 'bg-atencion' },
  error: { anillo: 'stroke-error', barra: 'bg-error' },
} as const;

type ColorRelleno = keyof typeof COLOR_RELLENO;

const RADIO = 48;
const CIRCUNFERENCIA = 2 * Math.PI * RADIO;

function fraccion(valor: number, total: number): number {
  if (!Number.isFinite(valor) || !Number.isFinite(total) || total <= 0) return 0;
  return Math.min(1, Math.max(0, valor / total));
}

interface PropiedadesAnillo {
  valor: number;
  total: number;
  /** El nombre del gráfico para los lectores de pantalla. Por omisión «Usó {valor} de {total}». */
  nombre?: string;
  /** El texto del centro. Por omisión «{valor}/{total}». */
  texto?: string;
  color?: ColorRelleno;
  className?: string;
}

/** Un anillo con su valor en el centro (por ejemplo, las clases usadas del mes: `8/12`). */
export function Anillo({ valor, total, nombre, texto, color = 'aqua', className = 'size-30' }: PropiedadesAnillo) {
  const desde = CIRCUNFERENCIA;
  const hasta = CIRCUNFERENCIA * (1 - fraccion(valor, total));
  return (
    <div className={`relative inline-grid place-items-center ${className}`}>
      <svg viewBox="0 0 120 120" role="img" aria-label={nombre ?? `Usó ${valor} de ${total}`} className="size-full">
        <circle cx="60" cy="60" r={RADIO} fill="none" strokeWidth="12" className="stroke-separador" />
        <circle
          cx="60"
          cy="60"
          r={RADIO}
          fill="none"
          strokeWidth="12"
          strokeLinecap="round"
          strokeDasharray={CIRCUNFERENCIA}
          strokeDashoffset={hasta}
          transform="rotate(-90 60 60)"
          className={`animate-llenar-anillo ${COLOR_RELLENO[color].anillo}`}
          style={{ '--desde': desde } as CSSProperties}
        />
      </svg>
      <span className="absolute text-xl font-extrabold tabular-nums text-noche">{texto ?? `${valor}/${total}`}</span>
    </div>
  );
}

interface PropiedadesBarra {
  /** De 0 a 100. */
  porcentaje: number;
  /** El nombre de la barra: qué mide (por ejemplo «Efectivo»). Es el texto de la izquierda. */
  etiqueta: string;
  /** El valor en texto. Por omisión «70 %». */
  texto?: string;
  color?: ColorRelleno;
}

/** Una barra con pista hundida, su etiqueta y su valor en texto (por ejemplo, la caja por método de pago). */
export function BarraDeProgreso({ porcentaje, etiqueta, texto, color = 'aqua' }: PropiedadesBarra) {
  const valor = Math.round(Math.min(100, Math.max(0, Number.isFinite(porcentaje) ? porcentaje : 0)));
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 text-etiqueta font-semibold text-noche">
        <span className="min-w-0 break-words">{etiqueta}</span>
        <span className="shrink-0 tabular-nums text-pizarra">{texto ?? `${valor} %`}</span>
      </div>
      <div
        role="progressbar"
        aria-label={etiqueta}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={valor}
        className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-hundido"
      >
        <div
          className={`h-full origin-left animate-llenar-barra rounded-full ${COLOR_RELLENO[color].barra}`}
          style={{ width: `${valor}%` }}
        />
      </div>
    </div>
  );
}
