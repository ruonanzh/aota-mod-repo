// Use IPC so long queries and paths never pass through a shell or command-line limit.
process.once("message", async ({ gameDir, platform, query }) => {
  try {
    const { queryGame, isPackError } = await import("./query.mjs");
    try {
      const { text, partial, total, next, provenance } = queryGame(gameDir, platform, query);
      process.send({ result: { text, partial, total, next, provenance } });
    } catch (error) {
      if (!isPackError(error)) throw error;
      process.send({ error: error.message, code: error.code ?? "PACK_READ" });
    }
  } catch (error) {
    process.send({ error: error.message });
  }
});
