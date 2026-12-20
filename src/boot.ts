// The single-file app and its two local workers share exactly one copy of
// the encoders. Only the page initializes the UI, wallet and network clients.
import { compressV3, compressV4, type Batch } from './safe'

if (typeof document === 'undefined') {
  self.onmessage = ({ data }: MessageEvent<{ version: 3 | 4; batch: Batch }>) => {
    self.postMessage(data.version === 3 ? compressV3(data.batch) : compressV4(data.batch))
  }
  self.postMessage('ready')
} else {
  void import('./app')
}
