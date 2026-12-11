// Monta una sección dentro del estado global, como en la app.
import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { StoreProvider } from "./store";

export function renderInStore(ui: ReactNode) {
  return render(ui, { wrapper: ({ children }) => <StoreProvider>{children}</StoreProvider> });
}
