export interface OccupancyTicketInput {
  passengerCount: number;
  toStopSequence: number;
}

export interface OccupancyDropOffInput {
  count: number;
}

export interface OccupancyInput {
  tickets: OccupancyTicketInput[];
  dropOffs: OccupancyDropOffInput[];
  direction: string;
  lastPassedSequence: number | null;
  capacity: number;
}

export interface OccupancyResult {
  passengers: number;
  overCapacity: boolean;
}

export function isDestinationPending(
  toStopSequence: number,
  direction: string,
  lastPassedSequence: number | null
): boolean {
  if (lastPassedSequence === null) return true;
  if (direction === "inbound") {
    return toStopSequence < lastPassedSequence;
  }
  return toStopSequence > lastPassedSequence;
}

export function calculateOccupancy(input: OccupancyInput): OccupancyResult {
  const boardingSum = input.tickets.reduce((sum, ticket) => {
    if (isDestinationPending(ticket.toStopSequence, input.direction, input.lastPassedSequence)) {
      return sum + ticket.passengerCount;
    }
    return sum;
  }, 0);

  const dropOffSum = input.dropOffs.reduce((sum, d) => sum + d.count, 0);
  const passengers = Math.max(0, boardingSum - dropOffSum);

  return {
    passengers,
    overCapacity: passengers > input.capacity,
  };
}
