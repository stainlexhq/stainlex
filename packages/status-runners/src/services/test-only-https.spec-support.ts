/**
 * TEST ONLY. A self-signed certificate and its private key for the loopback server of the guarded fetch's specs (F50, task
 * 1852). The key protects nothing: it was generated for these specs, is valid for 100 years, names only
 * `status.example.com` and `moved.example.com`, and is trusted by no code outside a spec. Never use it anywhere else.
 */
export const testOnlyHttpsCertificate = `-----BEGIN CERTIFICATE-----
MIIB4jCCAYegAwIBAgIUf3psJ8zArYL9L9LsPcuReRv3jTgwCgYIKoZIzj0EAwIw
KzEpMCcGA1UEAwwgc3RhaW5sZXgtdGVzdC1vbmx5LWd1YXJkZWQtZmV0Y2gwIBcN
MjYxMjMwMDgzNTEyWhgPMjEyNjEyMDYwODM1MTJaMCsxKTAnBgNVBAMMIHN0YWlu
bGV4LXRlc3Qtb25seS1ndWFyZGVkLWZldGNoMFkwEwYHKoZIzj0CAQYIKoZIzj0D
AQcDQgAEe+eN3tSNkWDqVy+C76kIyS5T+6QOqFtpA5F6HAjA+O0OKLQMQz05qd3Z
o/c3NGBgiDxatU53xFnwK9aXYhltB6OBhjCBgzAdBgNVHQ4EFgQUIPfnNQmHYawm
gmrHT24lWpRo2D4wHwYDVR0jBBgwFoAUIPfnNQmHYawmgmrHT24lWpRo2D4wDwYD
VR0TAQH/BAUwAwEB/zAwBgNVHREEKTAnghJzdGF0dXMuZXhhbXBsZS5jb22CEW1v
dmVkLmV4YW1wbGUuY29tMAoGCCqGSM49BAMCA0kAMEYCIQCcu8ug0Rrp7zfKUkX/
V9lLgbAWY7YPgfXbPbhG4W9HLgIhAM42VRhocz3VenPNaCY3EySSenXimOdbv993
1fIiS+n7
-----END CERTIFICATE-----
`;

/** TEST ONLY: the private key of {@link testOnlyHttpsCertificate}. See there. */
export const testOnlyHttpsPrivateKey = `-----BEGIN PRIVATE KEY-----
MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgAMKXglbnHTf8q7Nd
0KQct7we7ZMPBEIo2z6Kw1SU9QOhRANCAAR7543e1I2RYOpXL4LvqQjJLlP7pA6o
W2kDkXocCMD47Q4otAxDPTmp3dmj9zc0YGCIPFq1TnfEWfAr1pdiGW0H
-----END PRIVATE KEY-----
`;
