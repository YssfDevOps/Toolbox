import { createContext, useContext } from "react";

/** ¿Está a la vista la sección que contiene este componente? Las ocultas siguen montadas para no perder lo elegido. */
export const VisibleCtx = createContext(true);
export const useSectionVisible = () => useContext(VisibleCtx);
