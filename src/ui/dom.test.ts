import { composeHandlers, focusAndReveal, focusElement, getTabbable, idSafe, isTypingTarget, mergeProps, mergeRefs } from './dom';

describe('getTabbable', () => {
  it('lists tabbable descendants in DOM order and skips hidden, inert and disabled ones', () => {
    const root = document.createElement('div');
    root.innerHTML = `
      <button id="a">A</button>
      <button id="b" disabled>B</button>
      <a id="c" href="#x">C</a>
      <div hidden><button id="d">D</button></div>
      <div inert><input id="e" /></div>
      <span id="f" tabindex="0">F</span>
      <span id="g" tabindex="-1">G</span>
      <input id="h" type="hidden" />
      <select id="i"></select>
    `;
    expect(getTabbable(root).map((el) => el.id)).toEqual(['a', 'c', 'f', 'i']);
  });
});

describe('focusElement and focusAndReveal', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  });

  it('focus a connected element and ignore null or detached nodes', () => {
    const button = document.createElement('button');
    document.body.appendChild(button);
    focusElement(button);
    expect(document.activeElement).toBe(button);

    const detached = document.createElement('button');
    expect(() => focusElement(detached)).not.toThrow();
    expect(() => focusElement(null)).not.toThrow();
    expect(() => focusAndReveal(detached)).not.toThrow();
    expect(() => focusAndReveal(undefined)).not.toThrow();
    expect(document.activeElement).toBe(button);
  });

  it('focusAndReveal scrolls the element into its scroll container when the platform can', () => {
    const button = document.createElement('button');
    document.body.appendChild(button);
    // jsdom has no scrollIntoView: focusing must still work.
    focusAndReveal(button);
    expect(document.activeElement).toBe(button);

    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    focusAndReveal(button);
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' });
    expect(scrollIntoView.mock.instances[0]).toBe(button);
  });
});

describe('mergeRefs', () => {
  it('assigns object refs, calls callback refs and skips undefined', () => {
    const object = { current: null as HTMLElement | null };
    const callback = vi.fn();
    const merged = mergeRefs<HTMLElement>(object, undefined, callback);
    const node = document.createElement('div');
    merged(node);
    expect(object.current).toBe(node);
    expect(callback).toHaveBeenCalledWith(node);
    merged(null);
    expect(object.current).toBeNull();
  });
});

describe('composeHandlers', () => {
  it('runs the caller first and skips the built-in handler after preventDefault', () => {
    const order: string[] = [];
    const ours = (): void => {
      order.push('ours');
    };
    composeHandlers<{ defaultPrevented: boolean }>(() => order.push('theirs'), ours)({ defaultPrevented: false });
    expect(order).toEqual(['theirs', 'ours']);

    order.length = 0;
    const event = { defaultPrevented: false };
    composeHandlers<{ defaultPrevented: boolean }>((e) => {
      e.defaultPrevented = true;
    }, ours)(event);
    expect(order).toEqual([]);

    composeHandlers<{ defaultPrevented: boolean }>(undefined, ours)({ defaultPrevented: false });
    expect(order).toEqual(['ours']);
  });
});

describe('mergeProps', () => {
  it('chains handlers child-first, joins class names and lets other injected values win', () => {
    const calls: string[] = [];
    const own = {
      id: 'own',
      title: 'kept',
      className: 'a',
      onClick: () => calls.push('own'),
      onFocus: () => calls.push('own-focus'),
    };
    const merged = mergeProps(own, {
      id: 'injected',
      title: undefined,
      className: 'b',
      'aria-expanded': true,
      onClick: () => calls.push('injected'),
      onKeyDown: () => calls.push('key'),
      ref: () => calls.push('ref'),
    }) as typeof own & { 'aria-expanded'?: boolean; onKeyDown?: () => void; ref?: unknown };

    expect(merged.id).toBe('injected');
    expect(merged.title).toBe('kept');
    expect(merged.className).toBe('a b');
    expect(merged['aria-expanded']).toBe(true);
    expect(merged.ref).toBeUndefined();
    expect(merged.onFocus).toBe(own.onFocus);

    (merged.onClick as unknown as (event: { defaultPrevented: boolean }) => void)({ defaultPrevented: false });
    expect(calls).toEqual(['own', 'injected']);
    merged.onKeyDown?.();
    expect(calls).toEqual(['own', 'injected', 'key']);
    // The original object is not mutated.
    expect(own.className).toBe('a');
  });

  it('lets the child veto an injected handler', () => {
    const injected = vi.fn();
    const merged = mergeProps(
      {
        onClick: (event: { defaultPrevented: boolean }) => {
          event.defaultPrevented = true;
        },
      },
      { onClick: injected },
    );
    merged.onClick({ defaultPrevented: false });
    expect(injected).not.toHaveBeenCalled();
  });
});

describe('isTypingTarget', () => {
  it('is true for text-like inputs, textareas, selects and contenteditable regions only', () => {
    const make = (html: string): Element => {
      const host = document.createElement('div');
      host.innerHTML = html;
      return host.firstElementChild as Element;
    };
    expect(isTypingTarget(make('<input />'))).toBe(true);
    expect(isTypingTarget(make('<input type="search" />'))).toBe(true);
    expect(isTypingTarget(make('<textarea></textarea>'))).toBe(true);
    expect(isTypingTarget(make('<select></select>'))).toBe(true);
    expect(isTypingTarget(make('<div contenteditable="true"></div>'))).toBe(true);
    expect(isTypingTarget(make('<div contenteditable="true"><b>x</b></div>').firstElementChild)).toBe(true);

    expect(isTypingTarget(make('<input type="checkbox" />'))).toBe(false);
    expect(isTypingTarget(make('<input type="range" />'))).toBe(false);
    expect(isTypingTarget(make('<button></button>'))).toBe(false);
    expect(isTypingTarget(make('<div contenteditable="false"></div>'))).toBe(false);
    expect(isTypingTarget(document)).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});

describe('idSafe', () => {
  it('replaces characters that are unsafe in ids', () => {
    expect(idSafe('1D / close:price')).toBe('1D___close_price');
    expect(idSafe('already-safe_1')).toBe('already-safe_1');
  });
});
