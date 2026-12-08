export interface StopInfo {
  id: string;
  routeId?: string;
  name: string;
  sequence: number;
  lat: number;
  lng: number;
}

export interface FareRuleInfo {
  id: string;
  routeId: string;
  baseFare: number;
  perStopFare: number;
}

export interface RouteInfo {
  id: string;
  routeNumber: string;
  name: string;
  color: string;
  fareRule: FareRuleInfo | null;
  stops: StopInfo[];
  roadPath?: [number, number][];
}

export interface LiveBusCard {
  busId: string;
  busNumber: string;
  status: string;
  activeTripId: string | null;
  routeId: string | null;
  routeNumber: string | null;
  routeName: string | null;
  routeColor: string | null;
  direction: string | null;
  lat: number | null;
  lng: number | null;
  speedKmh: number;
  heading: number;
  passengers: number;
  capacity: number;
  overCapacity: boolean;
  nextStop: StopInfo | null;
  currentStop: StopInfo | null;
  lastPassedSequence: number | null;
  etaSeconds: number | null;
  gpsOnline: boolean;
  ticketOnline: boolean;
  gpsFix: boolean;
  gpsIp: string | null;
  ticketIp: string | null;
  lastSeen: string | null;
  gpsLastSeen: string | null;
  ticketLastSeen: string | null;
  todayRevenue: number;
  todayTickets: number;
}

export interface ApproachingBus extends LiveBusCard {
  distanceToStopMeters: number;
  etaToStopSeconds: number;
  seatsAvailable: number;
}
