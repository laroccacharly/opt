// The UI polls instead of listening for pushes.
export const POLL_INTERVAL = "2 seconds"
export const QUERY_STALE_TIME = "0 millis"
export const JOBS_QUERY_DEBOUNCE = "250 millis"

export const CHART_HEIGHT = 220
export const DEFAULT_CHART_WIDTH = 560
// Below this width, the chart uses the compact font size.
export const COMPACT_CHART_WIDTH = 360
export const CHART_FONT_SIZE = 11
export const COMPACT_CHART_FONT_SIZE = 10
export const CHART_MARGIN_TOP = 16
export const CHART_MARGIN_RIGHT = 12
export const CHART_MARGIN_BOTTOM = 42
export const CHART_MIN_MARGIN_LEFT = 42
export const TICK_LABEL_GAP = 8
export const AXIS_TITLE_GAP = 10
export const OUTER_LEFT_PAD = 6
export const X_LABEL_OFFSET = 16
export const X_AXIS_TITLE_BOTTOM_PAD = 5
export const BAND_PADDING = 0.16
export const TARGET_TICKS = 4
export const MIN_X_LABEL_GAP = 6
// Slightly conservative em-width estimates for sans-serif digits and labels without measuring the DOM.
export const Y_CHAR_WIDTH_RATIO = 0.62
export const X_CHAR_WIDTH_RATIO = 0.58
export const TANSTACK_BAR_INSET = 4
// Box plot marks: whisker caps as a share of the band, and the stroke of the median and mean lines.
export const BOX_WHISKER_CAP_SPAN = 0.3
export const BOX_STAT_LINE_WIDTH = 3
// Light enough that the median line stays readable across the box.
export const BOX_FILL_OPACITY = 0.35

// Same spacing as TanStack Charts' tooltip placement.
export const TOOLTIP_EDGE_MARGIN = 8
export const TOOLTIP_ANCHOR_GAP = 10
