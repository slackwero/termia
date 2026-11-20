/// <reference types="vite/client" />

import type { TermiaApi } from '../../shared/api'

declare global {
  interface Window {
    termia: TermiaApi
  }
}
