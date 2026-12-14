import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { formatMoney } from '../../lib/format';
import { STARTING_CASH, TRADING_RULES, selectWorkingOrders, useTradingStore, useUiStore } from '../../store';
import type { BottomPanelTab } from '../../store';
import { Badge, Button, ConfirmDialog, Drawer, Icon, IconButton, Menu, MenuItem, Popover, Tab, TabList, TabPanel, Tabs, cx } from '../../ui';
import { AccountSummary } from './AccountSummary';
import { HistoryTable } from './HistoryTable';
import { OrderTicket } from './OrderTicket';
import { OrdersTable, OrdersToolbar } from './OrdersTable';
import { PositionsTable } from './PositionsTable';
import { tableDensity, ticketFitsInline, ticketSlotSize } from './panelLayout';
import type { PanelNotice, TableDensity } from './tableParts';
import { useElementWidth } from './useElementWidth';
import './TradingPanel.css';

/**
 * Paper trading: account summary, order ticket (market / limit / stop, buy / sell), open positions,
 * working orders and fill history, plus account reset. Clearly labelled as pretend money.
 * Self-contained (trading store + quotes). Fills its parent and scrolls internally.
 *
 * `variant`:
 *  - 'dock'  — wide and short (desktop / tablet bottom panel): tables on the left, ticket on the
 *              right when there is room, otherwise the ticket opens from a "New order" button.
 *  - 'stack' — narrow and tall (phone "Trade" view): ticket first, then tabs for the tables.
 */
export interface TradingPanelProps {
  variant?: 'dock' | 'stack';
}

/** Tabs of the tables area (the interface store's panel tabs without the ticket). */
type TableTab = Exclude<BottomPanelTab, 'ticket'>;

/** How long an inline notice stays before it clears itself. */
const NOTICE_MS = 8000;

function isTableTab(value: string): value is TableTab {
  return value === 'positions' || value === 'orders' || value === 'history';
}

/** See {@link TradingPanelProps}. */
export function TradingPanel({ variant = 'dock' }: TradingPanelProps) {
  const stack = variant === 'stack';
  const titleId = useId();
  const [rootRef, rootWidth] = useElementWidth<HTMLElement>();
  const [tablesRef, tablesWidth] = useElementWidth<HTMLDivElement>();

  // The dock decides where the ticket goes only once it knows its width (before first paint), so
  // a ticket is never mounted in the wrong place and a pending prefill reaches the right one.
  const measured = rootWidth !== undefined;
  const ticketInline = stack || (measured && ticketFitsInline(rootWidth));
  const drawerMode = !stack && measured && !ticketInline;
  const density: TableDensity = stack ? 'cards' : tableDensity(tablesWidth);

  /* ---------- Tabs (shared with the interface store so the shell can deep-link) ---------- */
  const storeTab = useUiStore((state) => state.bottomPanelTab);
  const [lastTableTab, setLastTableTab] = useState<TableTab>(storeTab === 'ticket' ? 'positions' : storeTab);
  if (storeTab !== 'ticket' && storeTab !== lastTableTab) setLastTableTab(storeTab);
  const tab: TableTab = storeTab === 'ticket' ? lastTableTab : storeTab;

  const positionCount = useTradingStore((state) => Object.keys(state.positions).length);
  const workingCount = useTradingStore((state) => selectWorkingOrders(state).length);
  const fillCount = useTradingStore((state) => state.fills.length);

  /* ---------- Ticket drawer (dock too narrow for the ticket column) ---------- */
  const [drawerOpen, setDrawerOpen] = useState(false);
  if (!drawerMode && drawerOpen) setDrawerOpen(false);
  const hasPrefill = useUiStore((state) => state.orderTicketPrefill !== null);
  const previousTab = useRef(storeTab);
  const quantityRef = useRef<HTMLInputElement | null>(null);

  // A prefill, or the shell switching to the ticket tab, means "show me the ticket".
  useEffect(() => {
    const switchedToTicket = storeTab === 'ticket' && previousTab.current !== 'ticket';
    previousTab.current = storeTab;
    if (!drawerMode) return;
    if (hasPrefill || switchedToTicket) setDrawerOpen(true);
    // A ticket tab left over from an earlier layout must not pop a drawer open on its own, but it
    // has to be left, or the next request for the ticket would not be a change.
    else if (storeTab === 'ticket' && !drawerOpen) useUiStore.getState().setBottomPanelTab(tab);
  }, [drawerMode, drawerOpen, hasPrefill, storeTab, tab]);

  const closeDrawer = (): void => {
    setDrawerOpen(false);
    // Leave the ticket tab so the next request for it is seen as a change.
    const ui = useUiStore.getState();
    if (ui.bottomPanelTab === 'ticket') ui.setBottomPanelTab(tab);
  };

  /* ---------- Inline notices ---------- */
  const [notice, setNotice] = useState<(PanelNotice & { id: number }) | null>(null);
  const showNotice = useCallback((next: PanelNotice): void => {
    setNotice((previous) => ({ ...next, id: (previous?.id ?? 0) + 1 }));
  }, []);
  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(null), NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);

  /* ---------- Account actions ---------- */
  const [showClosed, setShowClosed] = useState(false);
  const [confirm, setConfirm] = useState<'cancel-all' | 'reset' | null>(null);

  const cancelAll = (): void => {
    const cancelled = useTradingStore.getState().cancelAllOrders();
    setConfirm(null);
    showNotice({
      tone: 'info',
      text: cancelled === 0 ? 'There were no working orders to cancel.' : `${cancelled} working ${cancelled === 1 ? 'order' : 'orders'} cancelled.`,
    });
  };

  const requestCancelAll = (): void => {
    // One order needs no second question; several are worth a confirmation.
    if (workingCount > 1) setConfirm('cancel-all');
    else cancelAll();
  };

  const resetAccount = (): void => {
    useTradingStore.getState().resetAccount();
    setConfirm(null);
    showNotice({ tone: 'info', text: `Paper account reset. Cash is back to ${formatMoney(STARTING_CASH)}.` });
  };

  const ordersToolbar = (
    <OrdersToolbar showClosed={showClosed} onShowClosedChange={setShowClosed} workingCount={workingCount} onCancelAll={requestCancelAll} />
  );
  const toolbarInTabBar = density !== 'cards';

  return (
    <section
      ref={rootRef}
      className={cx('k-trade', `k-trade--${variant}`)}
      data-variant={variant}
      data-ticket={stack ? 'stacked' : ticketInline ? 'inline' : 'drawer'}
      data-ticket-size={!stack && ticketInline && rootWidth !== undefined ? ticketSlotSize(rootWidth) : undefined}
      data-density={density}
      aria-labelledby={titleId}
    >
      <header className="k-trade__header">
        <div className="k-trade__title">
          <h2 id={titleId} className="k-trade__heading">
            Paper trading
          </h2>
          <Badge tone="warn" icon="wallet">
            Pretend money
          </Badge>
        </div>
        <AccountSummary layout={stack ? 'grid' : 'row'} className="k-trade__summary" />
        <div className="k-trade__actions">
          {drawerMode ? (
            <Button variant="primary" size="sm" leadingIcon="plus" onClick={() => setDrawerOpen(true)}>
              New order
            </Button>
          ) : null}
          <Popover
            trigger={<IconButton icon="info" label="How paper trading works" />}
            placement="bottom-end"
            aria-label="How paper trading works"
            className="k-trade__rules"
          >
            <h3 className="k-trade__rules-title">How paper trading works</h3>
            <ol className="k-trade__rules-list">
              {TRADING_RULES.map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ol>
          </Popover>
          <Menu label="Paper account actions" placement="bottom-end" trigger={<IconButton icon="more" label="Paper account actions" />}>
            <MenuItem icon="close" disabled={workingCount === 0} onSelect={requestCancelAll}>
              Cancel all working orders
            </MenuItem>
            <MenuItem icon="refresh" destructive onSelect={() => setConfirm('reset')}>
              Reset paper account…
            </MenuItem>
          </Menu>
        </div>
      </header>

      <div className="k-trade__body">
        {stack ? (
          <div className="k-trade__ticket">
            <OrderTicket />
          </div>
        ) : null}

        <div ref={tablesRef} className="k-trade__tables">
          <Tabs
            className="k-trade__tabs"
            value={tab}
            onValueChange={(value) => {
              if (isTableTab(value)) useUiStore.getState().setBottomPanelTab(value);
            }}
          >
            <div className="k-trade__tabbar">
              <TabList aria-label="Positions, orders and history" className="k-trade__tablist">
                <Tab value="positions" count={positionCount}>
                  Positions
                </Tab>
                <Tab value="orders" count={workingCount}>
                  Orders
                </Tab>
                <Tab value="history" count={fillCount}>
                  History
                </Tab>
              </TabList>
              {tab === 'orders' && toolbarInTabBar ? <div className="k-trade__tabtools">{ordersToolbar}</div> : null}
            </div>

            <div className="k-trade__notice" role="status" aria-live="polite" data-tone={notice?.tone}>
              {notice ? (
                <p key={notice.id} className="k-trade__notice-line">
                  <Icon name={notice.tone === 'warn' ? 'warning' : 'info'} size={14} />
                  <span className="k-trade__notice-text">{notice.text}</span>
                  <IconButton icon="close" size="sm" label="Dismiss message" onClick={() => setNotice(null)} />
                </p>
              ) : null}
            </div>

            <TabPanel value="positions" className="k-trade__panel">
              <PositionsTable density={density} onNotice={showNotice} />
            </TabPanel>
            <TabPanel value="orders" className="k-trade__panel">
              {toolbarInTabBar ? null : <div className="k-trade__paneltools">{ordersToolbar}</div>}
              <OrdersTable density={density} showClosed={showClosed} onNotice={showNotice} />
            </TabPanel>
            <TabPanel value="history" className="k-trade__panel">
              <HistoryTable density={density} />
            </TabPanel>
          </Tabs>
        </div>

        {!stack && ticketInline ? (
          <div className="k-trade__ticket">
            <OrderTicket hideHeading />
          </div>
        ) : null}
      </div>

      <Drawer open={drawerMode && drawerOpen} onClose={closeDrawer} title="Order ticket" initialFocusRef={quantityRef} className="k-trade__drawer">
        <OrderTicket hideHeading quantityRef={quantityRef} />
      </Drawer>

      <ConfirmDialog
        open={confirm === 'cancel-all'}
        title="Cancel all working orders?"
        message={`This cancels all ${workingCount} working orders in the paper account. Open positions are not affected.`}
        confirmLabel="Cancel all orders"
        cancelLabel="Keep orders"
        danger
        onConfirm={cancelAll}
        onCancel={() => setConfirm(null)}
      />
      <ConfirmDialog
        open={confirm === 'reset'}
        title="Reset paper account?"
        message={`This erases every open position, every working order and the whole order and fill history, and returns cash to the starting balance of ${formatMoney(STARTING_CASH)}. It cannot be undone.`}
        confirmLabel="Reset account"
        danger
        onConfirm={resetAccount}
        onCancel={() => setConfirm(null)}
      />
    </section>
  );
}
