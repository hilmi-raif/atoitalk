import type { Page } from "@playwright/test";
import { currentUser, expect, test } from "./fixtures";

const chatId = "11111111-1111-4111-8111-111111111111";

async function seedChatApp(page: Page) {
  await page.addInitScript(
    (user) =>
      localStorage.setItem(
        "auth-storage",
        JSON.stringify({ state: { token: "e2e-jwt", user, isAuthenticated: true }, version: 0 })
      ),
    currentUser
  );
  await page.routeWebSocket("**/ws?*", () => {});
  await page.route("**/api/user/current", (route) =>
    route.fulfill({ json: { data: currentUser } })
  );
  await page.route("**/api/users/u2", (route) =>
    route.fulfill({ json: { data: { ...currentUser, id: "u2", full_name: "Chat Partner" } } })
  );
  await page.route("**/api/chats?*", (route) =>
    route.fulfill({ json: { data: [], meta: { has_next: false } } })
  );
  await page.route(`**/api/chats/${chatId}`, (route) =>
    route.fulfill({
      json: {
        data: {
          id: chatId,
          type: "private",
          name: "Chat Partner",
          other_user_id: "u2",
          member_count: 2,
          unread_count: 0,
          last_message: null,
        },
      },
    })
  );
  await page.route(`**/api/chats/${chatId}/messages?*`, (route) =>
    route.fulfill({ json: { data: [], meta: { has_next: false, has_prev: false } } })
  );
  await page.route(`**/api/chats/${chatId}/read`, (route) => route.fulfill({ status: 204 }));
}

test("Back dismisses the top dialog without leaving the chat page", async ({ page }) => {
  await seedChatApp(page);
  await page.goto("/chat");
  await page.locator('[data-tour="new-chat"]').click();
  await expect(page.getByRole("dialog")).toBeVisible();
  const route = page.url();
  await page.goBack();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page).toHaveURL(route);
  await page.locator('[data-tour="new-chat"]').click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.locator('[data-tour="new-chat"]').click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page).toHaveURL(route);
});

test("Back from a directly opened chat room returns to the chat list", async ({ page }) => {
  await seedChatApp(page);
  await page.goto(`/chat/${chatId}`);
  await expect(page.getByPlaceholder("Type a message...")).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/chat$/);
});

test("Back closes a chat-room dialog before returning to the chat list", async ({ page }) => {
  await seedChatApp(page);
  await page.goto(`/chat/${chatId}`);
  await expect(page.getByPlaceholder("Type a message...")).toBeVisible();
  await page.getByText("Chat Partner", { exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();

  await page.goBack();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`/chat/${chatId}$`));

  await page.goBack();
  await expect(page).toHaveURL(/\/chat$/);
});

test("Back on the chat list does not return to a previous browser page", async ({ page }) => {
  await seedChatApp(page);
  await page.goto("/login");
  await page.goto("/chat");
  await page.goBack();
  await expect(page).toHaveURL(/\/chat$/);
});

test("Back does not dismiss an open overlay while global loading is active", async ({ page }) => {
  await seedChatApp(page);
  await page.goto("/chat");
  await page.evaluate(() => {
    const raw = localStorage.getItem("ui-storage");
    if (raw) {
      const storage = JSON.parse(raw);
      storage.state.globalLoading = true;
      localStorage.setItem("ui-storage", JSON.stringify(storage));
    }
    window.dispatchEvent(new StorageEvent("storage", { key: "ui-storage" }));
  });
  await page.reload();
  await page.locator('[data-tour="new-chat"]').click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page).toHaveURL(/\/chat$/);
});
