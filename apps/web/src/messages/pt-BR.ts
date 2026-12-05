/**
 * Textos da interface em pt-BR. Mensagens de validação vêm dos contratos (@pc/contracts)
 * e as de erro da API vêm da própria API: aqui ficam só os textos das telas.
 */
function waitText(seconds: number): string {
  if (seconds < 60) return `${seconds} segundo${seconds === 1 ? "" : "s"}`;
  const minutes = Math.ceil(seconds / 60);
  return `${minutes} minuto${minutes === 1 ? "" : "s"}`;
}

export const MESSAGES = {
  common: {
    loading: "Carregando…",
    networkError: "Sem conexão com o servidor. Verifique sua internet e tente de novo.",
    unexpected: "Ocorreu um erro inesperado. Tente novamente em instantes.",
    rateLimited: (seconds: number) =>
      `Muitas tentativas. Aguarde ${waitText(seconds)} e tente novamente.`,
    sandboxBanner: "Ambiente de teste: nenhum pagamento é real e nenhum dinheiro é movimentado.",
    skipToContent: "Pular para o conteúdo",
    cancel: "Cancelar",
    backToLogin: "Voltar para o login",
  },
  /** Textos internos dos componentes do design system. */
  ds: {
    close: "Fechar",
    openMenu: "Abrir menu",
    moreActions: "Mais ações",
    locked: {
      badge: "Exclusivo",
      forSubscribers: "Para assinantes",
      subscribe: "Assinar para ver",
      subscribePlan: (plan: string) => `Assinar ${plan} para ver`,
    },
    pagination: {
      label: "Paginação",
      previous: "Página anterior",
      next: "Próxima página",
      page: (page: number) => `Página ${page}`,
    },
    chart: {
      showTable: "Ver como tabela",
      hideTable: "Esconder tabela",
      period: "Período",
      value: "Valor",
    },
    stepper: {
      progress: (done: number, total: number) => `${done} de ${total} etapas concluídas`,
      status: { done: "concluída", current: "etapa atual", todo: "pendente" },
    },
    uploader: {
      drop: "Arraste arquivos para cá ou",
      choose: "Escolher arquivo",
      listLabel: "Arquivos enviados",
      progress: (name: string) => `Enviando ${name}`,
      cancel: (name: string) => `Cancelar envio de ${name}`,
      wrongType: (name: string) => `"${name}" não é de um tipo aceito.`,
      tooLarge: (name: string, max: string) => `"${name}" passa do limite de ${max}.`,
      failed: "Não foi possível enviar. Tente de novo.",
      status: { done: "Enviado", canceled: "Envio cancelado", uploading: "Enviando…" },
    },
  },
  nav: {
    login: "Entrar",
    register: "Criar conta",
    account: "Minha conta",
    terms: "Termos de Uso",
    privacy: "Política de Privacidade",
  },
  home: {
    title: "Assinaturas de criadores de conteúdo",
    lead: "A plataforma está em construção. Por enquanto, você já pode criar sua conta e cuidar da segurança dela.",
    adultsOnly: "Exclusiva para maiores de 18 anos.",
  },
  register: {
    title: "Criar conta",
    displayName: "Nome",
    email: "E-mail",
    password: "Senha",
    passwordHint:
      "Pelo menos 10 caracteres. Evite senhas óbvias ou que contenham seu nome ou e-mail.",
    birthDate: "Data de nascimento",
    acceptTermsBefore: "Li e aceito os ",
    acceptTermsAnd: " e a ",
    declareAdult: "Declaro que tenho 18 anos ou mais.",
    submit: "Criar conta",
    submitting: "Criando conta…",
    doneTitle: "Confira seu e-mail",
    haveAccount: "Já tem conta?",
  },
  login: {
    title: "Entrar",
    email: "E-mail",
    password: "Senha",
    submit: "Entrar",
    submitting: "Entrando…",
    forgot: "Esqueci a senha",
    noAccount: "Ainda não tem conta?",
    twoFactorTitle: "Verificação em duas etapas",
    twoFactorLead:
      "Digite o código de 6 dígitos do seu aplicativo autenticador. Sem acesso ao aplicativo? Use um dos seus códigos de recuperação.",
    twoFactorCode: "Código",
    twoFactorSubmit: "Confirmar",
    twoFactorExpired: "O tempo para informar o código acabou. Entre de novo.",
  },
  verifyEmail: {
    title: "Confirmar e-mail",
    lead: "Clique no botão para confirmar o seu e-mail.",
    submit: "Confirmar e-mail",
    missingToken: "Link incompleto. Abra o link do e-mail novamente ou peça um novo.",
    resendTitle: "Precisa de um novo link?",
    resendSubmit: "Enviar novo link",
  },
  forgotPassword: {
    title: "Esqueci a senha",
    lead: "Informe o e-mail da sua conta. Se ele estiver cadastrado, enviaremos um link para criar uma nova senha.",
    email: "E-mail",
    submit: "Enviar link",
  },
  resetPassword: {
    title: "Criar nova senha",
    password: "Nova senha",
    confirm: "Repita a nova senha",
    mismatch: "As senhas não são iguais.",
    submit: "Salvar nova senha",
    missingToken: "Link incompleto. Abra o link do e-mail novamente ou peça um novo.",
    requestNew: "Pedir um novo link",
    afterReset: "Por segurança, você saiu de todos os dispositivos.",
  },
  confirmEmail: {
    title: "Confirmar novo e-mail",
    lead: "Clique no botão para trocar o e-mail da sua conta para este endereço.",
    submit: "Confirmar novo e-mail",
    missingToken: "Link incompleto. Abra o link do e-mail novamente.",
  },
  account: {
    title: "Minha conta",
    profile: "Dados da conta",
    name: "Nome",
    email: "E-mail",
    emailVerified: "confirmado",
    emailNotVerified: "não confirmado",
    resendVerification: "Reenviar e-mail de confirmação",
    unverifiedNotice:
      "Seu e-mail ainda não foi confirmado. Procure a mensagem que enviamos (veja também o spam).",
    adminTwoFactorNotice:
      "Sua conta é administrativa: ative a verificação em duas etapas abaixo para acessar o painel.",
    logout: "Sair",
    changePassword: "Trocar senha",
    currentPassword: "Senha atual",
    newPassword: "Nova senha",
    changePasswordSubmit: "Salvar nova senha",
    changeEmail: "Trocar e-mail",
    newEmail: "Novo e-mail",
    changeEmailSubmit: "Enviar confirmação",
    twoFactor: "Verificação em duas etapas",
    twoFactorOn:
      "Ativada. Além da senha, pedimos um código do seu aplicativo autenticador ao entrar.",
    twoFactorOff: "Desativada. Ative para proteger sua conta mesmo se alguém descobrir sua senha.",
    twoFactorStart: "Ativar verificação em duas etapas",
    twoFactorStartLead: "Confirme sua senha para começar.",
    twoFactorContinue: "Continuar",
    twoFactorScan:
      "Leia o QR Code com um aplicativo autenticador (por exemplo, o do seu celular). Se não conseguir, digite a chave abaixo no aplicativo.",
    twoFactorQrAlt: "QR Code para adicionar a conta ao aplicativo autenticador",
    twoFactorSecret: "Chave",
    twoFactorConfirmCode: "Código de 6 dígitos mostrado no aplicativo",
    twoFactorConfirm: "Ativar",
    recoveryTitle: "Seus códigos de recuperação",
    recoveryLead:
      "Guarde estes códigos em lugar seguro. Cada um vale para um acesso se você perder o celular. Eles não serão mostrados de novo.",
    recoveryDone: "Já guardei os códigos",
    twoFactorCode: "Código do aplicativo ou de recuperação",
    twoFactorDisable: "Desativar",
    twoFactorDisableTitle: "Desativar verificação em duas etapas",
    twoFactorRegenerate: "Gerar novos códigos de recuperação",
    twoFactorRegenerateLead: "Os códigos antigos deixam de valer.",
    sessions: "Dispositivos conectados",
    sessionsLead: "Onde sua conta está aberta agora.",
    sessionCurrent: "Este dispositivo",
    sessionUnknownDevice: "Dispositivo desconhecido",
    sessionStarted: "Entrou em",
    sessionLastSeen: "Último acesso",
    sessionRevoke: "Encerrar",
    sessionRevokeConfirm: "Encerrar esta sessão?",
    revokeOthers: "Sair de todos os outros dispositivos",
    revokeOthersConfirm: "Encerrar todas as sessões, menos esta?",
    confirm: "Confirmar",
    sessionRevoked: "Sessão encerrada.",
  },
  legal: {
    // DECISIONS D70: placeholders marcados até o jurídico entregar os textos finais.
    draftNotice: "RASCUNHO — NÃO VÁLIDO JURIDICAMENTE",
    version: "Versão 0-rascunho",
  },
} as const;
