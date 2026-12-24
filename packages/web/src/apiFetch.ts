// Share the API cooldown across concurrent dashboard reads. Never replay a mutation.
let resumeReadsAt = 0;

export const apiFetch: typeof fetch = async (input, init) => {
  const method = init?.method ?? (input instanceof Request ? input.method : "GET");
  if (method.toUpperCase() !== "GET") return fetch(input, init);

  for (let attempt = 0; ; attempt++) {
    const delay = resumeReadsAt - Date.now();
    if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay + Math.random() * 300));
    const response = await fetch(input, init);
    if (response.status !== 429) return response;

    // Flowistry sends Retry-After in whole seconds for its one-minute windows.
    const seconds = Number(response.headers.get("Retry-After") ?? 1);
    if (!Number.isFinite(seconds) || seconds > 60) return response;
    resumeReadsAt = Math.max(resumeReadsAt, Date.now() + Math.max(1, seconds) * 1000);
    if (attempt >= 2) return response;
    await response.body?.cancel();
  }
};
