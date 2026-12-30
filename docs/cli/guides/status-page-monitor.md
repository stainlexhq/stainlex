---
title: From a failing check to an incident
description: "Connect stainlex monitor to your stainlex status page: which check watches which component, how a failure becomes a draft, how to publish it, and how to let it publish by itself."
order: 17
group: Guides
---

# From a failing check to an incident

[`stainlex monitor`](../quickstarts/monitor.md) can tell the admin which checks fail. The admin reads the monitor's [history](monitor-history-and-dashboard.md) once a minute, and shows how each check is doing beside the component that it watches. When one keeps failing, it prepares an incident for you.

## Connect your monitor

**The monitor's history is never public.** It holds a file, the status feed, that names your checks and your hosts. Keep it in a private folder or bucket of its own, and never in the page's. The admin refuses a history that is inside the page's store.

### The monitor in your compose file

`compose.yml` runs a monitor already. Let it keep a history, and let the admin read it. Add this to `status.yml`:

```yaml
monitorHistory: /monitor
```

Add the marked lines to `compose.yml`:

```yaml
services:
  status:
    volumes:
      - ./status.yml:/work/status.yml:ro
      - status-state:/state
      - monitor-state:/monitor:ro # add this
  monitor:
    environment: # add this
      STAINLEX_MONITOR_HISTORY: /state # and this
```

Then start both again:

```sh
$ docker compose up -d
```

### A monitor that runs somewhere else

Name the store that its `--history` names, and give the admin a key that may only read it:

```yaml
monitorHistory: s3://acme-monitor
```

Several monitors make a list. The history can be in an S3 store, a store like it, Cloud Storage or a folder. **A history in Cloudflare D1 has no feed to read.** On Cloudflare Workers, [keep it in an R2 bucket](monitor-history-and-dashboard.md#choose-a-store) instead.

### Say which check watches what

In the admin, open a component. Under **Checks that watch this**, tick its checks and press **Save the checks**. If no checks are listed, wait a minute: the feed is written by the next run of the monitor and read once a minute. A monitor before stainlex 0.4.3 writes no feed.

## What happens when a check fails

1. **It fails once.** Nothing happens. One bad run is often an accident.
2. **It keeps failing:** every run for two minutes or longer, or four of its last ten runs. The admin prepares a **draft** of an incident and tells your [`teamAlerts`](status-page-hosting.md#hear-of-trouble-yourself) which check fails, with a link to the draft. With a check that runs every minute, that is three to four minutes after the first failure.
3. **Readers see nothing yet.** Your team is told again after 10, 30 and 60 minutes.
4. **You decide.** Open the draft from the alert, or from Home under **Waiting for you**. It shows what readers would see.

| You press | Then |
|---|---|
| **Publish** | It is on the page in about a minute |
| **Change the text** | You say it in your own words first |
| **Dismiss** | It stays off the page, and no new draft comes until the checks have passed and fail again |

The draft says "We are looking into a problem with" and the names of the components. It never names a check, an address or an error, because readers would see it. Write what your readers notice in its place, if you know it.

If all the checks of a component fail, the draft says major outage. If some fail, it says partial outage. If they are only slow, it says degraded performance. You can choose another status for a single check, beside it on the component.

### When it is over

A failure is over when no check has failed for five minutes and each has passed twice.

- **You had published it.** The incident stays open, and your team is told that all checks pass. A person resolves it, because only a person knows that it is over. The incident has a ready text for that.
- **Nobody had published it.** The draft is withdrawn, and your team is told. You can still publish it as a past incident.

### During planned downtime

Failing checks prepare no draft for a component under maintenance. If they still fail five minutes after the end, they do.

### When the monitor goes silent

The status page changes nothing then, because silence does not mean that your product is down. Your team is told, and Home says so.

## Publish without asking

You can let a component publish its incidents by itself. This is off until you turn it on, for one component at a time:

1. Open the component in the admin. It needs at least one check.
2. Under **When its checks fail**, turn on **Publish without asking** and press **Save**.

From then on:

- A failure goes on the page before anybody has read it, with the fixed text and the name of the component. When the checks pass again, the incident is resolved in the same way. Your team is told both times.
- **Once somebody changes the incident, it is theirs.** Nothing more happens to it by itself.
- **There is a brake.** After three such incidents of one component in a day, new failures wait as drafts until midnight, on the clock of the page. Your team is told why. So a check that comes and goes does not fill your page.

Turn it on only for a component whose checks you trust. A wrong check then tells your readers something that is not true.

## See also

- [Host your status page](status-page-hosting.md)
- [`stainlex monitor`](../quickstarts/monitor.md), and [writing steps and assertions](../../agents/monitor.md)
- [`status serve`](../commands/status-serve.md): every rule
