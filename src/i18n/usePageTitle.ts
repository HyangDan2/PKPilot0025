import { useEffect } from 'react';

/** Keeps the browser tab title in the selected language. */
export function usePageTitle(title: string): void {
  useEffect(() => {
    document.title = title;
  }, [title]);
}
