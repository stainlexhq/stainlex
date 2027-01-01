<!-- /api/typescript -->
# petstore API reference (TypeScript)

## Installation

```bash
npm install petstore
```

## Resources

- [Pets](/docs/api/typescript/resources/pets/index.md)
- [Store](/docs/api/typescript/resources/store/index.md)
- [Users](/docs/api/typescript/resources/users/index.md)
- [Shared](/docs/api/typescript/resources/$shared/index.md)

<!-- /api/typescript/resources/pets -->
# Pets (TypeScript)

## Methods

- [Add a new pet to the store.](/docs/api/typescript/resources/pets/methods/create/index.md)
- [Update an existing pet.](/docs/api/typescript/resources/pets/methods/update/index.md)
- [Find pet by ID.](/docs/api/typescript/resources/pets/methods/retrieve/index.md)
- [Deletes a pet.](/docs/api/typescript/resources/pets/methods/delete/index.md)
- [Updates a pet in the store with form data.](/docs/api/typescript/resources/pets/methods/update_with_form/index.md)
- [Finds Pets by status.](/docs/api/typescript/resources/pets/methods/find_by_status/index.md)
- [Finds Pets by tags.](/docs/api/typescript/resources/pets/methods/find_by_tags/index.md)
- [Uploads an image.](/docs/api/typescript/resources/pets/methods/upload_image/index.md)

## Models

### APIResponse

- **`APIResponse`**
  - **`code`** `number` (optional): Constraints: `format: int32`
  - **`message`** `string` (optional)
  - **`type`** `string` (optional)

<!-- /api/typescript/resources/pets/methods/create -->
# Add a new pet to the store. (TypeScript)

`POST /pet`

Add a new pet to the store.

## Signature

```typescript
create(body: PetCreateParams, options?: RequestOptions): APIPromise<Pet>
```

## Parameters

- **`body`** `PetCreateParams` (required)
  - **`name`** `string` (required)
  - **`photoUrls`** `Array<string>` (required)
  - **`id`** `number` (optional): Constraints: `format: int64`
  - **`category`** [`CategoryParam`](/docs/api/typescript/resources/$shared/index.md#model-category) (optional)
    - **`id`** `number` (optional): Constraints: `format: int64`
    - **`name`** `string` (optional)
  - **`status`** `'available' | 'pending' | 'sold'` (optional): pet status in the store · Values: `'available'`, `'pending'`, `'sold'`
  - **`tags`** [`Array<TagParam>`](/docs/api/typescript/resources/$shared/index.md#model-tag) (optional)
    - **`id`** `number` (optional): Constraints: `format: int64`
    - **`name`** `string` (optional)

## Returns

- [`Pet`](/docs/api/typescript/resources/$shared/index.md#model-pet)
  - **`name`** `string`
  - **`photoUrls`** `Array<string>`
  - **`id`** `number` (optional): Constraints: `format: int64`
  - **`category`** [`Category`](/docs/api/typescript/resources/$shared/index.md#model-category) (optional)
  - **`status`** `'available' | 'pending' | 'sold'` (optional): pet status in the store · Values: `'available'`, `'pending'`, `'sold'`
  - **`tags`** [`Array<Tag>`](/docs/api/typescript/resources/$shared/index.md#model-tag) (optional)

## Errors

### 400 `BadRequestError`

Invalid input

### 422 `UnprocessableEntityError`

Validation exception

### default `APIError`

Unexpected error

## Example

```typescript
import Petstore from 'petstore';

const client = new Petstore();

const response = await client.pets.create({ name: 'doggie', photoUrls: ['photoUrls'] });

console.log(response);
```

<!-- /api/typescript/resources/pets/methods/update -->
# Update an existing pet. (TypeScript)

`PUT /pet`

Update an existing pet by Id.

## Signature

```typescript
update(body: PetUpdateParams, options?: RequestOptions): APIPromise<Pet>
```

## Parameters

- **`body`** `PetUpdateParams` (required)
  - **`name`** `string` (required)
  - **`photoUrls`** `Array<string>` (required)
  - **`id`** `number` (optional): Constraints: `format: int64`
  - **`category`** [`CategoryParam`](/docs/api/typescript/resources/$shared/index.md#model-category) (optional)
    - **`id`** `number` (optional): Constraints: `format: int64`
    - **`name`** `string` (optional)
  - **`status`** `'available' | 'pending' | 'sold'` (optional): pet status in the store · Values: `'available'`, `'pending'`, `'sold'`
  - **`tags`** [`Array<TagParam>`](/docs/api/typescript/resources/$shared/index.md#model-tag) (optional)
    - **`id`** `number` (optional): Constraints: `format: int64`
    - **`name`** `string` (optional)

## Returns

- [`Pet`](/docs/api/typescript/resources/$shared/index.md#model-pet)
  - **`name`** `string`
  - **`photoUrls`** `Array<string>`
  - **`id`** `number` (optional): Constraints: `format: int64`
  - **`category`** [`Category`](/docs/api/typescript/resources/$shared/index.md#model-category) (optional)
  - **`status`** `'available' | 'pending' | 'sold'` (optional): pet status in the store · Values: `'available'`, `'pending'`, `'sold'`
  - **`tags`** [`Array<Tag>`](/docs/api/typescript/resources/$shared/index.md#model-tag) (optional)

## Errors

### 400 `BadRequestError`

Invalid ID supplied

### 404 `NotFoundError`

Pet not found

### 422 `UnprocessableEntityError`

Validation exception

### default `APIError`

Unexpected error

## Example

```typescript
import Petstore from 'petstore';

const client = new Petstore();

const response = await client.pets.update({ name: 'doggie', photoUrls: ['photoUrls'] });

console.log(response);
```

<!-- /api/typescript/resources/pets/methods/retrieve -->
# Find pet by ID. (TypeScript)

`GET /pet/{petId}`

Returns a single pet.

## Signature

```typescript
retrieve(petID: number, options?: RequestOptions): APIPromise<Pet>
```

## Parameters

- **`petID`** `number` (required): ID of pet to return · Constraints: `format: int64`

## Returns

- [`Pet`](/docs/api/typescript/resources/$shared/index.md#model-pet)
  - **`name`** `string`
  - **`photoUrls`** `Array<string>`
  - **`id`** `number` (optional): Constraints: `format: int64`
  - **`category`** [`Category`](/docs/api/typescript/resources/$shared/index.md#model-category) (optional)
  - **`status`** `'available' | 'pending' | 'sold'` (optional): pet status in the store · Values: `'available'`, `'pending'`, `'sold'`
  - **`tags`** [`Array<Tag>`](/docs/api/typescript/resources/$shared/index.md#model-tag) (optional)

## Errors

### 400 `BadRequestError`

Invalid ID supplied

### 404 `NotFoundError`

Pet not found

### default `APIError`

Unexpected error

## Example

### Default

```typescript
import Petstore from 'petstore';

const client = new Petstore();

const response = await client.pets.retrieve(0);

console.log(response);
```

### Fetch the pet named doggie

```typescript
const doggie = await client.pets.retrieve(10);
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

<!-- /api/typescript/resources/pets/methods/delete -->
# Deletes a pet. (TypeScript)

`DELETE /pet/{petId}`

Delete a pet.

## Signature

```typescript
delete(petID: number, params: PetDeleteParams | null | undefined = {}, options?: RequestOptions): APIPromise<void>
```

## Parameters

- **`petID`** `number` (required): Pet id to delete · Constraints: `format: int64`
- **`params`** `PetDeleteParams | null | undefined` (optional)
  - **`api_key`** `string` (optional): 

## Errors

### 400 `BadRequestError`

Invalid pet value

### default `APIError`

Unexpected error

## Example

```typescript
import Petstore from 'petstore';

const client = new Petstore();

const response = await client.pets.delete(0);

console.log(response);
```

<!-- /api/typescript/resources/pets/methods/update_with_form -->
# Updates a pet in the store with form data. (TypeScript)

`POST /pet/{petId}`

Updates a pet resource based on the form data.

## Signature

```typescript
updateWithForm(petID: number, query: PetUpdateWithFormParams | null | undefined = {}, options?: RequestOptions): APIPromise<Pet>
```

## Parameters

- **`petID`** `number` (required): ID of pet that needs to be updated · Constraints: `format: int64`
- **`query`** `PetUpdateWithFormParams | null | undefined` (optional)
  - **`name`** `string` (optional): Name of pet that needs to be updated
  - **`status`** `string` (optional): Status of pet that needs to be updated

## Returns

- [`Pet`](/docs/api/typescript/resources/$shared/index.md#model-pet)
  - **`name`** `string`
  - **`photoUrls`** `Array<string>`
  - **`id`** `number` (optional): Constraints: `format: int64`
  - **`category`** [`Category`](/docs/api/typescript/resources/$shared/index.md#model-category) (optional)
  - **`status`** `'available' | 'pending' | 'sold'` (optional): pet status in the store · Values: `'available'`, `'pending'`, `'sold'`
  - **`tags`** [`Array<Tag>`](/docs/api/typescript/resources/$shared/index.md#model-tag) (optional)

## Errors

### 400 `BadRequestError`

Invalid input

### default `APIError`

Unexpected error

## Example

```typescript
import Petstore from 'petstore';

const client = new Petstore();

const response = await client.pets.updateWithForm(0);

console.log(response);
```

<!-- /api/typescript/resources/pets/methods/find_by_status -->
# Finds Pets by status. (TypeScript)

`GET /pet/findByStatus`

Multiple status values can be provided with comma separated strings.

## Signature

```typescript
findByStatus(query: PetFindByStatusParams, options?: RequestOptions): APIPromise<PetFindByStatusResponse>
```

## Parameters

- **`query`** `PetFindByStatusParams` (required)
  - **`status`** `'available' | 'pending' | 'sold'` (required): Status values that need to be considered for filter · Constraints: `default: "available"` · Values: `'available'`, `'pending'`, `'sold'`

## Returns

- **`PetFindByStatusResponse`** [`Array<Pet>`](/docs/api/typescript/resources/$shared/index.md#model-pet)
  - **`name`** `string`
  - **`photoUrls`** `Array<string>`
  - **`id`** `number` (optional): Constraints: `format: int64`
  - **`category`** [`Category`](/docs/api/typescript/resources/$shared/index.md#model-category) (optional)
  - **`status`** `'available' | 'pending' | 'sold'` (optional): pet status in the store · Values: `'available'`, `'pending'`, `'sold'`
  - **`tags`** [`Array<Tag>`](/docs/api/typescript/resources/$shared/index.md#model-tag) (optional)

## Errors

### 400 `BadRequestError`

Invalid status value

### default `APIError`

Unexpected error

## Example

```typescript
import Petstore from 'petstore';

const client = new Petstore();

const response = await client.pets.findByStatus({ status: 'available' });

console.log(response);
```

<!-- /api/typescript/resources/pets/methods/find_by_tags -->
# Finds Pets by tags. (TypeScript)

`GET /pet/findByTags`

Multiple tags can be provided with comma separated strings. Use tag1, tag2, tag3 for testing.

## Signature

```typescript
findByTags(query: PetFindByTagsParams, options?: RequestOptions): APIPromise<PetFindByTagsResponse>
```

## Parameters

- **`query`** `PetFindByTagsParams` (required)
  - **`tags`** `Array<string>` (required): Tags to filter by

## Returns

- **`PetFindByTagsResponse`** [`Array<Pet>`](/docs/api/typescript/resources/$shared/index.md#model-pet)
  - **`name`** `string`
  - **`photoUrls`** `Array<string>`
  - **`id`** `number` (optional): Constraints: `format: int64`
  - **`category`** [`Category`](/docs/api/typescript/resources/$shared/index.md#model-category) (optional)
  - **`status`** `'available' | 'pending' | 'sold'` (optional): pet status in the store · Values: `'available'`, `'pending'`, `'sold'`
  - **`tags`** [`Array<Tag>`](/docs/api/typescript/resources/$shared/index.md#model-tag) (optional)

## Errors

### 400 `BadRequestError`

Invalid tag value

### default `APIError`

Unexpected error

## Example

```typescript
import Petstore from 'petstore';

const client = new Petstore();

const response = await client.pets.findByTags({ tags: ['tags'] });

console.log(response);
```

<!-- /api/typescript/resources/pets/methods/upload_image -->
# Uploads an image. (TypeScript)

`POST /pet/{petId}/uploadImage`

Upload image of the pet.

## Signature

```typescript
uploadImage(petID: number, image: string | ArrayBuffer | ArrayBufferView | Blob | DataView | Uploadable, query: PetUploadImageParams | null | undefined = {}, options?: RequestOptions): APIPromise<APIResponse>
```

## Parameters

- **`petID`** `number` (required): ID of pet to update · Constraints: `format: int64`
- **`image`** `string | ArrayBuffer | ArrayBufferView | Blob | DataView | Uploadable` (required)
  - `string`
  - `ArrayBuffer`
  - `ArrayBufferView`
  - `Blob`
  - `DataView`
  - `Uploadable`
- **`query`** `PetUploadImageParams | null | undefined` (optional)
  - **`additionalMetadata`** `string` (optional): Additional Metadata

## Returns

- [`APIResponse`](/docs/api/typescript/resources/pets/index.md#model-api_response)
  - **`code`** `number` (optional): Constraints: `format: int32`
  - **`message`** `string` (optional)
  - **`type`** `string` (optional)

## Errors

### 400 `BadRequestError`

No file uploaded

### 404 `NotFoundError`

Pet not found

### default `APIError`

Unexpected error

<!-- /api/typescript/resources/store -->
# Store (TypeScript)

## Methods

- [Returns pet inventories by status.](/docs/api/typescript/resources/store/methods/inventory/index.md)

## Sub-resources

- [Orders](/docs/api/typescript/resources/store/subresources/orders/index.md)

<!-- /api/typescript/resources/store/methods/inventory -->
# Returns pet inventories by status. (TypeScript)

`GET /store/inventory`

Returns a map of status codes to quantities.

## Signature

```typescript
inventory(options?: RequestOptions): APIPromise<StoreInventoryResponse>
```

## Returns

- **`StoreInventoryResponse`** `Record<string, number>`

## Errors

### default `APIError`

Unexpected error

## Example

```typescript
import Petstore from 'petstore';

const client = new Petstore();

const response = await client.store.inventory();

console.log(response);
```

<!-- /api/typescript/resources/store/subresources/orders -->
# Orders (TypeScript)

## Methods

- [Place an order for a pet.](/docs/api/typescript/resources/store/subresources/orders/methods/create/index.md)
- [Find purchase order by ID.](/docs/api/typescript/resources/store/subresources/orders/methods/retrieve/index.md)
- [Delete purchase order by identifier.](/docs/api/typescript/resources/store/subresources/orders/methods/delete/index.md)

## Models

### Order

- **`Order`**
  - **`id`** `number` (optional): Constraints: `format: int64`
  - **`complete`** `boolean` (optional)
  - **`petId`** `number` (optional): Constraints: `format: int64`
  - **`quantity`** `number` (optional): Constraints: `format: int32`
  - **`shipDate`** `string` (optional): Constraints: `format: date-time`
  - **`status`** `'placed' | 'approved' | 'delivered'` (optional): Order Status · Values: `'placed'`, `'approved'`, `'delivered'`

<!-- /api/typescript/resources/store/subresources/orders/methods/create -->
# Place an order for a pet. (TypeScript)

`POST /store/order`

Place a new order in the store.

## Signature

```typescript
create(body: OrderCreateParams | null | undefined = {}, options?: RequestOptions): APIPromise<Order>
```

## Parameters

- **`body`** `OrderCreateParams | null | undefined` (optional)
  - **`id`** `number` (optional): Constraints: `format: int64`
  - **`complete`** `boolean` (optional)
  - **`petId`** `number` (optional): Constraints: `format: int64`
  - **`quantity`** `number` (optional): Constraints: `format: int32`
  - **`shipDate`** `string` (optional): Constraints: `format: date-time`
  - **`status`** `'placed' | 'approved' | 'delivered'` (optional): Order Status · Values: `'placed'`, `'approved'`, `'delivered'`

## Returns

- [`Order`](/docs/api/typescript/resources/store/subresources/orders/index.md#model-order)
  - **`id`** `number` (optional): Constraints: `format: int64`
  - **`complete`** `boolean` (optional)
  - **`petId`** `number` (optional): Constraints: `format: int64`
  - **`quantity`** `number` (optional): Constraints: `format: int32`
  - **`shipDate`** `string` (optional): Constraints: `format: date-time`
  - **`status`** `'placed' | 'approved' | 'delivered'` (optional): Order Status · Values: `'placed'`, `'approved'`, `'delivered'`

## Errors

### 400 `BadRequestError`

Invalid input

### 422 `UnprocessableEntityError`

Validation exception

### default `APIError`

Unexpected error

## Example

```typescript
import Petstore from 'petstore';

const client = new Petstore();

const response = await client.store.orders.create();

console.log(response);
```

<!-- /api/typescript/resources/store/subresources/orders/methods/retrieve -->
# Find purchase order by ID. (TypeScript)

`GET /store/order/{orderId}`

For valid response try integer IDs with value <= 5 or > 10. Other values will generate exceptions.

## Signature

```typescript
retrieve(orderID: number, options?: RequestOptions): APIPromise<Order>
```

## Parameters

- **`orderID`** `number` (required): ID of order that needs to be fetched · Constraints: `format: int64`

## Returns

- [`Order`](/docs/api/typescript/resources/store/subresources/orders/index.md#model-order)
  - **`id`** `number` (optional): Constraints: `format: int64`
  - **`complete`** `boolean` (optional)
  - **`petId`** `number` (optional): Constraints: `format: int64`
  - **`quantity`** `number` (optional): Constraints: `format: int32`
  - **`shipDate`** `string` (optional): Constraints: `format: date-time`
  - **`status`** `'placed' | 'approved' | 'delivered'` (optional): Order Status · Values: `'placed'`, `'approved'`, `'delivered'`

## Errors

### 400 `BadRequestError`

Invalid ID supplied

### 404 `NotFoundError`

Order not found

### default `APIError`

Unexpected error

## Example

```typescript
import Petstore from 'petstore';

const client = new Petstore();

const response = await client.store.orders.retrieve(0);

console.log(response);
```

<!-- /api/typescript/resources/store/subresources/orders/methods/delete -->
# Delete purchase order by identifier. (TypeScript)

`DELETE /store/order/{orderId}`

For valid response try integer IDs with value < 1000. Anything above 1000 or non-integers will generate API errors.

## Signature

```typescript
delete(orderID: number, options?: RequestOptions): APIPromise<void>
```

## Parameters

- **`orderID`** `number` (required): ID of the order that needs to be deleted · Constraints: `format: int64`

## Errors

### 400 `BadRequestError`

Invalid ID supplied

### 404 `NotFoundError`

Order not found

### default `APIError`

Unexpected error

## Example

```typescript
import Petstore from 'petstore';

const client = new Petstore();

const response = await client.store.orders.delete(0);

console.log(response);
```

<!-- /api/typescript/resources/users -->
# Users (TypeScript)

## Methods

- [Create user.](/docs/api/typescript/resources/users/methods/create/index.md)
- [Creates list of users with given input array.](/docs/api/typescript/resources/users/methods/create_with_list/index.md)
- [Get user by user name.](/docs/api/typescript/resources/users/methods/retrieve/index.md)
- [Update user resource.](/docs/api/typescript/resources/users/methods/update/index.md)
- [Delete user resource.](/docs/api/typescript/resources/users/methods/delete/index.md)
- [Logs user into the system.](/docs/api/typescript/resources/users/methods/login/index.md)
- [Logs out current logged in user session.](/docs/api/typescript/resources/users/methods/logout/index.md)

## Models

### User

- **`User`**
  - **`id`** `number` (optional): Constraints: `format: int64`
  - **`email`** `string` (optional)
  - **`firstName`** `string` (optional)
  - **`lastName`** `string` (optional)
  - **`password`** `string` (optional)
  - **`phone`** `string` (optional)
  - **`userStatus`** `number` (optional): User Status · Constraints: `format: int32`
  - **`username`** `string` (optional)

<!-- /api/typescript/resources/users/methods/create -->
# Create user. (TypeScript)

`POST /user`

This can only be done by the logged in user.

## Signature

```typescript
create(body: UserCreateParams | null | undefined = {}, options?: RequestOptions): APIPromise<User>
```

## Parameters

- **`body`** `UserCreateParams | null | undefined` (optional)
  - **`id`** `number` (optional): Constraints: `format: int64`
  - **`email`** `string` (optional)
  - **`firstName`** `string` (optional)
  - **`lastName`** `string` (optional)
  - **`password`** `string` (optional)
  - **`phone`** `string` (optional)
  - **`userStatus`** `number` (optional): User Status · Constraints: `format: int32`
  - **`username`** `string` (optional)

## Returns

- [`User`](/docs/api/typescript/resources/users/index.md#model-user)
  - **`id`** `number` (optional): Constraints: `format: int64`
  - **`email`** `string` (optional)
  - **`firstName`** `string` (optional)
  - **`lastName`** `string` (optional)
  - **`password`** `string` (optional)
  - **`phone`** `string` (optional)
  - **`userStatus`** `number` (optional): User Status · Constraints: `format: int32`
  - **`username`** `string` (optional)

## Errors

### default `APIError`

Unexpected error

## Example

```typescript
import Petstore from 'petstore';

const client = new Petstore();

const response = await client.users.create();

console.log(response);
```

<!-- /api/typescript/resources/users/methods/create_with_list -->
# Creates list of users with given input array. (TypeScript)

`POST /user/createWithList`

Creates list of users with given input array.

## Signature

```typescript
createWithList(users?: Array<UserParam>, options?: RequestOptions): APIPromise<User>
```

## Parameters

- **`users`** [`Array<UserParam>`](/docs/api/typescript/resources/users/index.md#model-user) (optional)
  - **`id`** `number` (optional): Constraints: `format: int64`
  - **`email`** `string` (optional)
  - **`firstName`** `string` (optional)
  - **`lastName`** `string` (optional)
  - **`password`** `string` (optional)
  - **`phone`** `string` (optional)
  - **`userStatus`** `number` (optional): User Status · Constraints: `format: int32`
  - **`username`** `string` (optional)

## Returns

- [`User`](/docs/api/typescript/resources/users/index.md#model-user)
  - **`id`** `number` (optional): Constraints: `format: int64`
  - **`email`** `string` (optional)
  - **`firstName`** `string` (optional)
  - **`lastName`** `string` (optional)
  - **`password`** `string` (optional)
  - **`phone`** `string` (optional)
  - **`userStatus`** `number` (optional): User Status · Constraints: `format: int32`
  - **`username`** `string` (optional)

## Errors

### default `APIError`

Unexpected error

## Example

```typescript
import Petstore from 'petstore';

const client = new Petstore();

const response = await client.users.createWithList([{}]);

console.log(response);
```

<!-- /api/typescript/resources/users/methods/retrieve -->
# Get user by user name. (TypeScript)

`GET /user/{username}`

Get user detail based on username.

## Signature

```typescript
retrieve(username: string, options?: RequestOptions): APIPromise<User>
```

## Parameters

- **`username`** `string` (required): The name that needs to be fetched. Use user1 for testing

## Returns

- [`User`](/docs/api/typescript/resources/users/index.md#model-user)
  - **`id`** `number` (optional): Constraints: `format: int64`
  - **`email`** `string` (optional)
  - **`firstName`** `string` (optional)
  - **`lastName`** `string` (optional)
  - **`password`** `string` (optional)
  - **`phone`** `string` (optional)
  - **`userStatus`** `number` (optional): User Status · Constraints: `format: int32`
  - **`username`** `string` (optional)

## Errors

### 400 `BadRequestError`

Invalid username supplied

### 404 `NotFoundError`

User not found

### default `APIError`

Unexpected error

## Example

```typescript
import Petstore from 'petstore';

const client = new Petstore();

const response = await client.users.retrieve('username');

console.log(response);
```

<!-- /api/typescript/resources/users/methods/update -->
# Update user resource. (TypeScript)

`PUT /user/{username}`

This can only be done by the logged in user.

## Signature

```typescript
update(username: string, body: UserUpdateParams | null | undefined = {}, options?: RequestOptions): APIPromise<void>
```

## Parameters

- **`username`** `string` (required): name that need to be deleted
- **`body`** `UserUpdateParams | null | undefined` (optional)
  - **`username`** `string` (optional): name that need to be deleted
  - **`id`** `number` (optional): Constraints: `format: int64`
  - **`email`** `string` (optional)
  - **`firstName`** `string` (optional)
  - **`lastName`** `string` (optional)
  - **`password`** `string` (optional)
  - **`phone`** `string` (optional)
  - **`userStatus`** `number` (optional): User Status · Constraints: `format: int32`

## Errors

### 400 `BadRequestError`

bad request

### 404 `NotFoundError`

user not found

### default `APIError`

Unexpected error

## Example

```typescript
import Petstore from 'petstore';

const client = new Petstore();

const response = await client.users.update('username');

console.log(response);
```

<!-- /api/typescript/resources/users/methods/delete -->
# Delete user resource. (TypeScript)

`DELETE /user/{username}`

This can only be done by the logged in user.

## Signature

```typescript
delete(username: string, options?: RequestOptions): APIPromise<void>
```

## Parameters

- **`username`** `string` (required): The name that needs to be deleted

## Errors

### 400 `BadRequestError`

Invalid username supplied

### 404 `NotFoundError`

User not found

### default `APIError`

Unexpected error

## Example

```typescript
import Petstore from 'petstore';

const client = new Petstore();

const response = await client.users.delete('username');

console.log(response);
```

<!-- /api/typescript/resources/users/methods/login -->
# Logs user into the system. (TypeScript)

`GET /user/login`

Log into the system.

## Signature

```typescript
login(query: UserLoginParams | null | undefined = {}, options?: RequestOptions): APIPromise<UserLoginResponse>
```

## Parameters

- **`query`** `UserLoginParams | null | undefined` (optional)
  - **`password`** `string` (optional): The password for login in clear text
  - **`username`** `string` (optional): The user name for login

## Returns

- **`UserLoginResponse`** `string`

## Errors

### 400 `BadRequestError`

Invalid username/password supplied

### default `APIError`

Unexpected error

## Example

```typescript
import Petstore from 'petstore';

const client = new Petstore();

const response = await client.users.login();

console.log(response);
```

<!-- /api/typescript/resources/users/methods/logout -->
# Logs out current logged in user session. (TypeScript)

`GET /user/logout`

Log user out of the system.

## Signature

```typescript
logout(options?: RequestOptions): APIPromise<void>
```

## Errors

### default `APIError`

Unexpected error

## Example

```typescript
import Petstore from 'petstore';

const client = new Petstore();

const response = await client.users.logout();

console.log(response);
```

<!-- /api/typescript/resources/$shared -->
# Shared (TypeScript)

## Models

### Category

- **`Category`**
  - **`id`** `number` (optional): Constraints: `format: int64`
  - **`name`** `string` (optional)

### Pet

- **`Pet`**
  - **`name`** `string`
  - **`photoUrls`** `Array<string>`
  - **`id`** `number` (optional): Constraints: `format: int64`
  - **`category`** [`Category`](/docs/api/typescript/resources/$shared/index.md#model-category) (optional)
  - **`status`** `'available' | 'pending' | 'sold'` (optional): pet status in the store · Values: `'available'`, `'pending'`, `'sold'`
  - **`tags`** [`Array<Tag>`](/docs/api/typescript/resources/$shared/index.md#model-tag) (optional)

### Tag

- **`Tag`**
  - **`id`** `number` (optional): Constraints: `format: int64`
  - **`name`** `string` (optional)
