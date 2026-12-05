import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Button, IconButton } from "./button";
import { Checkbox, FormField, Input, RadioGroup, Switch } from "./form";
import { IconMenu } from "./icons";

describe("FormField", () => {
  it("liga rótulo, ajuda e erro ao campo", () => {
    const html = renderToStaticMarkup(
      <FormField id="email" label="E-mail" hint="Enviaremos um link." error="E-mail inválido.">
        {(control) => <Input type="email" {...control} />}
      </FormField>,
    );
    expect(html).toContain('<label for="email"');
    expect(html).toContain('id="email"');
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('aria-describedby="email-hint email-error"');
    expect(html).toContain('id="email-hint"');
    expect(html).toMatch(/id="email-error"[^>]*role="alert"/);
  });

  it("sem erro não marca o campo como inválido", () => {
    const html = renderToStaticMarkup(
      <FormField id="nome" label="Nome" required>
        {(control) => <Input {...control} />}
      </FormField>,
    );
    expect(html).not.toContain("aria-invalid=");
    expect(html).not.toContain("aria-describedby=");
    expect(html).toContain('required=""');
  });
});

describe("Button", () => {
  it("carregando: continua focável, anuncia o estado e não fica desabilitado", () => {
    const html = renderToStaticMarkup(<Button loading>Salvar</Button>);
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('aria-disabled="true"');
    expect(html).not.toMatch(/\sdisabled=""/);
    expect(html).toContain("Carregando…");
  });

  it("é do tipo button por padrão, para não enviar formulários sem querer", () => {
    expect(renderToStaticMarkup(<Button>Ok</Button>)).toContain('type="button"');
  });

  it("botão de ícone exige nome acessível", () => {
    const html = renderToStaticMarkup(<IconButton label="Abrir menu" icon={<IconMenu />} />);
    expect(html).toContain('aria-label="Abrir menu"');
    expect(html).toContain('aria-hidden="true"');
  });
});

describe("controles de escolha", () => {
  it("checkbox com erro aponta para a mensagem", () => {
    const html = renderToStaticMarkup(
      <Checkbox id="termos" label="Aceito os termos" error="Obrigatório." />,
    );
    expect(html).toContain('aria-describedby="termos-error"');
    expect(html).toContain('aria-invalid="true"');
  });

  it("grupo de opções usa fieldset e legend, com um nome para todas", () => {
    const html = renderToStaticMarkup(
      <RadioGroup
        name="periodo"
        legend="Cobrança"
        defaultValue="mensal"
        options={[
          { value: "mensal", label: "Mensal" },
          { value: "anual", label: "Anual" },
        ]}
      />,
    );
    expect(html).toContain("<fieldset");
    expect(html).toContain("<legend");
    expect(html.match(/name="periodo"/g)).toHaveLength(2);
    expect(html).toMatch(/id="periodo-mensal"[^>]*checked=""/);
  });

  it("interruptor é um checkbox com role switch", () => {
    const html = renderToStaticMarkup(<Switch id="avisos" label="Avisos por e-mail" />);
    expect(html).toMatch(/type="checkbox"[^>]*role="switch"/);
  });
});
