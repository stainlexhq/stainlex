import type { IPythonRuntimeLeg } from '../interfaces/i-python-runtime-leg.js';
import { ryeDevLockPackages } from './rye-dev-lock.constant.js';

/**
 * The leg the conformance driver runs on when none is named: the highest Python the seed installs,
 * with Pydantic v2 (F22 acceptance 1, leg 1; M5 task 424).
 */
export const defaultPythonRuntimeLeg: IPythonRuntimeLeg = {
  pythonVersion: '3.14',
  pydanticMajor: 2,
};

/**
 * The requirement each Pydantic major adds to the SDK's install, so the offline resolver cannot pick
 * the other major from the wheelhouse, which holds both (`tools/seeds/python-wheels.txt`).
 */
export const pydanticMajorRequirements: Readonly<
  Record<IPythonRuntimeLeg['pydanticMajor'], string>
> = {
  1: 'pydantic<2',
  2: 'pydantic>=2',
};

/**
 * The Pydantic major `requirements-dev.lock` pins (both of its forms pin the same version, task 1353): a leg on
 * this major installs the locked Pydantic outside a checkout, and only a leg on the other major replaces the
 * lock's pin with its own requirement (M18 task 1355, fix round 1).
 */
export const lockedPydanticMajor = Number(
  ryeDevLockPackages.find(({ name }) => name === 'pydantic')?.version.split('.')[0],
);
