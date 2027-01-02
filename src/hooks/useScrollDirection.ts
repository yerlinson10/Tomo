import { type RefObject, useEffect, useRef, useState } from "react";

export interface ScrollState {
  scrolled: boolean;
  scrollingDown: boolean;
}

/**
 * Detecta si el contenedor hizo scroll (> 4px) y si el usuario está bajando o subiendo.
 * Ideal para cabeceras con borde reactivo y FABs que se ocultan al bajar.
 */
export function useScrollDirection(ref: RefObject<HTMLElement | null>): ScrollState {
  const [state, setState] = useState<ScrollState>({
    scrolled: false,
    scrollingDown: false,
  });
  const lastYRef = useRef(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const onScroll = () => {
      const y = el.scrollTop;
      const scrolled = y > 4;
      const delta = y - lastYRef.current;

      setState((prev) => {
        let scrollingDown = prev.scrollingDown;
        if (y <= 16) {
          scrollingDown = false;
        } else if (delta > 8) {
          scrollingDown = true;
        } else if (delta < -8) {
          scrollingDown = false;
        }
        if (prev.scrolled === scrolled && prev.scrollingDown === scrollingDown) {
          return prev;
        }
        return { scrolled, scrollingDown };
      });

      lastYRef.current = y;
    };

    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [ref]);

  return state;
}
