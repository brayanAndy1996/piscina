import type { LucideIcon, LucideProps } from 'lucide-react';

/**
 * Íconos de trazo de la interfaz (spec 021, criterio 13; DT-4). Se importan uno a uno, por su nombre, de `lucide-react`: el `build` solo
 * lleva los que se usan. Todo ícono es decorativo: `aria-hidden`, sin `<title>`, para que el nombre accesible de un enlace o botón sea
 * siempre su texto y el `textContent` no cambie.
 */
export {
  BadgeCheck,
  BellRing,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  CalendarRange,
  CalendarX,
  Camera,
  ChartColumn,
  Check,
  ChevronDown,
  ClipboardList,
  Clock,
  Coins,
  HandCoins,
  History,
  House,
  IdCard,
  ImageUp,
  KeyRound,
  Layers,
  ListChecks,
  Lock,
  LogOut,
  Medal,
  Menu,
  Receipt,
  ScanLine,
  ScrollText,
  Search,
  Settings,
  TrendingUp,
  TriangleAlert,
  UserPlus,
  UserRound,
  UsersRound,
  Wallet,
  Waves,
  X,
} from 'lucide-react';

/** Cualquier ícono del juego. */
export type ComponenteIcono = LucideIcon;

type PropiedadesIcono = Omit<LucideProps, 'aria-label' | 'aria-labelledby' | 'children'> & { icono: ComponenteIcono };

/** Dibuja un ícono decorativo (`aria-hidden`). Un botón que solo tiene un ícono necesita su propio nombre accesible. */
export function Icono({ icono: Componente, ...propiedades }: PropiedadesIcono) {
  return <Componente aria-hidden="true" focusable="false" {...propiedades} />;
}
