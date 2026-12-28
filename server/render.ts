/** Whole HTML documents out of React elements. */

import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

export const renderDocument = (document: ReactElement) => `<!DOCTYPE html>${renderToStaticMarkup(document)}`;
