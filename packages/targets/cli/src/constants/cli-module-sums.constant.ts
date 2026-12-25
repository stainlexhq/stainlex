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
    path: 'github.com/aymanbagabas/go-osc52/v2',
    version: 'v2.0.1',
    sourceHash: 'h1:HwpRHbFMcZLEVr42D4p7XBqjyuxQH5SMiErDT4WkJ2k=',
    goModHash: 'h1:uYgXzlJ7ZpABp8OJ+exZzJJhRNQ2ASbcXHWsFqH8hp8=',
  },
  {
    path: 'github.com/aymanbagabas/go-udiff',
    version: 'v0.3.1',
    sourceHash: 'h1:LV+qyBQ2pqe0u42ZsUEtPiCaUoqgA9gYRDs3vj1nolY=',
    goModHash: 'h1:G0fsKmG+P6ylD0r6N/KgQD/nWzgfnl8ZBcNLgcbrw8E=',
  },
  {
    path: 'github.com/charmbracelet/bubbles',
    version: 'v0.21.1-0.20250623103423-23b8fd6302d7',
    sourceHash: 'h1:JFgG/xnwFfbezlUnFMJy0nusZvytYysV4SCS2cYbvws=',
    goModHash: 'h1:ISC1gtLcVilLOf23wvTfoQuYbW2q0JevFxPfUzZ9Ybw=',
  },
  {
    path: 'github.com/charmbracelet/bubbletea',
    version: 'v1.3.10',
    sourceHash: 'h1:otUDHWMMzQSB0Pkc87rm691KZ3SWa4KUlvF9nRvCICw=',
    goModHash: 'h1:ORQfo0fk8U+po9VaNvnV95UPWA1BitP1E0N6xJPlHr4=',
  },
  {
    path: 'github.com/charmbracelet/colorprofile',
    version: 'v0.4.1',
    sourceHash: 'h1:a1lO03qTrSIRaK8c3JRxJDZOvhvIeSco3ej+ngLk1kk=',
    goModHash: 'h1:U1d9Dljmdf9DLegaJ0nGZNJvoXAhayhmidOdcBwAvKk=',
  },
  {
    path: 'github.com/charmbracelet/lipgloss',
    version: 'v1.1.1-0.20250404203927-76690c660834',
    sourceHash: 'h1:ZR7e0ro+SZZiIZD7msJyA+NjkCNNavuiPBLgerbOziE=',
    goModHash: 'h1:aKC/t2arECF6rNOnaKaVU6y4t4ZeHQzqfxedE/VkVhA=',
  },
  {
    path: 'github.com/charmbracelet/x/ansi',
    version: 'v0.11.4',
    sourceHash: 'h1:6G65PLu6HjmE858CnTUQY1LXT3ZUWwfvqEROLF8vqHI=',
    goModHash: 'h1:/5AZ+UfWExW3int5H5ugnsG/PWjNcSQcwYsHBlPFQN4=',
  },
  {
    path: 'github.com/charmbracelet/x/cellbuf',
    version: 'v0.0.14',
    sourceHash: 'h1:iUEMryGyFTelKW3THW4+FfPgi4fkmKnnaLOXuc+/Kj4=',
    goModHash: 'h1:P447lJl49ywBbil/KjCk2HexGh4tEY9LH0/1QrZZ9rA=',
  },
  {
    path: 'github.com/charmbracelet/x/exp/golden',
    version: 'v0.0.0-20241011142426-46044092ad91',
    sourceHash: 'h1:payRxjMjKgx2PaCWLZ4p3ro9y97+TVLZNaRZgJwSVDQ=',
    goModHash: 'h1:wDlXFlCrmJ8J+swcL/MnGUuYnqgQdW9rhSD61oNMb6U=',
  },
  {
    path: 'github.com/charmbracelet/x/term',
    version: 'v0.2.2',
    sourceHash: 'h1:xVRT/S2ZcKdhhOuSP4t5cLi5o+JxklsoEObBSgfgZRk=',
    goModHash: 'h1:kF8CY5RddLWrsgVwpw4kAa6TESp6EB5y3uxGLeCqzAI=',
  },
  {
    path: 'github.com/clipperhouse/displaywidth',
    version: 'v0.8.0',
    sourceHash: 'h1:/z8v+H+4XLluJKS7rAc7uHZTalT5Z+1430ld3lePSRI=',
    goModHash: 'h1:UpOXiIKep+TohQYwvAAM/VDU8v3Z5rnWTxiwueR0XvQ=',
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
    path: 'github.com/erikgeiser/coninput',
    version: 'v0.0.0-20211004153227-1c3628e74d0f',
    sourceHash: 'h1:Y/CXytFA4m6baUTXGLOoWe4PQhGxaX0KpnayAqC48p4=',
    goModHash: 'h1:vw97MGsxSvLiUE2X8qFplwetxpGLQrlU1Q9AUEIzCaM=',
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
    path: 'github.com/lucasb-eyer/go-colorful',
    version: 'v1.3.0',
    sourceHash: 'h1:2/yBRLdWBZKrf7gB40FoiKfAWYQ0lqNcbuQwVHXptag=',
    goModHash: 'h1:R4dSotOR9KMtayYi1e77YzuveK+i7ruzyGqttikkLy0=',
  },
  {
    path: 'github.com/mattn/go-isatty',
    version: 'v0.0.20',
    sourceHash: 'h1:xfD0iDuEKnDkl03q4limB+vH+GxLEtL/jb4xVJSWWEY=',
    goModHash: 'h1:W+V8PltTTMOvKvAeJH7IuucS94S2C6jfK/D7dTCTo3Y=',
  },
  {
    path: 'github.com/mattn/go-localereader',
    version: 'v0.0.1',
    sourceHash: 'h1:ygSAOl7ZXTx4RdPYinUpg6W99U8jWvWi9Ye2JC/oIi4=',
    goModHash: 'h1:8fBrzywKY7BI3czFoHkuzRoWE9C+EiG4R1k4Cjx5p88=',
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
    path: 'github.com/muesli/ansi',
    version: 'v0.0.0-20230316100256-276c6243b2f6',
    sourceHash: 'h1:ZK8zHtRHOkbHy6Mmr5D264iyp3TiX5OmNcI5cIARiQI=',
    goModHash: 'h1:CJlz5H+gyd6CUWT45Oy4q24RdLyn7Md9Vj2/ldJBSIo=',
  },
  {
    path: 'github.com/muesli/cancelreader',
    version: 'v0.2.2',
    sourceHash: 'h1:3I4Kt4BQjOR54NavqnDogx/MIoWBFa0StPA8ELUXHmA=',
    goModHash: 'h1:3XuTXfFS2VjM+HTLZY9Ak0l6eUKfijIfMUZ4EgX0QYo=',
  },
  {
    path: 'github.com/muesli/reflow',
    version: 'v0.3.0',
    sourceHash: 'h1:IFsN6K9NfGtjeggFP+68I4chLZV2yIKsXJFNZ+eWh6s=',
    goModHash: 'h1:pbwTDkVPibjO2kyvBQRBxTWEEGDGq0FlB1BIKtnHY/8=',
  },
  {
    path: 'github.com/muesli/termenv',
    version: 'v0.16.0',
    sourceHash: 'h1:S5AlUN9dENB57rsbnkPyfdGuWIlkmzJjbFf0Tf5FWUc=',
    goModHash: 'h1:ZRfOIKPFDYQoDFF4Olj7/QJbW60Ol/kL1pU3VfY/Cnk=',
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
    path: 'github.com/rivo/uniseg',
    version: 'v0.4.7',
    sourceHash: 'h1:WUdvkW8uEhrYfLC4ZzdpI2ztxP1I582+49Oc5Mq64VQ=',
    goModHash: 'h1:FN3SvrM+Zdj16jyLfmOkMNblXMcoc8DfTHruCPUcx88=',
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
    path: 'github.com/xo/terminfo',
    version: 'v0.0.0-20220910002029-abceb7e1c41e',
    sourceHash: 'h1:JVG44RsyaB9T2KIHavMF/ppJZNG9ZpyihvCd0w101no=',
    goModHash: 'h1:RbqR21r5mrJuqunuUZ/Dhy/avygyECGrLceyNeo4LiM=',
  },
  {
    path: 'golang.org/x/exp',
    version: 'v0.0.0-20231006140011-7918f672742d',
    sourceHash: 'h1:jtJma62tbqLibJ5sFQz8bKtEM8rJBtfilJ2qTU199MI=',
    goModHash: 'h1:ldy0pHrwJyGW56pPQzzkH36rKxoZW1tw7ZJpeKx+hdo=',
  },
  {
    path: 'golang.org/x/sys',
    version: 'v0.0.0-20210809222454-d867a43fc93e',
    sourceHash: null,
    goModHash: 'h1:oPkhp1MJrh7nUepCBck5+mAzfO9JrbApNNgaTdGDITg=',
  },
  {
    path: 'golang.org/x/sys',
    version: 'v0.6.0',
    sourceHash: null,
    goModHash: 'h1:oPkhp1MJrh7nUepCBck5+mAzfO9JrbApNNgaTdGDITg=',
  },
  {
    path: 'golang.org/x/sys',
    version: 'v0.40.0',
    sourceHash: 'h1:DBZZqJ2Rkml6QMQsZywtnjnnGvHza6BTfYFWY9kjEWQ=',
    goModHash: 'h1:OgkHotnGiDImocRcuBABYBEXf8A9a87e/uXjp9XT3ks=',
  },
  {
    path: 'golang.org/x/text',
    version: 'v0.33.0',
    sourceHash: 'h1:B3njUFyqtHDUI5jMn1YIr5B0IE2U0qck04r6d4KPAxE=',
    goModHash: 'h1:LuMebE6+rBincTi9+xWTY8TztLzKHc/9C1uBCG27+q8=',
  },
  {
    path: 'gopkg.in/check.v1',
    version: 'v0.0.0-20161208181325-20d25e280405',
    sourceHash: 'h1:yhCVgyC4o1eVCa2tZl7eS0r+SDo693bJlVdllGtEeKM=',
    goModHash: 'h1:Co6ibVJAznAaIkqp8huTwlJQCZ016jof/cbN4VW5Yz0=',
  },
  {
    path: 'gopkg.in/yaml.v3',
    version: 'v3.0.1',
    sourceHash: 'h1:fxVm/GzAzEWqLHuvctI91KS9hhNmmWOoWu0XTYJS7CA=',
    goModHash: 'h1:K4uyk7z7BCEPqu6E+C64Yfv1cQ7kz7rIZviUmN+EgEM=',
  },
];
