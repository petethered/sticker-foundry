import type { IcolorApi } from '../shared/api'

declare global {
  interface Window {
    icolor: IcolorApi
  }
}
