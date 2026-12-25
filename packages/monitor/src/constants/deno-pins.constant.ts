import { denoPinnedVersion } from '@stainlex/writer-kit';

import type { IDenoPins } from '../interfaces/i-deno-pins.js';

/**
 * The pinned Deno release, the four vendored script libraries and their full `deno.lock` (R2, R-18).
 *
 * @remarks
 * One copy, read by `stainlex monitor setup`, `tools/seed-deno.mjs` (which writes `lock` into its scratch directory
 * and runs `deno cache --frozen`) and the daemon image. `lock` is Deno 2.9.8's own `deno.lock` from one real
 * `pnpm seed:deno`-style run over the four libraries, copied verbatim and never hand-written: the integrity of every
 * package of the 11-package closure is Deno's recorded value, and each library's equals its pin. Changing a library
 * or the Deno version means regenerating it (an unfrozen `deno cache --no-config --lock=deno.lock`) and pasting the
 * result here; the CI seed key includes it, so the change re-seeds.
 */
export const denoPins: IDenoPins = {
  version: denoPinnedVersion,
  releaseUrl: 'https://github.com/denoland/deno/releases/download/v2.9.8',
  platforms: [
    {
      platform: 'win32',
      arch: 'x64',
      asset: 'deno-x86_64-pc-windows-msvc.zip',
      sha256: 'cba84b26e0df5ae7f74fc66b86a95b866872a86292ebd84fa1e959927edd93bf',
    },
    {
      platform: 'linux',
      arch: 'x64',
      asset: 'deno-x86_64-unknown-linux-gnu.zip',
      sha256: 'e890975bc2549807bbcc0b584ffafda72cc7c93349dd99c80483dd784f6c4609',
    },
    {
      platform: 'darwin',
      arch: 'arm64',
      asset: 'deno-aarch64-apple-darwin.zip',
      sha256: '9f0bf660393da2eaff044cdc7444cb08c73f235849b61d224d825a194ce7c98e',
    },
    {
      platform: 'darwin',
      arch: 'x64',
      asset: 'deno-x86_64-apple-darwin.zip',
      sha256: '4b2f5edd2639b7470f034238b321d7002d8dfb4726d8558f52c17afac370eb2c',
    },
  ],
  libraries: [
    {
      specifier: 'npm:chai@4.3.8',
      integrity:
        'sha512-vX4YvVVtxlfSZ2VecZgFUTU5qPCYsobVI2O9FmwEXBhDigYGQA6jRXCycIs1yJnnWbZ6/+a2zNIF5DfVCcJBFQ==',
    },
    {
      specifier: 'npm:moment@2.29.4',
      integrity:
        'sha512-5LC9SOxjSc2HF6vO2CyuTDNivEdoz2IvyJJGj6X8DJ0eFyfszE0QiEd+iXmBvUP3WHxSjFH/vIsA0EN00cgr8w==',
    },
    {
      specifier: 'npm:underscore@1.13.6',
      integrity:
        'sha512-+A5Sja4HP1M08MaXya7p5LvjuM7K6q/2EaC0+iovj/wOcMsTzMvDFbasi/oSapiwOlt252IqsKqPjCl7huKS0A==',
    },
    {
      specifier: 'npm:crypto-js@4.2.0',
      integrity:
        'sha512-KALDyEYgpY+Rlob/iriUtjV6d5Eq+Y191A5g4UqLAi8CyGP9N1+FdVbkc1SxKc2r4YAYqG8JzO2KGL+AizD70Q==',
    },
  ],
  lock: {
    version: '5',
    specifiers: {
      'npm:chai@4.3.8': '4.3.8',
      'npm:crypto-js@4.2.0': '4.2.0',
      'npm:moment@2.29.4': '2.29.4',
      'npm:underscore@1.13.6': '1.13.6',
    },
    npm: {
      'assertion-error@1.1.0': {
        integrity:
          'sha512-jgsaNduz+ndvGyFt3uSuWqvy4lCnIJiovtouQN5JZHOKCS2QuhEdbcQHFhVksz2N2U9hXJo8odG7ETyWlEeuDw==',
      },
      'chai@4.3.8': {
        integrity:
          'sha512-vX4YvVVtxlfSZ2VecZgFUTU5qPCYsobVI2O9FmwEXBhDigYGQA6jRXCycIs1yJnnWbZ6/+a2zNIF5DfVCcJBFQ==',
        dependencies: [
          'assertion-error',
          'check-error',
          'deep-eql',
          'get-func-name',
          'loupe',
          'pathval',
          'type-detect',
        ],
      },
      'check-error@1.0.3': {
        integrity:
          'sha512-iKEoDYaRmd1mxM90a2OEfWhjsjPpYPuQ+lMYsoxB126+t8fw7ySEO48nmDg5COTjxDI65/Y2OWpeEHk3ZOe8zg==',
        dependencies: ['get-func-name'],
      },
      'crypto-js@4.2.0': {
        integrity:
          'sha512-KALDyEYgpY+Rlob/iriUtjV6d5Eq+Y191A5g4UqLAi8CyGP9N1+FdVbkc1SxKc2r4YAYqG8JzO2KGL+AizD70Q==',
        deprecated: true,
      },
      'deep-eql@4.1.4': {
        integrity:
          'sha512-SUwdGfqdKOwxCPeVYjwSyRpJ7Z+fhpwIAtmCUdZIWZ/YP5R9WAsyuSgpLVDi9bjWoN2LXHNss/dk3urXtdQxGg==',
        dependencies: ['type-detect'],
      },
      'get-func-name@2.0.2': {
        integrity:
          'sha512-8vXOvuE167CtIc3OyItco7N/dpRtBbYOsPsXCz7X/PMnlGjYjSGuZJgM1Y7mmew7BKf9BqvLX2tnOVy1BBUsxQ==',
      },
      'loupe@2.3.7': {
        integrity:
          'sha512-zSMINGVYkdpYSOBmLi0D1Uo7JU9nVdQKrHxC8eYlV+9YKK9WePqAlL7lSlorG/U2Fw1w0hTBmaa/jrQ3UbPHtA==',
        dependencies: ['get-func-name'],
      },
      'moment@2.29.4': {
        integrity:
          'sha512-5LC9SOxjSc2HF6vO2CyuTDNivEdoz2IvyJJGj6X8DJ0eFyfszE0QiEd+iXmBvUP3WHxSjFH/vIsA0EN00cgr8w==',
      },
      'pathval@1.1.1': {
        integrity:
          'sha512-Dp6zGqpTdETdR63lehJYPeIOqpiNBNtc7BpWSLrOje7UaIsE5aY92r/AunQA7rsXvet3lrJ3JnZX29UPTKXyKQ==',
      },
      'type-detect@4.1.0': {
        integrity:
          'sha512-Acylog8/luQ8L7il+geoSxhEkazvkslg7PSNKOX59mbB9cOveP5aq9h74Y7YU8yDpJwetzQQrfIwtf4Wp4LKcw==',
      },
      'underscore@1.13.6': {
        integrity:
          'sha512-+A5Sja4HP1M08MaXya7p5LvjuM7K6q/2EaC0+iovj/wOcMsTzMvDFbasi/oSapiwOlt252IqsKqPjCl7huKS0A==',
      },
    },
  },
};
