import type { Guest, Rsvp } from "./guests";

// RSVP totals, shared by the API and the guest page (which also totals one family's guests).

export type RsvpStats = { guests: number; answered: number; yes: number; no: number; maybe: number; pending: number; people: number; answerRate: number };

/**
 * Totals for the dashboard. Personal-link guests count once (their latest answer); answers from the general
 * link (no guest) are added on top.
 */
export function rsvpStats(guests: Guest[], rsvps: Rsvp[]): RsvpStats {
  const anon = rsvps.filter((r) => !r.guestId);
  const yes = guests.filter((g) => g.rsvpStatus === "yes").length + anon.filter((r) => r.status === "yes").length;
  const no = guests.filter((g) => g.rsvpStatus === "no").length + anon.filter((r) => r.status === "no").length;
  const maybe = guests.filter((g) => g.rsvpStatus === "maybe").length + anon.filter((r) => r.status === "maybe").length;
  const people = guests.reduce((n, g) => n + (g.rsvpStatus === "yes" ? g.rsvpPeople ?? 1 : 0), 0) + anon.reduce((n, r) => n + (r.status === "yes" ? r.people : 0), 0);
  const answered = guests.filter((g) => g.rsvpStatus).length;
  return {
    guests: guests.length,
    answered,
    yes,
    no,
    maybe,
    pending: guests.length - answered,
    people,
    answerRate: guests.length ? Math.round((answered / guests.length) * 100) : 0,
  };
}
