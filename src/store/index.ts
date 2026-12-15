/**
 * Public entry of the application state layer. The UI imports stores, hooks, selectors, services
 * and their types from here only.
 *
 * Prices that flow through these stores come from the data layer and may be delayed (see src/data).
 */

/* Results shared by store actions */
export type { ActionResult, Fail, Ok } from './result';

/* Watchlists */
export {
  MAX_WATCHLISTS,
  MAX_WATCHLIST_SYMBOLS,
  createDefaultWatchlists,
  isInList,
  resetWatchlistStore,
  selectActiveList,
  selectIsInList,
  useWatchlistStore,
} from './watchlistStore';
export type { Watchlist, WatchlistState } from './watchlistStore';

/* Chart */
export {
  DRAWING_HISTORY_LIMIT,
  resetChartStore,
  selectDrawings,
  selectSelectedDrawing,
  snapshotOf,
  useChartStore,
} from './chartStore';
export type { ChartData, ChartState, DrawingPatch, IndicatorPatch, RangeRequest } from './chartStore';
export {
  DEFAULT_CHART_TYPE,
  DEFAULT_DRAWING_STYLE,
  DEFAULT_INTERVAL,
  DEFAULT_SYMBOL,
  LINE_STYLES,
  MAX_DRAWINGS_PER_SYMBOL,
  MAX_INDICATORS,
  MAX_LINE_WIDTH,
  MAX_RECENT_SYMBOLS,
  MIN_LINE_WIDTH,
} from './sanitize';
export type { DrawingsBySymbol, LayoutSnapshot } from './sanitize';
export { rangePresetDef, rangePresetWindow } from './range';
export type { RangeWindow } from './range';

/* Pictures of image drawings */
export { PICTURE_BUDGET, pictureData } from './pictureStore';
export { dropUnusedPictures, keepPicture, picturesInUse } from './pictures';
export type { PictureHolder } from './pictures';

/* Pointer and toolbar preferences */
export { DEFAULT_FAVORITES, FAVORITE_IDS, resetToolsStore, sanitizeToolsPreferences, useToolsStore } from './toolsStore';
export type { BarPosition, FavoriteId, ToolsState } from './toolsStore';

/* Chart appearance and comparison symbols */
export {
  CANDLE_COLOR_KEYS,
  CANDLE_PRESETS,
  COMPARE_COLORS,
  MAX_COMPARE_SYMBOLS,
  compareColor,
  resetChartPrefsStore,
  sanitizeCandleColors,
  sanitizeChartPrefs,
  useChartPrefsStore,
} from './chartPrefsStore';
export type { ChartPrefsState } from './chartPrefsStore';

/* Drawing templates */
export {
  MAX_DRAWING_TEMPLATES,
  MAX_TEMPLATE_NAME,
  lookOf,
  lookPatch,
  resetDrawingTemplatesStore,
  sanitizeTemplates,
  templatesOf,
  useDrawingTemplatesStore,
} from './drawingTemplatesStore';
export type { DrawingLook, DrawingTemplate, DrawingTemplatesState } from './drawingTemplatesStore';

/* Price alerts */
export {
  ALERT_CONDITIONS,
  ALERT_CONDITION_LABELS,
  MAX_ALERTS,
  MAX_ALERT_MESSAGE,
  alertFires,
  describeAlert,
  resetAlertsStore,
  sanitizeAlerts,
  selectActiveAlertCount,
  useAlertsStore,
} from './alertsStore';
export type { AlertCondition, AlertDraft, AlertsState, PriceAlert } from './alertsStore';
export { onAlertTriggered, startAlertMonitoring } from './alerts';
export type { AlertListener } from './alerts';

/* Saved layouts */
export {
  MAX_LAYOUTS,
  captureSnapshot,
  isLayoutDirty,
  resetLayoutStore,
  selectActiveLayout,
  snapshotsEqual,
  useLayoutDirty,
  useLayoutStore,
} from './layoutStore';
export type { LayoutState, SavedLayout } from './layoutStore';

/* Paper trading */
export {
  onFill,
  onOrderEvent,
  resetTradingStore,
  selectFills,
  selectOrderHistory,
  selectPositions,
  selectTradedSymbols,
  selectWorkingOrders,
  toTradingState,
  useTradingStore,
} from './tradingStore';
export type { OrderEvent, PlaceOrderOutcome, TradingStoreState } from './tradingStore';
export { useAccountSummary, usePositionRows } from './tradingHooks';
export type { PositionRow } from './tradingHooks';
export {
  accountSummary,
  alignToTick,
  exposureIncrease,
  matchPrice,
  positionPnl,
  previewOrder,
  roundMoney,
  roundQty,
  roundTo,
  validateOrder,
} from './trading/engine';
export type { OrderContext } from './trading/engine';
export {
  MAX_FILL_HISTORY,
  MAX_ORDER_HISTORY,
  MAX_ORDER_QTY,
  MAX_WORKING_ORDERS,
  STARTING_CASH,
  TRADING_RULES,
} from './trading/rules';
export { ORDER_SIDES, ORDER_STATUSES, ORDER_TYPES, ORDER_TYPE_LABELS } from './trading/types';
export type {
  Account,
  AccountSummary,
  Fill,
  Order,
  OrderDraft,
  OrderError,
  OrderField,
  OrderPreview,
  OrderSide,
  OrderStatus,
  OrderType,
  OrderValidation,
  Position,
  PositionPnl,
  PriceAdjustment,
  QuoteMap,
  TradingState,
} from './trading/types';

/* Interface */
export {
  BOTTOM_PANEL_DEFAULT_HEIGHT,
  BOTTOM_PANEL_MAX_HEIGHT,
  BOTTOM_PANEL_MIN_HEIGHT,
  BOTTOM_PANEL_TABS,
  BOTTOM_PANEL_TAB_LABELS,
  DIALOG_NAMES,
  MOBILE_VIEWS,
  PALETTE_IDS,
  SIDEBAR_TABS,
  THEME_PREFERENCES,
  resetUiStore,
  useUiStore,
} from './uiStore';
export type {
  BottomPanelTab,
  DialogName,
  MobileView,
  OrderTicketPrefill,
  PaletteId,
  SidebarTab,
  ThemePreference,
  UiState,
} from './uiStore';
export { applyTheme, resolveTheme, systemPrefersDark, useResolvedTheme } from './theme';
export type { ResolvedTheme } from './theme';

/* Quotes */
export { QUOTE_TICK_MS, getLatestQuote, subscribeQuotes, useQuote, useQuotes } from './quotes';
export type { QuoteListener } from './quotes';

/* Services and persistence */
export { startOrderMatching, startServices } from './services';
export { resetAllData } from './reset';
export { STORAGE_PREFIX, clearPersistedData } from './storage';
export { MAX_NAME_LENGTH } from './validate';
