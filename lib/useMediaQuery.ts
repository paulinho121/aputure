import { useEffect, useState } from 'react';

/** `true` enquanto a tela casa com a media query (ex.: '(min-width: 1024px)'). */
export const useMediaQuery = (query: string): boolean => {
  const get = () => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(query).matches : false);
  const [matches, setMatches] = useState(get);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const onChange = () => setMatches(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [query]);
  return matches;
};

/** Tela larga (lista ao lado do detalhe): o mesmo ponto de corte `lg` do Tailwind. */
export const useIsDesktop = () => useMediaQuery('(min-width: 1024px)');
