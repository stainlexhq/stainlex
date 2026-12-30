/** What a metric is: `Metric` of the [REST API reference](https://developer.statuspage.io/) (raw 18). */
export interface IStatuspageMetric {
  id: string;
  metrics_provider_id: string;
  metric_identifier: string;
  name: string;
  display: boolean;
  tooltip_description: string | null;
  suffix: string | null;
  y_axis_min: number | null;
  y_axis_max: number | null;
  y_axis_hidden: boolean;
  decimal_places: number;
  most_recent_data_at: string | null;
  backfilled: boolean;
  created_at: string;
  updated_at: string;
}
