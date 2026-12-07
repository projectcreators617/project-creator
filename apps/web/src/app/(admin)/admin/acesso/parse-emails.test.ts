import { describe, expect, it } from "vitest";
import { parseEmails } from "./access-admin";

describe("parseEmails", () => {
  it("aceita linhas, vírgulas e ponto e vírgula, sem repetir e em minúsculas", () => {
    expect(parseEmails(" Ana@Ex.com\nbia@ex.com, ana@ex.com;  carla@ex.com \n\n")).toEqual([
      "ana@ex.com",
      "bia@ex.com",
      "carla@ex.com",
    ]);
  });

  it("texto vazio não vira e-mail", () => {
    expect(parseEmails("  \n , ")).toEqual([]);
  });
});
