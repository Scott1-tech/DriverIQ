/** One icon set (Lucide) for the whole app: same stroke, same colour. */
import { AlertTriangle, BadgeCheck, Building2, CalendarDays, ClipboardList, FileText, Gauge, Home, IdCard, LayoutDashboard, ListChecks, MapPin, Plus, Radio, Scale, Search, Settings, ShieldAlert, Siren, Sparkles, Timer, Truck, User, UserCog, Users, Waypoints, BookOpen, Activity, Lock, Ban, Hash, Bandage, CarFront } from "lucide-react";
export const Icon = {
  overview: LayoutDashboard, alerts: Siren, patterns: Waypoints, drivers: Users, monthly: CalendarDays, companies: Building2, codes: BookOpen, review: Scale, add: Plus, connections: Radio, settings: Settings, team: UserCog,
  driver: User, truck: Truck, state: MapPin, license: IdCard, inspection: Search, violation: AlertTriangle, accident: ShieldAlert, claim: FileText, late: Timer, home: Home, mvr: IdCard, samsara: Activity,
  task: ListChecks, lock: Lock, oos: Ban, vin: Hash, injury: Bandage, towaway: CarFront, company: Building2, done: BadgeCheck, score: Gauge, list: ClipboardList, sparkle: Sparkles,
} as const;
export type IconName = keyof typeof Icon;
export function I({ name, size = 18, className = "" }: { name: IconName; size?: number; className?: string }) {
  const C = Icon[name];
  return <C size={size} strokeWidth={2} className={`shrink-0 ${className}`} aria-hidden />;
}

/** Inline icon + text, aligned with the text baseline. */
export function IT({ name, children, className = "" }: { name: IconName; children?: React.ReactNode; className?: string }) {
  return <span className={`inline-flex items-center gap-1 ${className}`}><I name={name} size={14} />{children}</span>;
}
