import type { IDoctorAdvice } from '../interfaces/i-doctor-finding.js';

/** How the server is started, with the `compose.yml` of `status init`. */
const startCommand = '`docker compose up -d`';

/** How a change of `status.yml` or `.env` gets to the server. */
export const restartText = `then start the server again with ${startCommand}.`;

/** The words of `status doctor` about the host, the admin and the stores (F50, design part 3 §16.1). */
export const doctorWords = {
  config: {
    name: 'The settings in status.yml',
    nextStep: `Correct it in status.yml, or in .env when it is about a variable, ${restartText}`,
  },
  database: {
    name: 'The database',
    nextStep:
      'If the server has never run, start it. Else give the right file with --state, or put a backup in its place with `stainlex status restore <file>`.',
    notReadable: {
      problem: 'This could not be looked up, because the database cannot be opened.',
      nextStep: 'First do what is said about the database, then run doctor again.',
    },
  },
  disk: {
    name: 'The disk of the database',
    nextStep: 'Look whether the folder of the database is there, and may be read.',
    low: (freeMegabytes: number): IDoctorAdvice => ({
      problem: `Only ${String(freeMegabytes)} MB are free on the disk of the database. When it is full, nothing can be saved or published from the admin.`,
      nextStep: 'Free some space, or give the server a larger disk.',
    }),
    network: (kind: string): IDoctorAdvice => ({
      problem: `The database is on a network disk (${kind}). It can be damaged there, because SQLite's log does not work over a network.`,
      nextStep:
        'Stop the server, move the file to a disk of the server itself, and start it again.',
    }),
  },
  work: {
    name: 'What the server does by itself',
    nextStep: 'Run doctor again. If it fails again, look at the log of the server.',
    publishing: (since: string, reason: string | null): IDoctorAdvice => ({
      problem: `Publishing has failed since ${since}, so readers see an older page.${reason === null ? '' : ` ${reason}`}`,
      nextStep:
        'First do what is said about the public store. The server tries again every minute.',
    }),
    part: (label: string, since: string): IDoctorAdvice => ({
      problem: `${label} has not worked since ${since}.`,
      nextStep: 'The log of the server says why: `docker compose logs status`.',
    }),
  },
  admin: {
    name: 'The admin and its sign-in page',
    nextStep: 'Run doctor again. If it fails again, look at the log of the server.',
    down: (reason: string, lastSeen: string | null): IDoctorAdvice => ({
      problem: `The server does not run, or cannot be reached: the admin does not answer (${reason}).${lastSeen === null ? '' : ` It last looked after the page at ${lastSeen}.`} The page stays up, but nobody can change it in the admin.`,
      nextStep: `Start the server with ${startCommand}. If it runs, look at \`docker compose logs status\`.`,
    }),
    hidden: (address: string, reason: string): IDoctorAdvice => ({
      problem: `The server works, but ${address} does not lead to it from this machine (${reason}).`,
      nextStep:
        'Check that the DNS record of this name points at your proxy, and that the proxy sends it to port 8080 of the server.',
    }),
    onlyHere: (address: string): IDoctorAdvice => ({
      problem: `The server works. ${address} could not be tried, because only the machine itself can open it, and a container cannot.`,
      nextStep: 'Open it in a browser on the machine.',
    }),
    idle: {
      problem:
        'The server answers, but it has not finished its work in the last three minutes, so the page is not kept up to date.',
      nextStep:
        'If it has just started, wait a minute and run doctor again. Else look at `docker compose logs status`.',
    },
    noOwner: {
      problem: 'Nobody can sign in yet, because the admin has no owner.',
      nextStep:
        'Make a link for yourself: `docker compose exec status stainlex status sign-in-link --email <your address>`',
    },
    noSignIn: (address: string, reason: string): IDoctorAdvice => ({
      problem: `The admin answers, but its sign-in page ${address} does not open (${reason}).`,
      nextStep: 'Let the proxy in front of the admin pass every path on, not only some.',
    }),
  },
  proxy: {
    name: 'The proxies in front of the admin',
    nextStep: 'Run doctor again.',
    notTrusted: (isSeen: boolean): IDoctorAdvice => ({
      problem: `${isSeen ? 'Requests to the admin come through a proxy, with the header X-Forwarded-For' : 'The address of the admin is https, which a proxy in front of it answers'}, but trustedProxies in status.yml is 0. So everybody seems to have the one address of the proxy, and shares one limit for signing in.`,
      nextStep: `Set trustedProxies in status.yml to the number of proxies in front of the admin, 1 for the one in compose.yml, ${restartText}`,
    }),
    fewer: (expected: number, arrived: number): IDoctorAdvice => ({
      problem: `trustedProxies in status.yml is ${String(expected)}, but ${arrived === 0 ? 'no address arrives' : `only ${String(arrived)} ${arrived === 1 ? 'address arrives' : 'addresses arrive'}`} in the header X-Forwarded-For. So the server takes a proxy for the person behind it, and many people can share one limit for signing in.`,
      nextStep: `If a CDN or another proxy is in front of the one in compose.yml, tell that one which addresses it may trust: the guide "Host your status page" has the lines, under "Behind a CDN or another proxy". If there are fewer proxies, lower trustedProxies, ${restartText}`,
    }),
  },
  clock: {
    name: 'The clock of this machine',
    nextStep: 'Run doctor again.',
    wrong: (minutes: number, isAhead: boolean): IDoctorAdvice => ({
      problem: `The clock of this machine is about ${String(minutes)} ${minutes === 1 ? 'minute' : 'minutes'} ${isAhead ? 'ahead of' : 'behind'} that of the server of your page. Times on the page, planned downtime and sign-in depend on it.`,
      nextStep:
        'Let the machine set its clock by itself, with NTP. On most Linux servers: `timedatectl set-ntp true`',
    }),
    unknown: {
      problem: 'The clock could not be compared, because the public address gave no time.',
      nextStep: 'First do what is said about the public address, then run doctor again.',
    },
  },
  pageStore: {
    name: (address: string): string => `The public store ${address}`,
    nextStep:
      'Check the name of the bucket, and that its key may read, write, list and delete in it. Its variables are STAINLEX_STATUS_S3_*.',
    noConditions:
      'Publish to a store that supports conditional writes, such as Amazon S3 or Cloudflare R2: `stainlex status publish --to <store>`, and change publishTo.',
  },
  backupStore: {
    name: (address: string): string => `The store of the backups ${address}`,
    noName: 'The store of the backups',
    missing: {
      problem:
        'status.yml has no backupTo, so there is no backup of your incidents, people and settings. If the disk is lost, so are they.',
      nextStep: `Set backupTo in status.yml to a private store with a key of its own, ${restartText}`,
    },
    otherText: 'The store gave back something else than was written to it.',
    nextStep:
      'Check the name of the bucket, and that its key may read, write, list and delete in it. Its variables are STAINLEX_STATUS_BACKUP_S3_*.',
  },
  lastBackup: {
    name: 'The last backup',
    none: {
      problem: 'There is no backup of this page yet.',
      nextStep:
        'If the server has just started, wait a minute and run doctor again. Else make one now, and read what it says: `docker compose exec status stainlex status backup`',
    },
    old: (madeAt: string, hours: number): IDoctorAdvice => ({
      problem: `The last backup is ${String(hours)} hours old, of ${madeAt}. The server makes one at least once a day.`,
      nextStep:
        'Make one now, and read what it says: `docker compose exec status stainlex status backup`. Then look at `docker compose logs status`.',
    }),
    notReadable: {
      problem: 'This was not checked, because the store of the backups cannot be read.',
      nextStep: 'First do what is said about the store of the backups, then run doctor again.',
    },
  },
  drill: {
    name: 'The last drill',
    never: 'Nobody has rehearsed how to write to the page without the admin.',
    old: (days: number, at: string): string =>
      `The last drill was ${String(days)} days ago, on ${at}. A key or a habit can be gone by now.`,
    why: 'In an outage of the admin that is the only way to tell your readers anything.',
    nextStep: (address: string): string =>
      `Run this where you would be in an outage, with the key of the store. Readers see nothing of it: \`stainlex status publish --without-admin --drill --store ${address}\``,
    notReadable: 'First do what is said about the public store, then run doctor again.',
  },
  conflicts: {
    name: 'Changes made without the admin',
    waiting: (count: number, described: readonly string[], adminUrl: string): IDoctorAdvice => ({
      problem: `${String(count)} ${count === 1 ? 'change' : 'changes'} made without the admin did not fit, and a person must decide. ${described.join(' ')}${count > described.length ? ` There are ${String(count - described.length)} more.` : ''}`,
      nextStep: `Look at each in the admin, and decide: ${adminUrl}/log`,
    }),
    one: (seenAt: string, reason: string | null): string =>
      reason === null ? `Found ${seenAt}.` : `Found ${seenAt}: ${reason}`,
  },
  linkedPages: {
    name: 'The listed status pages',
    silent: (count: number, described: readonly string[]): IDoctorAdvice => ({
      problem: `${String(count)} of the listed status pages ${count === 1 ? 'gives' : 'give'} no state. ${described.join(' ')}${count > described.length ? ` There are ${String(count - described.length)} more.` : ''}`,
      nextStep:
        'Open the page in a browser. If it has moved, change its address in the list. If it stays without a state, make it a link only.',
    }),
  },
  anyStore: {
    halfKey: `Set both variables in .env, ${restartText}`,
    onlyFromGoogle:
      'Better move to an S3 or Cloudflare R2 store. Until then, keep a way to run commands on a machine of Google.',
  },
  feed: {
    name: (address: string): string => `The monitor's news in ${address}`,
    nextStep:
      "Check the name of the store, and that its key may read and list in it. Its variables are the monitor's own, STAINLEX_MONITOR_S3_*.",
    quiet:
      'Look whether the monitor runs, and at its log: `docker compose logs monitor`. Its --history must name this store.',
    location: (location: string, problem: string): IDoctorAdvice => ({
      problem: `The news of the location ${location} cannot be read: ${problem}.`,
      nextStep: 'Run the same version of stainlex for the monitor and for the status page.',
    }),
  },
  openFeed: {
    name: "The monitor's news without a key",
    nextStep: 'Run doctor again.',
    open: (address: string): IDoctorAdvice => ({
      problem: `Anybody can read the monitor's news at ${address}, without a key. It names your checks and your hosts.`,
      nextStep:
        "Make the store of the monitor's history private: take away public access to its bucket, and give it no web address.",
    }),
  },
  providers: {
    name: 'The providers of the page and the admin',
    nextStep: 'Run doctor again. If it fails again, check the DNS server of this machine.',
    page: 'The page',
    admin: 'The admin',
    shared: (
      [what, host]: readonly [string, string],
      dnsNames: readonly string[],
      networkNames: readonly string[],
    ): IDoctorAdvice => ({
      problem: [
        `${what}, ${host}, does not stand apart from your product.`,
        ...(dnsNames.length === 0 ? [] : [`It has the DNS provider of ${dnsNames.join(', ')}.`]),
        ...(networkNames.length === 0
          ? []
          : [`It is in the same network as ${networkNames.join(', ')}.`]),
        'When that provider fails, both are gone at once.',
      ].join(' '),
      nextStep: `Move ${host} to a provider that your product does not use, for its DNS too.`,
    }),
    unknown: (hosts: readonly string[]): IDoctorAdvice => ({
      problem: `The DNS did not answer for ${hosts.join(', ')}, so it was not compared.`,
      nextStep: 'Run doctor again. If it fails again, check the DNS server of this machine.',
    }),
  },
  notMade: 'This was not checked, because the public store cannot be read.',
  noFeed: {
    problem: 'This was not checked, because no news of the monitor could be read.',
    nextStep: "First do what is said about the monitor's news, then run doctor again.",
  },
};
