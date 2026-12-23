import type { PostmanAuthService } from '../services/postman-auth.service.js';
import type { PostmanCollectionAssemblerService } from '../services/postman-collection-assembler.service.js';
import type { PostmanEnvironmentService } from '../services/postman-environment.service.js';
import type { PostmanIdentityService } from '../services/postman-identity.service.js';
import type { PostmanMethodIndexService } from '../services/postman-method-index.service.js';
import type { PostmanRequestMatchService } from '../services/postman-request-match.service.js';

/**
 * The steps `postman generate` composes (F49, design §3.1), each narrowed to the members the use case calls, so a
 * spec passes a fake for any of them.
 */
export interface IPostmanGenerateSteps {
  /** Lists the SDK's kept methods and the WebSocket Notes (§3.2). */
  methodIndex: Pick<
    PostmanMethodIndexService,
    'listKeptMethods' | 'listBoundKeys' | 'listWebSocketDiagnostics'
  >;
  /** Lists the spec's operation keys and pairs each converter request with its methods (§3.4). */
  requestMatch: Pick<PostmanRequestMatchService, 'listSpecKeys' | 'pairRequests'>;
  /** Shapes the collection like the SDK (§3.3). */
  assembler: Pick<PostmanCollectionAssemblerService, 'assemble'>;
  /** Sets the collection's auth (design 2 §4.1–§4.2). */
  auth: Pick<PostmanAuthService, 'applyAuth'>;
  /** Builds the environment files (design 2 §4.3). */
  environment: Pick<PostmanEnvironmentService, 'buildEnvironments'>;
  /** Sets the stable IDs and serialises the files (§3.5). */
  identity: Pick<PostmanIdentityService, 'applyStableIds' | 'toCollectionFiles'>;
}
