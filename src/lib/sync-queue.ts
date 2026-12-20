export type QueueTask<T> = () => Promise<T>;

export type SyncQueueOptions = {
  maxAttempts?: number;
  retryDelayMs?: number;
  sleep?: (milliseconds: number) => Promise<void>;
};

type QueueItem<T> = {
  task: QueueTask<T>;
  maxAttempts: number;
  retryDelayMs: number;
  sleep: (milliseconds: number) => Promise<void>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
};

const defaultSleep = (milliseconds: number) => new Promise<void>((resolve) => {
  window.setTimeout(resolve, milliseconds);
});

/**
 * Cola FIFO de escrituras. Una sola operación se ejecuta a la vez para no
 * saturar Apps Script ni reordenar cambios enviados desde este dispositivo.
 */
export function createSyncQueue() {
  const pending: QueueItem<unknown>[] = [];
  let running = false;

  async function drain() {
    if (running) return;
    running = true;
    while (pending.length > 0) {
      const item = pending.shift()!;
      let attempt = 0;
      try {
        while (true) {
          attempt += 1;
          try {
            item.resolve(await item.task());
            break;
          } catch (error) {
            if (attempt >= item.maxAttempts) {
              item.reject(error);
              break;
            }
            await item.sleep(item.retryDelayMs * 2 ** (attempt - 1));
          }
        }
      } catch (error) {
        item.reject(error);
      }
    }
    running = false;
  }

  function enqueue<T>(task: QueueTask<T>, options: SyncQueueOptions = {}): Promise<T> {
    const maxAttempts = Math.max(1, Math.floor(options.maxAttempts ?? 4));
    const retryDelayMs = Math.max(0, Math.floor(options.retryDelayMs ?? 500));
    const sleep = options.sleep ?? defaultSleep;
    return new Promise<T>((resolve, reject) => {
      pending.push({ task, maxAttempts, retryDelayMs, sleep, resolve: resolve as (value: unknown) => void, reject });
      void drain();
    });
  }

  return {
    enqueue,
    get size() {
      return pending.length + (running ? 1 : 0);
    },
  };
}
