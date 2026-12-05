// Executável do seed:base. A lógica fica em src/seeds/base.ts (testada).
import { createPrismaClient } from "../src/client.js";
import { seedBase } from "../src/seeds/base.js";

const url = process.env["DATABASE_URL"];
if (!url) throw new Error("DATABASE_URL não definida (veja .env.example).");

const prisma = createPrismaClient(url);
try {
  const created = await seedBase(prisma);
  process.stdout.write(`[seed:base] ${created} registro(s) criado(s); existentes preservados.
`);
} finally {
  await prisma.$disconnect();
}
