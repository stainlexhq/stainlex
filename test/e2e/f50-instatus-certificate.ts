/** The hosts that {@link instatusTestCertificate} is for: the page at Instatus, the domain of the team, and where its images are. */
export const instatusTestHosts = {
  instatus: 'larkmoor.instatus.com',
  team: 'status.example.com',
  images: 'images.example.com',
} as const;

/**
 * TEST ONLY. A self-signed certificate and its private key for the stand-in of Instatus's public page (F50, task 1910). The key
 * protects nothing: it was generated for this walk, is valid for 100 years, can sign no other certificate, and is trusted only by the
 * processes that the walk starts. Never use it anywhere else.
 */
export const instatusTestCertificate = `-----BEGIN CERTIFICATE-----
MIIB7DCCAZKgAwIBAgIUNRVL18EKsgdm4Tep3MuytueNZZwwCgYIKoZIzj0EAwIw
JjEkMCIGA1UEAwwbc3RhaW5sZXgtdGVzdC1vbmx5LWluc3RhdHVzMCAXDTI3MDEw
MTAzNDc1OFoYDzIxMjYxMjA4MDM0NzU4WjAmMSQwIgYDVQQDDBtzdGFpbmxleC10
ZXN0LW9ubHktaW5zdGF0dXMwWTATBgcqhkjOPQIBBggqhkjOPQMBBwNCAASQJA+a
qhyHZTWbvsRi39h2ySkPYIblnZH/SzH9aXhMZLd8yBGgvTMgijFka24GTOR0det/
XKgRjBpFDMTfaCL8o4GbMIGYMB0GA1UdDgQWBBT4QzsellhdgdK4QQA/E5SaiNT+
UzAfBgNVHSMEGDAWgBT4QzsellhdgdK4QQA/E5SaiNT+UzAMBgNVHRMBAf8EAjAA
MEgGA1UdEQRBMD+CFWxhcmttb29yLmluc3RhdHVzLmNvbYISc3RhdHVzLmV4YW1w
bGUuY29tghJpbWFnZXMuZXhhbXBsZS5jb20wCgYIKoZIzj0EAwIDSAAwRQIgHvjK
tKPaL3XoooixWZaAV13UOXd0JPVnf10UF2A1BU4CIQCFlRfht43X0CNvL2lL+o1n
Q8nWMBxxH6wZrYrjvRK3Ew==
-----END CERTIFICATE-----
`;

/** TEST ONLY: the private key of {@link instatusTestCertificate}. See there. */
export const instatusTestPrivateKey = `-----BEGIN PRIVATE KEY-----
MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgr8KfLcb0y/obWJVY
JDRqrJ73Y3xqGcC1VzGRABtBvTmhRANCAASQJA+aqhyHZTWbvsRi39h2ySkPYIbl
nZH/SzH9aXhMZLd8yBGgvTMgijFka24GTOR0det/XKgRjBpFDMTfaCL8
-----END PRIVATE KEY-----
`;
