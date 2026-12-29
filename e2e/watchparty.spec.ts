import { expect, test } from "@playwright/test";

test("two users can create, join via lobby, and chat in a room", async ({ browser }) => {
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  const hostPage = await hostContext.newPage();
  const guestPage = await guestContext.newPage();

  try {
    await hostPage.goto("/");
    await hostPage.getByLabel("Your name").fill("Alice");
    await hostPage.getByRole("button", { name: /create a room/i }).click();
    await hostPage.getByRole("button", { name: /join as alice/i }).click();

    await expect(hostPage.getByText("You are the host")).toBeVisible();
    const roomUrl = hostPage.url();
    expect(roomUrl).toContain("?room=");

    await guestPage.goto(roomUrl);
    await guestPage.getByLabel("Your name").fill("Bob");
    await guestPage.getByRole("button", { name: /join/i }).click();
    await guestPage.getByRole("button", { name: /join as bob/i }).click();

    await expect(guestPage.getByText("2 / 5")).toBeVisible();

    await hostPage.getByTitle("Toggle chat & reactions").click();
    await guestPage.getByTitle("Toggle chat & reactions").click();

    await hostPage.getByPlaceholder("Message the room…").fill("Hey Bob!");
    await hostPage.getByRole("button", { name: "Send message" }).click();

    await expect(guestPage.getByText("Hey Bob!")).toBeVisible();
  } finally {
    await hostContext.close();
    await guestContext.close();
  }
});
