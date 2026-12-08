export interface Stop {
  id: string;
  name: string;
  sequence: number;
  lat: number;
  lng: number;
}

export interface FareRule {
  baseFare: number;
  perStopFare: number;
}

export interface Route {
  id: string;
  routeNumber: string;
  name: string;
  color: string;
  fareRule: FareRule | null;
  stops: Stop[];
}

export interface ConductorInfo {
  id: string;
  name: string;
  busId: string;
  busNumber: string;
  capacity: number;
}

export interface ActiveTrip {
  id: string;
  busId: string;
  routeId: string;
  direction: "outbound" | "inbound";
  startedAt: string;
  lastPassedSequence: number | null;
  route: Route;
}

export interface LiveBusStats {
  passengers: number;
  capacity: number;
  overCapacity: boolean;
  currentStop: Stop | null;
  nextStop: Stop | null;
  todayRevenue: number;
  todayTickets: number;
}

export interface IssuedReceipt {
  ticketNumber: string;
  busNumber: string;
  routeNumber: string;
  fromStopName: string;
  toStopName: string;
  passengerCount: number;
  fare: number;
  isPass: boolean;
  issuedAt: string;
  offlineQueued: boolean;
}
