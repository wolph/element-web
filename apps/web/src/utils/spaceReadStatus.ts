/*
 * Copyright 2026 Rick van Hattem
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE in the repository root for full details.
 */

import { type MatrixClient, NotificationCountType, type Room } from "matrix-js-sdk/src/matrix";
import { KnownMembership } from "matrix-js-sdk/src/types";
import { chunk } from "lodash";

import { _t } from "../languageHandler";
import { doesRoomHaveUnreadMessages } from "../Unread";
import { logErrorAndShowErrorDialog } from "./ErrorUtils";
import { clearRoomNotification, getMarkedUnreadState } from "./notifications";

const READ_RECEIPT_BATCH_SIZE: number = 4;
const updatesByClient: WeakMap<MatrixClient, Map<string, "pending" | "retry">> = new WeakMap();

/** Find joined rooms with unread activity or a failed read update within the supplied scope. */
export function getUnreadSpaceRooms(client: MatrixClient, rooms: Room[]): Room[] {
    const updates = updatesByClient.get(client);
    return rooms.filter((room) => {
        const status = updates?.get(room.roomId);
        return (
            room.getMyMembership() === KnownMembership.Join &&
            !room.isSpaceRoom() &&
            status !== "pending" &&
            (status === "retry" ||
                getMarkedUnreadState(room) === true ||
                room.getUnreadNotificationCount() > 0 ||
                room.getUnreadNotificationCount(NotificationCountType.Highlight) > 0 ||
                doesRoomHaveUnreadMessages(room, true))
        );
    });
}

/** Mark unread rooms within the supplied space scope, continuing if an individual update fails. */
export async function markSpaceRoomsAsRead(client: MatrixClient, rooms: Room[]): Promise<void> {
    const unreadRooms: Room[] = getUnreadSpaceRooms(client, rooms);
    if (unreadRooms.length === 0) return;

    const updates: Map<string, "pending" | "retry"> = updatesByClient.get(client) ?? new Map();
    updatesByClient.set(client, updates);
    for (const room of unreadRooms) updates.set(room.roomId, "pending");

    let failure: PromiseRejectedResult | undefined;
    // A large space can contain hundreds of rooms. Limit simultaneous requests to the homeserver.
    for (const batch of chunk(unreadRooms, READ_RECEIPT_BATCH_SIZE)) {
        const results = await Promise.allSettled(batch.map((room) => clearRoomNotification(room, client)));
        for (const [index, result] of results.entries()) {
            const roomId: string = batch[index].roomId;
            if (result.status === "rejected") {
                // The SDK updates the local receipt even if the request fails.
                updates.set(roomId, "retry");
                failure ??= result;
            } else {
                updates.delete(roomId);
            }
        }
    }

    if (failure) logErrorAndShowErrorDialog(_t("room_list|mark_space_read_failed"), failure.reason);
}
