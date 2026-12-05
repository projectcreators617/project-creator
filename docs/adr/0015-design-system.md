# 0015 — Design system da direção A

- Status: aceita
- Data: 2026-12-05

## Contexto

O fundador escolheu a direção visual A, "Estúdio claro" (D03), e aprovou a Fase 1A. A Fase 1B pede (PRODUCT_SPEC §5 e §21):

- tokens com modo claro e escuro previstos;
- os componentes de §5.3 com todos os estados;
- um catálogo navegável no computador e no celular;
- as telas de autenticação refeitas;
- os layouts base dos quatro ambientes.

O critério de saída é acessibilidade sem violações graves.

## Decisão

**Tokens em CSS, expostos ao Tailwind por função.**

- Os valores ficam em variáveis `--pc-*`:
  - no `:root`, para o modo claro;
  - em `[data-theme="dark"]`, para o modo escuro.
- O bloco `@theme inline` do Tailwind 4 dá a eles nomes de função, como `bg-surface`, `text-text-muted`, `bg-brand` e `border-border-strong`.
- A paleta padrão do Tailwind foi desligada (`--color-*: initial`). Uma classe como `text-red-700` não tem mais efeito, então a interface só usa cores do sistema.
- O modo escuro existe nos tokens e no catálogo, mas ainda não é oferecido no site.

**Contraste verificado por teste.**

- `src/design/tokens.test.ts` lê o `globals.css` e confere o contraste WCAG de cada par de cores usado junto, nos dois modos:
  - 4,5:1 para texto;
  - 3:1 para bordas de campos, indicador de foco e gráfico.
- Mudar uma cor que quebre algum par faz o teste falhar.
- Ajustes feitos em relação à prévia do canvas:
  - a borda dos campos passou de `#9CA3AF` (2,5:1) para `#6B7280` (4,8:1);
  - o fundo suave de sucesso ficou um pouco mais claro.

**Cor dos gráficos separada da marca.**

- O verde-petróleo da marca (`#0F766E`) parece cinza em barras: fica abaixo do mínimo de saturação recomendado para gráficos.
- O token `chart-1` usa `#0D9488` no modo claro e `#11A89A` no escuro. Os dois foram validados quanto à faixa de luminosidade, à saturação e ao contraste com o fundo.

**Fontes servidas pelo próprio site.**

- Inter e Manrope vêm dos pacotes `@fontsource-variable/inter` e `@fontsource-variable/manrope` 5.3.0, com licença OFL-1.1 e download autorizado pelo fundador.
- Nenhuma requisição vai ao Google, e a CSP continua `font-src 'self'`. Um teste E2E confere isso.

**Componentes próprios, sem biblioteca de UI.**

- Ficam em `apps/web/src/components/ds/` e usam o comportamento nativo do navegador sempre que ele já é acessível:
  - `<dialog>` com `showModal()` para Modal, Drawer e ConfirmDialog: prende o foco, torna o fundo inerte, fecha com Esc e devolve o foco;
  - `<select>` nativo;
  - checkbox com `role="switch"` no Switch;
  - `<progress>` no Uploader.
- DropdownMenu, Tabs e Tooltip seguem os padrões do ARIA Authoring Practices: setas, Home/End e Esc.
- **Nenhum estilo inline.** Em produção, a CSP bloqueia atributos `style`. Por isso o gráfico mostra o valor em foco numa linha de texto, em vez de uma dica posicionada.

**Rotas em dois grupos, sem mudar endereços.**

- `(public)` usa Navbar e Footer.
- `(painel)` usa PanelShell: menu lateral no computador e gaveta no celular, com a página atual marcada.
- Os painéis do criador e da administração usam a mesma moldura; o da administração tem uma faixa escura própria. Eles só ganham rotas nas fases em que tiverem páginas. Até lá, aparecem no catálogo com menus de exemplo, para não existir link quebrado.

**Catálogo em `/catalogo`.**

- É uma ferramenta interna. Existe em local, test e staging, e responde 404 em produção.
- Avisa no topo que todo o conteúdo é exemplo. O envio de arquivos dele é simulado e nada sai do navegador.

## Consequências

- Uma tela nova usa os componentes de `components/ds` e os nomes de token. Uma cor fora do sistema não tem efeito.
- O seletor de tema (claro ou escuro) para os usuários fica para quando houver decisão de produto. Os tokens já estão prontos.
- Os avisos globais (toasts) e o menu lateral ficam fora do `<main>`. Nos testes E2E, mensagens de status e itens de lista da página devem ser procurados dentro do `main`.
