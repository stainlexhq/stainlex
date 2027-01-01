from . import items
from .._resource import SyncAPIResource


class BaseOrdersResource(SyncAPIResource):
    items: items.ItemsResource


class OrdersResource(BaseOrdersResource):
    def retrieve(self, order_id: str) -> None:
        return None
