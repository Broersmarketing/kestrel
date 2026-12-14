import { formatBarTime } from '../../lib/format';
import { useChartStore } from '../../store';
import { Button, Icon, IconButton, Menu, MenuGroup, MenuRadioItem, Tooltip } from '../../ui';
import { REPLAY_SPEEDS, exitReplay, setReplayPlaying, setReplaySpeed, startReplayAtVisibleStart, startReplaySelection, stepReplay, useReplayStore } from './replay';
import './ReplayBar.css';

/**
 * Controls of a bar replay, in a strip under the chart while one is on: while choosing the
 * starting bar, a hint (with a keyboard-friendly "start at the left edge"); while replaying, play /
 * pause, one bar forward, the speed, the date of the newest revealed bar, a new starting point and
 * exit.
 */
export function ReplayBar() {
  const phase = useReplayStore((state) => state.phase);
  const playing = useReplayStore((state) => state.playing);
  const speed = useReplayStore((state) => state.speed);
  const index = useReplayStore((state) => state.index);
  const total = useReplayStore((state) => state.total);
  const barTime = useReplayStore((state) => state.barTime);
  const interval = useChartStore((state) => state.interval);
  if (phase === 'off') return null;

  return (
    <div className="k-replay" role="toolbar" aria-label="Bar replay">
      <span className="k-replay__title">
        <Icon name="replay" size={14} />
        Bar replay
      </span>
      {phase === 'select' ? (
        <>
          <span className="k-replay__hint" role="status">
            Click a bar on the chart to start the replay from it.
          </span>
          <Button size="sm" variant="ghost" onClick={startReplayAtVisibleStart}>
            Start at left edge
          </Button>
        </>
      ) : (
        <>
          <IconButton
            icon={playing ? 'pause' : 'play'}
            label={playing ? 'Pause' : 'Play'}
            size="sm"
            variant="secondary"
            disabled={index >= total - 1}
            onClick={() => setReplayPlaying(!playing)}
          />
          <IconButton icon="step-forward" label="Forward one bar" size="sm" disabled={index >= total - 1} onClick={() => stepReplay()} />
          <Menu
            label="Replay speed"
            trigger={
              <Tooltip content="Replay speed" describeChild={false}>
                <Button size="sm" variant="ghost" trailingIcon="chevron-down" aria-label={`Replay speed: ${speed} bars per second`}>
                  <span className="num">{speed}×</span>
                </Button>
              </Tooltip>
            }
          >
            <MenuGroup label="Bars per second">
              {REPLAY_SPEEDS.map((option) => (
                <MenuRadioItem key={option} checked={option === speed} onSelect={() => setReplaySpeed(option)}>
                  {option === 1 ? '1 bar per second' : `${option} bars per second`}
                </MenuRadioItem>
              ))}
            </MenuGroup>
          </Menu>
          <span className="k-replay__position num" aria-live="off">
            {barTime !== null ? formatBarTime(barTime, interval) : null}
            <span className="k-replay__count">
              {' '}
              · {total - 1 - index} {total - 1 - index === 1 ? 'bar' : 'bars'} ahead
            </span>
          </span>
          <Button size="sm" variant="ghost" leadingIcon="clock" onClick={startReplaySelection}>
            New start
          </Button>
        </>
      )}
      <Button size="sm" variant="ghost" leadingIcon="close" className="k-replay__exit" onClick={exitReplay}>
        Exit replay
      </Button>
    </div>
  );
}
