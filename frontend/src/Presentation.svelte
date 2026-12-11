<script>
  let { prompt } = $props();
  let failed = $state(false);
</script>

<section>
  {#if !failed}
    <video src="/sotefin.mp4" autoplay loop muted playsinline aria-hidden="true"
      onerror={() => failed = true}></video>
  {/if}
  <h2>{prompt}</h2>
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

  video {
    display: block;
    width: 100%;
    max-height: 56dvh;
    object-fit: contain;
  }

  h2 {
    margin: 0;
    font-size: clamp(2rem, 5vw, 4rem);
  }
</style>
