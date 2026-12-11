import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, test } from "vitest";
import PageGrid from "./PageGrid";

function Harness({ selectable = false }: { selectable?: boolean }) {
  const [order, setOrder] = useState([1, 2, 3, 4]);
  const [selected, setSelected] = useState<number[]>([]);
  return (
    <>
      <PageGrid order={order} onOrder={setOrder} selected={selectable ? selected : undefined} onSelect={setSelected} thumbs={{}} />
      <span data-testid="order">{order.join(",")}</span>
      <span data-testid="sel">{selected.join(",")}</span>
    </>
  );
}

test("arrastrar con el ratón cambia el orden", () => {
  render(<Harness />);
  const p4 = screen.getByRole("button", { name: /^Página 4/ });
  const p1 = screen.getByRole("button", { name: /^Página 1/ });
  fireEvent.dragStart(p4, { dataTransfer: { setData() {}, effectAllowed: "" } });
  fireEvent.dragOver(p1, { dataTransfer: { dropEffect: "" } });
  fireEvent.drop(p1, { dataTransfer: {} });
  expect(screen.getByTestId("order")).toHaveTextContent("4,1,2,3");
});

test("con el teclado: Alt+flecha mueve la página y lo anuncia", async () => {
  render(<Harness />);
  screen.getByRole("button", { name: /^Página 2/ }).focus();
  await userEvent.keyboard("{Alt>}{ArrowRight}{/Alt}");
  expect(screen.getByTestId("order")).toHaveTextContent("1,3,2,4");
  expect(screen.getByRole("status")).toHaveTextContent("Página 2 en la posición 3");
  expect(screen.getByRole("button", { name: /^Página 2/ })).toHaveFocus();
  await userEvent.keyboard("{ArrowLeft}");
  expect(screen.getByRole("button", { name: /^Página 3/ })).toHaveFocus();
});

test("en modo selección, pulsar marca y desmarca páginas", async () => {
  render(<Harness selectable />);
  await userEvent.click(screen.getByRole("button", { name: /^Página 3/ }));
  await userEvent.click(screen.getByRole("button", { name: /^Página 1/ }));
  expect(screen.getByTestId("sel")).toHaveTextContent("1,3");
  expect(screen.getByRole("button", { name: /^Página 1/ })).toHaveAttribute("aria-pressed", "true");
  await userEvent.click(screen.getByRole("button", { name: /^Página 3/ }));
  expect(screen.getByTestId("sel")).toHaveTextContent("1");
});
