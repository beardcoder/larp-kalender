/** The pages of the backend, below /admin. The server hands out the frame for the same paths (server/admin/shell.tsx). */

import type { RouteObject } from "react-router";
import * as connections from "./Connections.tsx";
import * as form from "./EventForm.tsx";
import * as events from "./Events.tsx";
import * as login from "./Login.tsx";
import * as profile from "./Profile.tsx";
import * as shell from "./Shell.tsx";
import * as users from "./Users.tsx";

export const routes: RouteObject[] = [
  { path: "/login", action: login.action, Component: login.Login },
  { path: "/abmelden", action: login.signOut },
  {
    id: "root",
    path: "/",
    loader: shell.loader,
    Component: shell.Shell,
    HydrateFallback: shell.Waiting,
    ErrorBoundary: shell.Broken,
    children: [
      {
        ErrorBoundary: shell.Failed,
        children: [
          { index: true, loader: events.loader, Component: events.Events },
          { path: "veranstaltung/neu", action: form.action, Component: form.NewEvent },
          { path: "veranstaltung/:id", loader: form.loader, action: form.action, Component: form.EditEvent },
          { path: "veranstaltung/:id/veroeffentlichen", action: events.publish },
          { path: "verbindungen", loader: connections.loader, action: connections.action, Component: connections.Connections },
          { path: "benutzer", loader: users.loader, action: users.action, Component: users.Users },
          { path: "benutzer/neu", action: users.create },
          { path: "profil", action: profile.action, Component: profile.Profile },
        ],
      },
    ],
  },
];
