/** The file with the settings of the status page when `--config` is not given (F50, design appendix §B). */
export const statusDefaultConfigPath = 'status.yml';

/** The status database when `--state` is not given: the volume of the container (F50, design appendix §B). */
export const statusDefaultStatePath = '/state/status.sqlite';

/** The port of the admin when `--admin-port` is not given: the one `compose.yml` of `status init` sends it to. */
export const statusDefaultAdminPort = 8080;

/** The port for subscribers when `--subscriber-port` is not given (F50, design appendix §B). */
export const statusDefaultSubscriberPort = 8081;

/** The folder of `status preview` when `--out` is not given, in the folder where the command runs. */
export const statusDefaultPreviewFolder = 'status-preview';
