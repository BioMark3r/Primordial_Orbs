import { expect, test, type Page } from "@playwright/test";
import { intersects, rectOf } from "./helpers/layout";

const viewports = [
  { name: "desktop", width: 1365, height: 768 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "mobile", width: 390, height: 844 },
  { name: "small-mobile", width: 375, height: 667 },
] as const;

async function gotoFromSplashToGame(page: Page) {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("screen-splash")).toBeVisible();
  await page.getByRole("button", { name: "Continue as Guest" }).click();
  await expect(page.getByTestId("screen-setup")).toBeVisible();
  await page.getByTestId("start-game").click();
  await expect(page.getByTestId("screen-game")).toBeVisible();
}

async function gotoSetup(page: Page) {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("screen-splash")).toBeVisible();
  await page.getByRole("button", { name: "Continue as Guest" }).click();
  await expect(page.getByTestId("screen-setup")).toBeVisible();
}

async function gotoStableDemo(page: Page) {
  await page.addInitScript(() => localStorage.setItem("primordial_orbs_tutorial_seen_v1", "1"));
  await page.goto("/?demo=1&shots=1", { waitUntil: "domcontentloaded" });
  await page.addStyleTag({
    content: "*, *::before, *::after { animation: none !important; transition: none !important; }",
  });
  await expect(page.getByTestId("screen-game")).toBeVisible();
}

for (const viewport of viewports) {
  test.describe(`UI layout guardrails ${viewport.name} ${viewport.width}x${viewport.height}`, () => {
    const isPhone = viewport.name === "mobile" || viewport.name === "small-mobile";
    test.use({ viewport: { width: viewport.width, height: viewport.height }, hasTouch: isPhone });

    test("no horizontal page scroll", async ({ page }) => {
      await gotoStableDemo(page);

      const overflow = await page.evaluate(() => ({
        documentScrollWidth: document.documentElement.scrollWidth,
        documentClientWidth: document.documentElement.clientWidth,
        bodyScrollWidth: document.body.scrollWidth,
        bodyClientWidth: document.body.clientWidth,
        noOverflow:
          document.documentElement.scrollWidth <= document.documentElement.clientWidth &&
          document.body.scrollWidth <= document.body.clientWidth,
      }));

      expect(
        overflow.noOverflow,
        `Horizontal overflow detected: document ${overflow.documentScrollWidth}/${overflow.documentClientWidth}, body ${overflow.bodyScrollWidth}/${overflow.bodyClientWidth}`,
      ).toBe(true);
    });

    test("undo and stats do not overlap and stats stay in panel", async ({ page }) => {
      await gotoStableDemo(page);

      const panel = page.getByTestId("player-panel-0");
      const undo = page.getByTestId("btn-undo");
      const stats = page.getByTestId("panel-stats-right-0");

      await expect(panel).toBeVisible();
      await expect(undo).toBeVisible();
      await expect(stats).toBeVisible();

      const [panelRect, undoRect, statsRect] = await Promise.all([rectOf(panel), rectOf(undo), rectOf(stats)]);

      expect(intersects(statsRect, undoRect), "Stats text overlaps Undo button").toBe(false);
      expect(
        statsRect.x + statsRect.width,
        `Stats container overflows panel bounds: stats right=${statsRect.x + statsRect.width}, panel right=${panelRect.x + panelRect.width}`,
      ).toBeLessThanOrEqual(panelRect.x + panelRect.width + 1);
    });

    test("main regions keep sensible order", async ({ page }) => {
      await gotoStableDemo(page);

      const status = page.getByTestId("core-status");
      const board = page.getByTestId("region-main-board");
      const supporting = page.getByTestId("region-supporting");

      if (isPhone) {
        await expect(status).toBeHidden();
      } else {
        await expect(status).toBeVisible();
        const [statusRect, boardRect] = await Promise.all([rectOf(status), rectOf(board)]);
        expect(boardRect.y).toBeGreaterThanOrEqual(statusRect.y - 1);
      }
      await expect(board).toBeVisible();
      await expect(supporting).toBeVisible();

      const [boardRect, supportingRect] = await Promise.all([rectOf(board), rectOf(supporting)]);
      expect(supportingRect.y).toBeGreaterThanOrEqual(boardRect.y - 1);

      if (viewport.name === "mobile" || viewport.name === "small-mobile") {
        const mobilePanelCount = await page.locator('[data-testid="player-panel-0"], [data-testid="player-panel-1"]').count();
        expect(mobilePanelCount).toBe(1);

        await page.getByTestId("mobile-toolbar").getByRole("button", { name: "History", exact: true }).click();
        const historyPanel = page.getByTestId("turn-history-panel");
        await expect(historyPanel).toBeVisible();
        const historyRect = await rectOf(historyPanel);
        expect(historyRect.y).toBeGreaterThanOrEqual(supportingRect.y - 1);
      }
    });



    test("mobile secondary sections are toggleable", async ({ page }) => {
      await gotoStableDemo(page);

      if (viewport.name !== "mobile" && viewport.name !== "small-mobile") {
        test.skip();
      }

      const secondaryPanel = page.getByTestId("mobile-secondary-panel");
      await expect(secondaryPanel).toBeVisible();

      await page.getByTestId("mobile-toolbar").getByRole("button", { name: "Piles", exact: true }).click();
      await expect(page.getByTestId("mobile-piles-panel")).toBeVisible();

      await page.getByTestId("mobile-toolbar").getByRole("button", { name: "Players", exact: true }).click();
      await expect(page.getByTestId("mobile-players-panel")).toBeVisible();

      await page.getByTestId("mobile-toolbar").getByRole("button", { name: "Inspect", exact: true }).click();
      await expect(page.getByTestId("mobile-inspect-panel")).toBeVisible();
    });

    test("impact inspect works without hover on mobile", async ({ page }) => {
      await gotoStableDemo(page);

      if (viewport.name !== "mobile" && viewport.name !== "small-mobile") {
        test.skip();
      }

      await page.getByTestId("mobile-toolbar").getByRole("button", { name: "Inspect", exact: true }).click();
      const inspectPanel = page.getByTestId("mobile-inspect-panel");
      await expect(inspectPanel).toBeVisible();

      const impactButton = page.getByTestId("hand-panel").locator(".hand-token", { has: page.getByText("Select target", { exact: true }) }).getByRole("button");
      await expect(impactButton).toBeVisible();
      await impactButton.tap();
      await expect(inspectPanel.getByText("Impact Preview")).toBeVisible();
    });

    test("mobile inspect panel reflects tapped impact selection", async ({ page }) => {
      if (viewport.name !== "mobile" && viewport.name !== "small-mobile") {
        test.skip();
      }

      await gotoStableDemo(page);

      await page.getByTestId("mobile-toolbar").getByRole("button", { name: "Inspect", exact: true }).click();
      const inspectPanel = page.getByTestId("mobile-inspect-panel");
      await expect(inspectPanel).toBeVisible();
      await expect(page.getByTestId("mobile-inspect-status")).toContainText("Tap an impact orb");

      const impactToken = page.getByTestId("hand-panel").locator(".hand-token", { has: page.getByText("Select target", { exact: true }) }).getByRole("button");
      await expect(impactToken).toBeVisible();
      await impactToken.click();

      await expect(page.getByTestId("mobile-inspect-status")).toContainText("Selected:");
      await expect(inspectPanel.getByText("Impact Preview")).toBeVisible();
    });

    test("desktop still renders dual player panels", async ({ page }) => {
      if (viewport.name !== "desktop") {
        test.skip();
      }

      await gotoStableDemo(page);
      await expect(page.getByTestId("player-panel-0")).toBeVisible();
      await expect(page.getByTestId("player-panel-1")).toBeVisible();
      await expect(page.getByTestId("mobile-toolbar")).toHaveCount(0);
    });

    test("phone splash flow reaches playable mobile controls", async ({ page }) => {
      if (viewport.name !== "mobile" && viewport.name !== "small-mobile") {
        test.skip();
      }

      await gotoFromSplashToGame(page);
      await expect(page.getByTestId("mobile-toolbar")).toBeVisible();
      await expect(page.getByTestId("region-main-board")).toBeVisible();
      await expect(page.getByTestId("hand-panel")).toBeVisible();
    });

    test("a new hotseat match exposes all eight default planet slots", async ({ page }) => {
      await gotoFromSplashToGame(page);
      const slots = page.getByTestId("player-panel-0").locator(".player-panel__slot-btn");
      await expect(slots).toHaveCount(8);
      await expect(slots.last()).toBeVisible();
      const rowFits = await slots.last().evaluate((slot) => {
        const bounds = slot.getBoundingClientRect();
        return bounds.left >= 0 && bounds.right <= document.documentElement.clientWidth;
      });
      expect(rowFits).toBe(true);
    });

    test("setup lobby renders with dark themed background", async ({ page }) => {
      await gotoSetup(page);

      const setupBackground = await page.evaluate(() => {
        const shell = document.querySelector(".setup-shell");
        const cosmic = document.querySelector(".setup-cosmic-layer");
        const card = document.querySelector(".setup-card");
        if (!shell || !cosmic || !card) return null;
        const shellBg = window.getComputedStyle(shell).backgroundColor;
        const cardBg = window.getComputedStyle(card).backgroundColor;
        return { shellBg, cardBg };
      });

      expect(setupBackground).not.toBeNull();
      expect(setupBackground?.shellBg).not.toBe("rgb(255, 255, 255)");
      expect(setupBackground?.cardBg).not.toBe("rgb(255, 255, 255)");
      await expect(page.locator(".setup-cosmic-layer")).toBeAttached();
    });

    test("setup mobile flow scrolls and reaches Start Game CTA", async ({ page }) => {
      if (viewport.name !== "mobile" && viewport.name !== "small-mobile") {
        test.skip();
      }

      await gotoSetup(page);

      const setup = page.getByTestId("screen-setup");
      await expect(setup).toBeVisible();
      const startGameButton = page.getByTestId("start-game");
      await startGameButton.scrollIntoViewIfNeeded();
      await expect(startGameButton).toBeVisible();

      const hasHorizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
      expect(hasHorizontalOverflow).toBe(false);
    });

    test("setup advanced options are collapsed by default and can expand", async ({ page }) => {
      await gotoSetup(page);
      const advanced = page.getByTestId("setup-advanced");
      await expect(advanced).toBeVisible();
      await expect(advanced).not.toHaveAttribute("open", "");
      await advanced.locator("summary").click();
      await expect(advanced).toHaveAttribute("open", "");
    });

    test("setup advanced options are scrollable on desktop", async ({ page }) => {
      if (viewport.name !== "desktop") {
        test.skip();
      }

      await gotoSetup(page);
      const advanced = page.getByTestId("setup-advanced");
      await advanced.locator("summary").click();
      await expect(advanced).toHaveAttribute("open", "");

      const shell = page.locator(".setup-shell");
      await expect(shell).toBeVisible();

      const shellMetrics = await page.evaluate(() => {
        const container = document.querySelector<HTMLElement>(".setup-shell");
        if (!container) return null;
        return {
          overflowY: window.getComputedStyle(container).overflowY,
          scrollHeight: container.scrollHeight,
          clientHeight: container.clientHeight,
        };
      });

      expect(shellMetrics).not.toBeNull();
      expect(shellMetrics?.overflowY).toBe("auto");
      expect(shellMetrics?.scrollHeight ?? 0).toBeGreaterThan(shellMetrics?.clientHeight ?? 0);

      await page.evaluate(() => {
        const container = document.querySelector<HTMLElement>(".setup-shell");
        if (!container) return;
        container.scrollTop = container.scrollHeight;
      });

      const scrolledTop = await page.evaluate(() => {
        const container = document.querySelector<HTMLElement>(".setup-shell");
        return container?.scrollTop ?? 0;
      });
      expect(scrolledTop).toBeGreaterThan(0);

      const startGameButton = page.getByTestId("start-game");
      await startGameButton.scrollIntoViewIfNeeded();
      await expect(startGameButton).toBeVisible();
    });


    test("setup supports reduced-motion without breaking rendering", async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await gotoSetup(page);
      await expect(page.locator(".setup-cosmic-layer")).toBeAttached();

      const animationsDisabled = await page.evaluate(() => {
        const star = document.querySelector(".setup-star--one");
        const drift = document.querySelector(".setup-cosmic-layer");
        if (!star || !drift) return false;
        const starAnimation = window.getComputedStyle(star).animationName;
        const driftBefore = window.getComputedStyle(drift, "::before").animationName;
        return starAnimation === "none" && driftBefore === "none";
      });

      expect(animationsDisabled).toBe(true);
    });

    test("layout screenshots", async ({ page }) => {
      await page.clock.install();
      await gotoStableDemo(page);
      await expect(page.getByTestId("arena")).toContainText("Resolving:");
      // The demo briefly renders an impact-result row using JavaScript timers.
      await page.clock.runFor(2_000);
      await page.evaluate(async () => {
        await document.fonts.ready;
        const images = Array.from(document.images);
        for (const image of images) image.loading = "eager";
        await Promise.allSettled(images.map((image) => image.decode()));
      });

      await expect(page.getByTestId("topbar")).toHaveScreenshot(`topbar-${viewport.name}.png`);
      await expect(page.getByTestId("player-panel-0")).toHaveScreenshot(`player-panel-0-${viewport.name}.png`);
      if (isPhone) {
        await expect(page.getByTestId("player-panel-1")).toHaveCount(0);
      } else {
        await expect(page.getByTestId("player-panel-1")).toHaveScreenshot(`player-panel-1-${viewport.name}.png`);
      }
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect(page).toHaveScreenshot(`screen-game-${viewport.name}.png`);
    });

    test("renders element sprite assets (no generic orb sprite)", async ({ page }) => {
      await gotoStableDemo(page);

      const firstOrbSprite = page.getByTestId("player-panel-0").locator(".orb-icon img").first();
      await expect(firstOrbSprite).toBeVisible();
      await expect.poll(() => firstOrbSprite.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
      const src = await firstOrbSprite.getAttribute("src");
      expect(src ?? "", `Unexpected orb sprite src: ${src}`).toMatch(/orb_(lava|ice|nature|void)\.(webp|png)/);
      expect(src ?? "").not.toContain("generic");
    });
  });
}
