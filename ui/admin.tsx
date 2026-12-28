/**
 * The editorial backend in the browser. React Router's data router runs it: every page loads its data before it
 * shows (loaders), forms and buttons change something and have the page's data loaded again (actions).
 */

import { MotionConfig } from "motion/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { BASE } from "./admin/data.ts";
import { routes } from "./admin/routes.tsx";
import { DialogHost } from "./components/Dialog.tsx";
import { Toasts } from "./components/Toasts.tsx";

const router = createBrowserRouter(routes, { basename: BASE });

createRoot(document.getElementById("admin")!).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <RouterProvider router={router} />
      <Toasts />
      <DialogHost />
    </MotionConfig>
  </StrictMode>,
);
