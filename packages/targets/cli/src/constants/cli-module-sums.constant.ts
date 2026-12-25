import type { IGoModuleSum } from '@stainlex/target-go/naming';

/**
 * The `go.sum` entries of `cliModuleRequirements`: every line `go mod tidy` writes for that module
 * graph on the seeded module cache, each one present byte for byte in stainless-api-cli
 * 7840ca6's `go.sum`. A version the build compiles has both hashes; a version the module graph only
 * reads (a lower requirement of a dependency) has only its `go.mod` hash. The Go SDK's own entries,
 * its requirements' (`goModuleSums` of the Go target) and the SDK tag's two lines (seam S6) are
 * added beside these by the package files (M10 task 810). In `go mod tidy`'s order: by path, then by
 * semantic version.
 */
export const cliModuleSums: readonly IGoModuleSum[] = [
  {
    path: 'github.com/charmbracelet/x/term',
    version: 'v0.2.2',
    sourceHash: 'h1:xVRT/S2ZcKdhhOuSP4t5cLi5o+JxklsoEObBSgfgZRk=',
    goModHash: 'h1:kF8CY5RddLWrsgVwpw4kAa6TESp6EB5y3uxGLeCqzAI=',
  },
  {
    path: 'github.com/clipperhouse/stringish',
    version: 'v0.1.1',
    sourceHash: 'h1:+NSqMOr3GR6k1FdRhhnXrLfztGzuG+VuFDfatpWHKCs=',
    goModHash: 'h1:v/WhFtE1q0ovMta2+m+UbpZ+2/HEXNWYXQgCt4hdOzA=',
  },
  {
    path: 'github.com/clipperhouse/uax29/v2',
    version: 'v2.4.0',
    sourceHash: 'h1:RXqE/l5EiAbA4u97giimKNlmpvkmz+GrBVTelsoXy9g=',
    goModHash: 'h1:Wn1g7MK6OoeDT0vL+Q0SQLDz/KpfsVRgg6W7ihQeh4g=',
  },
  {
    path: 'github.com/cpuguy83/go-md2man/v2',
    version: 'v2.0.7',
    sourceHash: 'h1:zbFlGlXEAKlwXpmvle3d8Oe3YnkKIK4xSRTd3sHPnBo=',
    goModHash: 'h1:oOW0eioCTA6cOiMLiUPZOpcVxMig6NIQQ7OS05n1F4g=',
  },
  {
    path: 'github.com/davecgh/go-spew',
    version: 'v1.1.1',
    sourceHash: 'h1:vj9j/u1bqnvCEfJOwUhtlOARqs3+rkHYY13jYWTU97c=',
    goModHash: 'h1:J7Y8YcW2NihsgmVo/mv3lAwl/skON4iLHjSsI+c5H38=',
  },
  {
    path: 'github.com/goccy/go-yaml',
    version: 'v1.19.2',
    sourceHash: 'h1:PmFC1S6h8ljIz6gMRBopkjP1TVT7xuwrButHID66PoM=',
    goModHash: 'h1:XBurs7gK8ATbW4ZPGKgcbrY1Br56PdM69F7LkFRi1kA=',
  },
  {
    path: 'github.com/itchyny/json2yaml',
    version: 'v0.1.4',
    sourceHash: 'h1:/pErVOXGG5iTyXHi/QKR4y3uzhLjGTEmmJIy97YT+k8=',
    goModHash: 'h1:6iudhBZdarpjLFRNj+clWLAkGft+9uCcjAZYXUH9eGI=',
  },
  {
    path: 'github.com/mattn/go-runewidth',
    version: 'v0.0.12',
    sourceHash: null,
    goModHash: 'h1:RAqKPSqVFrSLVXbA8x7dzmKdmGzieGRCM46jaSJTDAk=',
  },
  {
    path: 'github.com/mattn/go-runewidth',
    version: 'v0.0.19',
    sourceHash: 'h1:v++JhqYnZuu5jSKrk9RbgF5v4CGUjqRfBm05byFGLdw=',
    goModHash: 'h1:XBkDxAl56ILZc9knddidhrOlY5R/pDhgLpndooCuJAs=',
  },
  {
    path: 'github.com/muesli/reflow',
    version: 'v0.3.0',
    sourceHash: 'h1:IFsN6K9NfGtjeggFP+68I4chLZV2yIKsXJFNZ+eWh6s=',
    goModHash: 'h1:pbwTDkVPibjO2kyvBQRBxTWEEGDGq0FlB1BIKtnHY/8=',
  },
  {
    path: 'github.com/pmezard/go-difflib',
    version: 'v1.0.0',
    sourceHash: 'h1:4DBwDE0NGyQoBHbLQYPwSUPoCMWR5BEzIk/f1lZbAQM=',
    goModHash: 'h1:iKH77koFhYxTK1pcRnkKkqfTogsbg7gZNVY4sRDYZ/4=',
  },
  {
    path: 'github.com/rivo/uniseg',
    version: 'v0.1.0',
    sourceHash: null,
    goModHash: 'h1:J6wj4VEh+S6ZtnVlnTBMWIodfgj8LQOQFoIToxlJtxc=',
  },
  {
    path: 'github.com/rivo/uniseg',
    version: 'v0.2.0',
    sourceHash: null,
    goModHash: 'h1:J6wj4VEh+S6ZtnVlnTBMWIodfgj8LQOQFoIToxlJtxc=',
  },
  {
    path: 'github.com/russross/blackfriday/v2',
    version: 'v2.1.0',
    sourceHash: 'h1:JIOH55/0cWyOuilr9/qlrm0BSXldqnqwMsf35Ld67mk=',
    goModHash: 'h1:+Rmxgy9KzJVeS9/2gXHxylqXiyQDYRxCVz55jmeOWTM=',
  },
  {
    path: 'github.com/stretchr/testify',
    version: 'v1.11.1',
    sourceHash: 'h1:7s2iGBzp5EwR7/aIZr8ao5+dra3wiQyKjjFuvgVKu7U=',
    goModHash: 'h1:wZwfW3scLgRK+23gO65QZefKpKQRnfz6sD981Nm4B6U=',
  },
  {
    path: 'github.com/tidwall/gjson',
    version: 'v1.18.0',
    sourceHash: 'h1:FIDeeyB800efLX89e5a8Y0BNH+LOngJyGrIWxG2FKQY=',
    goModHash: 'h1:/wbyibRr2FHMks5tjHJ5F8dMZh3AcwJEMf5vlfC0lxk=',
  },
  {
    path: 'github.com/tidwall/match',
    version: 'v1.1.1',
    sourceHash: null,
    goModHash: 'h1:eRSPERbgtNPcGhD8UCthc6PmLEQXEWd3PRB5JTxsfmM=',
  },
  {
    path: 'github.com/tidwall/match',
    version: 'v1.2.0',
    sourceHash: 'h1:0pt8FlkOwjN2fPt4bIl4BoNxb98gGHN2ObFEDkrfZnM=',
    goModHash: 'h1:eRSPERbgtNPcGhD8UCthc6PmLEQXEWd3PRB5JTxsfmM=',
  },
  {
    path: 'github.com/tidwall/pretty',
    version: 'v1.2.0',
    sourceHash: null,
    goModHash: 'h1:ITEVvHYasfjBbM0u2Pg8T2nJnzm8xPwvNhhsoaGGjNU=',
  },
  {
    path: 'github.com/tidwall/pretty',
    version: 'v1.2.1',
    sourceHash: 'h1:qjsOFOWWQl+N3RsoF5/ssm1pHmJJwhjlSbZ51I6wMl4=',
    goModHash: 'h1:ITEVvHYasfjBbM0u2Pg8T2nJnzm8xPwvNhhsoaGGjNU=',
  },
  {
    path: 'github.com/urfave/cli-docs/v3',
    version: 'v3.1.0',
    sourceHash: 'h1:Sa5xm19IpE5gpm6tZzXdfjdFxn67PnEsE4dpXF7vsKw=',
    goModHash: 'h1:59d+5Hz1h6GSGJ10cvcEkbIe3j233t4XDqI72UIx7to=',
  },
  {
    path: 'github.com/urfave/cli/v3',
    version: 'v3.6.2',
    sourceHash: 'h1:lQuqiPrZ1cIz8hz+HcrG0TNZFxU70dPZ3Yl+pSrH9A8=',
    goModHash: 'h1:ysVLtOEmg2tOy6PknnYVhDoouyC/6N42TMeoMzskhso=',
  },
  {
    path: 'golang.org/x/sys',
    version: 'v0.40.0',
    sourceHash: 'h1:DBZZqJ2Rkml6QMQsZywtnjnnGvHza6BTfYFWY9kjEWQ=',
    goModHash: 'h1:OgkHotnGiDImocRcuBABYBEXf8A9a87e/uXjp9XT3ks=',
  },
  {
    path: 'gopkg.in/yaml.v3',
    version: 'v3.0.1',
    sourceHash: 'h1:fxVm/GzAzEWqLHuvctI91KS9hhNmmWOoWu0XTYJS7CA=',
    goModHash: 'h1:K4uyk7z7BCEPqu6E+C64Yfv1cQ7kz7rIZviUmN+EgEM=',
  },
];
