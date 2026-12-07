import { expect, test, type Page } from "@playwright/test";
import { approveKyc, createPublicPost, makeCreator } from "./support/db";
import { createVerifiedAccount } from "./support/helpers";

/**
 * Orçamento de desempenho (PRODUCT_SPEC §5.4) nas páginas públicas, no build de produção:
 * LCP < 2,5 s, CLS < 0,1 e INP < 200 ms com rede 4G e CPU 4x mais lenta (emulados pelo
 * Chrome DevTools Protocol). Medido no próprio navegador com PerformanceObserver.
 */
const BUDGET = { lcp: 2_500, cls: 0.1, inp: 200 };

// Perfil "4G" do Lighthouse (rede móvel lenta): 150 ms de latência, 1,6 Mbps e 750 kbps.
const NETWORK_4G = {
  offline: false,
  latency: 150,
  downloadThroughput: (1.6 * 1024 * 1024) / 8,
  uploadThroughput: (750 * 1024) / 8,
};

interface Vitals {
  lcp: number;
  cls: number;
  inp: number;
}

declare global {
  interface Window {
    __vitals: Vitals;
  }
}

async function measure(page: Page, path: string): Promise<Vitals> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", NETWORK_4G);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await page.addInitScript(() => {
    window.__vitals = { lcp: 0, cls: 0, inp: 0 };
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) window.__vitals.lcp = entry.startTime;
    }).observe({ type: "largest-contentful-paint", buffered: true });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & {
        value: number;
        hadRecentInput: boolean;
      })[]) {
        if (!entry.hadRecentInput) window.__vitals.cls += entry.value;
      }
    }).observe({ type: "layout-shift", buffered: true });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & { interactionId: number })[]) {
        if (entry.interactionId > 0) {
          window.__vitals.inp = Math.max(window.__vitals.inp, entry.duration);
        }
      }
    }).observe({ type: "event", buffered: true, durationThreshold: 16 } as PerformanceObserverInit);
  });
  await page.goto(path, { waitUntil: "load" });
  // Interações de teclado contam para o INP; o LCP fecha na primeira interação.
  await page.waitForTimeout(1_000);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.waitForTimeout(500);
  const vitals = await page.evaluate(() => window.__vitals);
  await cdp.detach();
  return vitals;
}

let profilePath = "";

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  const email = await createVerifiedAccount(page, "desempenho");
  await page.close();
  const handle = `desemp${Date.now().toString(36)}`;
  await makeCreator(email, handle);
  await approveKyc(handle);
  await createPublicPost(handle, "Post para medir o desempenho");
  profilePath = `/@${handle}`;
});

const PAGES = ["/", "/explorar", "/entrar", "/criar-conta", "/termos"];

for (const path of [...PAGES, "perfil"]) {
  test(`${path} dentro do orçamento de desempenho @mobile`, async ({ page }) => {
    const target = path === "perfil" ? profilePath : path;
    const vitals = await measure(page, target);
    test.info().annotations.push({
      type: "vitals",
      description: `${target}: LCP ${Math.round(vitals.lcp)} ms, CLS ${vitals.cls.toFixed(3)}, INP ${Math.round(vitals.inp)} ms`,
    });
    process.stdout.write(
      `[vitals] ${test.info().project.name} ${target}: LCP ${Math.round(vitals.lcp)} ms, CLS ${vitals.cls.toFixed(3)}, INP ${Math.round(vitals.inp)} ms\n`,
    );
    expect(vitals.lcp, "LCP").toBeGreaterThan(0);
    expect(vitals.lcp, "LCP").toBeLessThan(BUDGET.lcp);
    expect(vitals.cls, "CLS").toBeLessThan(BUDGET.cls);
    expect(vitals.inp, "INP").toBeLessThan(BUDGET.inp);
  });
}
