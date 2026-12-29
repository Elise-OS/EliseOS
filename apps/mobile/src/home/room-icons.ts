import type { PlanRoom } from '@elise/contracts';
import {
  Bath,
  BedDouble,
  Boxes,
  BriefcaseBusiness,
  CookingPot,
  DoorOpen,
  Footprints,
  Home,
  Sofa,
  Sun,
  Toilet,
  Trees,
  Utensils,
  Warehouse,
  WashingMachine,
} from 'lucide-react-native';

type IconComponent = typeof Home;

const roomIcons: Record<string, IconComponent> = {
  LIVING_ROOM: Sofa,
  KITCHEN: CookingPot,
  BEDROOM: BedDouble,
  BATHROOM: Bath,
  TOILET: Toilet,
  ENTRANCE: DoorOpen,
  HALLWAY: Footprints,
  DINING_ROOM: Utensils,
  OFFICE: BriefcaseBusiness,
  LAUNDRY: WashingMachine,
  GARAGE: Warehouse,
  GARDEN: Trees,
  TERRACE: Sun,
  STORAGE: Boxes,
};

export function roomIcon(room: Pick<PlanRoom, 'kind' | 'name'>): IconComponent {
  const known = room.kind === 'OTHER' ? undefined : roomIcons[room.kind];
  if (known) return known;
  const name = room.name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (/salon|sejour/.test(name)) return Sofa;
  if (/cuisine/.test(name)) return CookingPot;
  if (/chambre/.test(name)) return BedDouble;
  if (/salle de bain|sdb|douche/.test(name)) return Bath;
  if (/toilette|\bwc\b/.test(name)) return Toilet;
  if (/entree|vestibule/.test(name)) return DoorOpen;
  if (/couloir|degagement|palier/.test(name)) return Footprints;
  if (/salle a manger/.test(name)) return Utensils;
  if (/bureau/.test(name)) return BriefcaseBusiness;
  if (/buanderie|lingerie/.test(name)) return WashingMachine;
  if (/garage/.test(name)) return Warehouse;
  if (/jardin/.test(name)) return Trees;
  if (/terrasse|balcon/.test(name)) return Sun;
  if (/cagibi|cellier|rangement|placard|reserve/.test(name)) return Boxes;
  return Home;
}
