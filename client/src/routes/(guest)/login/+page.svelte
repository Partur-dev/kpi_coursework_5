<!-- Сторінка привітання з формою входу (FR-01, FR-04; ТЗ рис. 4.1) -->
<script lang="ts">
  import { goto } from '$app/navigation';
  import { ApiError, errorText } from '#lib/api/client.ts';
  import { login, session } from '#lib/stores/session.svelte.ts';

  let email = $state('');
  let password = $state('');
  let error = $state('');
  let busy = $state(false);
  let locked = $state(false);

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    busy = true;
    error = '';
    try {
      await login(email, password);
      goto('/');
    } catch (err) {
      error = errorText(err);
      // UC-02: після 5 невдалих спроб форма тимчасово блокується (сервер повертає 429 і час очікування)
      if (err instanceof ApiError && err.status === 429) {
        locked = true;
        setTimeout(() => (locked = false), (err.data?.retryAfter ?? 60) * 1000);
      }
    } finally {
      busy = false;
    }
  }

  const features = [
    ['Різні провайдери', 'OpenAI, Anthropic, OpenRouter, Ollama та будь-які сумісні API — в одному інтерфейсі.'],
    ['Історія діалогів', 'Усі розмови зберігаються, з пошуком за назвою і текстом повідомлень.'],
    ['Параметри генерації', 'Модель, температура, top_p, ліміт токенів і системний промпт для кожного діалогу.'],
    ['Інструменти MCP', 'Підключайте MCP-сервери: модель пропонує виклик, ви підтверджуєте.'],
    ['Власні документи (RAG)', 'Завантажуйте PDF, DOCX чи текст — модель відповідає з урахуванням їхнього змісту.'],
    ['Міркування моделі', 'Потокові відповіді з окремим блоком міркувань, зупинка, регенерація й редагування.'],
  ];
</script>

<main class="welcome">
  <section class="auth">
    <div class="brand">AI Chatbot</div>
    <form class="form" onsubmit={submit}>
      <h1>Вхід</h1>
      <p class="muted">Агрегатор AI-чатботів: усі моделі в одному місці.</p>
      {#if session.notice}<p class="success">{session.notice}</p>{/if}
      <input type="email" placeholder="Пошта" autocomplete="email" required bind:value={email} />
      <input type="password" placeholder="Пароль" autocomplete="current-password" required bind:value={password} />
      {#if error}<p class="error" role="alert">{error}</p>{/if}
      <button class="btn primary" disabled={busy || locked}>Увійти</button>
      <a class="muted center" href="/register">Немає облікового запису? Зареєструватися</a>
    </form>
  </section>
  <section class="features">
    {#each features as [title, text]}
      <article class="card">
        <h2>{title}</h2>
        <p class="muted">{text}</p>
      </article>
    {/each}
  </section>
</main>

<style>
  .welcome {
    display: grid;
    grid-template-columns: minmax(320px, 1fr) 1.2fr;
    min-height: 100dvh;
    gap: 2rem;
    padding: 1.5rem;
  }
  .auth {
    display: flex;
    flex-direction: column;
  }
  .brand {
    font-weight: 700;
    font-size: 1.1rem;
  }
  .auth :global(.form) {
    margin: auto;
    width: min(340px, 100%);
  }
  .auth p {
    margin: 0;
  }
  .center {
    text-align: center;
  }
  .features {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 1rem;
    align-content: center;
  }
  .features p {
    margin: 0.5rem 0 0;
  }
  @media (max-width: 760px) {
    .welcome,
    .features {
      grid-template-columns: 1fr;
    }
  }
</style>
