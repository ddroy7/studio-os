"""In-process WebSocket hub. Every delivery re-checks channel membership in the database."""
from __future__ import annotations

import asyncio
import json
import logging
from collections import defaultdict

from fastapi import WebSocket

log = logging.getLogger("studioos.ws")


class Hub:
    def __init__(self) -> None:
        self.loop: asyncio.AbstractEventLoop | None = None
        self.sockets: dict[int, set[WebSocket]] = defaultdict(set)
        self.subscriptions: dict[WebSocket, set[int]] = defaultdict(set)

    def bind_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self.loop = loop

    async def connect(self, user_id: int, ws: WebSocket) -> None:
        self.sockets[user_id].add(ws)

    def disconnect(self, user_id: int, ws: WebSocket) -> None:
        self.sockets[user_id].discard(ws)
        self.subscriptions.pop(ws, None)
        if not self.sockets[user_id]:
            self.sockets.pop(user_id, None)

    def online_user_ids(self) -> list[int]:
        return [u for u, s in self.sockets.items() if s]

    async def send_user(self, user_id: int, payload: dict) -> None:
        data = json.dumps(payload, default=str)
        for ws in list(self.sockets.get(user_id, ())):
            try:
                await ws.send_text(data)
            except Exception:
                self.disconnect(user_id, ws)

    async def send_channel(self, member_ids: list[int], payload: dict) -> None:
        for uid in member_ids:
            await self.send_user(uid, payload)

    # thread-safe helpers for sync code paths --------------------------------
    def _submit(self, coro) -> None:
        if self.loop is None or self.loop.is_closed():
            coro.close()
            return
        try:
            asyncio.run_coroutine_threadsafe(coro, self.loop)
        except RuntimeError:
            coro.close()

    def notify_user_threadsafe(self, user_id: int, payload: dict) -> None:
        if user_id in self.sockets:
            self._submit(self.send_user(user_id, payload))

    def broadcast_channel_threadsafe(self, member_ids: list[int], payload: dict) -> None:
        self._submit(self.send_channel(member_ids, payload))


hub = Hub()
