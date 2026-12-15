import { useLayoutEffect, useRef } from 'react';
import type { RefObject } from 'react';

/**
 * Lets a section of a scrolling page arrive as it comes into view: the element gets
 * `data-reveal="pending"` while it is below the fold and `data-reveal="shown"` once it enters,
 * and the stylesheet eases between the two (home.css).
 *
 * The motion says "this is the next part", once. What is already on screen when the page opens is
 * never hidden, and without IntersectionObserver (old browsers, tests) nothing is: the content is
 * simply there.
 */
export function useReveal<T extends HTMLElement>(): RefObject<T | null> {
  const ref = useRef<T | null>(null);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || typeof IntersectionObserver !== 'function') return;
    // Below the fold when the page opens? Only then is there something to reveal.
    if (element.getBoundingClientRect().top < window.innerHeight * 0.92) return;
    element.dataset.reveal = 'pending';
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        element.dataset.reveal = 'shown';
        observer.disconnect();
      },
      // Any part of it, a little above the bottom edge: also true for the last thing on a page.
      { root: element.closest('.k-page'), rootMargin: '0px 0px -40px 0px', threshold: 0 },
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
      delete element.dataset.reveal;
    };
  }, []);

  return ref;
}
