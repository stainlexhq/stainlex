package demo

// Spelled writes the empty interface by its older name.
type Spelled struct {
	Data interface{}            `json:"data"`
	Meta map[string]interface{} `json:"meta"`
	Body interface{ Close() }   `json:"body"`
}

// Send takes and returns the empty interface.
func (s *Spelled) Send(body interface{}, rest ...interface{}) (interface{}, error) { return nil, nil }

// Named writes the same type by its newer name.
type Named struct {
	Data any            `json:"data"`
	Meta map[string]any `json:"meta"`
}

// Send takes and returns the same types as Spelled's.
func (n *Named) Send(body any, rest ...any) (any, error) { return nil, nil }

// Label holds the older name as text, which is a value and no type.
const Label = "interface{}"
