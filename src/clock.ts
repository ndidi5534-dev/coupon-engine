// Time is injected so expiry rules can be tested on fixed dates (the SPRING
// example is "applied on 2026-03-31", which is already in the past).

export type Clock = () => Date;

export const systemClock: Clock = () => new Date();

/** The calendar date in UTC as YYYY-MM-DD. All expiry checks use UTC. */
export function utcDate(at: Date): string {
  return at.toISOString().slice(0, 10);
}
