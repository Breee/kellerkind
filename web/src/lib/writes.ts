import { errorMessage } from './api'
import { reportWriteError, notifyLocalWrite } from '@/replica/sync'

// Every inventory write is local-first; the queue drains asynchronously.
export async function runWrite(write: () => Promise<unknown>): Promise<string | null> {
  try {
    await write()
    await notifyLocalWrite()
    return null
  } catch (error) {
    reportWriteError(error)
    return errorMessage(error)
  }
}
