from .resources import orders


class DemoClient:
    orders: orders.OrdersResource
    region: str

    def __init__(self, *, api_key: str) -> None:
        self.orders = orders.OrdersResource()
        self.region = api_key
