import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { formatBytes, niceMax, pageWindow, Stepper, Table } from "./data";

describe("pageWindow", () => {
  it.each([
    [1, 1, [1]],
    [1, 3, [1, 2, 3]],
    [1, 10, [1, 2, "gap", 10]],
    [5, 10, [1, "gap", 4, 5, 6, "gap", 10]],
    [10, 10, [1, "gap", 9, 10]],
    [3, 10, [1, 2, 3, 4, "gap", 10]],
  ])("página %i de %i", (page, count, expected) => {
    expect(pageWindow(page, count)).toEqual(expected);
  });
});

describe("niceMax", () => {
  it.each([
    [0, 1],
    [7, 10],
    [120, 150],
    [240, 250],
    [1990, 2000],
    [4100, 5000],
    [1400, 1500],
  ])("%i → %i", (value, expected) => {
    expect(niceMax(value)).toBe(expected);
  });
});

describe("formatBytes", () => {
  it.each([
    [500, "500 B"],
    [2048, "2 KB"],
    [5 * 1024 * 1024, "5 MB"],
    [1.5 * 1024 ** 3, "1,5 GB"],
  ])("%i → %s", (bytes, expected) => {
    expect(formatBytes(bytes)).toBe(expected);
  });
});

describe("Table", () => {
  const columns = [
    { key: "name", header: "Nome", cell: (row: { name: string }) => row.name, sortable: true },
  ];

  it("marca a coluna ordenada com aria-sort", () => {
    const html = renderToStaticMarkup(
      <Table
        caption={{ text: "Assinantes" }}
        columns={columns}
        rows={[{ name: "Ana" }]}
        rowKey={(row) => row.name}
        sort={{ column: "name", direction: "desc" }}
        onSortChange={() => undefined}
        empty={<p>Vazio</p>}
      />,
    );
    expect(html).toContain('aria-sort="descending"');
    expect(html).toContain('<th scope="col"');
    expect(html).toContain("<caption");
  });

  it("sem linhas, mostra o estado vazio", () => {
    const html = renderToStaticMarkup(
      <Table
        caption={{ text: "Assinantes" }}
        columns={columns}
        rows={[]}
        rowKey={(row) => row.name}
        empty={<p>Nenhum assinante ainda.</p>}
      />,
    );
    expect(html).toBe("<p>Nenhum assinante ainda.</p>");
  });
});

describe("Stepper", () => {
  it("marca a etapa atual e diz o progresso em texto", () => {
    const html = renderToStaticMarkup(
      <Stepper
        label="Primeiros passos"
        steps={[
          { id: "perfil", label: "Perfil", status: "done" },
          { id: "plano", label: "Plano", status: "current" },
          { id: "post", label: "Post", status: "todo" },
        ]}
      />,
    );
    expect(html).toContain('aria-current="step"');
    expect(html).toContain("1 de 3 etapas concluídas");
  });
});
