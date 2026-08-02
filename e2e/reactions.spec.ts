import type { Browser, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

const RELAY = "ws://localhost:5200";

/** Each participant gets its own browser context — separate tabs cannot share state through storage */
async function participant(
  browser: Browser,
  id: string,
  options: { room: string; burst?: number; perSecond?: number },
): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 800, height: 600 } });
  const page = await context.newPage();
  const query = new URLSearchParams({ id, url: RELAY, room: options.room });
  if (options.burst !== undefined)
    query.set("burst", String(options.burst));
  if (options.perSecond !== undefined)
    query.set("per-second", String(options.perSecond));

  await page.goto(`/ws.html?${query.toString()}`);
  await page.waitForFunction(() => Boolean(document.getElementById("live-reactions-style")));

  return page;
}

function press(page: Page, emoji: string): Promise<void> {
  return page.locator("#bar button", { hasText: emoji }).click();
}

function particles(page: Page, emoji: string) {
  return page.locator(".lr-reaction", { hasText: emoji });
}

test.describe("two participants over a websocket relay", () => {
  test("a reaction sent by one shows up for the other", async ({ browser }) => {
    const room = "e2e-basic";
    const ann = await participant(browser, "ann", { room });
    const bob = await participant(browser, "bob", { room });

    await press(ann, "🎉");

    await expect(particles(bob, "🎉")).toHaveCount(1);
    await expect(particles(ann, "🎉")).toHaveCount(1);

    await ann.context().close();
    await bob.context().close();
  });

  test("the sender shows its own reaction once, not twice", async ({ browser }) => {
    const room = "e2e-no-echo";
    const ann = await participant(browser, "ann", { room });
    const bob = await participant(browser, "bob", { room });

    await press(ann, "👍");
    await expect(particles(bob, "👍")).toHaveCount(1);

    // enough time for a bounced-back message to have arrived and painted a second particle
    await ann.waitForTimeout(300);
    await expect(particles(ann, "👍")).toHaveCount(1);

    await ann.context().close();
    await bob.context().close();
  });

  test("the rate limit cuts a flood short", async ({ browser }) => {
    const room = "e2e-rate";
    const ann = await participant(browser, "ann", { room, burst: 3, perSecond: 0 });
    const bob = await participant(browser, "bob", { room });

    for (let i = 0; i < 10; i++)
      await press(ann, "👏");

    await expect
      .poll(() => bob.locator(".lr-reaction").count(), { timeout: 5000 })
      .toBeLessThanOrEqual(3);

    await expect(ann.locator("#status")).toContainText("rate limited: 7");

    await ann.context().close();
    await bob.context().close();
  });

  test("one person tapping repeatedly never builds a balloon", async ({ browser }) => {
    const room = "e2e-solo";
    const ann = await participant(browser, "ann", { room, burst: 10, perSecond: 10 });
    const bob = await participant(browser, "bob", { room });

    for (let i = 0; i < 4; i++)
      await press(ann, "👍");

    await expect(bob.locator(".lr-reaction[data-state=flying]")).toHaveCount(4);
    await expect(bob.locator(".lr-reaction[data-state=gathering]")).toHaveCount(0);

    await ann.context().close();
    await bob.context().close();
  });

  test("a second participant turns the same emoji into a growing balloon", async ({ browser }) => {
    const room = "e2e-cluster";
    const ann = await participant(browser, "ann", { room, burst: 10, perSecond: 10 });
    const bob = await participant(browser, "bob", { room, burst: 10, perSecond: 10 });

    await press(ann, "👍");
    await press(bob, "👍");

    // ann sees bob join in: one growing node instead of a second particle
    const cluster = ann.locator(".lr-reaction[data-state=gathering]");
    await expect(cluster).toHaveCount(1);
    await expect(cluster).toHaveAttribute("data-count", "2");

    await press(bob, "👍");
    await expect(cluster).toHaveAttribute("data-count", "3");

    await ann.context().close();
    await bob.context().close();
  });

  test("rooms are isolated", async ({ browser }) => {
    const ann = await participant(browser, "ann", { room: "e2e-room-a" });
    const bob = await participant(browser, "bob", { room: "e2e-room-b" });

    await press(ann, "❤️");

    await bob.waitForTimeout(500);
    await expect(bob.locator(".lr-reaction")).toHaveCount(0);

    await ann.context().close();
    await bob.context().close();
  });
});
