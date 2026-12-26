<!-- /api -->
# petstore API reference (HTTP)

## Resources

- [Pets](/docs/api/resources/pets/index.md)
- [Store](/docs/api/resources/store/index.md)
- [Users](/docs/api/resources/users/index.md)
- [Shared](/docs/api/resources/$shared/index.md)

<!-- /api/resources/pets -->
# Pets (HTTP)

## Methods

- [Add a new pet to the store.](/docs/api/resources/pets/methods/create/index.md)
- [Update an existing pet.](/docs/api/resources/pets/methods/update/index.md)
- [Find pet by ID.](/docs/api/resources/pets/methods/retrieve/index.md)
- [Deletes a pet.](/docs/api/resources/pets/methods/delete/index.md)
- [Updates a pet in the store with form data.](/docs/api/resources/pets/methods/update_with_form/index.md)
- [Finds Pets by status.](/docs/api/resources/pets/methods/find_by_status/index.md)
- [Finds Pets by tags.](/docs/api/resources/pets/methods/find_by_tags/index.md)
- [Uploads an image.](/docs/api/resources/pets/methods/upload_image/index.md)

## Models

### APIResponse

- **`APIResponse`**
  - **`code`** `integer` (optional): Constraints: `format: int32`
  - **`message`** `string` (optional)
  - **`type`** `string` (optional)

<!-- /api/resources/pets/methods/create -->
# Add a new pet to the store. (HTTP)

`POST /pet`

Add a new pet to the store.

## Authentication

- Petstore Auth, with the scopes `write:pets` `read:pets`

## Parameters

- **`body`** `object` (required): Media type `application/json` or `application/xml` or `application/x-www-form-urlencoded`
  - **`name`** `string` (required)
  - **`photoUrls`** `array of string` (required)
  - **`id`** `integer` (optional): Constraints: `format: int64`
  - **`category`** [`Category`](/docs/api/resources/$shared/index.md#model-category) (optional)
    - **`id`** `integer` (optional): Constraints: `format: int64`
    - **`name`** `string` (optional)
  - **`status`** `string` (optional): pet status in the store · Values: `"available"`, `"pending"`, `"sold"`
  - **`tags`** [`array of Tag`](/docs/api/resources/$shared/index.md#model-tag) (optional)
    - **`id`** `integer` (optional): Constraints: `format: int64`
    - **`name`** `string` (optional)

## Returns

- [`Pet`](/docs/api/resources/$shared/index.md#model-pet): Status `200` · Media type `application/json` or `application/xml`
  - **`name`** `string`
  - **`photoUrls`** `array of string`
  - **`id`** `integer` (optional): Constraints: `format: int64`
  - **`category`** [`Category`](/docs/api/resources/$shared/index.md#model-category) (optional)
  - **`status`** `string` (optional): pet status in the store · Values: `"available"`, `"pending"`, `"sold"`
  - **`tags`** [`array of Tag`](/docs/api/resources/$shared/index.md#model-tag) (optional)

## Errors

### 400

Invalid input

### 422

Validation exception

### default

Unexpected error

## Example

### curl

```bash
curl 'https://petstore3.swagger.io/api/v3/pet' \
    -H 'Authorization: Bearer '"$PETSTORE_OAUTH_TOKEN" \
    -H 'Content-Type: application/json' \
    -d '{
          "name": "doggie",
          "photoUrls": [
            "photoUrls"
          ]
        }'
```

### PowerShell

```powershell
$headers = @{
    'Authorization' = 'Bearer ' + $env:PETSTORE_OAUTH_TOKEN
}
$body = ConvertTo-Json -Depth 10 -InputObject ([ordered]@{
    'name' = 'doggie'
    'photoUrls' = @('photoUrls')
})
Invoke-RestMethod -Method Post -Uri 'https://petstore3.swagger.io/api/v3/pet' -Headers $headers -ContentType 'application/json; charset=utf-8' -Body $body
```

<!-- /api/resources/pets/methods/update -->
# Update an existing pet. (HTTP)

`PUT /pet`

Update an existing pet by Id.

## Authentication

- Petstore Auth, with the scopes `write:pets` `read:pets`

## Parameters

- **`body`** `object` (required): Media type `application/json` or `application/xml` or `application/x-www-form-urlencoded`
  - **`name`** `string` (required)
  - **`photoUrls`** `array of string` (required)
  - **`id`** `integer` (optional): Constraints: `format: int64`
  - **`category`** [`Category`](/docs/api/resources/$shared/index.md#model-category) (optional)
    - **`id`** `integer` (optional): Constraints: `format: int64`
    - **`name`** `string` (optional)
  - **`status`** `string` (optional): pet status in the store · Values: `"available"`, `"pending"`, `"sold"`
  - **`tags`** [`array of Tag`](/docs/api/resources/$shared/index.md#model-tag) (optional)
    - **`id`** `integer` (optional): Constraints: `format: int64`
    - **`name`** `string` (optional)

## Returns

- [`Pet`](/docs/api/resources/$shared/index.md#model-pet): Status `200` · Media type `application/json` or `application/xml`
  - **`name`** `string`
  - **`photoUrls`** `array of string`
  - **`id`** `integer` (optional): Constraints: `format: int64`
  - **`category`** [`Category`](/docs/api/resources/$shared/index.md#model-category) (optional)
  - **`status`** `string` (optional): pet status in the store · Values: `"available"`, `"pending"`, `"sold"`
  - **`tags`** [`array of Tag`](/docs/api/resources/$shared/index.md#model-tag) (optional)

## Errors

### 400

Invalid ID supplied

### 404

Pet not found

### 422

Validation exception

### default

Unexpected error

## Example

### curl

```bash
curl 'https://petstore3.swagger.io/api/v3/pet' \
    -X PUT \
    -H 'Authorization: Bearer '"$PETSTORE_OAUTH_TOKEN" \
    -H 'Content-Type: application/json' \
    -d '{
          "name": "doggie",
          "photoUrls": [
            "photoUrls"
          ]
        }'
```

### PowerShell

```powershell
$headers = @{
    'Authorization' = 'Bearer ' + $env:PETSTORE_OAUTH_TOKEN
}
$body = ConvertTo-Json -Depth 10 -InputObject ([ordered]@{
    'name' = 'doggie'
    'photoUrls' = @('photoUrls')
})
Invoke-RestMethod -Method Put -Uri 'https://petstore3.swagger.io/api/v3/pet' -Headers $headers -ContentType 'application/json; charset=utf-8' -Body $body
```

<!-- /api/resources/pets/methods/retrieve -->
# Find pet by ID. (HTTP)

`GET /pet/{petId}`

Returns a single pet.

## Authentication

- Api Key, sent in `api_key`
- Petstore Auth, with the scopes `write:pets` `read:pets`

## Parameters

- **`path`** (required)
  - **`petId`** `integer` (required): ID of pet to return · Constraints: `format: int64`

## Returns

- [`Pet`](/docs/api/resources/$shared/index.md#model-pet): Status `200` · Media type `application/json` or `application/xml`
  - **`name`** `string`
  - **`photoUrls`** `array of string`
  - **`id`** `integer` (optional): Constraints: `format: int64`
  - **`category`** [`Category`](/docs/api/resources/$shared/index.md#model-category) (optional)
  - **`status`** `string` (optional): pet status in the store · Values: `"available"`, `"pending"`, `"sold"`
  - **`tags`** [`array of Tag`](/docs/api/resources/$shared/index.md#model-tag) (optional)

## Errors

### 400

Invalid ID supplied

### 404

Pet not found

### default

Unexpected error

## Example

### curl

```bash
curl 'https://petstore3.swagger.io/api/v3/pet/0' \
    -H 'api_key: '"$PETSTORE_API_KEY"
```

### PowerShell

```powershell
$headers = @{
    'api_key' = $env:PETSTORE_API_KEY
}
Invoke-RestMethod -Method Get -Uri 'https://petstore3.swagger.io/api/v3/pet/0' -Headers $headers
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

<!-- /api/resources/pets/methods/delete -->
# Deletes a pet. (HTTP)

`DELETE /pet/{petId}`

Delete a pet.

## Authentication

- Petstore Auth, with the scopes `write:pets` `read:pets`

## Parameters

- **`path`** (required)
  - **`petId`** `integer` (required): Pet id to delete · Constraints: `format: int64`
- **`header`** (optional)
  - **`api_key`** `string` (optional): 

## Returns

- `no body`: Status `200`

## Errors

### 400

Invalid pet value

### default

Unexpected error

## Example

### curl

```bash
curl 'https://petstore3.swagger.io/api/v3/pet/0' \
    -X DELETE \
    -H 'Authorization: Bearer '"$PETSTORE_OAUTH_TOKEN"
```

### PowerShell

```powershell
$headers = @{
    'Authorization' = 'Bearer ' + $env:PETSTORE_OAUTH_TOKEN
}
Invoke-RestMethod -Method Delete -Uri 'https://petstore3.swagger.io/api/v3/pet/0' -Headers $headers
```

<!-- /api/resources/pets/methods/update_with_form -->
# Updates a pet in the store with form data. (HTTP)

`POST /pet/{petId}`

Updates a pet resource based on the form data.

## Authentication

- Petstore Auth, with the scopes `write:pets` `read:pets`

## Parameters

- **`path`** (required)
  - **`petId`** `integer` (required): ID of pet that needs to be updated · Constraints: `format: int64`
- **`query`** (optional)
  - **`name`** `string` (optional): Name of pet that needs to be updated
  - **`status`** `string` (optional): Status of pet that needs to be updated

## Returns

- [`Pet`](/docs/api/resources/$shared/index.md#model-pet): Status `200` · Media type `application/json` or `application/xml`
  - **`name`** `string`
  - **`photoUrls`** `array of string`
  - **`id`** `integer` (optional): Constraints: `format: int64`
  - **`category`** [`Category`](/docs/api/resources/$shared/index.md#model-category) (optional)
  - **`status`** `string` (optional): pet status in the store · Values: `"available"`, `"pending"`, `"sold"`
  - **`tags`** [`array of Tag`](/docs/api/resources/$shared/index.md#model-tag) (optional)

## Errors

### 400

Invalid input

### default

Unexpected error

## Example

### curl

```bash
curl 'https://petstore3.swagger.io/api/v3/pet/0' \
    -X POST \
    -H 'Authorization: Bearer '"$PETSTORE_OAUTH_TOKEN"
```

### PowerShell

```powershell
$headers = @{
    'Authorization' = 'Bearer ' + $env:PETSTORE_OAUTH_TOKEN
}
Invoke-RestMethod -Method Post -Uri 'https://petstore3.swagger.io/api/v3/pet/0' -Headers $headers
```

<!-- /api/resources/pets/methods/find_by_status -->
# Finds Pets by status. (HTTP)

`GET /pet/findByStatus`

Multiple status values can be provided with comma separated strings.

## Authentication

- Petstore Auth, with the scopes `write:pets` `read:pets`

## Parameters

- **`query`** (required)
  - **`status`** `string` (required): Status values that need to be considered for filter · Constraints: `default: "available"` · Values: `"available"`, `"pending"`, `"sold"`

## Returns

- [`array of Pet`](/docs/api/resources/$shared/index.md#model-pet): Status `200` · Media type `application/json` or `application/xml`
  - **`name`** `string`
  - **`photoUrls`** `array of string`
  - **`id`** `integer` (optional): Constraints: `format: int64`
  - **`category`** [`Category`](/docs/api/resources/$shared/index.md#model-category) (optional)
  - **`status`** `string` (optional): pet status in the store · Values: `"available"`, `"pending"`, `"sold"`
  - **`tags`** [`array of Tag`](/docs/api/resources/$shared/index.md#model-tag) (optional)

## Errors

### 400

Invalid status value

### default

Unexpected error

## Example

### curl

```bash
curl 'https://petstore3.swagger.io/api/v3/pet/findByStatus?status=available' \
    -H 'Authorization: Bearer '"$PETSTORE_OAUTH_TOKEN"
```

### PowerShell

```powershell
$headers = @{
    'Authorization' = 'Bearer ' + $env:PETSTORE_OAUTH_TOKEN
}
Invoke-RestMethod -Method Get -Uri 'https://petstore3.swagger.io/api/v3/pet/findByStatus?status=available' -Headers $headers
```

<!-- /api/resources/pets/methods/find_by_tags -->
# Finds Pets by tags. (HTTP)

`GET /pet/findByTags`

Multiple tags can be provided with comma separated strings. Use tag1, tag2, tag3 for testing.

## Authentication

- Petstore Auth, with the scopes `write:pets` `read:pets`

## Parameters

- **`query`** (required)
  - **`tags`** `array of string` (required): Tags to filter by

## Returns

- [`array of Pet`](/docs/api/resources/$shared/index.md#model-pet): Status `200` · Media type `application/json` or `application/xml`
  - **`name`** `string`
  - **`photoUrls`** `array of string`
  - **`id`** `integer` (optional): Constraints: `format: int64`
  - **`category`** [`Category`](/docs/api/resources/$shared/index.md#model-category) (optional)
  - **`status`** `string` (optional): pet status in the store · Values: `"available"`, `"pending"`, `"sold"`
  - **`tags`** [`array of Tag`](/docs/api/resources/$shared/index.md#model-tag) (optional)

## Errors

### 400

Invalid tag value

### default

Unexpected error

## Example

### curl

```bash
curl 'https://petstore3.swagger.io/api/v3/pet/findByTags?tags=tags' \
    -H 'Authorization: Bearer '"$PETSTORE_OAUTH_TOKEN"
```

### PowerShell

```powershell
$headers = @{
    'Authorization' = 'Bearer ' + $env:PETSTORE_OAUTH_TOKEN
}
Invoke-RestMethod -Method Get -Uri 'https://petstore3.swagger.io/api/v3/pet/findByTags?tags=tags' -Headers $headers
```

<!-- /api/resources/pets/methods/upload_image -->
# Uploads an image. (HTTP)

`POST /pet/{petId}/uploadImage`

Upload image of the pet.

## Authentication

- Petstore Auth, with the scopes `write:pets` `read:pets`

## Parameters

- **`path`** (required)
  - **`petId`** `integer` (required): ID of pet to update · Constraints: `format: int64`
- **`query`** (optional)
  - **`additionalMetadata`** `string` (optional): Additional Metadata
- **`body`** `file` (required): Media type `application/octet-stream`

## Returns

- [`APIResponse`](/docs/api/resources/pets/index.md#model-api_response): Status `200` · Media type `application/json`
  - **`code`** `integer` (optional): Constraints: `format: int32`
  - **`message`** `string` (optional)
  - **`type`** `string` (optional)

## Errors

### 400

No file uploaded

### 404

Pet not found

### default

Unexpected error

## Example

### curl

```bash
curl 'https://petstore3.swagger.io/api/v3/pet/0/uploadImage' \
    -H 'Authorization: Bearer '"$PETSTORE_OAUTH_TOKEN" \
    --data-binary '@/path/to/file'
```

### PowerShell

```powershell
$headers = @{
    'Authorization' = 'Bearer ' + $env:PETSTORE_OAUTH_TOKEN
}
Invoke-RestMethod -Method Post -Uri 'https://petstore3.swagger.io/api/v3/pet/0/uploadImage' -Headers $headers -InFile '/path/to/file' -ContentType 'application/octet-stream'
```

<!-- /api/resources/store -->
# Store (HTTP)

## Methods

- [Returns pet inventories by status.](/docs/api/resources/store/methods/inventory/index.md)

## Sub-resources

- [Orders](/docs/api/resources/store/subresources/orders/index.md)

<!-- /api/resources/store/methods/inventory -->
# Returns pet inventories by status. (HTTP)

`GET /store/inventory`

Returns a map of status codes to quantities.

## Authentication

- Api Key, sent in `api_key`

## Returns

- `map of integer`: Status `200` · Media type `application/json`

## Errors

### default

Unexpected error

## Example

### curl

```bash
curl 'https://petstore3.swagger.io/api/v3/store/inventory' \
    -H 'api_key: '"$PETSTORE_API_KEY"
```

### PowerShell

```powershell
$headers = @{
    'api_key' = $env:PETSTORE_API_KEY
}
Invoke-RestMethod -Method Get -Uri 'https://petstore3.swagger.io/api/v3/store/inventory' -Headers $headers
```

<!-- /api/resources/store/subresources/orders -->
# Orders (HTTP)

## Methods

- [Place an order for a pet.](/docs/api/resources/store/subresources/orders/methods/create/index.md)
- [Find purchase order by ID.](/docs/api/resources/store/subresources/orders/methods/retrieve/index.md)
- [Delete purchase order by identifier.](/docs/api/resources/store/subresources/orders/methods/delete/index.md)

## Models

### Order

- **`Order`**
  - **`id`** `integer` (optional): Constraints: `format: int64`
  - **`complete`** `boolean` (optional)
  - **`petId`** `integer` (optional): Constraints: `format: int64`
  - **`quantity`** `integer` (optional): Constraints: `format: int32`
  - **`shipDate`** `string` (optional): Constraints: `format: date-time`
  - **`status`** `string` (optional): Order Status · Values: `"placed"`, `"approved"`, `"delivered"`

<!-- /api/resources/store/subresources/orders/methods/create -->
# Place an order for a pet. (HTTP)

`POST /store/order`

Place a new order in the store.

## Parameters

- **`body`** `object` (optional): Media type `application/json` or `application/xml` or `application/x-www-form-urlencoded`
  - **`id`** `integer` (optional): Constraints: `format: int64`
  - **`complete`** `boolean` (optional)
  - **`petId`** `integer` (optional): Constraints: `format: int64`
  - **`quantity`** `integer` (optional): Constraints: `format: int32`
  - **`shipDate`** `string` (optional): Constraints: `format: date-time`
  - **`status`** `string` (optional): Order Status · Values: `"placed"`, `"approved"`, `"delivered"`

## Returns

- [`Order`](/docs/api/resources/store/subresources/orders/index.md#model-order): Status `200` · Media type `application/json`
  - **`id`** `integer` (optional): Constraints: `format: int64`
  - **`complete`** `boolean` (optional)
  - **`petId`** `integer` (optional): Constraints: `format: int64`
  - **`quantity`** `integer` (optional): Constraints: `format: int32`
  - **`shipDate`** `string` (optional): Constraints: `format: date-time`
  - **`status`** `string` (optional): Order Status · Values: `"placed"`, `"approved"`, `"delivered"`

## Errors

### 400

Invalid input

### 422

Validation exception

### default

Unexpected error

## Example

### curl

```bash
curl 'https://petstore3.swagger.io/api/v3/store/order' \
    -X POST
```

### PowerShell

```powershell
Invoke-RestMethod -Method Post -Uri 'https://petstore3.swagger.io/api/v3/store/order'
```

<!-- /api/resources/store/subresources/orders/methods/retrieve -->
# Find purchase order by ID. (HTTP)

`GET /store/order/{orderId}`

For valid response try integer IDs with value <= 5 or > 10. Other values will generate exceptions.

## Parameters

- **`path`** (required)
  - **`orderId`** `integer` (required): ID of order that needs to be fetched · Constraints: `format: int64`

## Returns

- [`Order`](/docs/api/resources/store/subresources/orders/index.md#model-order): Status `200` · Media type `application/json` or `application/xml`
  - **`id`** `integer` (optional): Constraints: `format: int64`
  - **`complete`** `boolean` (optional)
  - **`petId`** `integer` (optional): Constraints: `format: int64`
  - **`quantity`** `integer` (optional): Constraints: `format: int32`
  - **`shipDate`** `string` (optional): Constraints: `format: date-time`
  - **`status`** `string` (optional): Order Status · Values: `"placed"`, `"approved"`, `"delivered"`

## Errors

### 400

Invalid ID supplied

### 404

Order not found

### default

Unexpected error

## Example

### curl

```bash
curl 'https://petstore3.swagger.io/api/v3/store/order/0'
```

### PowerShell

```powershell
Invoke-RestMethod -Method Get -Uri 'https://petstore3.swagger.io/api/v3/store/order/0'
```

<!-- /api/resources/store/subresources/orders/methods/delete -->
# Delete purchase order by identifier. (HTTP)

`DELETE /store/order/{orderId}`

For valid response try integer IDs with value < 1000. Anything above 1000 or non-integers will generate API errors.

## Parameters

- **`path`** (required)
  - **`orderId`** `integer` (required): ID of the order that needs to be deleted · Constraints: `format: int64`

## Returns

- `no body`: Status `200`

## Errors

### 400

Invalid ID supplied

### 404

Order not found

### default

Unexpected error

## Example

### curl

```bash
curl 'https://petstore3.swagger.io/api/v3/store/order/0' \
    -X DELETE
```

### PowerShell

```powershell
Invoke-RestMethod -Method Delete -Uri 'https://petstore3.swagger.io/api/v3/store/order/0'
```

<!-- /api/resources/users -->
# Users (HTTP)

## Methods

- [Create user.](/docs/api/resources/users/methods/create/index.md)
- [Creates list of users with given input array.](/docs/api/resources/users/methods/create_with_list/index.md)
- [Get user by user name.](/docs/api/resources/users/methods/retrieve/index.md)
- [Update user resource.](/docs/api/resources/users/methods/update/index.md)
- [Delete user resource.](/docs/api/resources/users/methods/delete/index.md)
- [Logs user into the system.](/docs/api/resources/users/methods/login/index.md)
- [Logs out current logged in user session.](/docs/api/resources/users/methods/logout/index.md)

## Models

### User

- **`User`**
  - **`id`** `integer` (optional): Constraints: `format: int64`
  - **`email`** `string` (optional)
  - **`firstName`** `string` (optional)
  - **`lastName`** `string` (optional)
  - **`password`** `string` (optional)
  - **`phone`** `string` (optional)
  - **`userStatus`** `integer` (optional): User Status · Constraints: `format: int32`
  - **`username`** `string` (optional)

<!-- /api/resources/users/methods/create -->
# Create user. (HTTP)

`POST /user`

This can only be done by the logged in user.

## Parameters

- **`body`** `object` (optional): Media type `application/json` or `application/xml` or `application/x-www-form-urlencoded`
  - **`id`** `integer` (optional): Constraints: `format: int64`
  - **`email`** `string` (optional)
  - **`firstName`** `string` (optional)
  - **`lastName`** `string` (optional)
  - **`password`** `string` (optional)
  - **`phone`** `string` (optional)
  - **`userStatus`** `integer` (optional): User Status · Constraints: `format: int32`
  - **`username`** `string` (optional)

## Returns

- [`User`](/docs/api/resources/users/index.md#model-user): Status `200` · Media type `application/json` or `application/xml`
  - **`id`** `integer` (optional): Constraints: `format: int64`
  - **`email`** `string` (optional)
  - **`firstName`** `string` (optional)
  - **`lastName`** `string` (optional)
  - **`password`** `string` (optional)
  - **`phone`** `string` (optional)
  - **`userStatus`** `integer` (optional): User Status · Constraints: `format: int32`
  - **`username`** `string` (optional)

## Errors

### default

Unexpected error

## Example

### curl

```bash
curl 'https://petstore3.swagger.io/api/v3/user' \
    -X POST
```

### PowerShell

```powershell
Invoke-RestMethod -Method Post -Uri 'https://petstore3.swagger.io/api/v3/user'
```

<!-- /api/resources/users/methods/create_with_list -->
# Creates list of users with given input array. (HTTP)

`POST /user/createWithList`

Creates list of users with given input array.

## Parameters

- **`body`** [`array of User`](/docs/api/resources/users/index.md#model-user) (optional): Media type `application/json`
  - **`id`** `integer` (optional): Constraints: `format: int64`
  - **`email`** `string` (optional)
  - **`firstName`** `string` (optional)
  - **`lastName`** `string` (optional)
  - **`password`** `string` (optional)
  - **`phone`** `string` (optional)
  - **`userStatus`** `integer` (optional): User Status · Constraints: `format: int32`
  - **`username`** `string` (optional)

## Returns

- [`User`](/docs/api/resources/users/index.md#model-user): Status `200` · Media type `application/json` or `application/xml`
  - **`id`** `integer` (optional): Constraints: `format: int64`
  - **`email`** `string` (optional)
  - **`firstName`** `string` (optional)
  - **`lastName`** `string` (optional)
  - **`password`** `string` (optional)
  - **`phone`** `string` (optional)
  - **`userStatus`** `integer` (optional): User Status · Constraints: `format: int32`
  - **`username`** `string` (optional)

## Errors

### default

Unexpected error

## Example

### curl

```bash
curl 'https://petstore3.swagger.io/api/v3/user/createWithList' \
    -H 'Content-Type: application/json' \
    -d '[
          {}
        ]'
```

### PowerShell

```powershell
$body = ConvertTo-Json -Depth 10 -InputObject (@([ordered]@{}))
Invoke-RestMethod -Method Post -Uri 'https://petstore3.swagger.io/api/v3/user/createWithList' -ContentType 'application/json; charset=utf-8' -Body $body
```

<!-- /api/resources/users/methods/retrieve -->
# Get user by user name. (HTTP)

`GET /user/{username}`

Get user detail based on username.

## Parameters

- **`path`** (required)
  - **`username`** `string` (required): The name that needs to be fetched. Use user1 for testing

## Returns

- [`User`](/docs/api/resources/users/index.md#model-user): Status `200` · Media type `application/json` or `application/xml`
  - **`id`** `integer` (optional): Constraints: `format: int64`
  - **`email`** `string` (optional)
  - **`firstName`** `string` (optional)
  - **`lastName`** `string` (optional)
  - **`password`** `string` (optional)
  - **`phone`** `string` (optional)
  - **`userStatus`** `integer` (optional): User Status · Constraints: `format: int32`
  - **`username`** `string` (optional)

## Errors

### 400

Invalid username supplied

### 404

User not found

### default

Unexpected error

## Example

### curl

```bash
curl 'https://petstore3.swagger.io/api/v3/user/username'
```

### PowerShell

```powershell
Invoke-RestMethod -Method Get -Uri 'https://petstore3.swagger.io/api/v3/user/username'
```

<!-- /api/resources/users/methods/update -->
# Update user resource. (HTTP)

`PUT /user/{username}`

This can only be done by the logged in user.

## Parameters

- **`path`** (required)
  - **`username`** `string` (required): name that need to be deleted
- **`body`** `object` (optional): Media type `application/json` or `application/xml` or `application/x-www-form-urlencoded`
  - **`id`** `integer` (optional): Constraints: `format: int64`
  - **`email`** `string` (optional)
  - **`firstName`** `string` (optional)
  - **`lastName`** `string` (optional)
  - **`password`** `string` (optional)
  - **`phone`** `string` (optional)
  - **`userStatus`** `integer` (optional): User Status · Constraints: `format: int32`
  - **`username`** `string` (optional)

## Returns

- `no body`: Status `200`

## Errors

### 400

bad request

### 404

user not found

### default

Unexpected error

## Example

### curl

```bash
curl 'https://petstore3.swagger.io/api/v3/user/username' \
    -X PUT
```

### PowerShell

```powershell
Invoke-RestMethod -Method Put -Uri 'https://petstore3.swagger.io/api/v3/user/username'
```

<!-- /api/resources/users/methods/delete -->
# Delete user resource. (HTTP)

`DELETE /user/{username}`

This can only be done by the logged in user.

## Parameters

- **`path`** (required)
  - **`username`** `string` (required): The name that needs to be deleted

## Returns

- `no body`: Status `200`

## Errors

### 400

Invalid username supplied

### 404

User not found

### default

Unexpected error

## Example

### curl

```bash
curl 'https://petstore3.swagger.io/api/v3/user/username' \
    -X DELETE
```

### PowerShell

```powershell
Invoke-RestMethod -Method Delete -Uri 'https://petstore3.swagger.io/api/v3/user/username'
```

<!-- /api/resources/users/methods/login -->
# Logs user into the system. (HTTP)

`GET /user/login`

Log into the system.

## Parameters

- **`query`** (optional)
  - **`password`** `string` (optional): The password for login in clear text
  - **`username`** `string` (optional): The user name for login

## Returns

- `string`: Status `200` · Media type `application/json` or `application/xml`

## Errors

### 400

Invalid username/password supplied

### default

Unexpected error

## Example

### curl

```bash
curl 'https://petstore3.swagger.io/api/v3/user/login'
```

### PowerShell

```powershell
Invoke-RestMethod -Method Get -Uri 'https://petstore3.swagger.io/api/v3/user/login'
```

<!-- /api/resources/users/methods/logout -->
# Logs out current logged in user session. (HTTP)

`GET /user/logout`

Log user out of the system.

## Returns

- `no body`: Status `200`

## Errors

### default

Unexpected error

## Example

### curl

```bash
curl 'https://petstore3.swagger.io/api/v3/user/logout'
```

### PowerShell

```powershell
Invoke-RestMethod -Method Get -Uri 'https://petstore3.swagger.io/api/v3/user/logout'
```

<!-- /api/resources/$shared -->
# Shared (HTTP)

## Models

### Category

- **`Category`**
  - **`id`** `integer` (optional): Constraints: `format: int64`
  - **`name`** `string` (optional)

### Pet

- **`Pet`**
  - **`name`** `string`
  - **`photoUrls`** `array of string`
  - **`id`** `integer` (optional): Constraints: `format: int64`
  - **`category`** [`Category`](/docs/api/resources/$shared/index.md#model-category) (optional)
  - **`status`** `string` (optional): pet status in the store · Values: `"available"`, `"pending"`, `"sold"`
  - **`tags`** [`array of Tag`](/docs/api/resources/$shared/index.md#model-tag) (optional)

### Tag

- **`Tag`**
  - **`id`** `integer` (optional): Constraints: `format: int64`
  - **`name`** `string` (optional)
