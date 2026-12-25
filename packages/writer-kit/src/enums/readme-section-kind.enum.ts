/**
 * The kinds of section a README is made of. A target's language profile lists the ones its README
 * has, in its order (`ILanguageProfile.readmeSectionPlan`), and the artefacts package writes each one
 * for that target, leaving out a section the SDK has no feature for. Unconfirmed name.
 */
export enum ReadmeSectionKind {
  /** The title and the one-line description, with the documentation link unless the target gives it a section. */
  introduction = 'introduction',
  /** The link to the REST API documentation and `api.md`, for a target whose README gives it a section. */
  documentation = 'documentation',
  /** The MCP server's install buttons and a link to its package, for an SDK that ships one (F31). */
  mcpServer = 'mcpServer',
  /** The install command. */
  installation = 'installation',
  /** The import, the client and the headline call. */
  usage = 'usage',
  /** Running the program from a clone of its repository, for a target that is a program. */
  runningLocally = 'runningLocally',
  /** The environment variables a program reads. */
  environmentVariables = 'environmentVariables',
  /** The flags every command of a program takes. */
  globalFlags = 'globalFlags',
  /** Choosing how a file's content is sent, for a program that reads files into request fields. */
  fileEncoding = 'fileEncoding',
  /** Building a program against another version of the SDK it wraps. */
  sdkLinking = 'sdkLinking',
  /** Using the async client, and the faster HTTP backend it may take. */
  asyncUsage = 'asyncUsage',
  /** The types of requests and responses and the helpers the responses have. */
  usingTypes = 'usingTypes',
  /** Reading a streamed response, present when a method streams. */
  streaming = 'streaming',
  /** Writing parameters that are objects or arrays, present when a README example sets one. */
  nestedParams = 'nestedParams',
  /** How a request field is set, to send a zero value, `null` or a nonconforming value apart from an omitted one. */
  requestFields = 'requestFields',
  /** Writing a request field that is a union, for a target whose request unions have a form of their own. */
  requestUnions = 'requestUnions',
  /** Reading a response object's fields, and telling a `null` or missing one from a set one. */
  responseObjects = 'responseObjects',
  /** Reading a response field that is a union, for a target whose response unions have a form of their own. */
  responseUnions = 'responseUnions',
  /** The functional options a client or a request takes, for a target that has them. */
  requestOptions = 'requestOptions',
  /** Wrapping every request in a middleware, for a target that has them. */
  middleware = 'middleware',
  /** Passing a file to a method that takes one, present when a method uploads files. */
  fileUploads = 'fileUploads',
  /** The error classes and the status-to-class table. */
  errors = 'errors',
  /** The retry default and how to change it. */
  retries = 'retries',
  /** The timeout default and how to change it. */
  timeouts = 'timeouts',
  /** Reading every page of a list call, present when a method is paginated. */
  pagination = 'pagination',
  /** The heading that groups the sections about using the client beyond its methods. */
  advancedUsage = 'advancedUsage',
  /** Building a client with only some resources, present when tree-shaking is on. */
  treeShaking = 'treeShaking',
  /** Reading the raw response of a call. */
  rawResponses = 'rawResponses',
  /** The log level, the log environment variable and the logger. */
  logging = 'logging',
  /** Telling a field the API sent as null from one it left out. */
  nullOrMissing = 'nullOrMissing',
  /** Calling an endpoint that has no method. */
  undocumentedRequests = 'undocumentedRequests',
  /** Configuring the HTTP client. */
  httpAgent = 'httpAgent',
  /** Closing the client's HTTP connections. */
  httpResources = 'httpResources',
  /** Setting headers on every request. */
  defaultHeaders = 'defaultHeaders',
  /** Using the client in a browser. */
  browserSupport = 'browserSupport',
  /** Where the package's version is found. */
  versioning = 'versioning',
  /** The language and runtime versions the SDK supports. */
  requirements = 'requirements',
  /** The link to the repository's contributing guide, for a target whose README has the section. */
  contributing = 'contributing',
  /** The line that says what generated the SDK, when the config keeps it. */
  attribution = 'attribution',
}
