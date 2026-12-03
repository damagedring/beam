// @ts-check

/** @typedef {{read(video: HTMLVideoElement): string, dispose(): void}} CameraDecoder */
/** @typedef {(value: string, time: number) => string} ScanGate */

/**
 * A session owns only the resources it acquired, including resources that arrive after close.
 * @param {string} scope
 * @param {'environment' | 'user'} facing
 * @param {ScanGate} select
 */
export function createCameraSession(scope, facing, select) {
  const lifetime = new AbortController();
  /** @type {MediaStream | undefined} */
  let stream;
  /** @type {CameraDecoder | undefined} */
  let decoder;
  /** @type {Map<'frame' | 'feedback', number>} */
  const timers = new Map();

  return {
    scope, facing, select, signal: lifetime.signal,
    /** @param {MediaStream} acquired */
    useStream(acquired) {
      if (lifetime.signal.aborted) {
        acquired.getTracks().forEach(track => track.stop());
        return false;
      }
      stream = acquired;
      return true;
    },
    /** @param {CameraDecoder} acquired */
    useDecoder(acquired) {
      if (lifetime.signal.aborted) {
        acquired.dispose();
        return false;
      }
      decoder = acquired;
      return true;
    },
    /** @param {HTMLVideoElement} video */
    read(video) { return decoder?.read(video) ?? ''; },
    /** @param {'frame' | 'feedback'} kind @param {() => void} action @param {number} delay */
    schedule(kind, action, delay) {
      if (lifetime.signal.aborted) return;
      clearTimeout(timers.get(kind));
      timers.set(kind, setTimeout(() => {
        timers.delete(kind);
        action();
      }, delay));
    },
    close() {
      lifetime.abort();
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
      stream?.getTracks().forEach(track => track.stop());
      stream = undefined;
      decoder?.dispose();
      decoder = undefined;
    },
  };
}
