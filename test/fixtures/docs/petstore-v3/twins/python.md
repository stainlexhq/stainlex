<!-- /api/python -->
# petstore API reference (Python)

## Installation

```bash
pip install petstore
```

## Resources

- [Pets](/docs/api/python/resources/pets/index.md)
- [Store](/docs/api/python/resources/store/index.md)
- [Users](/docs/api/python/resources/users/index.md)
- [Shared](/docs/api/python/resources/$shared/index.md)

<!-- /api/python/resources/pets -->
# Pets (Python)

## Methods

- [Add a new pet to the store.](/docs/api/python/resources/pets/methods/create/index.md)
- [Update an existing pet.](/docs/api/python/resources/pets/methods/update/index.md)
- [Find pet by ID.](/docs/api/python/resources/pets/methods/retrieve/index.md)
- [Deletes a pet.](/docs/api/python/resources/pets/methods/delete/index.md)
- [Updates a pet in the store with form data.](/docs/api/python/resources/pets/methods/update_with_form/index.md)
- [Finds Pets by status.](/docs/api/python/resources/pets/methods/find_by_status/index.md)
- [Finds Pets by tags.](/docs/api/python/resources/pets/methods/find_by_tags/index.md)
- [Uploads an image.](/docs/api/python/resources/pets/methods/upload_image/index.md)

## Models

### APIResponse

- **`APIResponse`**
  - **`code`** `Optional[int]` (optional): Constraints: `format: int32`
  - **`message`** `Optional[str]` (optional)
  - **`type`** `Optional[str]` (optional)

<!-- /api/python/resources/pets/methods/create -->
# Add a new pet to the store. (Python)

`POST /pet`

Add a new pet to the store.

## Signature

```python
def create(self, *, name: str, photo_urls: SequenceNotStr[str], category: Category | Omit = omit, id: int | Omit = omit, status: Literal["available", "pending", "sold"] | Omit = omit, tags: Iterable[Tag] | Omit = omit, extra_headers: Headers | None = None, extra_query: Query | None = None, extra_body: Body | None = None, timeout: float | httpx.Timeout | None | NotGiven = not_given) -> Pet
```

## Parameters

- **`name`** `str` (required)
- **`photo_urls`** `SequenceNotStr[str]` (required)
- **`category`** [`Category`](/docs/api/python/resources/$shared/index.md#model-category) (optional)
  - **`id`** `Optional[int]` (optional): Constraints: `format: int64`
  - **`name`** `Optional[str]` (optional)
- **`id`** `int` (optional): Constraints: `format: int64`
- **`status`** `Literal["available", "pending", "sold"]` (optional): pet status in the store · Values: `"available"`, `"pending"`, `"sold"`
- **`tags`** [`Iterable[Tag]`](/docs/api/python/resources/$shared/index.md#model-tag) (optional)
  - **`id`** `Optional[int]` (optional): Constraints: `format: int64`
  - **`name`** `Optional[str]` (optional)

## Returns

- [`Pet`](/docs/api/python/resources/$shared/index.md#model-pet)
  - **`name`** `str`
  - **`photo_urls`** `List[str]`
  - **`id`** `Optional[int]` (optional): Constraints: `format: int64`
  - **`category`** [`Optional[Category]`](/docs/api/python/resources/$shared/index.md#model-category) (optional)
  - **`status`** `Optional[Literal["available", "pending", "sold"]]` (optional): pet status in the store · Values: `"available"`, `"pending"`, `"sold"`
  - **`tags`** [`Optional[List[Tag]]`](/docs/api/python/resources/$shared/index.md#model-tag) (optional)

## Errors

### 400 `BadRequestError`

Invalid input

### 422 `UnprocessableEntityError`

Validation exception

### default `APIStatusError`

Unexpected error

## Example

```python
from petstore import Petstore

client = Petstore()

response = client.pets.create(name="doggie", photo_urls=["photoUrls"])
print(response)
```

<!-- /api/python/resources/pets/methods/update -->
# Update an existing pet. (Python)

`PUT /pet`

Update an existing pet by Id.

## Signature

```python
def update(self, *, name: str, photo_urls: SequenceNotStr[str], category: Category | Omit = omit, id: int | Omit = omit, status: Literal["available", "pending", "sold"] | Omit = omit, tags: Iterable[Tag] | Omit = omit, extra_headers: Headers | None = None, extra_query: Query | None = None, extra_body: Body | None = None, timeout: float | httpx.Timeout | None | NotGiven = not_given) -> Pet
```

## Parameters

- **`name`** `str` (required)
- **`photo_urls`** `SequenceNotStr[str]` (required)
- **`category`** [`Category`](/docs/api/python/resources/$shared/index.md#model-category) (optional)
  - **`id`** `Optional[int]` (optional): Constraints: `format: int64`
  - **`name`** `Optional[str]` (optional)
- **`id`** `int` (optional): Constraints: `format: int64`
- **`status`** `Literal["available", "pending", "sold"]` (optional): pet status in the store · Values: `"available"`, `"pending"`, `"sold"`
- **`tags`** [`Iterable[Tag]`](/docs/api/python/resources/$shared/index.md#model-tag) (optional)
  - **`id`** `Optional[int]` (optional): Constraints: `format: int64`
  - **`name`** `Optional[str]` (optional)

## Returns

- [`Pet`](/docs/api/python/resources/$shared/index.md#model-pet)
  - **`name`** `str`
  - **`photo_urls`** `List[str]`
  - **`id`** `Optional[int]` (optional): Constraints: `format: int64`
  - **`category`** [`Optional[Category]`](/docs/api/python/resources/$shared/index.md#model-category) (optional)
  - **`status`** `Optional[Literal["available", "pending", "sold"]]` (optional): pet status in the store · Values: `"available"`, `"pending"`, `"sold"`
  - **`tags`** [`Optional[List[Tag]]`](/docs/api/python/resources/$shared/index.md#model-tag) (optional)

## Errors

### 400 `BadRequestError`

Invalid ID supplied

### 404 `NotFoundError`

Pet not found

### 422 `UnprocessableEntityError`

Validation exception

### default `APIStatusError`

Unexpected error

## Example

```python
from petstore import Petstore

client = Petstore()

response = client.pets.update(name="doggie", photo_urls=["photoUrls"])
print(response)
```

<!-- /api/python/resources/pets/methods/retrieve -->
# Find pet by ID. (Python)

`GET /pet/{petId}`

Returns a single pet.

## Signature

```python
def retrieve(self, pet_id: int, *, extra_headers: Headers | None = None, extra_query: Query | None = None, extra_body: Body | None = None, timeout: float | httpx.Timeout | None | NotGiven = not_given) -> Pet
```

## Parameters

- **`pet_id`** `int` (required): ID of pet to return · Constraints: `format: int64`

## Returns

- [`Pet`](/docs/api/python/resources/$shared/index.md#model-pet)
  - **`name`** `str`
  - **`photo_urls`** `List[str]`
  - **`id`** `Optional[int]` (optional): Constraints: `format: int64`
  - **`category`** [`Optional[Category]`](/docs/api/python/resources/$shared/index.md#model-category) (optional)
  - **`status`** `Optional[Literal["available", "pending", "sold"]]` (optional): pet status in the store · Values: `"available"`, `"pending"`, `"sold"`
  - **`tags`** [`Optional[List[Tag]]`](/docs/api/python/resources/$shared/index.md#model-tag) (optional)

## Errors

### 400 `BadRequestError`

Invalid ID supplied

### 404 `NotFoundError`

Pet not found

### default `APIStatusError`

Unexpected error

## Example

### Default

```python
from petstore import Petstore

client = Petstore()

response = client.pets.retrieve(0)
print(response)
```

### Fetch the pet named doggie

```python
doggie = client.pets.retrieve(10)
```

## Example response

### Fetch the pet named doggie

Status `200`, `application/json`

```json
{
  "id": 10,
  "name": "doggie",
  "photoUrls": [],
  "status": "available"
}
```

<!-- /api/python/resources/pets/methods/delete -->
# Deletes a pet. (Python)

`DELETE /pet/{petId}`

Delete a pet.

## Signature

```python
def delete(self, pet_id: int, *, api_key: str | Omit = omit, extra_headers: Headers | None = None, extra_query: Query | None = None, extra_body: Body | None = None, timeout: float | httpx.Timeout | None | NotGiven = not_given) -> None
```

## Parameters

- **`pet_id`** `int` (required): Pet id to delete · Constraints: `format: int64`
- **`api_key`** `str` (optional): 

## Errors

### 400 `BadRequestError`

Invalid pet value

### default `APIStatusError`

Unexpected error

## Example

```python
from petstore import Petstore

client = Petstore()

response = client.pets.delete(0)
print(response)
```

<!-- /api/python/resources/pets/methods/update_with_form -->
# Updates a pet in the store with form data. (Python)

`POST /pet/{petId}`

Updates a pet resource based on the form data.

## Signature

```python
def update_with_form(self, pet_id: int, *, name: str | Omit = omit, status: str | Omit = omit, extra_headers: Headers | None = None, extra_query: Query | None = None, extra_body: Body | None = None, timeout: float | httpx.Timeout | None | NotGiven = not_given) -> Pet
```

## Parameters

- **`pet_id`** `int` (required): ID of pet that needs to be updated · Constraints: `format: int64`
- **`name`** `str` (optional): Name of pet that needs to be updated
- **`status`** `str` (optional): Status of pet that needs to be updated

## Returns

- [`Pet`](/docs/api/python/resources/$shared/index.md#model-pet)
  - **`name`** `str`
  - **`photo_urls`** `List[str]`
  - **`id`** `Optional[int]` (optional): Constraints: `format: int64`
  - **`category`** [`Optional[Category]`](/docs/api/python/resources/$shared/index.md#model-category) (optional)
  - **`status`** `Optional[Literal["available", "pending", "sold"]]` (optional): pet status in the store · Values: `"available"`, `"pending"`, `"sold"`
  - **`tags`** [`Optional[List[Tag]]`](/docs/api/python/resources/$shared/index.md#model-tag) (optional)

## Errors

### 400 `BadRequestError`

Invalid input

### default `APIStatusError`

Unexpected error

## Example

```python
from petstore import Petstore

client = Petstore()

response = client.pets.update_with_form(0)
print(response)
```

<!-- /api/python/resources/pets/methods/find_by_status -->
# Finds Pets by status. (Python)

`GET /pet/findByStatus`

Multiple status values can be provided with comma separated strings.

## Signature

```python
def find_by_status(self, *, status: Literal["available", "pending", "sold"], extra_headers: Headers | None = None, extra_query: Query | None = None, extra_body: Body | None = None, timeout: float | httpx.Timeout | None | NotGiven = not_given) -> PetFindByStatusResponse
```

## Parameters

- **`status`** `Literal["available", "pending", "sold"]` (required): Status values that need to be considered for filter · Constraints: `default: "available"` · Values: `"available"`, `"pending"`, `"sold"`

## Returns

- **`PetFindByStatusResponse`** [`List[Pet]`](/docs/api/python/resources/$shared/index.md#model-pet)
  - **`name`** `str`
  - **`photo_urls`** `List[str]`
  - **`id`** `Optional[int]` (optional): Constraints: `format: int64`
  - **`category`** [`Optional[Category]`](/docs/api/python/resources/$shared/index.md#model-category) (optional)
  - **`status`** `Optional[Literal["available", "pending", "sold"]]` (optional): pet status in the store · Values: `"available"`, `"pending"`, `"sold"`
  - **`tags`** [`Optional[List[Tag]]`](/docs/api/python/resources/$shared/index.md#model-tag) (optional)

## Errors

### 400 `BadRequestError`

Invalid status value

### default `APIStatusError`

Unexpected error

## Example

```python
from petstore import Petstore

client = Petstore()

response = client.pets.find_by_status(status="available")
print(response)
```

<!-- /api/python/resources/pets/methods/find_by_tags -->
# Finds Pets by tags. (Python)

`GET /pet/findByTags`

Multiple tags can be provided with comma separated strings. Use tag1, tag2, tag3 for testing.

## Signature

```python
def find_by_tags(self, *, tags: SequenceNotStr[str], extra_headers: Headers | None = None, extra_query: Query | None = None, extra_body: Body | None = None, timeout: float | httpx.Timeout | None | NotGiven = not_given) -> PetFindByTagsResponse
```

## Parameters

- **`tags`** `SequenceNotStr[str]` (required): Tags to filter by

## Returns

- **`PetFindByTagsResponse`** [`List[Pet]`](/docs/api/python/resources/$shared/index.md#model-pet)
  - **`name`** `str`
  - **`photo_urls`** `List[str]`
  - **`id`** `Optional[int]` (optional): Constraints: `format: int64`
  - **`category`** [`Optional[Category]`](/docs/api/python/resources/$shared/index.md#model-category) (optional)
  - **`status`** `Optional[Literal["available", "pending", "sold"]]` (optional): pet status in the store · Values: `"available"`, `"pending"`, `"sold"`
  - **`tags`** [`Optional[List[Tag]]`](/docs/api/python/resources/$shared/index.md#model-tag) (optional)

## Errors

### 400 `BadRequestError`

Invalid tag value

### default `APIStatusError`

Unexpected error

## Example

```python
from petstore import Petstore

client = Petstore()

response = client.pets.find_by_tags(tags=["tags"])
print(response)
```

<!-- /api/python/resources/pets/methods/upload_image -->
# Uploads an image. (Python)

`POST /pet/{petId}/uploadImage`

Upload image of the pet.

## Signature

```python
def upload_image(self, pet_id: int, image: FileContent, *, additional_metadata: str | Omit = omit, extra_headers: Headers | None = None, extra_query: Query | None = None, extra_body: Body | None = None, timeout: float | httpx.Timeout | None | NotGiven = not_given) -> APIResponse
```

## Parameters

- **`pet_id`** `int` (required): ID of pet to update · Constraints: `format: int64`
- **`image`** `FileContent` (required)
- **`additional_metadata`** `str` (optional): Additional Metadata

## Returns

- [`APIResponse`](/docs/api/python/resources/pets/index.md#model-api_response)
  - **`code`** `Optional[int]` (optional): Constraints: `format: int32`
  - **`message`** `Optional[str]` (optional)
  - **`type`** `Optional[str]` (optional)

## Errors

### 400 `BadRequestError`

No file uploaded

### 404 `NotFoundError`

Pet not found

### default `APIStatusError`

Unexpected error

<!-- /api/python/resources/store -->
# Store (Python)

## Methods

- [Returns pet inventories by status.](/docs/api/python/resources/store/methods/inventory/index.md)

## Sub-resources

- [Orders](/docs/api/python/resources/store/subresources/orders/index.md)

<!-- /api/python/resources/store/methods/inventory -->
# Returns pet inventories by status. (Python)

`GET /store/inventory`

Returns a map of status codes to quantities.

## Signature

```python
def inventory(self, *, extra_headers: Headers | None = None, extra_query: Query | None = None, extra_body: Body | None = None, timeout: float | httpx.Timeout | None | NotGiven = not_given) -> StoreInventoryResponse
```

## Returns

- **`StoreInventoryResponse`** `Dict[str, int]`

## Errors

### default `APIStatusError`

Unexpected error

## Example

```python
from petstore import Petstore

client = Petstore()

response = client.store.inventory()
print(response)
```

<!-- /api/python/resources/store/subresources/orders -->
# Orders (Python)

## Methods

- [Place an order for a pet.](/docs/api/python/resources/store/subresources/orders/methods/create/index.md)
- [Find purchase order by ID.](/docs/api/python/resources/store/subresources/orders/methods/retrieve/index.md)
- [Delete purchase order by identifier.](/docs/api/python/resources/store/subresources/orders/methods/delete/index.md)

## Models

### Order

- **`Order`**
  - **`id`** `Optional[int]` (optional): Constraints: `format: int64`
  - **`complete`** `Optional[bool]` (optional)
  - **`pet_id`** `Optional[int]` (optional): Constraints: `format: int64`
  - **`quantity`** `Optional[int]` (optional): Constraints: `format: int32`
  - **`ship_date`** `Optional[datetime]` (optional): Constraints: `format: date-time`
  - **`status`** `Optional[Literal["placed", "approved", "delivered"]]` (optional): Order Status · Values: `"placed"`, `"approved"`, `"delivered"`

<!-- /api/python/resources/store/subresources/orders/methods/create -->
# Place an order for a pet. (Python)

`POST /store/order`

Place a new order in the store.

## Signature

```python
def create(self, *, complete: bool | Omit = omit, id: int | Omit = omit, pet_id: int | Omit = omit, quantity: int | Omit = omit, ship_date: Union[str, datetime] | Omit = omit, status: Literal["placed", "approved", "delivered"] | Omit = omit, extra_headers: Headers | None = None, extra_query: Query | None = None, extra_body: Body | None = None, timeout: float | httpx.Timeout | None | NotGiven = not_given) -> Order
```

## Parameters

- **`complete`** `bool` (optional)
- **`id`** `int` (optional): Constraints: `format: int64`
- **`pet_id`** `int` (optional): Constraints: `format: int64`
- **`quantity`** `int` (optional): Constraints: `format: int32`
- **`ship_date`** `Union[str, datetime]` (optional): Constraints: `format: date-time`
  - `str`
  - `datetime`
- **`status`** `Literal["placed", "approved", "delivered"]` (optional): Order Status · Values: `"placed"`, `"approved"`, `"delivered"`

## Returns

- [`Order`](/docs/api/python/resources/store/subresources/orders/index.md#model-order)
  - **`id`** `Optional[int]` (optional): Constraints: `format: int64`
  - **`complete`** `Optional[bool]` (optional)
  - **`pet_id`** `Optional[int]` (optional): Constraints: `format: int64`
  - **`quantity`** `Optional[int]` (optional): Constraints: `format: int32`
  - **`ship_date`** `Optional[datetime]` (optional): Constraints: `format: date-time`
  - **`status`** `Optional[Literal["placed", "approved", "delivered"]]` (optional): Order Status · Values: `"placed"`, `"approved"`, `"delivered"`

## Errors

### 400 `BadRequestError`

Invalid input

### 422 `UnprocessableEntityError`

Validation exception

### default `APIStatusError`

Unexpected error

## Example

```python
from petstore import Petstore

client = Petstore()

response = client.store.orders.create()
print(response)
```

<!-- /api/python/resources/store/subresources/orders/methods/retrieve -->
# Find purchase order by ID. (Python)

`GET /store/order/{orderId}`

For valid response try integer IDs with value <= 5 or > 10. Other values will generate exceptions.

## Signature

```python
def retrieve(self, order_id: int, *, extra_headers: Headers | None = None, extra_query: Query | None = None, extra_body: Body | None = None, timeout: float | httpx.Timeout | None | NotGiven = not_given) -> Order
```

## Parameters

- **`order_id`** `int` (required): ID of order that needs to be fetched · Constraints: `format: int64`

## Returns

- [`Order`](/docs/api/python/resources/store/subresources/orders/index.md#model-order)
  - **`id`** `Optional[int]` (optional): Constraints: `format: int64`
  - **`complete`** `Optional[bool]` (optional)
  - **`pet_id`** `Optional[int]` (optional): Constraints: `format: int64`
  - **`quantity`** `Optional[int]` (optional): Constraints: `format: int32`
  - **`ship_date`** `Optional[datetime]` (optional): Constraints: `format: date-time`
  - **`status`** `Optional[Literal["placed", "approved", "delivered"]]` (optional): Order Status · Values: `"placed"`, `"approved"`, `"delivered"`

## Errors

### 400 `BadRequestError`

Invalid ID supplied

### 404 `NotFoundError`

Order not found

### default `APIStatusError`

Unexpected error

## Example

```python
from petstore import Petstore

client = Petstore()

response = client.store.orders.retrieve(0)
print(response)
```

<!-- /api/python/resources/store/subresources/orders/methods/delete -->
# Delete purchase order by identifier. (Python)

`DELETE /store/order/{orderId}`

For valid response try integer IDs with value < 1000. Anything above 1000 or non-integers will generate API errors.

## Signature

```python
def delete(self, order_id: int, *, extra_headers: Headers | None = None, extra_query: Query | None = None, extra_body: Body | None = None, timeout: float | httpx.Timeout | None | NotGiven = not_given) -> None
```

## Parameters

- **`order_id`** `int` (required): ID of the order that needs to be deleted · Constraints: `format: int64`

## Errors

### 400 `BadRequestError`

Invalid ID supplied

### 404 `NotFoundError`

Order not found

### default `APIStatusError`

Unexpected error

## Example

```python
from petstore import Petstore

client = Petstore()

response = client.store.orders.delete(0)
print(response)
```

<!-- /api/python/resources/users -->
# Users (Python)

## Methods

- [Create user.](/docs/api/python/resources/users/methods/create/index.md)
- [Creates list of users with given input array.](/docs/api/python/resources/users/methods/create_with_list/index.md)
- [Get user by user name.](/docs/api/python/resources/users/methods/retrieve/index.md)
- [Update user resource.](/docs/api/python/resources/users/methods/update/index.md)
- [Delete user resource.](/docs/api/python/resources/users/methods/delete/index.md)
- [Logs user into the system.](/docs/api/python/resources/users/methods/login/index.md)
- [Logs out current logged in user session.](/docs/api/python/resources/users/methods/logout/index.md)

## Models

### User

- **`User`**
  - **`id`** `Optional[int]` (optional): Constraints: `format: int64`
  - **`email`** `Optional[str]` (optional)
  - **`first_name`** `Optional[str]` (optional)
  - **`last_name`** `Optional[str]` (optional)
  - **`password`** `Optional[str]` (optional)
  - **`phone`** `Optional[str]` (optional)
  - **`user_status`** `Optional[int]` (optional): User Status · Constraints: `format: int32`
  - **`username`** `Optional[str]` (optional)

<!-- /api/python/resources/users/methods/create -->
# Create user. (Python)

`POST /user`

This can only be done by the logged in user.

## Signature

```python
def create(self, *, email: str | Omit = omit, first_name: str | Omit = omit, id: int | Omit = omit, last_name: str | Omit = omit, password: str | Omit = omit, phone: str | Omit = omit, user_status: int | Omit = omit, username: str | Omit = omit, extra_headers: Headers | None = None, extra_query: Query | None = None, extra_body: Body | None = None, timeout: float | httpx.Timeout | None | NotGiven = not_given) -> User
```

## Parameters

- **`email`** `str` (optional)
- **`first_name`** `str` (optional)
- **`id`** `int` (optional): Constraints: `format: int64`
- **`last_name`** `str` (optional)
- **`password`** `str` (optional)
- **`phone`** `str` (optional)
- **`user_status`** `int` (optional): User Status · Constraints: `format: int32`
- **`username`** `str` (optional)

## Returns

- [`User`](/docs/api/python/resources/users/index.md#model-user)
  - **`id`** `Optional[int]` (optional): Constraints: `format: int64`
  - **`email`** `Optional[str]` (optional)
  - **`first_name`** `Optional[str]` (optional)
  - **`last_name`** `Optional[str]` (optional)
  - **`password`** `Optional[str]` (optional)
  - **`phone`** `Optional[str]` (optional)
  - **`user_status`** `Optional[int]` (optional): User Status · Constraints: `format: int32`
  - **`username`** `Optional[str]` (optional)

## Errors

### default `APIStatusError`

Unexpected error

## Example

```python
from petstore import Petstore

client = Petstore()

response = client.users.create()
print(response)
```

<!-- /api/python/resources/users/methods/create_with_list -->
# Creates list of users with given input array. (Python)

`POST /user/createWithList`

Creates list of users with given input array.

## Signature

```python
def create_with_list(self, *, users: Iterable[UserParam] | Omit = omit, extra_headers: Headers | None = None, extra_query: Query | None = None, extra_body: Body | None = None, timeout: float | httpx.Timeout | None | NotGiven = not_given) -> User
```

## Parameters

- **`users`** [`Iterable[UserParam]`](/docs/api/python/resources/users/index.md#model-user) (optional)
  - **`id`** `int` (optional): Constraints: `format: int64`
  - **`email`** `str` (optional)
  - **`first_name`** `str` (optional)
  - **`last_name`** `str` (optional)
  - **`password`** `str` (optional)
  - **`phone`** `str` (optional)
  - **`user_status`** `int` (optional): User Status · Constraints: `format: int32`
  - **`username`** `str` (optional)

## Returns

- [`User`](/docs/api/python/resources/users/index.md#model-user)
  - **`id`** `Optional[int]` (optional): Constraints: `format: int64`
  - **`email`** `Optional[str]` (optional)
  - **`first_name`** `Optional[str]` (optional)
  - **`last_name`** `Optional[str]` (optional)
  - **`password`** `Optional[str]` (optional)
  - **`phone`** `Optional[str]` (optional)
  - **`user_status`** `Optional[int]` (optional): User Status · Constraints: `format: int32`
  - **`username`** `Optional[str]` (optional)

## Errors

### default `APIStatusError`

Unexpected error

## Example

```python
from petstore import Petstore

client = Petstore()

response = client.users.create_with_list(users=[{}])
print(response)
```

<!-- /api/python/resources/users/methods/retrieve -->
# Get user by user name. (Python)

`GET /user/{username}`

Get user detail based on username.

## Signature

```python
def retrieve(self, username: str, *, extra_headers: Headers | None = None, extra_query: Query | None = None, extra_body: Body | None = None, timeout: float | httpx.Timeout | None | NotGiven = not_given) -> User
```

## Parameters

- **`username`** `str` (required): The name that needs to be fetched. Use user1 for testing

## Returns

- [`User`](/docs/api/python/resources/users/index.md#model-user)
  - **`id`** `Optional[int]` (optional): Constraints: `format: int64`
  - **`email`** `Optional[str]` (optional)
  - **`first_name`** `Optional[str]` (optional)
  - **`last_name`** `Optional[str]` (optional)
  - **`password`** `Optional[str]` (optional)
  - **`phone`** `Optional[str]` (optional)
  - **`user_status`** `Optional[int]` (optional): User Status · Constraints: `format: int32`
  - **`username`** `Optional[str]` (optional)

## Errors

### 400 `BadRequestError`

Invalid username supplied

### 404 `NotFoundError`

User not found

### default `APIStatusError`

Unexpected error

## Example

```python
from petstore import Petstore

client = Petstore()

response = client.users.retrieve("username")
print(response)
```

<!-- /api/python/resources/users/methods/update -->
# Update user resource. (Python)

`PUT /user/{username}`

This can only be done by the logged in user.

## Signature

```python
def update(self, path_username: str, *, body_username: str | Omit = omit, email: str | Omit = omit, first_name: str | Omit = omit, id: int | Omit = omit, last_name: str | Omit = omit, password: str | Omit = omit, phone: str | Omit = omit, user_status: int | Omit = omit, extra_headers: Headers | None = None, extra_query: Query | None = None, extra_body: Body | None = None, timeout: float | httpx.Timeout | None | NotGiven = not_given) -> None
```

## Parameters

- **`path_username`** `str` (required)
- **`body_username`** `str` (optional)
- **`email`** `str` (optional)
- **`first_name`** `str` (optional)
- **`id`** `int` (optional): Constraints: `format: int64`
- **`last_name`** `str` (optional)
- **`password`** `str` (optional)
- **`phone`** `str` (optional)
- **`user_status`** `int` (optional): User Status · Constraints: `format: int32`

## Errors

### 400 `BadRequestError`

bad request

### 404 `NotFoundError`

user not found

### default `APIStatusError`

Unexpected error

## Example

```python
from petstore import Petstore

client = Petstore()

response = client.users.update("username")
print(response)
```

<!-- /api/python/resources/users/methods/delete -->
# Delete user resource. (Python)

`DELETE /user/{username}`

This can only be done by the logged in user.

## Signature

```python
def delete(self, username: str, *, extra_headers: Headers | None = None, extra_query: Query | None = None, extra_body: Body | None = None, timeout: float | httpx.Timeout | None | NotGiven = not_given) -> None
```

## Parameters

- **`username`** `str` (required): The name that needs to be deleted

## Errors

### 400 `BadRequestError`

Invalid username supplied

### 404 `NotFoundError`

User not found

### default `APIStatusError`

Unexpected error

## Example

```python
from petstore import Petstore

client = Petstore()

response = client.users.delete("username")
print(response)
```

<!-- /api/python/resources/users/methods/login -->
# Logs user into the system. (Python)

`GET /user/login`

Log into the system.

## Signature

```python
def login(self, *, password: str | Omit = omit, username: str | Omit = omit, extra_headers: Headers | None = None, extra_query: Query | None = None, extra_body: Body | None = None, timeout: float | httpx.Timeout | None | NotGiven = not_given) -> str
```

## Parameters

- **`password`** `str` (optional): The password for login in clear text
- **`username`** `str` (optional): The user name for login

## Returns

- `str`

## Errors

### 400 `BadRequestError`

Invalid username/password supplied

### default `APIStatusError`

Unexpected error

## Example

```python
from petstore import Petstore

client = Petstore()

response = client.users.login()
print(response)
```

<!-- /api/python/resources/users/methods/logout -->
# Logs out current logged in user session. (Python)

`GET /user/logout`

Log user out of the system.

## Signature

```python
def logout(self, *, extra_headers: Headers | None = None, extra_query: Query | None = None, extra_body: Body | None = None, timeout: float | httpx.Timeout | None | NotGiven = not_given) -> None
```

## Errors

### default `APIStatusError`

Unexpected error

## Example

```python
from petstore import Petstore

client = Petstore()

response = client.users.logout()
print(response)
```

<!-- /api/python/resources/$shared -->
# Shared (Python)

## Models

### Category

### Pet

- **`Pet`**
  - **`name`** `str`
  - **`photo_urls`** `List[str]`
  - **`id`** `Optional[int]` (optional): Constraints: `format: int64`
  - **`category`** [`Optional[Category]`](/docs/api/python/resources/$shared/index.md#model-category) (optional)
  - **`status`** `Optional[Literal["available", "pending", "sold"]]` (optional): pet status in the store · Values: `"available"`, `"pending"`, `"sold"`
  - **`tags`** [`Optional[List[Tag]]`](/docs/api/python/resources/$shared/index.md#model-tag) (optional)

### Tag
