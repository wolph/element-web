/*
 * Copyright 2025 New Vector Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import { type Locator } from "@playwright/test";
import { rejectToast } from "@element-hq/element-web-playwright-common";

import { test, expect } from "../../../element-web-test";
import { getHeaderSection, getRoomList } from "./utils";

test.describe("Header section of the room list", () => {
    test.beforeEach(async ({ page, app, user }) => {
        // The toasts are displayed above the search section
        await rejectToast(page, "Verify this device");
        await rejectToast(page, "Notifications");
    });

    test("should render the header section", { tag: "@screenshot" }, async ({ page, app, user }) => {
        const roomListHeader = getHeaderSection(page);
        await expect(roomListHeader).toMatchScreenshot("room-list-header.png");

        const composeMenu = roomListHeader.getByRole("button", { name: "New" });
        await composeMenu.click();

        await expect(page.getByRole("menu")).toMatchScreenshot("room-list-header-compose-menu.png");

        // Start chat should open the direct messages dialog
        await page.getByRole("menuitem", { name: "Start chat" }).click();
        await expect(page.getByRole("heading", { name: "Direct Messages" })).toBeVisible();
        await app.closeDialog();

        // New room should open the room creation dialog
        await composeMenu.click();
        await page.getByRole("menuitem", { name: "New room" }).click();
        await expect(page.getByRole("heading", { name: "Create a private room" })).toBeVisible();
        await app.closeDialog();
    });

    test("should render the header section for a space", { tag: "@screenshot" }, async ({ page, app, user }) => {
        await app.client.createSpace({ name: "MySpace" });
        await page.getByRole("button", { name: "MySpace" }).click();

        const roomListHeader = getHeaderSection(page);
        await expect(roomListHeader).toMatchScreenshot("room-list-space-header.png");

        await expect(roomListHeader.getByRole("heading", { name: "MySpace" })).toBeVisible();
        await expect(roomListHeader.getByRole("button", { name: "New" })).toBeVisible();

        const spaceMenu = roomListHeader.getByRole("button", { name: "Open space menu" });
        await spaceMenu.click();

        await expect(page.getByRole("menu")).toMatchScreenshot("room-list-header-space-menu.png");

        // It should open the space home
        await page.getByRole("menuitem", { name: "Space home" }).click();
        await expect(page.getByRole("main").getByRole("heading", { name: "MySpace" })).toBeVisible();

        // It should open the invite dialog
        await spaceMenu.click();
        await page.getByRole("menuitem", { name: "Invite" }).click();
        await expect(page.getByRole("heading", { name: "Invite to MySpace" })).toBeVisible();
        await app.closeDialog();

        // It should open the space preferences
        await spaceMenu.click();
        await page.getByRole("menuitem", { name: "Preferences" }).click();
        await expect(page.getByRole("heading", { name: "Preferences" })).toBeVisible();
        await app.closeDialog();

        // It should open the space settings
        await spaceMenu.click();
        await page.getByRole("menuitem", { name: "Space Settings" }).click();
        await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
        await app.closeDialog();
    });

    test("marks only rooms in the active space as read", async ({ page, app, user, bot }) => {
        const spaceName: string = "Project Space";
        const firstRoom: string = "Project discussion";
        const secondRoom: string = "Project planning";
        const outsideRoom: string = "Separate discussion";
        const botUserId: string = bot.credentials!.userId;
        const firstRoomId: string = await app.client.createRoom({ name: firstRoom, invite: [botUserId] });
        const secondRoomId: string = await app.client.createRoom({ name: secondRoom, invite: [botUserId] });
        const outsideRoomId: string = await app.client.createRoom({ name: outsideRoom, invite: [botUserId] });

        await app.client.createSpace({
            name: spaceName,
            initial_state: [firstRoomId, secondRoomId].map((roomId) => ({
                type: "m.space.child",
                state_key: roomId,
                content: { via: [user.homeServer] },
            })),
        });
        await app.viewSpaceHomeByName(spaceName);

        for (const roomId of [firstRoomId, secondRoomId, outsideRoomId]) {
            await bot.joinRoom(roomId);
            await bot.sendMessage(roomId, "A new message");
        }

        const roomList: Locator = getRoomList(page);
        const firstRoomTile: Locator = roomList.getByLabel(new RegExp(`^Open room ${firstRoom}`));
        const secondRoomTile: Locator = roomList.getByLabel(new RegExp(`^Open room ${secondRoom}`));
        const firstBadge: Locator = firstRoomTile.getByTestId("notification-decoration");
        const secondBadge: Locator = secondRoomTile.getByTestId("notification-decoration");
        await expect(firstBadge).toHaveText("1");
        await expect(secondBadge).toHaveText("1");

        const spaceMenu: Locator = getHeaderSection(page).getByRole("button", { name: "Open space menu" });
        const markAsRead: Locator = page.getByRole("menuitem", { name: "Mark space as read" });
        await spaceMenu.click();
        await markAsRead.click();

        await expect(firstBadge).not.toBeVisible();
        await expect(secondBadge).not.toBeVisible();
        await expect(firstRoomTile).toBeVisible();
        await expect(secondRoomTile).toBeVisible();

        await spaceMenu.click();
        await expect(page.getByRole("menuitem", { name: "Space home" })).toBeVisible();
        await expect(markAsRead).not.toBeVisible();
        await page.keyboard.press("Escape");

        await page.getByRole("tree", { name: "Spaces" }).getByRole("button", { name: "Home", exact: true }).click();
        const outsideRoomTile: Locator = roomList.getByLabel(new RegExp(`^Open room ${outsideRoom}`));
        await expect(outsideRoomTile.getByTestId("notification-decoration")).toHaveText("1");

        await bot.sendMessage(firstRoomId, "Another new message");
        await bot.sendMessage(secondRoomId, "Another new message");
        const spaceButton: Locator = await app.getSpacePanelButton(spaceName);
        await expect(spaceButton.getByRole("button", { name: "Jump to first unread room." })).toBeVisible();
        await spaceButton.click({ button: "right" });
        await markAsRead.click();

        await expect(outsideRoomTile.getByTestId("notification-decoration")).toHaveText("1");
        await expect(spaceButton.getByRole("button", { name: "Jump to first unread room." })).not.toBeVisible();
        await app.viewSpaceHomeByName(spaceName);
        await expect(firstBadge).not.toBeVisible();
        await expect(secondBadge).not.toBeVisible();
    });
});
