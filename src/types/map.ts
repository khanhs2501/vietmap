export interface LatLng {
  lat: number;
  lng: number;
}

export interface MapBounds {
  north: number;
  south: number;
  east: number;
  west: number;
}

export type TileLayerId = 'standard' | 'satellite' | 'dark';

export type TravelMode = 'driving' | 'motorcycle' | 'cycling' | 'walking';

export interface Place {
  id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  category?: string;
  savedAt?: number;
}

export interface Waypoint {
  id: string;
  label: string;
  place: Place | null;
}

export type ManeuverIconType =
  | 'depart'
  | 'arrive'
  | 'left'
  | 'right'
  | 'sharp-left'
  | 'sharp-right'
  | 'slight-left'
  | 'slight-right'
  | 'straight'
  | 'uturn'
  | 'uturn-right'
  | 'roundabout'
  | 'roundabout-right'
  | 'roundabout-straight'
  | 'roundabout-left'
  | 'roundabout-uturn'
  | 'fork-left'
  | 'fork-right'
  | 'fork'
  | 'merge-left'
  | 'merge-right'
  | 'merge'
  | 'ramp-left'
  | 'ramp-right'
  | 'ferry';

export interface RouteStep {
  id: string;
  instruction: string;
  roadName: string;
  distance: number;
  duration: number;
  location: LatLng;
  iconType: ManeuverIconType;
  legIndex: number;
  roundaboutExit?: number;
  turnAngle?: number;
  bearingAfter?: number;
  sign?: string;
  laneHint?: string;
}

export interface RouteOption {
  id: string;
  summary: string;
  distance: number;
  duration: number;
  coordinates: [number, number][];
  steps: RouteStep[];
  bounds: [[number, number], [number, number]];
  avoidsHighway?: boolean;
  hasFerry?: boolean;
  hasToll?: boolean;
  provider?: 'Valhalla' | 'OSRM';
}

export interface DeviationEntry {
  time: number;
  mode: TravelMode;
  provider?: 'Valhalla' | 'OSRM';
  distanceMeters: number;
  accuracyMeters: number | null;
}

export interface ContextMenuState {
  x: number;
  y: number;
  latlng: LatLng;
}

export type ToastType = 'info' | 'success' | 'warning' | 'error';

export interface ToastMessage {
  id: string;
  type: ToastType;
  message: string;
}

export type MapPickTarget = {
  waypointId: string;
  label: string;
} | null;

export type SidebarView = 'search' | 'place' | 'directions' | 'saved' | 'explore';

export type MobileSheetSnap = 'peek' | 'half' | 'full';

export type CategoryId =
  | 'restaurant'
  | 'cafe'
  | 'fuel'
  | 'hotel'
  | 'hospital'
  | 'supermarket'
  | 'atm';

export interface CategoryItem {
  id: CategoryId;
  label: string;
  query: string;
  color: string;
}

export interface SpeedSign {
  id: string;
  lat: number;
  lng: number;
  kind: 'maxspeed' | 'camera' | 'traffic_light';
  speedLimit?: number;
  roadName?: string;
  cameraNote?: string;
}

export interface CurrentSpeedLimit {
  limitKmh: number;
  roadName?: string;
  source: 'osm' | 'estimated';
}

export interface LiveGpsFix {
  lat: number;
  lng: number;
  speedKmh: number;
  heading: number | null;
  accuracy: number | null;
  timestamp: number;
}

export interface NavigationProgress {
  snappedPoint: LatLng;
  nearestCoordIndex: number;
  distanceFromRoute: number;
  remainingDistance: number;
  remainingDuration: number;
  currentStepIndex: number;
  distanceToNextStep: number;
  isArrived: boolean;
  isOffRoute: boolean;
}

export type NavigationMode = 'off' | 'gps' | 'simulate';

export type CameraPerspective = '2d' | '3d-third' | '3d-first';

export interface RouteTollBooth {
  id: string;
  name: string;
  expresswayName: string;
  lat: number;
  lng: number;
  routeDistanceMeters: number;
  coordIndex: number;
  boothRole: 'entry' | 'exit' | 'open';
  feeVnd: number | null;
  feeNote: string;
}

export interface FlyTarget {
  lat: number;
  lng: number;
  zoom: number;
  ts: number;
}

export interface FitBoundsTarget {
  bounds: [[number, number], [number, number]];
  ts: number;
}

export type VehicleTollGroup = 1 | 2 | 3 | 4 | 5;

export type CommunityReportKind =
  | 'camera'
  | 'traffic_jam'
  | 'flood'
  | 'roadwork'
  | 'accident';

export type ReportSeverity = 'low' | 'medium' | 'high';

export interface CommunityReport {
  id: string;
  authorUid: string;
  authorName: string;
  kind: CommunityReportKind;
  severity: ReportSeverity;
  lat: number;
  lng: number;
  note: string;
  speedLimit: number;
  confirmedBy: string[];
  confirmCount: number;
  resolvedBy: string[];
  resolveCount: number;
  status: 'active' | 'resolved';
  createdAtMs: number;
  expiresAtMs: number;
}

export type CorridorPoiCategory =
  | 'fuel'
  | 'ev_charge'
  | 'rest_area'
  | 'restaurant'
  | 'cafe'
  | 'pharmacy';

export interface CorridorPoi extends Place {
  detourMeters: number;
  alongRouteMeters: number;
  corridorCategory: CorridorPoiCategory;
}

export interface OfflineRoutePack {
  query: string;
  label: string;
  savedAt: number;
  mode: TravelMode;
  avoidHighways: boolean;
  avoidTolls?: boolean;
  route: RouteOption;
  tolls: RouteTollBooth[];
  signs: SpeedSign[];
  tileCount: number;
  vehicleTollGroup?: VehicleTollGroup;
}


