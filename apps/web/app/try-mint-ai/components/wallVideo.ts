import {
  SAMPLE_MS,
  SCAN_MS,
  WallScanSelector,
  scanAdvice,
} from '@mintenance/shared/wall-scan/wallScan';

export type WallFrame = { file: File; time: number };

interface ScanHandlers {
  progress: (seconds: number, message: string) => void;
  review: (frames: WallFrame[]) => void;
  error: (message: string) => void;
}

function encode(canvas: HTMLCanvasElement, time: number) {
  return new Promise<WallFrame>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) return reject(new Error('Encoding failed'));
        const file = new File([blob], 'wall-' + time + '.jpg', {
          type: 'image/jpeg',
        });
        resolve({ file, time });
      },
      'image/jpeg',
      0.9
    );
  });
}

// Hold only the current winners. No MediaRecorder, audio track or network request.
export function startWallVideo(
  video: HTMLVideoElement,
  clip: File | undefined,
  handlers: ScanHandlers
) {
  const selector = new WallScanSelector();
  const small = document.createElement('canvas');
  small.width = small.height = 160;
  const ctx = small.getContext('2d', { willReadFrequently: true });
  const slots: { canvas: HTMLCanvasElement; time: number }[] = [];
  let stream: MediaStream | undefined;
  let url: string | undefined;
  let interval: number | undefined;
  let closed = false;
  let cancelled = false;
  let next = 0;
  let started = 0;
  let lastProgress = 0;
  let previous = -1;
  const startup = window.setTimeout(failed, 20000);

  function release() {
    if (closed) return;
    closed = true;
    window.clearTimeout(startup);
    window.clearInterval(interval);
    video.onended = video.onerror = null;
    stream?.getTracks().forEach((track) => track.stop());
    video.pause();
    video.srcObject = null;
    video.removeAttribute('src');
    video.load();
    if (url) URL.revokeObjectURL(url);
  }

  function cancel() {
    cancelled = true;
    release();
    slots.length = 0;
  }

  function failed() {
    if (closed) return;
    cancel();
    handlers.error(
      clip
        ? 'Could not read this video. Try a different clip or choose photos.'
        : 'Camera unavailable. Allow camera access or choose a saved video.'
    );
  }

  function finish() {
    if (closed) return;
    release();
    if (!slots.length) {
      handlers.error(
        next
          ? 'No clear views. ' + selector.emptyAdvice()
          : 'Try a longer scan.'
      );
      return;
    }
    Promise.all(
      slots
        .sort((a, b) => a.time - b.time)
        .map(({ canvas, time }) => encode(canvas, time))
    )
      .then((frames) => {
        if (!cancelled) handlers.review(frames);
      })
      .catch(() => {
        if (!cancelled)
          handlers.error('Could not prepare these frames. Try again.');
      });
  }

  function tick() {
    if (closed) return;
    const now = performance.now();
    const time = Math.round(clip ? video.currentTime * 1000 : now - started);
    if (time >= SCAN_MS || video.ended) return finish();
    if (time > previous) {
      previous = time;
      lastProgress = now;
    }
    if (now - lastProgress > 4000) return failed();
    if (video.readyState < 2 || time < next) return;
    next = Math.max(next + SAMPLE_MS, time + SAMPLE_MS * 0.8);
    const width = video.videoWidth,
      height = video.videoHeight,
      side = Math.min(width, height);
    if (!ctx || side < 160) return failed();
    try {
      ctx.drawImage(
        video,
        Math.floor((width - side) / 2),
        Math.floor((height - side) / 2),
        side,
        side,
        0,
        0,
        160,
        160
      );
      const data = ctx.getImageData(0, 0, 160, 160).data;
      const luma = new Uint8Array(160 * 160);
      for (let i = 0, j = 0; i < luma.length; i++, j += 4) {
        luma[i] = (77 * data[j] + 150 * data[j + 1] + 29 * data[j + 2]) >> 8;
      }
      const { hint, index } = selector.push(luma, time);
      if (index >= 0) {
        const canvas = slots[index]?.canvas ?? document.createElement('canvas');
        const factor = Math.min(1, 1280 / Math.max(width, height));
        canvas.width = Math.round(width * factor);
        canvas.height = Math.round(height * factor);
        const full = canvas.getContext('2d');
        if (!full) return failed();
        full.drawImage(video, 0, 0, canvas.width, canvas.height);
        slots[index] = { canvas, time };
      }
      handlers.progress(Math.floor(time / 1000), scanAdvice[hint]);
    } catch {
      failed();
    }
  }

  async function open() {
    video.muted = true;
    if (clip) {
      url = URL.createObjectURL(clip);
      video.src = url;
    } else {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      });
      if (closed) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      video.srcObject = stream;
      stream
        .getVideoTracks()[0]
        ?.addEventListener('ended', finish, { once: true });
    }
    video.onended = finish;
    video.onerror = failed;
    await video.play();
    if (closed) return;
    window.clearTimeout(startup);
    started = lastProgress = performance.now();
    interval = window.setInterval(tick, 75);
    tick();
  }
  void open().catch(failed);
  return { cancel, finish };
}
