<script>
  let { title, entered, count, keys, busy, onKey, error, deleteLabel, children } = $props();
</script>

<section>
  <h2>{title}</h2>
  {#if count !== null}
    <p class="dots" role="status" aria-label={`${entered}: ${count}/3`}>
      <span aria-hidden="true">{'●'.repeat(count)}{'○'.repeat(3 - count)}</span>
    </p>
    {#if count < 3 || (busy && deleteLabel)}
      <div class="keys" class:decimal={Boolean(deleteLabel)}>
        {#each keys as key (key)}
          <button type="button" class="pin-key" disabled={busy} aria-label={key === '⌫' ? deleteLabel : undefined}
            onclick={() => onKey(key)}>{key}</button>
        {/each}
      </div>
      {#if error}<p class="error" role="alert">{error}</p>{/if}
    {/if}
  {/if}
  {@render children?.()}
</section>

<style>
  section {
    align-self: center;
    text-align: center;
  }

  h2 {
    margin: 0;
    font-size: clamp(1.8rem, 5vw, 5rem);
  }

  .dots {
    margin: .5rem 0 1rem;
    font-size: clamp(1.5rem, 4vh, 3rem);
    letter-spacing: .3em;
  }

  .keys {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: clamp(.4rem, 1vw, .8rem);
    width: min(100%, 38rem);
    margin-inline: auto;
  }

  .keys.decimal {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    width: min(100%, 28rem);
  }

  .decimal button:nth-last-child(2) { grid-column: 2; }

  button {
    min-height: clamp(3rem, 9vh, 6rem);
    border: 1px solid var(--control-border);
    border-radius: .5rem;
    background: var(--control-background);
    color: var(--text);
    font: 650 clamp(1.4rem, 4vh, 2.8rem) system-ui;
    touch-action: manipulation;
  }

  button:enabled:active {
    background: var(--control-pressed);
    transform: translateY(2px);
  }
  .error { color: var(--status-warning); }
</style>
