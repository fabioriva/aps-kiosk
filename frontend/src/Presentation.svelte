<script>
  import { onMount } from 'svelte';
  import { cameraStream } from './camera-stream.js';
  import FaceAction from './FaceAction.svelte';

  const MOTION_POLL_MS = 1000;
  const IDLE_PAUSE_MS = 30000;

  let { prompt, locale, faceId, faceAccess } = $props();
  let preview = $state(false);
  let failed = $state(false);
  let video = $state();
  let idleSince;
  let timer;
  const controller = new AbortController();

  function stopPolling() {
    controller.abort();
    clearTimeout(timer);
  }

  function syncPlayback() {
    if (!video) return;
    const idle = idleSince !== undefined && performance.now() - idleSince >= IDLE_PAUSE_MS;
    if (preview || idle) video.pause();
    else if (video.paused) void video.play().catch(() => {});
  }

  function setPreview(visible) {
    preview = visible;
    syncPlayback();
  }

  async function pollMotion() {
    let state;
    try {
      const response = await fetch('/api/kiosk/camera/motion', {
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(1500)]),
      });
      if (response.ok) state = (await response.json())?.state;
    } catch {
      // A missing reading is treated as unavailable.
    }

    if (controller.signal.aborted) return;
    if (state === 'idle') idleSince ??= performance.now();
    else idleSince = undefined;
    syncPlayback();
    timer = setTimeout(pollMotion, MOTION_POLL_MS);
  }

  onMount(() => {
    if (!controller.signal.aborted) void pollMotion();
    return stopPolling;
  });

  function videoFailed() {
    failed = true;
    stopPolling();
  }
</script>

<section>
  {#if !failed}
    <video bind:this={video} src="/sotefin.mp4" autoplay loop muted playsinline hidden={preview} aria-hidden="true"
      onerror={videoFailed}></video>
  {/if}
  {#if preview}
    <img use:cameraStream={'/api/kiosk/camera/face/preview.mjpg'} alt="" width="640" height="480"
      onerror={() => setPreview(false)} />
  {/if}
  <h2>{prompt}</h2>
  {#if faceId}<FaceAction {locale} {faceAccess} onPreview={setPreview} />{/if}
</section>

<style>
  section {
    align-self: center;
    display: grid;
    justify-items: center;
    gap: 1rem;
    min-width: 0;
    text-align: center;
  }

  video, img {
    display: block;
    width: 100%;
    height: auto;
    max-height: 56dvh;
    object-fit: contain;
  }

  video[hidden] { display: none; }
  img { transform: scaleX(-1); }

  h2 {
    margin: 0;
    font-size: clamp(2rem, 5vw, 4rem);
  }
</style>
