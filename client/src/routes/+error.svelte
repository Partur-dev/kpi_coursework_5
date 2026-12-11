<script lang="ts">
  import { page } from '$app/state';
</script>

<main class="empty">
  <h1>{page.status === 404 ? 'Сторінку не знайдено' : 'Щось пішло не так'}</h1>
  <a class="btn primary" href="/">На головну</a>
</main>

<style>
  .empty {
    min-height: 100dvh;
    display: grid;
    place-content: center;
    justify-items: center;
    gap: 1rem;
  }
</style>
