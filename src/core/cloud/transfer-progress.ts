// The progress of one save to the cloud or one download from it, told as a copy after every change.

import type { CloudProgress } from '../../shared/cloud'

export class TransferProgress {
  constructor(
    private readonly progress: CloudProgress,
    private readonly to: ((progress: CloudProgress) => void) | undefined
  ) {}

  tell(): void {
    this.to?.({ ...this.progress })
  }

  /** A new step, with the totals when they are known only now. */
  step(step: CloudProgress['step'], totals: Partial<Pick<CloudProgress, 'totalBytes' | 'totalFiles'>> = {}): void {
    Object.assign(this.progress, totals, { step })
    this.tell()
  }

  add(done: { bytes?: number; files?: number }): void {
    this.progress.doneBytes += done.bytes ?? 0
    this.progress.doneFiles += done.files ?? 0
    this.tell()
  }
}
