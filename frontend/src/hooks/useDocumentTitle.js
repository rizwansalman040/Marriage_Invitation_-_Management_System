import { useEffect } from 'react';
import { env } from '../config/env';

/** Sets the browser tab title to "<title> · <app name>". */
export default function useDocumentTitle(title) {
  useEffect(() => {
    document.title = title ? `${title} · ${env.APP_NAME}` : env.APP_NAME;
  }, [title]);
}
