/** What the editorial backend's API (server/admin/api.ts) and its pages (ui/admin/) exchange. */

import type { AdminLarpEvent, ApiToken, User } from "./types.ts";

export interface AdminMe {
  user: User;
  /** Suggestions and drafts waiting for a look, for the badge in the navigation. */
  drafts: number;
  version: string;
}

export const EVENT_TABS = ["upcoming", "drafts", "past"] as const;
export type EventTab = (typeof EVENT_TABS)[number];

/** A line of the event list. */
export type AdminEventLine = Pick<
  AdminLarpEvent,
  "id" | "title" | "startDate" | "endDate" | "city" | "eventType" | "status" | "registrationStatus" | "registrationUrl" | "source" | "createdByName"
>;

export interface AdminEvents {
  events: AdminEventLine[];
  stats: { upcoming: number; openRegistration: number; drafts: number; push: number };
}

export interface AdminConnections {
  /** Public address of the site, for the URLs to copy. */
  origin: string;
  tokens: ApiToken[];
  connections: { clientId: string; name: string; createdAt: string; lastUsedAt: string | null }[];
}

export interface Duplicate {
  id: number;
  title: string;
  startDate: string;
  endDate: string;
  reason: string;
}

/** Body of an answer that turned something down. */
export interface Problem {
  error: string;
  /** Messages for single fields of a form. */
  fields?: Record<string, string>;
  /** Events that look like the one to create. */
  duplicates?: Duplicate[];
}
