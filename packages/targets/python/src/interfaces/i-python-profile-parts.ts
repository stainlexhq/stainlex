import type { PythonNamingOverrideService } from '../services/python-naming-override.service.js';
import type { PythonLanguageProfile } from '../services/python.language-profile.js';

/** The Python language profile, with the service it shares with the writer. */
export interface IPythonProfileParts {
  /** The profile. */
  profile: PythonLanguageProfile;
  /** Renames the models a `python` `type_name` renames, in the profile and the writer alike. */
  pythonNamingOverrideService: PythonNamingOverrideService;
}
