/** SQL for the states in which an incident at Statuspage is open. */
export const openIncidentStatesSql = "'investigating', 'identified', 'monitoring'";

/** SQL for the states in which a maintenance at Statuspage is going on. */
export const runningMaintenanceStatesSql = "'in_progress', 'verifying'";

/** SQL for whether anything was ever said about an incident or a maintenance, besides a postmortem. Without, it stays behind. */
export const hasUpdatesSql = `EXISTS (SELECT 1 FROM json_each(documentJson, '$.incident_updates') AS written
      WHERE written.value ->> 'status' <> 'postmortem')`;
