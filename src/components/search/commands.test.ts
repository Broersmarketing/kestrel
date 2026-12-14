import { resetChartStore, resetUiStore, useChartStore, useUiStore } from '../../store';
import { buildCommands, filterCommands } from './commands';

vi.mock('../../data', async () => (await import('../../store/testing/fakeData')).fakeDataModule);

beforeEach(() => {
  localStorage.clear();
  resetChartStore();
  resetUiStore();
});

describe('Quick search commands', () => {
  it('have unique ids and cover the chart toolbar actions', () => {
    const commands = buildCommands('desktop');
    expect(new Set(commands.map((command) => command.id)).size).toBe(commands.length);
    for (const id of ['compare', 'alerts', 'replay', 'chart-settings', 'screenshot', 'fullscreen', 'interval-4h', 'type-line']) {
      expect(commands.some((command) => command.id === id)).toBe(true);
    }
  });

  it('match every word of the query against label, group and keywords', () => {
    const commands = buildCommands('desktop');
    expect(filterCommands(commands, 'interval 4').map((command) => command.id)).toEqual(['interval-4h']);
    expect(filterCommands(commands, 'SCREENSHOT').map((command) => command.id)).toEqual(['screenshot', 'screenshot-copy']);
    expect(filterCommands(commands, '   ')).toHaveLength(commands.length);
    expect(filterCommands(commands, 'no such thing')).toEqual([]);
  });

  it('run their action', () => {
    const commands = buildCommands('desktop');
    commands.find((command) => command.id === 'interval-1h')?.run();
    expect(useChartStore.getState().interval).toBe('1h');
    commands.find((command) => command.id === 'alerts')?.run();
    expect(useUiStore.getState().alertsOpen).toBe(true);
  });
});
