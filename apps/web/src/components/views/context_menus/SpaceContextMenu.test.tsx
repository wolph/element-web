/*
Copyright 2024 New Vector Ltd.
Copyright 2022 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { type MatrixClient, NotificationCountType, Room } from "matrix-js-sdk/src/matrix";
import { KnownMembership } from "matrix-js-sdk/src/types";
import { describe, it, expect, beforeEach, afterEach, vi, type Mocked } from "vitest";
import { prettyDOM, render, type RenderResult, screen } from "test-utils-rtl";
import userEvent from "@testing-library/user-event";
import { createTestClient, mkSpace, TestSDKContext } from "test-utils";

import SpaceContextMenu from "./SpaceContextMenu";
import MatrixClientContext from "../../../contexts/MatrixClientContext";
import {
    shouldShowSpaceSettings,
    showCreateNewRoom,
    showCreateNewSubspace,
    showSpaceInvite,
    showSpaceSettings,
} from "../../../utils/space";
import { leaveSpace } from "../../../utils/leave-behaviour";
import { shouldShowComponent } from "../../../customisations/helpers/UIComponents";
import { UIComponent } from "../../../settings/UIFeature";
import { SDKContext } from "../../../contexts/SDKContext";

vi.mock("../../../customisations/helpers/UIComponents", () => ({
    shouldShowComponent: vi.fn(),
}));

vi.mock("../../../utils/space", () => ({
    shouldShowSpaceSettings: vi.fn(),
    showCreateNewRoom: vi.fn(),
    showCreateNewSubspace: vi.fn(),
    showSpaceInvite: vi.fn(),
    showSpacePreferences: vi.fn(),
    showSpaceSettings: vi.fn(),
}));

vi.mock("../../../utils/leave-behaviour", () => ({
    leaveSpace: vi.fn(),
}));

describe("<SpaceContextMenu />", () => {
    const userId = "@test:server";

    const mockClient = {
        getUserId: vi.fn().mockReturnValue(userId),
        getSafeUserId: vi.fn().mockReturnValue(userId),
    } as unknown as Mocked<MatrixClient>;

    const makeMockSpace = (props = {}) =>
        ({
            name: "test space",
            getJoinRule: vi.fn(),
            canInvite: vi.fn(),
            currentState: {
                maySendStateEvent: vi.fn(),
            },
            client: mockClient,
            getMyMembership: vi.fn(),
            ...props,
        }) as unknown as Room;

    const defaultProps = {
        space: makeMockSpace(),
        onFinished: vi.fn(),
    };

    const renderComponent = (props = {}): RenderResult =>
        render(
            <MatrixClientContext.Provider value={mockClient}>
                <SpaceContextMenu {...defaultProps} {...props} />
            </MatrixClientContext.Provider>,
        );

    beforeEach(() => {
        mockClient.getUserId.mockReturnValue(userId);
        mockClient.getSafeUserId.mockReturnValue(userId);
    });

    afterEach(() => {
        vi.resetAllMocks();
    });

    it("renders menu correctly", () => {
        const { baseElement } = renderComponent();
        expect(prettyDOM(baseElement)).toMatchSnapshot();
    });

    it("marks the space in the menu as read while leaving the active space alone", async () => {
        const client: MatrixClient = createTestClient();
        const sdkContext: TestSDKContext = new TestSDKContext();
        sdkContext._client = client;
        const target: Room = mkSpace(client, "!target:server");
        vi.mocked(target.getMyMembership).mockReturnValue(KnownMembership.Join);
        const active: Room = mkSpace(client, "!active:server");
        const inside: Room = new Room("!inside:server", client, client.getSafeUserId());
        const outside: Room = new Room("!outside:server", client, client.getSafeUserId());
        for (const room of [inside, outside]) {
            room.updateMyMembership(KnownMembership.Join);
            room.setUnreadNotificationCount(NotificationCountType.Total, 1);
        }
        vi.spyOn(client, "getVisibleRooms").mockReturnValue([inside, outside]);
        vi.spyOn(sdkContext.spaceStore, "activeSpaceRoom", "get").mockReturnValue(active);
        vi.spyOn(sdkContext.spaceStore, "isRoomInSpace").mockImplementation(
            (spaceId, roomId) => spaceId === target.roomId && roomId === inside.roomId,
        );
        const onFinished = vi.fn();
        render(
            <SDKContext.Provider value={sdkContext}>
                <MatrixClientContext.Provider value={client}>
                    <SpaceContextMenu space={target} onFinished={onFinished} />
                </MatrixClientContext.Provider>
            </SDKContext.Provider>,
        );

        await userEvent.click(screen.getByRole("menuitem", { name: "Mark space as read" }));

        await vi.waitFor(() => expect(inside.getUnreadNotificationCount()).toBe(0));
        expect(outside.getUnreadNotificationCount()).toBe(1);
        expect(onFinished).toHaveBeenCalledOnce();
    });

    it("renders invite option when space is public", () => {
        const space = makeMockSpace({
            getJoinRule: vi.fn().mockReturnValue("public"),
        });
        renderComponent({ space });
        expect(screen.getByTestId("invite-option")).toBeInTheDocument();
    });

    it("renders invite option when user is has invite rights for space", () => {
        const space = makeMockSpace({
            canInvite: vi.fn().mockReturnValue(true),
        });
        renderComponent({ space });
        expect(space.canInvite).toHaveBeenCalledWith(userId);
        expect(screen.getByTestId("invite-option")).toBeInTheDocument();
    });

    it("opens invite dialog when invite option is clicked", async () => {
        const space = makeMockSpace({
            getJoinRule: vi.fn().mockReturnValue("public"),
        });
        const onFinished = vi.fn();
        renderComponent({ space, onFinished });

        await userEvent.click(screen.getByTestId("invite-option"));

        expect(showSpaceInvite).toHaveBeenCalledWith(space);
        expect(onFinished).toHaveBeenCalled();
    });

    it("renders space settings option when user has rights", () => {
        vi.mocked(shouldShowSpaceSettings).mockReturnValue(true);
        renderComponent();
        expect(shouldShowSpaceSettings).toHaveBeenCalledWith(defaultProps.space);
        expect(screen.getByTestId("settings-option")).toBeInTheDocument();
    });

    it("opens space settings when space settings option is clicked", async () => {
        vi.mocked(shouldShowSpaceSettings).mockReturnValue(true);
        const onFinished = vi.fn();
        renderComponent({ onFinished });

        await userEvent.click(screen.getByTestId("settings-option"));

        expect(showSpaceSettings).toHaveBeenCalledWith(defaultProps.space);
        expect(onFinished).toHaveBeenCalled();
    });

    it("renders leave option when user does not have rights to see space settings", () => {
        renderComponent();
        expect(screen.getByTestId("leave-option")).toBeInTheDocument();
    });

    it("leaves space when leave option is clicked", async () => {
        const onFinished = vi.fn();
        renderComponent({ onFinished });
        await userEvent.click(screen.getByTestId("leave-option"));
        expect(leaveSpace).toHaveBeenCalledWith(defaultProps.space);
        expect(onFinished).toHaveBeenCalled();
    });

    describe("add children section", () => {
        const space = makeMockSpace();

        beforeEach(() => {
            // set space to allow adding children to space
            vi.mocked(space.currentState.maySendStateEvent).mockReturnValue(true);
            vi.mocked(shouldShowComponent).mockReturnValue(true);
        });

        it("does not render section when user does not have permission to add children", () => {
            vi.mocked(space.currentState.maySendStateEvent).mockReturnValue(false);
            renderComponent({ space });

            expect(screen.queryByTestId("add-to-space-header")).not.toBeInTheDocument();
            expect(screen.queryByTestId("new-room-option")).not.toBeInTheDocument();
            expect(screen.queryByTestId("new-subspace-option")).not.toBeInTheDocument();
        });

        it("does not render section when UIComponent customisations disable room and space creation", () => {
            vi.mocked(shouldShowComponent).mockReturnValue(false);
            renderComponent({ space });

            expect(shouldShowComponent).toHaveBeenCalledWith(UIComponent.CreateRooms);
            expect(shouldShowComponent).toHaveBeenCalledWith(UIComponent.CreateSpaces);

            expect(screen.queryByTestId("add-to-space-header")).not.toBeInTheDocument();
            expect(screen.queryByTestId("new-room-option")).not.toBeInTheDocument();
            expect(screen.queryByTestId("new-subspace-option")).not.toBeInTheDocument();
        });

        it("renders section with add room button when UIComponent customisation allows CreateRoom", () => {
            // only allow CreateRoom
            vi.mocked(shouldShowComponent).mockImplementation((feature) => feature === UIComponent.CreateRooms);
            renderComponent({ space });

            expect(screen.getByTestId("add-to-space-header")).toBeInTheDocument();
            expect(screen.getByTestId("new-room-option")).toBeInTheDocument();
            expect(screen.queryByTestId("new-subspace-option")).not.toBeInTheDocument();
        });

        it("renders section with add space button when UIComponent customisation allows CreateSpace", () => {
            // only allow CreateSpaces
            vi.mocked(shouldShowComponent).mockImplementation((feature) => feature === UIComponent.CreateSpaces);
            renderComponent({ space });

            expect(screen.getByTestId("add-to-space-header")).toBeInTheDocument();
            expect(screen.queryByTestId("new-room-option")).not.toBeInTheDocument();
            expect(screen.getByTestId("new-subspace-option")).toBeInTheDocument();
        });

        it("opens create room dialog on add room button click", async () => {
            const onFinished = vi.fn();
            renderComponent({ space, onFinished });

            await userEvent.click(screen.getByTestId("new-room-option"));
            expect(showCreateNewRoom).toHaveBeenCalledWith(space);
            expect(onFinished).toHaveBeenCalled();
        });

        it("opens create space dialog on add space button click", async () => {
            const onFinished = vi.fn();
            renderComponent({ space, onFinished });

            await userEvent.click(screen.getByTestId("new-subspace-option"));
            expect(showCreateNewSubspace).toHaveBeenCalledWith(space);
            expect(onFinished).toHaveBeenCalled();
        });
    });
});
