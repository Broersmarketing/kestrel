import type { HTMLAttributes, ReactNode, Ref } from 'react';
import { Button } from './Button';
import { cx } from './cx';
import { Icon } from './Icon';
import type { IconName } from './icons';
import './EmptyState.css';

/** A button described by data, for {@link EmptyState} actions. */
export interface EmptyStateAction {
  label: string;
  onClick: () => void;
  icon?: IconName;
}

/** Props for {@link EmptyState}. */
export interface EmptyStateProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title'> {
  /** Illustrative icon above the title. */
  icon?: IconName;
  /** Short statement of the situation, e.g. "No open positions". */
  title: ReactNode;
  /** One or two sentences on why it is empty and what to do next. */
  description?: ReactNode;
  /** Main next step, rendered as a primary button. */
  action?: EmptyStateAction;
  /** Alternative step, rendered as a ghost button. */
  secondaryAction?: EmptyStateAction;
  /** 'danger' is for failures (pair with a retry action); it is announced as an alert. Default 'neutral'. */
  tone?: 'neutral' | 'danger';
  /** 'sm' fits narrow side panels; 'md' is for main areas. Default 'md'. */
  size?: 'sm' | 'md';
  /** Extra custom actions rendered after the buttons. */
  children?: ReactNode;
  ref?: Ref<HTMLDivElement>;
}

/**
 * Centred placeholder for an empty list, no search results, or a failed panel. Always says what
 * happened and, where possible, offers the next action.
 */
export function EmptyState({ icon, title, description, action, secondaryAction, tone = 'neutral', size = 'md', className, children, ref, ...rest }: EmptyStateProps) {
  const hasActions = Boolean(action || secondaryAction || children);
  return (
    <div ref={ref} role={tone === 'danger' ? 'alert' : undefined} className={cx('k-empty', `k-empty--${size}`, `k-empty--${tone}`, className)} {...rest}>
      {icon ? (
        <span className="k-empty__icon" aria-hidden="true">
          <Icon name={icon} size={size === 'sm' ? 20 : 24} />
        </span>
      ) : null}
      <p className="k-empty__title">{title}</p>
      {description ? <p className="k-empty__description">{description}</p> : null}
      {hasActions ? (
        <div className="k-empty__actions">
          {action ? (
            <Button variant="primary" size={size === 'sm' ? 'sm' : 'md'} leadingIcon={action.icon} onClick={action.onClick}>
              {action.label}
            </Button>
          ) : null}
          {secondaryAction ? (
            <Button variant="ghost" size={size === 'sm' ? 'sm' : 'md'} leadingIcon={secondaryAction.icon} onClick={secondaryAction.onClick}>
              {secondaryAction.label}
            </Button>
          ) : null}
          {children}
        </div>
      ) : null}
    </div>
  );
}
