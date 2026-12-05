// Build de produção da API: empacota src/ + pacotes internos @pc/* (que são TypeScript puro)
// num único arquivo; bibliotecas de terceiros ficam externas (instaladas via package.json).
import { build } from "esbuild";

/** Marca como externo todo import "bare" que não seja pacote interno @pc/*. */
const externalizeThirdParty = {
  name: "externalize-third-party",
  setup(b) {
    b.onResolve({ filter: /^[^./]/ }, (args) => {
      if (args.path.startsWith("@pc/") || args.path.startsWith("node:")) return undefined;
      return { path: args.path, external: true };
    });
  },
};

await build({
  entryPoints: ["src/server.ts", "src/worker.ts"],
  outdir: "dist",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node24",
  sourcemap: true,
  plugins: [externalizeThirdParty],
  logLevel: "info",
});
