import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Avatar, ErrorState, initials, LockedContent, MoneyDisplay, StatCard } from "./display";

const text = (html: string) => html.replace(/<[^>]+>/g, "").replace(/\s/g, " ");

describe("initials", () => {
  it.each([
    ["Ana Souza", "AS"],
    ["  maria  da  silva ", "MS"],
    ["Zé", "Z"],
    ["", "?"],
  ])("%j → %s", (name, expected) => {
    expect(initials(name)).toBe(expected);
  });
});

describe("Avatar", () => {
  it("com foto, a imagem é decorativa (o nome aparece ao lado)", () => {
    const html = renderToStaticMarkup(<Avatar name="Ana" src="/a.png" />);
    expect(html).toContain('alt=""');
  });

  it("sem foto, mostra as iniciais ocultas do leitor de tela", () => {
    const html = renderToStaticMarkup(<Avatar name="Ana Souza" />);
    expect(html).toContain('aria-hidden="true"');
    expect(text(html)).toBe("AS");
  });
});

describe("MoneyDisplay", () => {
  it("mostra centavos em reais, com a periodicidade", () => {
    expect(text(renderToStaticMarkup(<MoneyDisplay cents={1990} suffix="/mês" />))).toBe(
      "R$ 19,90/mês",
    );
  });
});

describe("StatCard", () => {
  it("diz a variação em texto, não só pela cor", () => {
    const html = renderToStaticMarkup(
      <StatCard
        label="Assinantes ativos"
        value="120"
        change={{ direction: "up", text: "+12 no mês", positive: true }}
      />,
    );
    expect(text(html)).toContain("+12 no mês");
  });
});

describe("LockedContent", () => {
  it("mostra só título, trecho e chamada para assinar", () => {
    const html = renderToStaticMarkup(
      <LockedContent
        title="Bastidores da capa"
        teaser="Um trecho curto."
        planName="Apoio"
        subscribeHref="/@ana/planos"
      />,
    );
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<video");
    expect(html).toContain('href="/@ana/planos"');
    expect(text(html)).toContain("Assinar Apoio para ver");
  });
});

describe("ErrorState", () => {
  it("é anunciado como alerta", () => {
    const html = renderToStaticMarkup(<ErrorState title="Não foi possível carregar" />);
    expect(html).toContain('role="alert"');
  });
});
