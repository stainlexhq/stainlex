import type { InstatusWorld } from '../../packages/status-server/src/test-support/instatus-world.spec-support.js';
import { MemberRole } from '../../packages/status-server/src/enums/member-role.enum.js';
import { OldSubscriberChoice } from '../../packages/status-server/src/enums/old-subscriber-choice.enum.js';
import { signInWithLink } from './status-access-doors.ts';
import { type IAdminState, plain } from './status-access-screens.ts';
import type { AdminVisitor } from './status-access-visitor.ts';

/** The form for the key of Instatus. */
const startPath = '/import?from=instatus';

/** Goes to the screen, and makes sure that it shows what it should. */
async function openImport(visitor: AdminVisitor, selector: string): Promise<void> {
  await visitor.open('/import');
  await visitor.requireSight(selector);
}

/** Stops a reading at the public page of Instatus. @returns what lets it go on to its end. */
async function holdReading(world: InstatusWorld): Promise<() => Promise<void>> {
  const { images } = world;
  const fetchAtOnce = images.fetch.bind(images);
  let letGo = (): void => undefined;
  const gate = new Promise<void>((resolve) => (letGo = resolve));
  let reading: Promise<unknown> = Promise.resolve();
  await new Promise<void>((resolve) => {
    images.fetch = async (request): ReturnType<typeof fetchAtOnce> => {
      resolve();
      await gate;
      return fetchAtOnce(request);
    };
    reading = world.read();
  });
  return async () => {
    letGo();
    await reading;
  };
}

/**
 * Lists the screens of an import from Instatus in their order, from the choice of the service to the report (F50, task 1910). It needs a
 * database without a page.
 *
 * @param world - the import, whose waits take no time. Its account has people.
 * @returns the states.
 */
export function listImportStates(world: InstatusWorld): IAdminState[] {
  let finishReading = (): Promise<void> => Promise.resolve();
  return [
    {
      name: 'Import, the services',
      visit: async (visitor): Promise<void> => {
        await signInWithLink(world.access, visitor, MemberRole.owner);
        await openImport(visitor, 'a[href*="from=instatus"]');
      },
    },
    plain('Import, the key of Instatus', startPath),
    {
      name: 'Import, the key of Instatus, with errors',
      visit: async (visitor): Promise<void> => {
        await visitor.open(startPath);
        await visitor.submit('.form-send button', { apiKey: ' ' });
        await visitor.requireSight('.field-error');
      },
    },
    {
      name: 'Import, while it is read',
      visit: async (visitor): Promise<void> => {
        finishReading = await holdReading(world);
        await openImport(visitor, '[data-live]');
      },
    },
    {
      name: 'Import, what comes over, and the question',
      visit: async (visitor): Promise<void> => {
        await finishReading();
        await openImport(visitor, '[name="oldSubscribers"]');
      },
    },
    {
      name: 'Import, the report',
      visit: async (visitor): Promise<void> => {
        await world.importAll(OldSubscriberChoice.keep);
        await openImport(visitor, 'a[href="/import?again=yes"]');
      },
    },
  ];
}
