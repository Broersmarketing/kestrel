/**
 * Kestrel UI kit: accessible, themeable primitives every screen is assembled from.
 * Import from 'src/ui' (this file); do not deep-import component files.
 */

// Icons
export { Icon } from './Icon';
export type { IconProps } from './Icon';
export { ICON_NAMES } from './icons';
export type { IconName } from './icons';

// Actions
export { Button } from './Button';
export type { ButtonProps, ButtonSize, ButtonVariant } from './Button';
export { IconButton } from './IconButton';
export type { IconButtonProps } from './IconButton';

// Floating UI
export { Tooltip } from './Tooltip';
export type { TooltipProps, TooltipTriggerProps } from './Tooltip';
export { Popover } from './Popover';
export type { AnchorPoint, PopoverAnchor, PopoverApi, PopoverProps, PopoverTriggerProps } from './Popover';
export { Menu, MenuCheckboxItem, MenuGroup, MenuItem, MenuRadioItem, MenuSeparator, MenuSubmenu } from './Menu';
export type { MenuCheckboxItemProps, MenuGroupProps, MenuItemProps, MenuProps, MenuRadioItemProps, MenuSubmenuProps } from './Menu';
export { computePosition, parsePlacement } from './position';
export type { Align, Placement, PositionInput, PositionResult, Rect, Side } from './position';
export { Portal, PortalContainerContext, usePortalContainer } from './Portal';
export type { PortalProps } from './Portal';

// Modals
export { Dialog } from './Dialog';
export type { DialogProps } from './Dialog';
export { ConfirmDialog } from './ConfirmDialog';
export type { ConfirmDialogProps } from './ConfirmDialog';
export { Drawer } from './Drawer';
export type { DrawerProps } from './Drawer';
export { isModalOpen } from './layers';

// Navigation and choice
export { Tab, TabList, TabPanel, Tabs } from './Tabs';
export type { TabListProps, TabPanelProps, TabProps, TabsProps } from './Tabs';
export { SegmentedControl } from './SegmentedControl';
export type { SegmentOption, SegmentTone, SegmentedControlProps } from './SegmentedControl';

// Form fields
export { TextField } from './TextField';
export type { TextFieldProps } from './TextField';
export { NumberField } from './NumberField';
export type { NumberFieldProps } from './NumberField';
export { clampNumber, formatNumber, normalizeNumber, parseNumber, stepNumber } from './numberMath';
export type { NumberConstraints } from './numberMath';
export { Select } from './Select';
export type { SelectOption, SelectProps } from './Select';
export { Switch } from './Switch';
export type { SwitchProps } from './Switch';
export { Checkbox } from './Checkbox';
export type { CheckboxProps } from './Checkbox';
export { ColorSwatchPicker, colorName } from './ColorSwatchPicker';
export type { ColorSwatchPickerProps } from './ColorSwatchPicker';
export type { FieldLabelProps } from './Field';

// Status and feedback
export { Badge } from './Badge';
export type { BadgeProps, BadgeTone } from './Badge';
export { Kbd } from './Kbd';
export type { KbdProps } from './Kbd';
export { Spinner } from './Spinner';
export type { SpinnerProps } from './Spinner';
export { Skeleton } from './Skeleton';
export type { SkeletonProps } from './Skeleton';
export { EmptyState } from './EmptyState';
export type { EmptyStateAction, EmptyStateProps } from './EmptyState';
export { ErrorBoundary } from './ErrorBoundary';
export type { ErrorBoundaryProps } from './ErrorBoundary';
export { Toaster } from './Toaster';
export type { ToasterProps } from './Toaster';
export { MAX_VISIBLE_TOASTS, dismissToast, toast } from './toastStore';
export type { ToastAction, ToastOptions, ToastRecord, ToastTone } from './toastStore';

// Market values
export { PriceChange, priceDirection } from './PriceChange';
export type { PriceChangeProps, PriceDirection } from './PriceChange';
export { FlashValue } from './FlashValue';
export type { FlashValueProps } from './FlashValue';

// Layout helpers
export { VisuallyHidden } from './VisuallyHidden';
export type { VisuallyHiddenProps } from './VisuallyHidden';
export { Divider } from './Divider';
export type { DividerProps } from './Divider';
export { ScrollArea } from './ScrollArea';
export type { ScrollAreaProps } from './ScrollArea';

// Hooks and utilities
export {
  DESKTOP_QUERY,
  PHONE_QUERY,
  ariaKeyShortcut,
  formatHotkey,
  isApplePlatform,
  matchesHotkey,
  parseHotkey,
  useBreakpoint,
  useControllableState,
  useEvent,
  useFocusReturn,
  useHotkeys,
  useId,
  useMediaQuery,
  useOnClickOutside,
} from './hooks';
export type { Breakpoint, ControllableStateOptions, HotkeyBinding, HotkeyEventLike, ParsedHotkey, UseHotkeysOptions } from './hooks';
export { cx } from './cx';
export type { ClassValue } from './cx';
export { focusAndReveal, isTypingTarget, mergeProps, mergeRefs } from './dom';

// Dev-only visual QA page (mounted at ?gallery)
export { UiGallery } from './Gallery';
