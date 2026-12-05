import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

// Um único .env na raiz do monorepo (API e site). Variáveis já definidas não são sobrescritas.
const rootEnv = fileURLToPath(new URL("../../.env", import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const nextConfig: NextConfig = {
  // Pacotes do monorepo são publicados como TypeScript (sem build próprio).
  transpilePackages: ["@pc/contracts"],
  poweredByHeader: false,
  // Página pública do criador: o endereço é /@handle; a rota interna fica em /criadores.
  // (Pastas com @ no App Router são "slots" de rotas paralelas, por isso o rewrite.)
  async rewrites() {
    return [{ source: "/@:handle", destination: "/criadores/:handle" }];
  },
  reactStrictMode: true,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          // Tokens de links vão no fragmento (#), que nunca é enviado; mesmo assim, não vazar caminhos.
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), payment=()",
          },
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
        ],
      },
    ];
  },
};

export default nextConfig;
