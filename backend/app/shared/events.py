from collections import defaultdict
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any

EventHandler = Callable[[Any], Awaitable[None]]


@dataclass(frozen=True, slots=True)
class DomainEvent:
    """Marker base class for in-process domain events."""


class InProcessEventBus:
    """Lightweight async pub/sub bus to decouple Modular Monolith modules."""

    def __init__(self) -> None:
        self._subscribers: dict[type[DomainEvent], list[EventHandler]] = defaultdict(list)

    def subscribe(self, event_type: type[DomainEvent], handler: EventHandler) -> None:
        self._subscribers[event_type].append(handler)

    async def publish(self, event: DomainEvent) -> None:
        for handler in self._subscribers.get(type(event), []):
            await handler(event)


event_bus = InProcessEventBus()
