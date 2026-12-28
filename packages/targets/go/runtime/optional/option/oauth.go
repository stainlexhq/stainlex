// File generated from our OpenAPI spec by Stainless. See CONTRIBUTING.md for details.

package option

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"stainlex.invalid/runtime/internal/requestconfig"
)

// tokenRefreshSkew is how long before its deadline a token is replaced.
const tokenRefreshSkew = 30 * time.Second

// clientCredentialsToken is an access token and the instant it stops being
// fresh. A zero staleAt keeps the token until the server rejects it.
type clientCredentialsToken struct {
	value   string
	staleAt time.Time
}

// tokenFlight is one token request. Calls that need the token while it runs
// wait for it instead of making their own.
type tokenFlight struct {
	done  chan struct{}
	token clientCredentialsToken
	err   error
}

// isUsable reports whether the flight is still running, or ended with a token
// that is still fresh.
func (f *tokenFlight) isUsable(now time.Time) bool {
	select {
	case <-f.done:
		return f.err == nil && (f.token.staleAt.IsZero() || now.Before(f.token.staleAt))
	default:
		return true
	}
}

// tokenManager caches the tokens of one client, one for each credential pair
// and scope set.
type tokenManager struct {
	mu      sync.Mutex
	flights map[string]*tokenFlight
}

func newTokenManager() *tokenManager {
	return &tokenManager{flights: map[string]*tokenFlight{}}
}

// join returns the flight for key, and whether the caller must run it.
func (m *tokenManager) join(key string, now time.Time) (*tokenFlight, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if flight, ok := m.flights[key]; ok && flight.isUsable(now) {
		return flight, false
	}
	flight := &tokenFlight{done: make(chan struct{})}
	m.flights[key] = flight
	return flight, true
}

// discard forgets the token the server rejected, unless a newer flight has
// replaced it.
func (m *tokenManager) discard(key string, rejected string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	flight, ok := m.flights[key]
	if !ok {
		return
	}
	select {
	case <-flight.done:
		if flight.token.value == rejected {
			delete(m.flights, key)
		}
	default:
	}
}

// tokenSource holds what one request needs to get its token.
type tokenSource struct {
	manager  *tokenManager
	config   *requestconfig.RequestConfig
	id       *string
	secret   *string
	tokenURL string
}

func (s *tokenSource) key(scopes []string) string {
	return strings.Join([]string{*s.id, *s.secret, s.tokenURL, strings.Join(scopes, " ")}, "\x00")
}

// token returns a fresh token for the scopes. The first caller fetches it, and
// callers that arrive meanwhile wait for that fetch. A caller whose own context
// is alive fetches again when the fetch it waited for was cancelled.
func (s *tokenSource) token(ctx context.Context, scopes []string) (string, error) {
	key := s.key(scopes)
	for {
		flight, isLeader := s.manager.join(key, time.Now())
		if isLeader {
			flight.token, flight.err = s.fetch(ctx, scopes)
			close(flight.done)
		} else {
			select {
			case <-flight.done:
			case <-ctx.Done():
				return "", ctx.Err()
			}
		}
		if flight.err == nil {
			return flight.token.value, nil
		}
		isCancelled := errors.Is(flight.err, context.Canceled) || errors.Is(flight.err, context.DeadlineExceeded)
		if isLeader || ctx.Err() != nil || !isCancelled {
			return "", flight.err
		}
	}
}

// fetch asks the token endpoint for a token with the client credentials,
// through the request pipeline of the request that needs it, so the HTTP client,
// the middlewares, the retry policy and the timeout are the request's. It
// carries none of the client's other credentials.
func (s *tokenSource) fetch(ctx context.Context, scopes []string) (clientCredentialsToken, error) {
	form := url.Values{"grant_type": {"client_credentials"}}
	if len(scopes) > 0 {
		form.Set("scope", strings.Join(scopes, " "))
	}
	var body []byte
	err := requestconfig.ExecuteNewRequest(ctx, http.MethodPost, s.tokenURL, []byte(form.Encode()), &body,
		requestconfig.RequestOptionFunc(func(t *requestconfig.RequestConfig) error {
			t.HTTPClient = s.config.HTTPClient
			t.CustomHTTPDoer = s.config.CustomHTTPDoer
			t.Middlewares = s.config.Middlewares
			t.MaxRetries = s.config.MaxRetries
			t.RequestTimeout = s.config.RequestTimeout
			t.BaseURL = s.config.BaseURL
			t.DefaultBaseURL = s.config.DefaultBaseURL
			t.Request.SetBasicAuth(url.QueryEscape(*s.id), url.QueryEscape(*s.secret))
			t.Request.Header.Set("Content-Type", "application/x-www-form-urlencoded")
			return nil
		}))
	if err != nil {
		return clientCredentialsToken{}, err
	}
	return parseClientCredentialsToken(body, time.Now())
}

// parseClientCredentialsToken reads a token response. expires_in counts only
// as a JSON number; any other value leaves the token fresh until it is
// rejected.
func parseClientCredentialsToken(body []byte, now time.Time) (clientCredentialsToken, error) {
	var response struct {
		AccessToken string          `json:"access_token"`
		ExpiresIn   json.RawMessage `json:"expires_in"`
	}
	if err := json.Unmarshal(body, &response); err != nil {
		return clientCredentialsToken{}, fmt.Errorf("the token endpoint response is not a token: %w", err)
	}
	if response.AccessToken == "" {
		return clientCredentialsToken{}, errors.New("the token endpoint response has no access_token")
	}
	token := clientCredentialsToken{value: response.AccessToken}
	var seconds *float64
	if json.Unmarshal(response.ExpiresIn, &seconds) == nil && seconds != nil {
		token.staleAt = now.Add(time.Duration(*seconds*float64(time.Second)) - tokenRefreshSkew)
	}
	return token, nil
}

// clientCredentialsApplied marks a request that an outer client-credentials
// middleware already handles. A client can apply the options more than once for
// one call (a variable read from the environment, an explicit option, a per-call
// option), and all of them read the same credentials, so the outermost one
// serves the call and the others pass it on.
type clientCredentialsApplied struct{}

// clientCredentialsMiddleware sends each request with the client credentials'
// token, once the id and the secret are both set, asking for rootScopes unless
// the request selected its own. A failed token request ends the call as a
// [requestconfig.FinalError]: it has had the retries of its own, so the call is
// not retried too. A
// 401 to a call that sent a token discards that token and sends the call again,
// once, with a fresh one; if no fresh token can be had, the 401 is the result.
func clientCredentialsMiddleware(manager *tokenManager, config *requestconfig.RequestConfig, id *string, secret *string, tokenURL string, rootScopes []string, keyword string) Middleware {
	source := &tokenSource{manager: manager, config: config, id: id, secret: secret, tokenURL: tokenURL}
	return func(req *http.Request, next MiddlewareNext) (*http.Response, error) {
		if req.Context().Value(clientCredentialsApplied{}) != nil || *id == "" || *secret == "" {
			return next(req)
		}
		// stainlex:slot oauth-scopes
		req = req.WithContext(context.WithValue(req.Context(), clientCredentialsApplied{}, true))
		key := source.key(scopes)
		token, err := source.token(req.Context(), scopes)
		if err != nil {
			return nil, &requestconfig.FinalError{Err: err}
		}
		req.Header.Set("Authorization", keyword+" "+token)
		res, err := next(req)
		if err != nil || res.StatusCode != http.StatusUnauthorized || (req.Body != nil && req.GetBody == nil) {
			return res, err
		}
		manager.discard(key, token)
		fresh, err := source.token(req.Context(), scopes)
		if err != nil {
			return res, nil
		}
		replay := req.Clone(req.Context())
		if req.Body != nil && req.Body != http.NoBody {
			if replay.Body, err = req.GetBody(); err != nil {
				return res, nil
			}
		}
		_ = res.Body.Close()
		replay.Header.Set("Authorization", keyword+" "+fresh)
		return next(replay)
	}
}
