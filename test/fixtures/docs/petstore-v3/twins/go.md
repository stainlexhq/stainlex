<!-- /api/go -->
# petstore API reference (Go)

## Installation

```bash
go get example.com/petstore-go
```

## Resources

- [Pets](/docs/api/go/resources/pets/index.md)
- [Store](/docs/api/go/resources/store/index.md)
- [Users](/docs/api/go/resources/users/index.md)
- [Shared](/docs/api/go/resources/$shared/index.md)

<!-- /api/go/resources/pets -->
# Pets (Go)

## Methods

- [Add a new pet to the store.](/docs/api/go/resources/pets/methods/create/index.md)
- [Update an existing pet.](/docs/api/go/resources/pets/methods/update/index.md)
- [Find pet by ID.](/docs/api/go/resources/pets/methods/retrieve/index.md)
- [Deletes a pet.](/docs/api/go/resources/pets/methods/delete/index.md)
- [Updates a pet in the store with form data.](/docs/api/go/resources/pets/methods/update_with_form/index.md)
- [Finds Pets by status.](/docs/api/go/resources/pets/methods/find_by_status/index.md)
- [Finds Pets by tags.](/docs/api/go/resources/pets/methods/find_by_tags/index.md)
- [Uploads an image.](/docs/api/go/resources/pets/methods/upload_image/index.md)

## Models

### APIResponse

- **`APIResponse`**
  - **`Code`** `int64` (optional): Constraints: `format: int32`
  - **`Message`** `string` (optional)
  - **`Type`** `string` (optional)

<!-- /api/go/resources/pets/methods/create -->
# Add a new pet to the store. (Go)

`POST /pet`

Add a new pet to the store.

## Signature

```go
func (r *PetService) New(ctx context.Context, body PetNewParams, opts ...option.RequestOption) (res *shared.Pet, err error)
```

## Parameters

- **`body`** `PetNewParams` (required)
  - **`Name`** `param.Field[string]` (required)
  - **`PhotoUrls`** `param.Field[[]string]` (required)
  - **`ID`** `param.Field[int64]` (optional): Constraints: `format: int64`
  - **`Category`** [`param.Field[shared.CategoryParam]`](/docs/api/go/resources/$shared/index.md#model-category) (optional)
    - **`ID`** `param.Field[int64]` (optional): Constraints: `format: int64`
    - **`Name`** `param.Field[string]` (optional)
  - **`Status`** `param.Field[PetNewParamsStatus]` (optional): pet status in the store · Values: `PetNewParamsStatusAvailable = "available"`, `PetNewParamsStatusPending = "pending"`, `PetNewParamsStatusSold = "sold"`
  - **`Tags`** [`param.Field[[]shared.TagParam]`](/docs/api/go/resources/$shared/index.md#model-tag) (optional)
    - **`ID`** `param.Field[int64]` (optional): Constraints: `format: int64`
    - **`Name`** `param.Field[string]` (optional)

## Returns

- [`shared.Pet`](/docs/api/go/resources/$shared/index.md#model-pet)
  - **`Name`** `string`
  - **`PhotoUrls`** `[]string`
  - **`ID`** `int64` (optional): Constraints: `format: int64`
  - **`Category`** [`Category`](/docs/api/go/resources/$shared/index.md#model-category) (optional)
  - **`Status`** `PetStatus` (optional): pet status in the store · Values: `PetStatusAvailable = "available"`, `PetStatusPending = "pending"`, `PetStatusSold = "sold"`
  - **`Tags`** [`[]Tag`](/docs/api/go/resources/$shared/index.md#model-tag) (optional)

## Errors

### 400 `Error`

Invalid input

### 422 `Error`

Validation exception

### default `Error`

Unexpected error

## Example

```go
package main

import (
	"context"
	"fmt"

	"example.com/petstore-go"
	"example.com/petstore-go/option"
)

func main() {
	client := petstore.NewClient(
		option.WithAPIKey("My API Key"),                        // defaults to os.LookupEnv("PETSTORE_API_KEY")
		option.WithPetstoreAuthValue("My Petstore Auth Value"), // defaults to os.LookupEnv("PETSTORE_OAUTH_TOKEN")
	)
	response, err := client.Pets.New(context.TODO(), petstore.PetNewParams{
		Name:      petstore.F("doggie"),
		PhotoUrls: petstore.F([]string{"photoUrls"}),
	})
	if err != nil {
		panic(err.Error())
	}
	fmt.Printf("%+v\n", response)
}
```

<!-- /api/go/resources/pets/methods/update -->
# Update an existing pet. (Go)

`PUT /pet`

Update an existing pet by Id.

## Signature

```go
func (r *PetService) Update(ctx context.Context, body PetUpdateParams, opts ...option.RequestOption) (res *shared.Pet, err error)
```

## Parameters

- **`body`** `PetUpdateParams` (required)
  - **`Name`** `param.Field[string]` (required)
  - **`PhotoUrls`** `param.Field[[]string]` (required)
  - **`ID`** `param.Field[int64]` (optional): Constraints: `format: int64`
  - **`Category`** [`param.Field[shared.CategoryParam]`](/docs/api/go/resources/$shared/index.md#model-category) (optional)
    - **`ID`** `param.Field[int64]` (optional): Constraints: `format: int64`
    - **`Name`** `param.Field[string]` (optional)
  - **`Status`** `param.Field[PetUpdateParamsStatus]` (optional): pet status in the store · Values: `PetUpdateParamsStatusAvailable = "available"`, `PetUpdateParamsStatusPending = "pending"`, `PetUpdateParamsStatusSold = "sold"`
  - **`Tags`** [`param.Field[[]shared.TagParam]`](/docs/api/go/resources/$shared/index.md#model-tag) (optional)
    - **`ID`** `param.Field[int64]` (optional): Constraints: `format: int64`
    - **`Name`** `param.Field[string]` (optional)

## Returns

- [`shared.Pet`](/docs/api/go/resources/$shared/index.md#model-pet)
  - **`Name`** `string`
  - **`PhotoUrls`** `[]string`
  - **`ID`** `int64` (optional): Constraints: `format: int64`
  - **`Category`** [`Category`](/docs/api/go/resources/$shared/index.md#model-category) (optional)
  - **`Status`** `PetStatus` (optional): pet status in the store · Values: `PetStatusAvailable = "available"`, `PetStatusPending = "pending"`, `PetStatusSold = "sold"`
  - **`Tags`** [`[]Tag`](/docs/api/go/resources/$shared/index.md#model-tag) (optional)

## Errors

### 400 `Error`

Invalid ID supplied

### 404 `Error`

Pet not found

### 422 `Error`

Validation exception

### default `Error`

Unexpected error

## Example

```go
package main

import (
	"context"
	"fmt"

	"example.com/petstore-go"
	"example.com/petstore-go/option"
)

func main() {
	client := petstore.NewClient(
		option.WithAPIKey("My API Key"),                        // defaults to os.LookupEnv("PETSTORE_API_KEY")
		option.WithPetstoreAuthValue("My Petstore Auth Value"), // defaults to os.LookupEnv("PETSTORE_OAUTH_TOKEN")
	)
	response, err := client.Pets.Update(context.TODO(), petstore.PetUpdateParams{
		Name:      petstore.F("doggie"),
		PhotoUrls: petstore.F([]string{"photoUrls"}),
	})
	if err != nil {
		panic(err.Error())
	}
	fmt.Printf("%+v\n", response)
}
```

<!-- /api/go/resources/pets/methods/retrieve -->
# Find pet by ID. (Go)

`GET /pet/{petId}`

Returns a single pet.

## Signature

```go
func (r *PetService) Get(ctx context.Context, petID int64, opts ...option.RequestOption) (res *shared.Pet, err error)
```

## Parameters

- **`petID`** `int64` (required): ID of pet to return · Constraints: `format: int64`

## Returns

- [`shared.Pet`](/docs/api/go/resources/$shared/index.md#model-pet)
  - **`Name`** `string`
  - **`PhotoUrls`** `[]string`
  - **`ID`** `int64` (optional): Constraints: `format: int64`
  - **`Category`** [`Category`](/docs/api/go/resources/$shared/index.md#model-category) (optional)
  - **`Status`** `PetStatus` (optional): pet status in the store · Values: `PetStatusAvailable = "available"`, `PetStatusPending = "pending"`, `PetStatusSold = "sold"`
  - **`Tags`** [`[]Tag`](/docs/api/go/resources/$shared/index.md#model-tag) (optional)

## Errors

### 400 `Error`

Invalid ID supplied

### 404 `Error`

Pet not found

### default `Error`

Unexpected error

## Example

### Default

```go
package main

import (
	"context"
	"fmt"

	"example.com/petstore-go"
	"example.com/petstore-go/option"
)

func main() {
	client := petstore.NewClient(
		option.WithAPIKey("My API Key"),                        // defaults to os.LookupEnv("PETSTORE_API_KEY")
		option.WithPetstoreAuthValue("My Petstore Auth Value"), // defaults to os.LookupEnv("PETSTORE_OAUTH_TOKEN")
	)
	response, err := client.Pets.Get(context.TODO(), 0)
	if err != nil {
		panic(err.Error())
	}
	fmt.Printf("%+v\n", response)
}
```

### Fetch the pet named doggie

```go
doggie, err := client.Pets.Get(ctx, 10)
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

<!-- /api/go/resources/pets/methods/delete -->
# Deletes a pet. (Go)

`DELETE /pet/{petId}`

Delete a pet.

## Signature

```go
func (r *PetService) Delete(ctx context.Context, petID int64, body PetDeleteParams, opts ...option.RequestOption) (err error)
```

## Parameters

- **`petID`** `int64` (required): Pet id to delete · Constraints: `format: int64`
- **`body`** `PetDeleteParams` (required)
  - **`APIKey`** `param.Field[string]` (optional): 

## Errors

### 400 `Error`

Invalid pet value

### default `Error`

Unexpected error

## Example

```go
package main

import (
	"context"

	"example.com/petstore-go"
	"example.com/petstore-go/option"
)

func main() {
	client := petstore.NewClient(
		option.WithAPIKey("My API Key"),                        // defaults to os.LookupEnv("PETSTORE_API_KEY")
		option.WithPetstoreAuthValue("My Petstore Auth Value"), // defaults to os.LookupEnv("PETSTORE_OAUTH_TOKEN")
	)
	err := client.Pets.Delete(
		context.TODO(),
		0,
		petstore.PetDeleteParams{},
	)
	if err != nil {
		panic(err.Error())
	}
}
```

<!-- /api/go/resources/pets/methods/update_with_form -->
# Updates a pet in the store with form data. (Go)

`POST /pet/{petId}`

Updates a pet resource based on the form data.

## Signature

```go
func (r *PetService) UpdateWithForm(ctx context.Context, petID int64, query PetUpdateWithFormParams, opts ...option.RequestOption) (res *shared.Pet, err error)
```

## Parameters

- **`petID`** `int64` (required): ID of pet that needs to be updated · Constraints: `format: int64`
- **`query`** `PetUpdateWithFormParams` (required)
  - **`Name`** `param.Field[string]` (optional): Name of pet that needs to be updated
  - **`Status`** `param.Field[string]` (optional): Status of pet that needs to be updated

## Returns

- [`shared.Pet`](/docs/api/go/resources/$shared/index.md#model-pet)
  - **`Name`** `string`
  - **`PhotoUrls`** `[]string`
  - **`ID`** `int64` (optional): Constraints: `format: int64`
  - **`Category`** [`Category`](/docs/api/go/resources/$shared/index.md#model-category) (optional)
  - **`Status`** `PetStatus` (optional): pet status in the store · Values: `PetStatusAvailable = "available"`, `PetStatusPending = "pending"`, `PetStatusSold = "sold"`
  - **`Tags`** [`[]Tag`](/docs/api/go/resources/$shared/index.md#model-tag) (optional)

## Errors

### 400 `Error`

Invalid input

### default `Error`

Unexpected error

## Example

```go
package main

import (
	"context"
	"fmt"

	"example.com/petstore-go"
	"example.com/petstore-go/option"
)

func main() {
	client := petstore.NewClient(
		option.WithAPIKey("My API Key"),                        // defaults to os.LookupEnv("PETSTORE_API_KEY")
		option.WithPetstoreAuthValue("My Petstore Auth Value"), // defaults to os.LookupEnv("PETSTORE_OAUTH_TOKEN")
	)
	response, err := client.Pets.UpdateWithForm(
		context.TODO(),
		0,
		petstore.PetUpdateWithFormParams{},
	)
	if err != nil {
		panic(err.Error())
	}
	fmt.Printf("%+v\n", response)
}
```

<!-- /api/go/resources/pets/methods/find_by_status -->
# Finds Pets by status. (Go)

`GET /pet/findByStatus`

Multiple status values can be provided with comma separated strings.

## Signature

```go
func (r *PetService) FindByStatus(ctx context.Context, query PetFindByStatusParams, opts ...option.RequestOption) (res *[]shared.Pet, err error)
```

## Parameters

- **`query`** `PetFindByStatusParams` (required)
  - **`Status`** `param.Field[PetFindByStatusParamsStatus]` (required): Status values that need to be considered for filter · Constraints: `default: "available"` · Values: `PetFindByStatusParamsStatusAvailable = "available"`, `PetFindByStatusParamsStatusPending = "pending"`, `PetFindByStatusParamsStatusSold = "sold"`

## Returns

- [`[]shared.Pet`](/docs/api/go/resources/$shared/index.md#model-pet)
  - **`Name`** `string`
  - **`PhotoUrls`** `[]string`
  - **`ID`** `int64` (optional): Constraints: `format: int64`
  - **`Category`** [`Category`](/docs/api/go/resources/$shared/index.md#model-category) (optional)
  - **`Status`** `PetStatus` (optional): pet status in the store · Values: `PetStatusAvailable = "available"`, `PetStatusPending = "pending"`, `PetStatusSold = "sold"`
  - **`Tags`** [`[]Tag`](/docs/api/go/resources/$shared/index.md#model-tag) (optional)

## Errors

### 400 `Error`

Invalid status value

### default `Error`

Unexpected error

## Example

```go
package main

import (
	"context"
	"fmt"

	"example.com/petstore-go"
	"example.com/petstore-go/option"
)

func main() {
	client := petstore.NewClient(
		option.WithAPIKey("My API Key"),                        // defaults to os.LookupEnv("PETSTORE_API_KEY")
		option.WithPetstoreAuthValue("My Petstore Auth Value"), // defaults to os.LookupEnv("PETSTORE_OAUTH_TOKEN")
	)
	response, err := client.Pets.FindByStatus(context.TODO(), petstore.PetFindByStatusParams{
		Status: petstore.F(petstore.PetFindByStatusParamsStatusAvailable),
	})
	if err != nil {
		panic(err.Error())
	}
	fmt.Printf("%+v\n", response)
}
```

<!-- /api/go/resources/pets/methods/find_by_tags -->
# Finds Pets by tags. (Go)

`GET /pet/findByTags`

Multiple tags can be provided with comma separated strings. Use tag1, tag2, tag3 for testing.

## Signature

```go
func (r *PetService) FindByTags(ctx context.Context, query PetFindByTagsParams, opts ...option.RequestOption) (res *[]shared.Pet, err error)
```

## Parameters

- **`query`** `PetFindByTagsParams` (required)
  - **`Tags`** `param.Field[[]string]` (required): Tags to filter by

## Returns

- [`[]shared.Pet`](/docs/api/go/resources/$shared/index.md#model-pet)
  - **`Name`** `string`
  - **`PhotoUrls`** `[]string`
  - **`ID`** `int64` (optional): Constraints: `format: int64`
  - **`Category`** [`Category`](/docs/api/go/resources/$shared/index.md#model-category) (optional)
  - **`Status`** `PetStatus` (optional): pet status in the store · Values: `PetStatusAvailable = "available"`, `PetStatusPending = "pending"`, `PetStatusSold = "sold"`
  - **`Tags`** [`[]Tag`](/docs/api/go/resources/$shared/index.md#model-tag) (optional)

## Errors

### 400 `Error`

Invalid tag value

### default `Error`

Unexpected error

## Example

```go
package main

import (
	"context"
	"fmt"

	"example.com/petstore-go"
	"example.com/petstore-go/option"
)

func main() {
	client := petstore.NewClient(
		option.WithAPIKey("My API Key"),                        // defaults to os.LookupEnv("PETSTORE_API_KEY")
		option.WithPetstoreAuthValue("My Petstore Auth Value"), // defaults to os.LookupEnv("PETSTORE_OAUTH_TOKEN")
	)
	response, err := client.Pets.FindByTags(context.TODO(), petstore.PetFindByTagsParams{
		Tags: petstore.F([]string{"tags"}),
	})
	if err != nil {
		panic(err.Error())
	}
	fmt.Printf("%+v\n", response)
}
```

<!-- /api/go/resources/pets/methods/upload_image -->
# Uploads an image. (Go)

`POST /pet/{petId}/uploadImage`

Upload image of the pet.

## Signature

```go
func (r *PetService) UploadImage(ctx context.Context, petID int64, body io.Reader, params PetUploadImageParams, opts ...option.RequestOption) (res *APIResponse, err error)
```

## Parameters

- **`petID`** `int64` (required): ID of pet to update · Constraints: `format: int64`
- **`body`** `io.Reader` (required)
- **`params`** `PetUploadImageParams` (required)
  - **`AdditionalMetadata`** `param.Field[string]` (optional): Additional Metadata

## Returns

- [`APIResponse`](/docs/api/go/resources/pets/index.md#model-api_response)
  - **`Code`** `int64` (optional): Constraints: `format: int32`
  - **`Message`** `string` (optional)
  - **`Type`** `string` (optional)

## Errors

### 400 `Error`

No file uploaded

### 404 `Error`

Pet not found

### default `Error`

Unexpected error

## Example

```go
package main

import (
	"bytes"
	"context"
	"fmt"
	"io"

	"example.com/petstore-go"
	"example.com/petstore-go/option"
)

func main() {
	client := petstore.NewClient(
		option.WithAPIKey("My API Key"),                        // defaults to os.LookupEnv("PETSTORE_API_KEY")
		option.WithPetstoreAuthValue("My Petstore Auth Value"), // defaults to os.LookupEnv("PETSTORE_OAUTH_TOKEN")
	)
	response, err := client.Pets.UploadImage(
		context.TODO(),
		0,
		io.Reader(bytes.NewBuffer([]byte("Example data"))),
		petstore.PetUploadImageParams{},
	)
	if err != nil {
		panic(err.Error())
	}
	fmt.Printf("%+v\n", response)
}
```

<!-- /api/go/resources/store -->
# Store (Go)

## Methods

- [Returns pet inventories by status.](/docs/api/go/resources/store/methods/inventory/index.md)

## Sub-resources

- [Orders](/docs/api/go/resources/store/subresources/orders/index.md)

<!-- /api/go/resources/store/methods/inventory -->
# Returns pet inventories by status. (Go)

`GET /store/inventory`

Returns a map of status codes to quantities.

## Signature

```go
func (r *StoreService) Inventory(ctx context.Context, opts ...option.RequestOption) (res *StoreInventoryResponse, err error)
```

## Returns

- **`StoreInventoryResponse`** `map[string]int64`

## Errors

### default `Error`

Unexpected error

## Example

```go
package main

import (
	"context"
	"fmt"

	"example.com/petstore-go"
	"example.com/petstore-go/option"
)

func main() {
	client := petstore.NewClient(
		option.WithAPIKey("My API Key"),                        // defaults to os.LookupEnv("PETSTORE_API_KEY")
		option.WithPetstoreAuthValue("My Petstore Auth Value"), // defaults to os.LookupEnv("PETSTORE_OAUTH_TOKEN")
	)
	response, err := client.Store.Inventory(context.TODO())
	if err != nil {
		panic(err.Error())
	}
	fmt.Printf("%+v\n", response)
}
```

<!-- /api/go/resources/store/subresources/orders -->
# Orders (Go)

## Methods

- [Place an order for a pet.](/docs/api/go/resources/store/subresources/orders/methods/create/index.md)
- [Find purchase order by ID.](/docs/api/go/resources/store/subresources/orders/methods/retrieve/index.md)
- [Delete purchase order by identifier.](/docs/api/go/resources/store/subresources/orders/methods/delete/index.md)

## Models

### Order

- **`Order`**
  - **`ID`** `int64` (optional): Constraints: `format: int64`
  - **`Complete`** `bool` (optional)
  - **`PetID`** `int64` (optional): Constraints: `format: int64`
  - **`Quantity`** `int64` (optional): Constraints: `format: int32`
  - **`ShipDate`** `time.Time` (optional): Constraints: `format: date-time`
  - **`Status`** `OrderStatus` (optional): Order Status · Values: `OrderStatusPlaced = "placed"`, `OrderStatusApproved = "approved"`, `OrderStatusDelivered = "delivered"`

<!-- /api/go/resources/store/subresources/orders/methods/create -->
# Place an order for a pet. (Go)

`POST /store/order`

Place a new order in the store.

## Signature

```go
func (r *StoreOrderService) New(ctx context.Context, body StoreOrderNewParams, opts ...option.RequestOption) (res *Order, err error)
```

## Parameters

- **`body`** `StoreOrderNewParams` (required)
  - **`ID`** `param.Field[int64]` (optional): Constraints: `format: int64`
  - **`Complete`** `param.Field[bool]` (optional)
  - **`PetID`** `param.Field[int64]` (optional): Constraints: `format: int64`
  - **`Quantity`** `param.Field[int64]` (optional): Constraints: `format: int32`
  - **`ShipDate`** `param.Field[time.Time]` (optional): Constraints: `format: date-time`
  - **`Status`** `param.Field[StoreOrderNewParamsStatus]` (optional): Order Status · Values: `StoreOrderNewParamsStatusPlaced = "placed"`, `StoreOrderNewParamsStatusApproved = "approved"`, `StoreOrderNewParamsStatusDelivered = "delivered"`

## Returns

- [`Order`](/docs/api/go/resources/store/subresources/orders/index.md#model-order)
  - **`ID`** `int64` (optional): Constraints: `format: int64`
  - **`Complete`** `bool` (optional)
  - **`PetID`** `int64` (optional): Constraints: `format: int64`
  - **`Quantity`** `int64` (optional): Constraints: `format: int32`
  - **`ShipDate`** `time.Time` (optional): Constraints: `format: date-time`
  - **`Status`** `OrderStatus` (optional): Order Status · Values: `OrderStatusPlaced = "placed"`, `OrderStatusApproved = "approved"`, `OrderStatusDelivered = "delivered"`

## Errors

### 400 `Error`

Invalid input

### 422 `Error`

Validation exception

### default `Error`

Unexpected error

## Example

```go
package main

import (
	"context"
	"fmt"

	"example.com/petstore-go"
	"example.com/petstore-go/option"
)

func main() {
	client := petstore.NewClient(
		option.WithAPIKey("My API Key"),                        // defaults to os.LookupEnv("PETSTORE_API_KEY")
		option.WithPetstoreAuthValue("My Petstore Auth Value"), // defaults to os.LookupEnv("PETSTORE_OAUTH_TOKEN")
	)
	response, err := client.Store.Orders.New(context.TODO(), petstore.StoreOrderNewParams{})
	if err != nil {
		panic(err.Error())
	}
	fmt.Printf("%+v\n", response)
}
```

<!-- /api/go/resources/store/subresources/orders/methods/retrieve -->
# Find purchase order by ID. (Go)

`GET /store/order/{orderId}`

For valid response try integer IDs with value <= 5 or > 10. Other values will generate exceptions.

## Signature

```go
func (r *StoreOrderService) Get(ctx context.Context, orderID int64, opts ...option.RequestOption) (res *Order, err error)
```

## Parameters

- **`orderID`** `int64` (required): ID of order that needs to be fetched · Constraints: `format: int64`

## Returns

- [`Order`](/docs/api/go/resources/store/subresources/orders/index.md#model-order)
  - **`ID`** `int64` (optional): Constraints: `format: int64`
  - **`Complete`** `bool` (optional)
  - **`PetID`** `int64` (optional): Constraints: `format: int64`
  - **`Quantity`** `int64` (optional): Constraints: `format: int32`
  - **`ShipDate`** `time.Time` (optional): Constraints: `format: date-time`
  - **`Status`** `OrderStatus` (optional): Order Status · Values: `OrderStatusPlaced = "placed"`, `OrderStatusApproved = "approved"`, `OrderStatusDelivered = "delivered"`

## Errors

### 400 `Error`

Invalid ID supplied

### 404 `Error`

Order not found

### default `Error`

Unexpected error

## Example

```go
package main

import (
	"context"
	"fmt"

	"example.com/petstore-go"
	"example.com/petstore-go/option"
)

func main() {
	client := petstore.NewClient(
		option.WithAPIKey("My API Key"),                        // defaults to os.LookupEnv("PETSTORE_API_KEY")
		option.WithPetstoreAuthValue("My Petstore Auth Value"), // defaults to os.LookupEnv("PETSTORE_OAUTH_TOKEN")
	)
	response, err := client.Store.Orders.Get(context.TODO(), 0)
	if err != nil {
		panic(err.Error())
	}
	fmt.Printf("%+v\n", response)
}
```

<!-- /api/go/resources/store/subresources/orders/methods/delete -->
# Delete purchase order by identifier. (Go)

`DELETE /store/order/{orderId}`

For valid response try integer IDs with value < 1000. Anything above 1000 or non-integers will generate API errors.

## Signature

```go
func (r *StoreOrderService) Delete(ctx context.Context, orderID int64, opts ...option.RequestOption) (err error)
```

## Parameters

- **`orderID`** `int64` (required): ID of the order that needs to be deleted · Constraints: `format: int64`

## Errors

### 400 `Error`

Invalid ID supplied

### 404 `Error`

Order not found

### default `Error`

Unexpected error

## Example

```go
package main

import (
	"context"

	"example.com/petstore-go"
	"example.com/petstore-go/option"
)

func main() {
	client := petstore.NewClient(
		option.WithAPIKey("My API Key"),                        // defaults to os.LookupEnv("PETSTORE_API_KEY")
		option.WithPetstoreAuthValue("My Petstore Auth Value"), // defaults to os.LookupEnv("PETSTORE_OAUTH_TOKEN")
	)
	err := client.Store.Orders.Delete(context.TODO(), 0)
	if err != nil {
		panic(err.Error())
	}
}
```

<!-- /api/go/resources/users -->
# Users (Go)

## Methods

- [Create user.](/docs/api/go/resources/users/methods/create/index.md)
- [Creates list of users with given input array.](/docs/api/go/resources/users/methods/create_with_list/index.md)
- [Get user by user name.](/docs/api/go/resources/users/methods/retrieve/index.md)
- [Update user resource.](/docs/api/go/resources/users/methods/update/index.md)
- [Delete user resource.](/docs/api/go/resources/users/methods/delete/index.md)
- [Logs user into the system.](/docs/api/go/resources/users/methods/login/index.md)
- [Logs out current logged in user session.](/docs/api/go/resources/users/methods/logout/index.md)

## Models

### User

- **`User`**
  - **`ID`** `int64` (optional): Constraints: `format: int64`
  - **`Email`** `string` (optional)
  - **`FirstName`** `string` (optional)
  - **`LastName`** `string` (optional)
  - **`Password`** `string` (optional)
  - **`Phone`** `string` (optional)
  - **`UserStatus`** `int64` (optional): User Status · Constraints: `format: int32`
  - **`Username`** `string` (optional)

<!-- /api/go/resources/users/methods/create -->
# Create user. (Go)

`POST /user`

This can only be done by the logged in user.

## Signature

```go
func (r *UserService) New(ctx context.Context, body UserNewParams, opts ...option.RequestOption) (res *User, err error)
```

## Parameters

- **`body`** `UserNewParams` (required)
  - **`ID`** `param.Field[int64]` (optional): Constraints: `format: int64`
  - **`Email`** `param.Field[string]` (optional)
  - **`FirstName`** `param.Field[string]` (optional)
  - **`LastName`** `param.Field[string]` (optional)
  - **`Password`** `param.Field[string]` (optional)
  - **`Phone`** `param.Field[string]` (optional)
  - **`UserStatus`** `param.Field[int64]` (optional): User Status · Constraints: `format: int32`
  - **`Username`** `param.Field[string]` (optional)

## Returns

- [`User`](/docs/api/go/resources/users/index.md#model-user)
  - **`ID`** `int64` (optional): Constraints: `format: int64`
  - **`Email`** `string` (optional)
  - **`FirstName`** `string` (optional)
  - **`LastName`** `string` (optional)
  - **`Password`** `string` (optional)
  - **`Phone`** `string` (optional)
  - **`UserStatus`** `int64` (optional): User Status · Constraints: `format: int32`
  - **`Username`** `string` (optional)

## Errors

### default `Error`

Unexpected error

## Example

```go
package main

import (
	"context"
	"fmt"

	"example.com/petstore-go"
	"example.com/petstore-go/option"
)

func main() {
	client := petstore.NewClient(
		option.WithAPIKey("My API Key"),                        // defaults to os.LookupEnv("PETSTORE_API_KEY")
		option.WithPetstoreAuthValue("My Petstore Auth Value"), // defaults to os.LookupEnv("PETSTORE_OAUTH_TOKEN")
	)
	response, err := client.Users.New(context.TODO(), petstore.UserNewParams{})
	if err != nil {
		panic(err.Error())
	}
	fmt.Printf("%+v\n", response)
}
```

<!-- /api/go/resources/users/methods/create_with_list -->
# Creates list of users with given input array. (Go)

`POST /user/createWithList`

Creates list of users with given input array.

## Signature

```go
func (r *UserService) NewWithList(ctx context.Context, body UserNewWithListParams, opts ...option.RequestOption) (res *User, err error)
```

## Parameters

- **`body`** `UserNewWithListParams` (required)
  - **`Users`** [`[]UserParam`](/docs/api/go/resources/users/index.md#model-user) (optional)
    - **`ID`** `param.Field[int64]` (optional): Constraints: `format: int64`
    - **`Email`** `param.Field[string]` (optional)
    - **`FirstName`** `param.Field[string]` (optional)
    - **`LastName`** `param.Field[string]` (optional)
    - **`Password`** `param.Field[string]` (optional)
    - **`Phone`** `param.Field[string]` (optional)
    - **`UserStatus`** `param.Field[int64]` (optional): User Status · Constraints: `format: int32`
    - **`Username`** `param.Field[string]` (optional)

## Returns

- [`User`](/docs/api/go/resources/users/index.md#model-user)
  - **`ID`** `int64` (optional): Constraints: `format: int64`
  - **`Email`** `string` (optional)
  - **`FirstName`** `string` (optional)
  - **`LastName`** `string` (optional)
  - **`Password`** `string` (optional)
  - **`Phone`** `string` (optional)
  - **`UserStatus`** `int64` (optional): User Status · Constraints: `format: int32`
  - **`Username`** `string` (optional)

## Errors

### default `Error`

Unexpected error

## Example

```go
package main

import (
	"context"
	"fmt"

	"example.com/petstore-go"
	"example.com/petstore-go/option"
)

func main() {
	client := petstore.NewClient(
		option.WithAPIKey("My API Key"),                        // defaults to os.LookupEnv("PETSTORE_API_KEY")
		option.WithPetstoreAuthValue("My Petstore Auth Value"), // defaults to os.LookupEnv("PETSTORE_OAUTH_TOKEN")
	)
	response, err := client.Users.NewWithList(context.TODO(), petstore.UserNewWithListParams{})
	if err != nil {
		panic(err.Error())
	}
	fmt.Printf("%+v\n", response)
}
```

<!-- /api/go/resources/users/methods/retrieve -->
# Get user by user name. (Go)

`GET /user/{username}`

Get user detail based on username.

## Signature

```go
func (r *UserService) Get(ctx context.Context, username string, opts ...option.RequestOption) (res *User, err error)
```

## Parameters

- **`username`** `string` (required): The name that needs to be fetched. Use user1 for testing

## Returns

- [`User`](/docs/api/go/resources/users/index.md#model-user)
  - **`ID`** `int64` (optional): Constraints: `format: int64`
  - **`Email`** `string` (optional)
  - **`FirstName`** `string` (optional)
  - **`LastName`** `string` (optional)
  - **`Password`** `string` (optional)
  - **`Phone`** `string` (optional)
  - **`UserStatus`** `int64` (optional): User Status · Constraints: `format: int32`
  - **`Username`** `string` (optional)

## Errors

### 400 `Error`

Invalid username supplied

### 404 `Error`

User not found

### default `Error`

Unexpected error

## Example

```go
package main

import (
	"context"
	"fmt"

	"example.com/petstore-go"
	"example.com/petstore-go/option"
)

func main() {
	client := petstore.NewClient(
		option.WithAPIKey("My API Key"),                        // defaults to os.LookupEnv("PETSTORE_API_KEY")
		option.WithPetstoreAuthValue("My Petstore Auth Value"), // defaults to os.LookupEnv("PETSTORE_OAUTH_TOKEN")
	)
	response, err := client.Users.Get(context.TODO(), "username")
	if err != nil {
		panic(err.Error())
	}
	fmt.Printf("%+v\n", response)
}
```

<!-- /api/go/resources/users/methods/update -->
# Update user resource. (Go)

`PUT /user/{username}`

This can only be done by the logged in user.

## Signature

```go
func (r *UserService) Update(ctx context.Context, username string, body UserUpdateParams, opts ...option.RequestOption) (err error)
```

## Parameters

- **`username`** `string` (required): name that need to be deleted
- **`body`** `UserUpdateParams` (required)
  - **`Username`** `param.Field[string]` (optional): name that need to be deleted
  - **`ID`** `param.Field[int64]` (optional): Constraints: `format: int64`
  - **`Email`** `param.Field[string]` (optional)
  - **`FirstName`** `param.Field[string]` (optional)
  - **`LastName`** `param.Field[string]` (optional)
  - **`Password`** `param.Field[string]` (optional)
  - **`Phone`** `param.Field[string]` (optional)
  - **`UserStatus`** `param.Field[int64]` (optional): User Status · Constraints: `format: int32`

## Errors

### 400 `Error`

bad request

### 404 `Error`

user not found

### default `Error`

Unexpected error

## Example

```go
package main

import (
	"context"

	"example.com/petstore-go"
	"example.com/petstore-go/option"
)

func main() {
	client := petstore.NewClient(
		option.WithAPIKey("My API Key"),                        // defaults to os.LookupEnv("PETSTORE_API_KEY")
		option.WithPetstoreAuthValue("My Petstore Auth Value"), // defaults to os.LookupEnv("PETSTORE_OAUTH_TOKEN")
	)
	err := client.Users.Update(
		context.TODO(),
		"username",
		petstore.UserUpdateParams{},
	)
	if err != nil {
		panic(err.Error())
	}
}
```

<!-- /api/go/resources/users/methods/delete -->
# Delete user resource. (Go)

`DELETE /user/{username}`

This can only be done by the logged in user.

## Signature

```go
func (r *UserService) Delete(ctx context.Context, username string, opts ...option.RequestOption) (err error)
```

## Parameters

- **`username`** `string` (required): The name that needs to be deleted

## Errors

### 400 `Error`

Invalid username supplied

### 404 `Error`

User not found

### default `Error`

Unexpected error

## Example

```go
package main

import (
	"context"

	"example.com/petstore-go"
	"example.com/petstore-go/option"
)

func main() {
	client := petstore.NewClient(
		option.WithAPIKey("My API Key"),                        // defaults to os.LookupEnv("PETSTORE_API_KEY")
		option.WithPetstoreAuthValue("My Petstore Auth Value"), // defaults to os.LookupEnv("PETSTORE_OAUTH_TOKEN")
	)
	err := client.Users.Delete(context.TODO(), "username")
	if err != nil {
		panic(err.Error())
	}
}
```

<!-- /api/go/resources/users/methods/login -->
# Logs user into the system. (Go)

`GET /user/login`

Log into the system.

## Signature

```go
func (r *UserService) Login(ctx context.Context, query UserLoginParams, opts ...option.RequestOption) (res *string, err error)
```

## Parameters

- **`query`** `UserLoginParams` (required)
  - **`Password`** `param.Field[string]` (optional): The password for login in clear text
  - **`Username`** `param.Field[string]` (optional): The user name for login

## Returns

- `string`

## Errors

### 400 `Error`

Invalid username/password supplied

### default `Error`

Unexpected error

## Example

```go
package main

import (
	"context"
	"fmt"

	"example.com/petstore-go"
	"example.com/petstore-go/option"
)

func main() {
	client := petstore.NewClient(
		option.WithAPIKey("My API Key"),                        // defaults to os.LookupEnv("PETSTORE_API_KEY")
		option.WithPetstoreAuthValue("My Petstore Auth Value"), // defaults to os.LookupEnv("PETSTORE_OAUTH_TOKEN")
	)
	response, err := client.Users.Login(context.TODO(), petstore.UserLoginParams{})
	if err != nil {
		panic(err.Error())
	}
	fmt.Printf("%+v\n", response)
}
```

<!-- /api/go/resources/users/methods/logout -->
# Logs out current logged in user session. (Go)

`GET /user/logout`

Log user out of the system.

## Signature

```go
func (r *UserService) Logout(ctx context.Context, opts ...option.RequestOption) (err error)
```

## Errors

### default `Error`

Unexpected error

## Example

```go
package main

import (
	"context"

	"example.com/petstore-go"
	"example.com/petstore-go/option"
)

func main() {
	client := petstore.NewClient(
		option.WithAPIKey("My API Key"),                        // defaults to os.LookupEnv("PETSTORE_API_KEY")
		option.WithPetstoreAuthValue("My Petstore Auth Value"), // defaults to os.LookupEnv("PETSTORE_OAUTH_TOKEN")
	)
	err := client.Users.Logout(context.TODO())
	if err != nil {
		panic(err.Error())
	}
}
```

<!-- /api/go/resources/$shared -->
# Shared (Go)

## Models

### Category

- **`Category`**
  - **`ID`** `int64` (optional): Constraints: `format: int64`
  - **`Name`** `string` (optional)

### Pet

- **`Pet`**
  - **`Name`** `string`
  - **`PhotoUrls`** `[]string`
  - **`ID`** `int64` (optional): Constraints: `format: int64`
  - **`Category`** [`Category`](/docs/api/go/resources/$shared/index.md#model-category) (optional)
  - **`Status`** `PetStatus` (optional): pet status in the store · Values: `PetStatusAvailable = "available"`, `PetStatusPending = "pending"`, `PetStatusSold = "sold"`
  - **`Tags`** [`[]Tag`](/docs/api/go/resources/$shared/index.md#model-tag) (optional)

### Tag

- **`Tag`**
  - **`ID`** `int64` (optional): Constraints: `format: int64`
  - **`Name`** `string` (optional)
